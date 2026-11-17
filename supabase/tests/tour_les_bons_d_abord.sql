-- Essais de la migration 20261117470000 (« Faire le tour » : les bons d'abord, les mal notés en une carte) sur la base
-- locale, sans rien y laisser : transaction annulée. Entreprises T et U, compte, chantiers, analyses et lettre « [Essai] ».
-- Les dates sont prises au jour de Zurich : le test tient à toute heure (rejoué avec l'horloge d'essai,
-- supabase/tests/outils/horloge_essai.sql, à 00 h 15, 12 h 00 et 23 h 45). Les chantiers réels de la base locale entrent
-- aussi dans les ensembles (T et U ont tout à trier) : le test vérifie les règles sur eux, sans rien y laisser. Le
-- croisement de deux sessions : supabase/tests/tour_les_bons_d_abord_verrous.sh.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/tour_les_bons_d_abord.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5be0000-0000-4000-8000-00000000af01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tour-bons@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5be0000-0000-4000-8000-00000000af01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000afa0', '[Essai] Tour bons T', '[Essai] TB', '{271}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000afb0', '[Essai] Tour bons U', '[Essai] UB', '{211}', '{VD}', true);
-- X1 : enquête qui ferme demain (analyse sans lot : note 1) ; X2 : appel d'offres demain 10 h (aucun lot : note 1) ; X3 :
-- appel d'offres demain 12 h, lot 271 (note 5 pour T) ; X4 : enquête dans 2 jours, pas encore lue par l'IA (sans note) ;
-- X5 : enquête dans 9 jours (pas pressée) ; X6 : appel d'offres demain 14 h, lot 211 (note 5 pour U, 1 pour T).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline, published_on, created_at, raw)
values
  ('00000000-0000-4000-8000-0000000af001', 'vd_camac', '[Essai] bons 1', 'enquete', 'VD', 'Nyon', '[Essai] bons 1',
   (now() at time zone 'Europe/Zurich')::date + 1, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000af002', 'simap', '[Essai] bons 2', 'appel_offres', 'VD', 'Nyon', '[Essai] bons 2', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '10:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000af003', 'simap', '[Essai] bons 3', 'appel_offres', 'VD', 'Nyon', '[Essai] bons 3', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '12:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', '271')))))),
  ('00000000-0000-4000-8000-0000000af004', 'vd_camac', '[Essai] bons 4', 'enquete', 'VD', 'Nyon', '[Essai] bons 4',
   (now() at time zone 'Europe/Zurich')::date + 2, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000af005', 'vd_camac', '[Essai] bons 5', 'enquete', 'VD', 'Nyon', '[Essai] bons 5',
   (now() at time zone 'Europe/Zurich')::date + 9, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000af006', 'simap', '[Essai] bons 6', 'appel_offres', 'VD', 'Nyon', '[Essai] bons 6', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '14:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', '211'))))));
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model) values
  ('00000000-0000-4000-8000-0000000af001', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000af002', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000af003', '[Essai]', 'petit', 'transformation', true, '[{"cfc": "271", "confidence": "haute", "reason": "[Essai]"}]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000af005', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000af006', '[Essai]', 'petit', 'transformation', true, '[{"cfc": "211", "confidence": "haute", "reason": "[Essai]"}]', '[Essai]');
-- Une lettre pas partie de T sur X1 : l'écart l'écarte, « Annuler » la rend.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content) values
  ('00000000-0000-4000-8000-0000000af0d1', '00000000-0000-4000-8000-0000000af001', '00000000-0000-4000-8000-00000000afa0', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5be0000-0000-4000-8000-00000000af01","role":"authenticated"}', true) \g /dev/null

-- Les clés du tour, toutes pages lues (bons : par pages de 100 ; mal notés : les 100 premiers).
create function pg_temp.bons(c uuid[]) returns text[] language plpgsql as $f$
declare v text[] := '{}'; d integer := 0; j jsonb;
begin
  loop
    j := public.tour_du_jour(c, 7, 100, d, 0);
    v := v || array(select l ->> 'cle' from jsonb_array_elements(j -> 'lignes') l);
    exit when (j ->> 'suite')::integer = 0;
    d := d + 100;
  end loop;
  return v;
end;
$f$;
-- L'état de ce que l'écart touche, pour le comparer après « Annuler ».
create function pg_temp.etat() returns jsonb language sql as $f$
  select jsonb_build_object(
    'decisions', (select coalesce(jsonb_agg(to_jsonb(l) - 'updated_at' order by l.project_id, l.company_id), '[]') from public.project_company_triage l
                  where l.company_id in ('00000000-0000-4000-8000-00000000afa0', '00000000-0000-4000-8000-00000000afb0')),
    'lettres', (select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'status', d.status, 'updated_at', d.updated_at) order by d.id), '[]') from public.offer_drafts d
                where d.company_id in ('00000000-0000-4000-8000-00000000afa0', '00000000-0000-4000-8000-00000000afb0')),
    'journal', (select count(*) from public.triage_ecarts_en_bloc j where j.company_id in ('00000000-0000-4000-8000-00000000afa0', '00000000-0000-4000-8000-00000000afb0')))
$f$;

do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000afa0';
  u constant uuid := '00000000-0000-4000-8000-00000000afb0';
  c uuid[];
  j jsonb;
  k jsonb;
  b text[];
  m text[];
  tous text[];
  g record;
  ch jsonb;
begin
  -- 1. Les ensembles, pour T seule, T et U, et « Toutes » : disjoints, leur somme est l'ensemble des pressés ; mêmes clés
  -- que tour_ensembles, dans son ordre ; et les nombres de la fin égaux aux listes de chantiers_page.
  foreach ch in array array['["00000000-0000-4000-8000-00000000afa0"]'::jsonb, '["00000000-0000-4000-8000-00000000afa0", "00000000-0000-4000-8000-00000000afb0"]', 'null'] loop
    c := case when ch = 'null'::jsonb then null else array(select jsonb_array_elements_text(ch)::uuid) end;
    j := public.tour_du_jour(c, 7, 0, 0, 100);
    b := pg_temp.bons(c);
    m := array(select l ->> 'cle' from jsonb_array_elements(public.tour_du_jour(c, 7, 1, 0, 100) -> 'mal_notes' -> 'lignes') l);
    tous := array(select e.cle from public.tour_ensembles(c, 7) e where e.groupe is not null order by e.rang);
    assert cardinality(b) = (j ->> 'total')::integer, format('%s : bons %s / %s', ch, cardinality(b), j ->> 'total');
    assert (j -> 'mal_notes' ->> 'total')::integer = (select count(*) from public.tour_ensembles(c, 7) e where e.groupe = 'mal_note'), format('%s : mal notés', ch);
    assert least((j -> 'mal_notes' ->> 'total')::integer, 100) = cardinality(m), format('%s : lignes mal notées', ch);
    assert not (b && m), format('%s : disjoints', ch);
    assert (j ->> 'presses')::integer = cardinality(tous) and (j ->> 'total')::integer + (j -> 'mal_notes' ->> 'total')::integer = cardinality(tous),
      format('%s : la somme', ch);
    assert b = array(select e.cle from public.tour_ensembles(c, 7) e where e.groupe = 'bon' order by e.rang), format('%s : ordre des bons', ch);
    k := public.chantiers_page(c, null, 0, 0) -> 'chiffres';
    assert (j ->> 'a_trier')::integer = (k ->> 'a_trier')::integer and (j ->> 'offres_a_decider')::integer = (k ->> 'offres_a_decider')::integer,
      format('%s : nombres de la fin %s / %s', ch, j, k);
    assert (j ->> 'sans_note')::integer = (select count(*) from public.tour_ensembles(c, 7) e where e.groupe = 'bon' and e.sans_note), format('%s : sans note', ch);
  end loop;

  -- 2. Pour T : X1, X2, X6 mal notés ; X3 (5) et X4 (pas encore notée) bons ; X5 pas pressée. Pour T et U : X6 est bon (5
  -- pour U). Les lignes ont les champs de chantiers_page.
  for g in select right(e.project_id::text, 2) as x, e.groupe, e.sans_note from public.tour_ensembles(array[t], 7) e
           where e.project_id::text like '00000000-0000-4000-8000-0000000af0%' order by 1 loop
    assert (g.x, coalesce(g.groupe, 'pas pressé')) in (('01', 'mal_note'), ('02', 'mal_note'), ('03', 'bon'), ('04', 'bon'), ('05', 'pas pressé'), ('06', 'mal_note')),
      format('T : %s', g);
    assert g.groupe is null or g.sans_note = (g.x = '04'), format('T sans note : %s', g);
  end loop;
  assert (select e.groupe from public.tour_ensembles(array[t, u], 7) e where e.project_id = '00000000-0000-4000-8000-0000000af006') = 'bon', 'T et U : X6 bon';
  assert exists (select 1 from jsonb_array_elements(public.tour_du_jour(array[t], 7, 1, 0, 100) -> 'mal_notes' -> 'lignes') l
                 where l ->> 'cle' = 'p:00000000-0000-4000-8000-0000000af001' and l ? 'notes' and l ? 'deposant' and l ? 'decisions'), 'T : X1 avec ses champs';

  -- 3. Les pages : 12, puis les 12 suivantes (décalage), et suite = ce qui reste après elles.
  j := public.tour_du_jour(array[t], 7, 12, 0, 0);
  k := public.tour_du_jour(array[t], 7, 12, 12, 0);
  b := pg_temp.bons(array[t]);
  assert array(select l ->> 'cle' from jsonb_array_elements(j -> 'lignes') l) || array(select l ->> 'cle' from jsonb_array_elements(k -> 'lignes') l)
       = b[1:24], 'deux pages de 12';
  assert (k ->> 'suite')::integer = greatest(cardinality(b) - 24, 0) and (j ->> 'suite')::integer = greatest(cardinality(b) - 12, 0), 'suite';
  assert (j -> 'mal_notes' -> 'lignes') = '[]'::jsonb and (j -> 'mal_notes' ->> 'total')::integer > 0, 'mal notés : le nombre sans les lignes';
  -- p_limite = 0 : les nombres seuls (l'accueil).
  j := public.tour_du_jour(array[t], 7, 0);
  assert (j -> 'lignes') = '[]'::jsonb and (j -> 'mal_notes' -> 'lignes') = '[]'::jsonb and (j ->> 'total')::integer = cardinality(b), 'p_limite = 0';

  -- Refus de la lecture.
  begin perform public.tour_du_jour(array[t], 7, 12, -1); assert false, 'décalage négatif';
  exception when invalid_parameter_value then null; end;
  begin perform public.tour_du_jour(array[t], 7, 12, 0, 101); assert false, 'plafond mal notés';
  exception when invalid_parameter_value then null; end;
end;
$$;

-- 4. « Oui, les écarter » pour T : une vue périmée (nombre ou empreinte) est refusée ; le bon geste écarte exactement les mal
-- notés de la carte, rien d'autre ; « Annuler » remet tout.
create temporary table avant_ecart as select pg_temp.etat() as etat, public.tour_du_jour(array['00000000-0000-4000-8000-00000000afa0'::uuid], 7, 0, 0, 0) as tour;
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000afa0';
  j jsonb := (select a.tour from avant_ecart a);
  nb integer := (j -> 'mal_notes' ->> 'total')::integer;
  e text := j -> 'mal_notes' ->> 'empreinte';
  bons_avant text[] := pg_temp.bons(array[t]);
  cibles uuid[] := array(select x.project_id from public.tour_ensembles(array[t], 7) x where x.groupe = 'mal_note' order by 1);
  r jsonb;
begin
  begin perform public.tri_ecarter_mal_notes(array[t], 7, nb + 1, e); assert false, 'nombre faux';
  exception when sqlstate 'PGRST' then
    assert pg_temp.code_de(sqlstate, sqlerrm) = 'YZ001' and pg_temp.message_de(sqlstate, sqlerrm) = 'La liste a changé : rechargez.', sqlerrm;
  end;
  begin perform public.tri_ecarter_mal_notes(array[t], 7, nb, md5('autre')); assert false, 'empreinte fausse';
  exception when sqlstate 'PGRST' then assert pg_temp.code_de(sqlstate, sqlerrm) = 'YZ001', sqlerrm;
  end;
  assert pg_temp.etat() = (select a.etat from avant_ecart a), 'refus : rien écrit';

  r := public.tri_ecarter_mal_notes(array[t], 7, nb, e);
  assert (r ->> 'n')::integer = nb and (r ->> 'paires')::integer = nb and jsonb_array_length(r -> 'gestes') = 1 and (r ->> 'brouillons_ecartes')::integer = 1,
    format('écart : %s', r);
  -- Exactement les cibles : écartées pour T, sous le geste, avec la note du tour ; rien d'autre pour T.
  assert (select array_agg(l.project_id order by l.project_id) from public.project_company_triage l where l.company_id = t) = cibles, 'exactement les cibles';
  assert not exists (select 1 from public.project_company_triage l where l.company_id = t
                     and (l.decision <> 'ecarter' or l.geste <> (r -> 'gestes' ->> 0)::uuid or l.reason <> 'autre'
                          or l.note not like 'Écarté en bloc depuis le tour le % : note de 2 ou moins')), 'les décisions écrites';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000af0d1') = 'ignore', 'lettre écartée';
  assert exists (select 1 from public.tri_ecarts_en_bloc(t) x where x.geste = (r -> 'gestes' ->> 0)::uuid and x.n = nb and x.note = 3 and x.restants = nb), 'au journal';
  -- Après l'écart : plus de mal notés pour T, les bons n'ont pas bougé.
  assert (public.tour_du_jour(array[t], 7, 0) -> 'mal_notes' ->> 'total')::integer = 0, 'plus de mal notés';
  assert pg_temp.bons(array[t]) = bons_avant, 'les bons restent';

  -- « Annuler » : tout revient, la carte aussi (même nombre, même empreinte).
  r := public.tri_annuler_gestes(array(select jsonb_array_elements_text(r -> 'gestes')::uuid));
  assert (r ->> 'n')::integer = nb and (r ->> 'brouillons_rendus')::integer = 1, format('annuler : %s', r);
  assert pg_temp.etat() - 'journal' = (select a.etat - 'journal' from avant_ecart a), 'annuler : tout revient';
  assert (public.tour_du_jour(array[t], 7, 0) -> 'mal_notes') - 'lignes' = (j -> 'mal_notes') - 'lignes', 'annuler : la carte revient';
end;
$$;

-- 5. Une décision prise ailleurs entre la lecture et le geste (T garde X1) : vue périmée, refus, rien écrit.
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000afa0';
  j jsonb := public.tour_du_jour(array[t], 7, 0);
  r jsonb;
begin
  perform public.tri_decider('00000000-0000-4000-8000-0000000af001', array[t], 'garder');
  begin
    perform public.tri_ecarter_mal_notes(array[t], 7, (j -> 'mal_notes' ->> 'total')::integer, j -> 'mal_notes' ->> 'empreinte');
    assert false, 'vue périmée';
  exception when sqlstate 'PGRST' then assert pg_temp.code_de(sqlstate, sqlerrm) = 'YZ001', sqlerrm;
  end;
  assert not exists (select 1 from public.project_company_triage l where l.company_id = t and l.decision = 'ecarter'), 'périmée : rien écrit';
  -- Relue, la carte a un chantier de moins (X1 est gardé : plus à décider) et s'écarte ; puis « Annuler ».
  j := public.tour_du_jour(array[t], 7, 0);
  r := public.tri_ecarter_mal_notes(array[t], 7, (j -> 'mal_notes' ->> 'total')::integer, j -> 'mal_notes' ->> 'empreinte');
  assert (r ->> 'n')::integer = (j -> 'mal_notes' ->> 'total')::integer, 'relue : écartée';
  perform public.tri_annuler_gestes(array(select jsonb_array_elements_text(r -> 'gestes')::uuid));
end;
$$;

-- 6. T et U : un geste par entreprise ; chaque mal noté écarté pour les deux ; X6 (5 pour U) n'en fait pas partie.
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000afa0';
  u constant uuid := '00000000-0000-4000-8000-00000000afb0';
  j jsonb := public.tour_du_jour(array[t, u], 7, 0);
  r jsonb;
begin
  r := public.tri_ecarter_mal_notes(array[t, u], 7, (j -> 'mal_notes' ->> 'total')::integer, j -> 'mal_notes' ->> 'empreinte');
  assert jsonb_array_length(r -> 'gestes') = 2, format('deux gestes : %s', r);
  assert not exists (select 1 from public.project_company_triage l where l.project_id = '00000000-0000-4000-8000-0000000af006' and l.company_id = u), 'X6 reste pour U';
  assert (public.tour_du_jour(array[t, u], 7, 0) -> 'mal_notes' ->> 'total')::integer = 0, 'T et U : plus de mal notés';
  perform public.tri_annuler_gestes(array(select jsonb_array_elements_text(r -> 'gestes')::uuid));
  assert (public.tour_du_jour(array[t, u], 7, 0) -> 'mal_notes' ->> 'total')::integer = (j -> 'mal_notes' ->> 'total')::integer, 'T et U : annulé';
end;
$$;

-- 7. Droits : ni anon ni la clé de service pour les gestes ; un compte hors de l'équipe : 42501.
reset role;
set local role anon;
do $$ begin
  begin perform public.tri_ecarter_mal_notes(null, 7, 1, md5('x')); assert false, 'anon'; exception when insufficient_privilege then null; end;
  begin perform public.tour_du_jour(); assert false, 'anon lit'; exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role service_role;
do $$ begin
  begin perform public.tri_ecarter_mal_notes(null, 7, 1, md5('x')); assert false, 'clé de service'; exception when insufficient_privilege then null; end;
  begin perform public.tri_annuler_gestes(array[gen_random_uuid()]); assert false, 'clé de service annule'; exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5be0000-0000-4000-8000-00000000afff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  begin perform public.tri_ecarter_mal_notes(null, 7, 1, md5('x')); assert false, 'hors équipe'; exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'tour_les_bons_d_abord : tous les essais passent'
