-- Essais de la migration 20261115240000 (les nouveaux « du matin », et depuis un instant) sur la base locale, sans rien y
-- laisser : transaction annulée. Une entreprise « [Essai] » (code 9995), trois chantiers entrés aujourd'hui, hier à 16 h
-- et hier à 10 h (heure de Zurich), et des tâches « daily » du matin posées pour chaque cas. Les tâches du matin
-- d'aujourd'hui déjà en base sont retirées dans la transaction seulement (elle est annulée) : chaque cas part de zéro.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/nouveaux_depuis.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

do $$
begin
  assert to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean)') is null
    and to_regprocedure('public.chantiers_chiffres(uuid[], integer)') is null
    and to_regprocedure('public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean)') is null, 'anciennes signatures retirées';
  assert has_function_privilege('authenticated', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)', 'execute')
    and has_function_privilege('service_role', 'public.chantiers_chiffres(uuid[], integer, timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_chiffres(uuid[], integer, timestamptz)', 'execute')
    and has_function_privilege('authenticated', 'public.collecte_du_matin()', 'execute')
    and not has_function_privilege('anon', 'public.collecte_du_matin()', 'execute'), 'droits';
end;
$$;

-- Minuit à Zurich, aujourd'hui.
create temp table t_m on commit drop as select (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich' as m;

insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000095a0', '[Essai] Matin A', '{9995}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, created_at)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref,
  (now() at time zone 'Europe/Zurich')::date + 20, (select m from t_m) + x.decalage
from (values
  ('00000000-0000-4000-8000-000000009601', 'M1 entré aujourd''hui', interval '0'),
  ('00000000-0000-4000-8000-000000009602', 'M2 entré hier à 16 h', interval '-8 hours'),
  ('00000000-0000-4000-8000-000000009603', 'M3 entré hier à 10 h', interval '-14 hours')
) as x(id, ref, decalage);
-- M1 entre aujourd'hui, juste après la collecte du matin (posée à minuit et une seconde) ; au plus maintenant.
update public.projects set created_at = least(now(), (select m from t_m) + interval '2 seconds') where id = '00000000-0000-4000-8000-000000009601';
-- M4 : un appel d'offres qui finit dans 5 jours (fin proche, encore Nouveau pour A, noté 5).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, created_at)
values ('00000000-0000-4000-8000-000000009604', 'simap', '[Essai] M4 appel d''offres dans 5 jours', 'appel_offres', 'VD', 'Vevey',
  '[Essai] M4 appel d''offres dans 5 jours', ((now() at time zone 'Europe/Zurich') + interval '5 days') at time zone 'Europe/Zurich', (select m from t_m) - interval '14 hours');
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9995", "confidence": "haute"}]'::jsonb, '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000096%';
-- Une lettre de A par la poste sur M1 (le canal sur brouillons[]).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_kind, recipient_name)
values ('00000000-0000-4000-8000-0000000097a1', '00000000-0000-4000-8000-000000009601', '00000000-0000-4000-8000-0000000095a0',
  'prise_de_contact', 'brouillon', '{"cover_letter": "[Essai] Lettre."}', 'courrier', 'architecte', '[Essai] Bureau');

-- Les tâches du matin d'un cas : celle d'hier (5 h, faite) si demandé, et celle d'aujourd'hui (minuit et une seconde)
-- dans l'état demandé ; les collectes par source de celle d'aujourd'hui, si demandé.
create function pg_temp.matin(p_aujourdhui text, p_hier boolean, p_sources text default null) returns void language plpgsql as $f$
declare
  v_id uuid := gen_random_uuid();
begin
  delete from public.jobs j where j.type in ('daily', 'collect')
    and (j.payload ->> 'matin' = 'true' or j.payload ? 'daily') and j.created_at >= (select m from t_m) - interval '1 day';
  if p_hier then
    insert into public.jobs (type, status, payload, result, created_at)
    values ('daily', 'done', '{"matin": true}', '{"started": []}', (select m from t_m) - interval '19 hours');
  end if;
  if p_aujourdhui is not null then
    insert into public.jobs (id, type, status, payload, result, created_at)
    values (v_id, 'daily', case p_aujourdhui when 'erreur' then 'error' when 'en_cours' then 'running' else 'done' end, '{"matin": true}',
      case when p_aujourdhui = 'arretee' then '{"skipped": "Collecte du matin arrêtée dans les Réglages : rien n''a été cherché."}'::jsonb
        else '{"started": []}'::jsonb end,
      -- En cours depuis dix minutes au plus (au-delà de deux heures, elle serait en erreur).
      case when p_aujourdhui = 'en_cours' then greatest((select m from t_m) + interval '1 second', now() - interval '10 minutes')
        else (select m from t_m) + interval '1 second' end);
    if p_sources is not null then
      insert into public.jobs (type, status, payload, created_at)
      select 'collect', s, jsonb_build_object('sources', jsonb_build_array('simap'), 'daily', v_id), (select m from t_m) + interval '1 second'
      from unnest(string_to_array(p_sources, ',')) s;
    end if;
  end if;
end;
$f$;

-- Fins proches à décider : chaque nombre (par note, sans note) égale les lignes Nouveau de la liste fin_proche.
create function pg_temp.fin_proche(p_sel uuid[], p_note_min integer, p_depuis timestamptz, p_cas text) returns void language plpgsql as $f$
declare
  c jsonb := public.chantiers_chiffres(p_sel, p_note_min, p_depuis);
  l jsonb := public.chantiers_page(p_sel, 'fin_proche', 500, 0, p_note_min, null, true, p_depuis) -> 'lignes';
begin
  assert (select bool_and((c -> 'fin_proche_a_decider_par_note' ->> n::text)::int
                          = (select count(*) from jsonb_array_elements(l) x where x ->> 'etape' = 'nouveau' and (x ->> 'note_tri')::int = n))
          from generate_series(0, 5) n), format('%s : fins proches à décider par note (%s, note min %s)', p_cas, p_sel, p_note_min);
  assert (c ->> 'fin_proche_a_decider_sans_note')::int
    = (select count(*) from jsonb_array_elements(l) x where x ->> 'etape' = 'nouveau' and x ->> 'note_tri' is null),
    format('%s : fins proches à décider sans note', p_cas);
  assert (select sum(value::int) from jsonb_each_text(c -> 'fin_proche_a_decider_par_note')) + (c ->> 'fin_proche_a_decider_sans_note')::int
    <= (c ->> 'fin_proche')::int, format('%s : une partie de fin_proche', p_cas);
end;
$f$;

-- Vérifie un cas : l'état, les trois chantiers (« du matin » ou pas), et que chaque nombre égale sa liste.
create function pg_temp.verifier(p_cas text, p_etat text, p_m1 boolean, p_m2 boolean, p_m3 boolean, p_depuis timestamptz default null)
returns void language plpgsql as $f$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  c jsonb := public.chantiers_chiffres(array[a], null, p_depuis);
  g jsonb := public.chantiers_chiffres(null, null, p_depuis);
  v record;
begin
  assert c ->> 'collecte_du_matin' = p_etat, format('%s : état %s, attendu %s', p_cas, c ->> 'collecte_du_matin', p_etat);
  assert c -> 'depuis' = coalesce(to_jsonb(p_depuis), 'null'::jsonb), format('%s : depuis', p_cas);
  for v in select x.project_id, x.nouveau_du_matin from public.chantiers_rail_partiel(array[a], null, null, false, p_depuis) x
           where x.project_id::text like '00000000-0000-4000-8000-0000000096%' loop
    assert v.nouveau_du_matin = case v.project_id when '00000000-0000-4000-8000-000000009601' then p_m1
      when '00000000-0000-4000-8000-000000009602' then p_m2 else p_m3 end, format('%s : %s du matin : %s', p_cas, v.project_id, v.nouveau_du_matin);
  end loop;
  -- Chaque nombre égale sa liste, pour A et pour toutes ; la répartition par note et les sans note font le total.
  assert (public.chantiers_chiffres(array[a], null, p_depuis) ->> 'nouveaux_du_matin')::int
    = (public.chantiers_page(array[a], 'nouveaux_du_matin', 0, 0, null, null, true, p_depuis) ->> 'total')::int, format('%s : A, nombre = liste', p_cas);
  assert (g ->> 'nouveaux_du_matin')::int = (public.chantiers_page(null, 'nouveaux_du_matin', 0, 0, null, null, true, p_depuis) ->> 'total')::int,
    format('%s : toutes, nombre = liste', p_cas);
  assert (g ->> 'nouveaux_du_matin')::int = (select count(*) from public.chantiers_rail_partiel(null, null, null, false, p_depuis) x where x.nouveau_du_matin),
    format('%s : toutes, nombre = lignes du rail', p_cas);
  assert (select sum(value::int) from jsonb_each_text(g -> 'nouveaux_du_matin_par_note')) + (g ->> 'nouveaux_du_matin_sans_note')::int
    = (g ->> 'nouveaux_du_matin')::int, format('%s : par note et sans note = total', p_cas);
  assert (public.chantiers_chiffres(array[a], 3, p_depuis) ->> 'nouveaux_du_matin')::int
    = (public.chantiers_page(array[a], 'nouveaux_du_matin', 0, 0, 3, null, true, p_depuis) ->> 'total')::int, format('%s : note min, nombre = liste', p_cas);
  -- Les appels d'offres qui finissent dans 7 jours, encore Nouveau, par note : chaque nombre égale les lignes Nouveau de
  -- la liste fin_proche (A et toutes, avec et sans note minimale).
  perform pg_temp.fin_proche(array[a], null, p_depuis, p_cas);
  perform pg_temp.fin_proche(null, null, p_depuis, p_cas);
  perform pg_temp.fin_proche(null, 4, p_depuis, p_cas);
  assert (public.chantiers_chiffres(array[a], null, p_depuis) -> 'fin_proche_a_decider_par_note' ->> '5')::int >= 1,
    format('%s : M4 compté dans les fins proches à décider notées 5', p_cas);
  -- Sans p_depuis, rien n'est « du matin » si la collecte de ce matin n'est pas faite.
  if p_depuis is null and p_etat <> 'faite' then
    assert (g ->> 'nouveaux_du_matin')::int = 0 and (g ->> 'nouveaux_du_matin_sans_note')::int = 0
      and (select bool_and(value::int = 0) from jsonb_each_text(g -> 'nouveaux_du_matin_par_note')), format('%s : 0 partout', p_cas);
  end if;
end;
$f$;

do $$
declare
  m timestamptz := (select x.m from t_m x);
  hier constant timestamptz := (select x.m from t_m x) - interval '19 hours';
  c jsonb;
begin
  -- 1. La collecte de ce matin est faite : seul M1 (entré après elle) est « du matin ».
  perform pg_temp.matin('faite', true);
  perform pg_temp.verifier('faite', 'faite', true, false, false);
  c := public.chantiers_chiffres(null);
  assert (c ->> 'derniere_collecte')::timestamptz = m + interval '1 second'
    and (c ->> 'derniere_collecte_jour')::date = (now() at time zone 'Europe/Zurich')::date, 'faite : la dernière collecte, aujourd''hui';
  -- Ses collectes par source : une en erreur sur deux, la collecte est faite ; toutes en erreur, elle est en erreur.
  perform pg_temp.matin('faite', true, 'error,done');
  perform pg_temp.verifier('faite, une source en erreur', 'faite', true, false, false);
  perform pg_temp.matin('faite', true, 'error,error');
  perform pg_temp.verifier('toutes les sources en erreur', 'en_erreur', false, false, false);

  -- 2. Arrêtée ce matin, faite hier : rien n'est « du matin » ; la dernière collecte reste celle d'hier.
  perform pg_temp.matin('arretee', true);
  perform pg_temp.verifier('arretee', 'arretee', false, false, false);
  c := public.chantiers_chiffres(null);
  assert (c ->> 'derniere_collecte')::timestamptz = hier, 'arretee : la dernière collecte qui a collecté, hier';

  -- 3. En erreur ce matin.
  perform pg_temp.matin('erreur', true);
  perform pg_temp.verifier('en_erreur', 'en_erreur', false, false, false);

  -- 4. Aucune tâche ce matin (celle d'hier seulement), puis une encore en cours : en cours.
  perform pg_temp.matin(null, true);
  perform pg_temp.verifier('aucune tâche', 'pas_encore', false, false, false);
  perform pg_temp.matin('en_cours', true);
  perform pg_temp.verifier('en cours', 'en_cours', false, false, false);

  -- 5. Depuis hier à 15 h : M1 et M2 (16 h) comptent, M3 (10 h) non, quel que soit l'état (ici arrêtée, puis faite).
  perform pg_temp.matin('arretee', true);
  perform pg_temp.verifier('depuis hier 15 h, arrêtée', 'arretee', true, true, false, m - interval '9 hours');
  perform pg_temp.matin('faite', true);
  perform pg_temp.verifier('depuis hier 15 h, faite', 'faite', true, true, false, m - interval '9 hours');

  -- Le canal de la lettre sur brouillons[].
  c := public.chantiers_page(array['00000000-0000-4000-8000-0000000095a0'::uuid], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000009601');
  assert c -> 'lignes' -> 0 -> 'brouillons' -> 0 ->> 'canal' = 'courrier', format('canal : %s', c -> 'lignes' -> 0 -> 'brouillons');
end;
$$;

rollback;

\echo 'nouveaux_depuis : tous les essais passent'
