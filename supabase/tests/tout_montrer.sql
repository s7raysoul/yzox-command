-- Essais de la migration 20261115190000 (tout montrer, trié par note) sur la base locale, sans rien y laisser : transaction
-- annulée, une seule photo de la base. D'abord les règles sur les vrais avis (pagination, « chaque nombre égale sa liste »,
-- Nouveau sans seuil), puis des cas « [Essai] » : entreprises aux codes 9961, 9962 et 9963 qu'aucune vraie entreprise ni
-- l'IA n'utilisent, comptes et chantiers factices. Rien n'est écrit pour une vraie entreprise hors de la transaction.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/tout_montrer.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- La structure : signatures, colonnes ajoutées en fin, droits.
do $$
begin
  assert (select string_agg(x, ',' order by o) from unnest(
            (select proargnames from pg_proc where oid = 'public.chantiers_rail(uuid[])'::regprocedure)) with ordinality t(x, o) where o > 55)
    = 'message_client_devis,encore_a_trier,encore_a_trier_pour,note_tri,fin_proche,nouveau_du_matin', 'rail : trois colonnes en fin';
  assert to_regprocedure('public.chantiers_page(uuid[], text, integer, integer)') is null, 'page : l''ancienne signature n''existe plus';
  assert to_regprocedure('public.chantiers_chiffres(uuid[])') is null, 'nombres : l''ancienne signature n''existe plus';
  assert (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.nouveaux_par_entreprise'::regclass),
    'nouveaux_par_entreprise : droits de l''appelant';
  assert has_table_privilege('authenticated', 'public.nouveaux_par_entreprise', 'select')
    and has_table_privilege('service_role', 'public.nouveaux_par_entreprise', 'select')
    and not has_table_privilege('authenticated', 'public.nouveaux_par_entreprise', 'insert')
    and not has_table_privilege('anon', 'public.nouveaux_par_entreprise', 'select'), 'vue : lecture pour l''équipe et le serveur';
  assert has_function_privilege('authenticated', 'public.chantiers_page(uuid[], text, integer, integer, integer, text)', 'execute')
    and has_function_privilege('service_role', 'public.chantiers_page(uuid[], text, integer, integer, integer, text)', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_page(uuid[], text, integer, integer, integer, text)', 'execute'), 'page : droits';
  assert has_function_privilege('service_role', 'public.chantiers_chiffres(uuid[], integer)', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_chiffres(uuid[], integer)', 'execute'), 'nombres : droits';
  assert has_function_privilege('authenticated', 'public.chantiers_rail(uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_rail(uuid[])', 'execute'), 'rail : droits rendus';
  assert has_function_privilege('authenticated', 'public.notes_des_chantiers(uuid[], uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.notes_des_chantiers(uuid[], uuid[])', 'execute'), 'notes des chantiers : droits';
  -- Le geste : l'équipe connectée seulement, security definer, search_path vide (comme tri_decider).
  assert has_function_privilege('authenticated', 'public.tri_ecarter_sous_note(uuid, integer)', 'execute')
    and not has_function_privilege('service_role', 'public.tri_ecarter_sous_note(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.tri_ecarter_sous_note(uuid, integer)', 'execute'), 'écarter sous une note : droits';
  assert has_function_privilege('authenticated', 'public.tri_compter_sous_note(uuid, integer)', 'execute')
    and not has_function_privilege('service_role', 'public.tri_compter_sous_note(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.tri_compter_sous_note(uuid, integer)', 'execute'), 'compter sous une note : droits';
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc
          where oid = 'public.tri_ecarter_sous_note(uuid, integer)'::regprocedure), 'écarter : security definer, search_path vide';
  assert (select not prosecdef and proconfig @> array['search_path=""'] from pg_proc
          where oid = 'public.tri_compter_sous_note(uuid, integer)'::regprocedure), 'compter : droits de l''appelant, search_path vide';
  assert (select bool_and(proconfig @> array['search_path=""']) from pg_proc
          where oid in ('public.chantiers_rail(uuid[])'::regprocedure,
            'public.chantiers_page(uuid[], text, integer, integer, integer, text)'::regprocedure,
            'public.chantiers_chiffres(uuid[], integer)'::regprocedure, 'public.notes_des_chantiers(uuid[], uuid[])'::regprocedure,
            'public.debut_derniere_collecte()'::regprocedure)), 'lectures : search_path vide';
end;
$$;

-- Lecture courte : toutes les clés d'une liste, page après page (50 lignes), dans l'ordre rendu.
create function pg_temp.parcourir(sel uuid[], liste text, note_min integer) returns table (n integer, cle text, note integer)
language plpgsql as $f$
declare
  v_apres integer := 0;
  v_page jsonb;
  v_i integer := 0;
  l jsonb;
begin
  loop
    v_page := public.chantiers_page(sel, liste, 50, v_apres, note_min);
    for l in select value from jsonb_array_elements(v_page -> 'lignes') loop
      v_i := v_i + 1;
      n := v_i; cle := l ->> 'cle'; note := (l ->> 'note_tri')::int;
      return next;
    end loop;
    exit when not (v_page ->> 'suite')::boolean;
    v_apres := v_apres + 50;
  end loop;
end;
$f$;

-- Sur les vrais avis : la pagination suit l'ordre (note décroissante) sans trou ni doublon, et rend toute la liste.
do $$
declare
  v_total integer;
  v_lu integer;
  v_distinct integer;
  v_desordre integer;
  v_ent uuid := (select c.id from public.companies c where c.is_active order by c.name limit 1);
  t record;
begin
  for t in select * from (values (null::uuid[], null::text, null::integer), (null, 'nouveau', null), (null, 'nouveau', 3),
                                 (array[v_ent], null, null), (array[v_ent], 'a_trier', 2)) as x(sel, liste, note_min)
  loop
    v_total := (public.chantiers_page(t.sel, t.liste, 0, 0, t.note_min) ->> 'total')::int;
    select count(*), count(distinct p.cle), count(*) filter (where p.note > lag_note)
    into v_lu, v_distinct, v_desordre
    from (select x.*, lag(coalesce(x.note, -1)) over (order by x.n) as lag_note from pg_temp.parcourir(t.sel, t.liste, t.note_min) x) p;
    assert v_lu = v_total and v_distinct = v_total, format('pagination %s %s %s : %s lues, %s distinctes, %s annoncées',
      t.sel, t.liste, t.note_min, v_lu, v_distinct, v_total);
    assert v_desordre = 0, format('pagination %s %s : note du tri décroissante', t.sel, t.liste);
    -- La liste entière est celle du rail (mêmes clés).
    assert v_total = (select count(*) from public.chantiers_rail(t.sel) r
                      where case when t.liste is null then r.etape is not null else t.liste = any (r.listes) end
                        and (t.note_min is null or r.rang <> 1 or coalesce(r.note_tri, 0) >= t.note_min)),
      format('pagination %s %s : toute la liste du rail', t.sel, t.liste);
  end loop;
end;
$$;

-- Sur les vrais avis : chaque nombre égale sa liste, avec et sans note minimale ; Nouveau égale la somme de sa répartition
-- par note ; une note minimale ne garde que les notes au-dessus, sans changer leurs nombres.
do $$
declare
  v_ch jsonb;
  v_k text;
  v_n integer;
  v_m integer;
  v_sel uuid[];
  v_min integer;
  v_toutes jsonb := public.chantiers_chiffres(null);
  v_trois jsonb := public.chantiers_chiffres(null, 3);
begin
  foreach v_min in array array[-1, 3] loop
    v_ch := public.chantiers_chiffres(null, nullif(v_min, -1));
    foreach v_k in array array['offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer',
      'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
      'en_bloc', 'encore_a_trier', 'fin_proche', 'nouveaux_du_matin'] loop
      v_n := (v_ch ->> v_k)::int;
      v_m := (public.chantiers_page(null, v_k, 0, 0, nullif(v_min, -1)) ->> 'total')::int;
      assert v_n = v_m, format('nombre %s (note min %s) : %s, liste : %s', v_k, v_min, v_n, v_m);
    end loop;
    foreach v_k in array array['nouveau', 'garde', 'contacte', 'devis', 'signe'] loop
      assert (v_ch -> 'etapes' ->> v_k)::int = (public.chantiers_page(null, v_k, 0, 0, nullif(v_min, -1)) ->> 'total')::int,
        format('étape %s (note min %s)', v_k, v_min);
    end loop;
    foreach v_k in array array['perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve'] loop
      assert (v_ch -> 'hors_rail' ->> v_k)::int = (public.chantiers_page(null, v_k, 0, 0, nullif(v_min, -1)) ->> 'total')::int,
        format('hors du rail %s (note min %s)', v_k, v_min);
    end loop;
    assert (select sum(value::int) from jsonb_each_text(v_ch -> 'nouveau_par_note')) = (v_ch -> 'etapes' ->> 'nouveau')::int,
      'Nouveau = somme de sa répartition par note';
    assert (select sum(value::int) from jsonb_each_text(v_ch -> 'nouveaux_du_matin_par_note')) = (v_ch ->> 'nouveaux_du_matin')::int,
      'arrivés depuis la dernière collecte = somme de leur répartition par note';
    assert (v_ch ->> 'offres_a_decider')::int + (v_ch ->> 'a_trier')::int = (v_ch -> 'etapes' ->> 'nouveau')::int,
      'Nouveau = à décider + à trier';
    -- Plus de réserve, de groupe ni de lot d'une autre entreprise.
    assert (v_ch -> 'hors_rail' ->> 'reserve')::int = 0 and (v_ch -> 'hors_rail' ->> 'en_bloc')::int = 0
      and (v_ch -> 'hors_rail' ->> 'hors_metier')::int = 0 and (v_ch ->> 'en_bloc')::int = 0
      and (v_ch ->> 'groupes')::int = 0 and v_ch -> 'groupes_detail' = '[]'::jsonb, 'plus de réserve ni de groupe';
  end loop;
  assert (select bool_and(case when k::int >= 3 then (v_trois -> 'nouveau_par_note' ->> k)::int = (v_toutes -> 'nouveau_par_note' ->> k)::int
                               else (v_trois -> 'nouveau_par_note' ->> k)::int = 0 end)
          from jsonb_object_keys(v_toutes -> 'nouveau_par_note') k), 'note minimale 3 : les notes 3 à 5 restent, 0 à 2 disparaissent';
  assert (v_trois -> 'etapes' ->> 'garde') = (v_toutes -> 'etapes' ->> 'garde')
    and (v_trois -> 'hors_rail' ->> 'clos') = (v_toutes -> 'hors_rail' ->> 'clos'), 'note minimale : le reste ne bouge pas';
  assert (v_trois ->> 'note_min')::int = 3 and v_toutes -> 'note_min' = 'null'::jsonb, 'note minimale rendue';
  -- Les mêmes règles pour chaque entreprise active.
  for v_sel in select array[c.id] from public.companies c where c.is_active order by c.name loop
    v_ch := public.chantiers_chiffres(v_sel);
    assert (select sum(value::int) from jsonb_each_text(v_ch -> 'nouveau_par_note')) = (v_ch -> 'etapes' ->> 'nouveau')::int,
      format('%s : Nouveau = somme par note', v_sel);
    assert (v_ch -> 'etapes' ->> 'nouveau')::int = (public.chantiers_page(v_sel, 'nouveau', 0, 0) ->> 'total')::int,
      format('%s : Nouveau = sa liste', v_sel);
    assert (v_ch ->> 'encore_a_trier')::int = 0, format('%s : jamais « encore à trier » avec une seule entreprise', v_sel);
  end loop;
end;
$$;

-- Sur les vrais avis : Nouveau sans seuil. Chaque paire de nouveaux_par_entreprise est Nouveau pour son entreprise (sauf
-- un devis ou un envoi qui la porte plus loin), et chaque Nouveau vient d'elle ; avec toutes les entreprises, un chantier
-- qu'une entreprise n'a pas décidé est Nouveau, ou plus loin et « encore à trier » ; la note du tri est la meilleure note
-- des entreprises qui n'ont pas décidé.
do $$
declare
  v_sel uuid;
  v_n integer;
begin
  for v_sel in select c.id from public.companies c where c.is_active order by c.name loop
    select count(*) into v_n
    from public.nouveaux_par_entreprise f
    left join public.chantiers_rail(array[v_sel]) r on r.project_id = f.project_id
    where f.company_id = v_sel and (r.cle is null or r.rang = 0);
    assert v_n = 0, format('%s : %s paires à trier sans ligne sur le rail', v_sel, v_n);
    select count(*) into v_n
    from public.chantiers_rail(array[v_sel]) r
    where r.rang = 1
      and not exists (select 1 from public.nouveaux_par_entreprise f where f.company_id = v_sel and f.project_id = r.project_id);
    assert v_n = 0, format('%s : %s Nouveau sans paire à trier', v_sel, v_n);
  end loop;
  select count(*) into v_n
  from (select distinct f.project_id from public.nouveaux_par_entreprise f) f
  left join public.chantiers_rail(null) r on r.project_id = f.project_id
  where r.cle is null or not (r.rang = 1 or (r.rang > 1 and r.encore_a_trier));
  assert v_n = 0, format('toutes : %s chantiers à trier ni Nouveau ni « encore à trier »', v_n);
  select count(*) into v_n
  from public.chantiers_rail(null) r
  where r.rang = 1
    and r.note_tri is distinct from (
      select max(n.note) from public.nouveaux_par_entreprise f
      join public.notes_par_entreprise n on n.project_id = f.project_id and n.company_id = f.company_id
      where f.project_id = r.project_id);
  assert v_n = 0, format('toutes : %s notes du tri différentes de la meilleure note des entreprises qui n''ont pas décidé', v_n);
  -- La note 0 compte aussi.
  assert (public.chantiers_chiffres(null) -> 'nouveau_par_note' ->> '0')::int
    = (select count(*) from public.chantiers_rail(null) r where r.rang = 1 and r.note_tri = 0), 'la note 0 est Nouveau aussi';
end;
$$;

-- Comptes : un membre de l'équipe et un utilisateur sans profil (non membre).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000b001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tout-1@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a40000-0000-4000-8000-00000000b003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tout-3@exemple.local', '{"full_name":"[Essai] Non membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000b001';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000b003';

-- Entreprises : A (9961), B (9961, 9962), C (9963), D (9961, désactivée).
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000031a0', '[Essai] A', '[Essai] A', '{9961}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000031b0', '[Essai] B', null, '{9961,9962}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000031c0', '[Essai] C', '[Essai] C', '{9963}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000031d0', '[Essai] D', '[Essai] D', '{9961}', '{VD}', false);

-- Chantiers (créés maintenant, sauf P9) : enquêtes ouvertes (fin dans 20 jours) du métier 9961, sauf P2 (9963) ; P3 et P4
-- appels d'offres (délai dans 5 et 10 jours) ; P5 enquête finie avant-hier.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end, offer_deadline, created_at)
select x.id::uuid, x.source, '[Essai] ' || x.ref, x.kind, 'VD', 'Vevey', '[Essai] ' || x.ref, 'Bureau Essai SA',
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + x.jours end,
  case when x.kind = 'appel_offres' then now() + make_interval(days => x.jours) end,
  case when x.ref like 'P9%' then coalesce(public.debut_derniere_collecte(), now()) - interval '1 day' else now() end
from (values
  ('00000000-0000-4000-8000-000000003201', 'P1 métier de A et B', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003202', 'P2 métier de C', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003203', 'P3 appel d''offres dans 5 jours', 'simap', 'appel_offres', 5),
  ('00000000-0000-4000-8000-000000003204', 'P4 appel d''offres dans 10 jours', 'simap', 'appel_offres', 10),
  ('00000000-0000-4000-8000-000000003205', 'P5 enquête finie', 'vd_camac', 'enquete', -2),
  ('00000000-0000-4000-8000-000000003206', 'P6 brouillon d''office', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003207', 'P7 envoi en cours', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003208', 'P8 écarté pour tout le chantier', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003209', 'P9 arrivé avant la dernière collecte', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003210', 'P10 message commun', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003211', 'P11 plus tard revenu', 'vd_camac', 'enquete', 20)
) as x(id, ref, source, kind, jours);

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit',
  case when p.id = '00000000-0000-4000-8000-000000003202' then '[{"cfc": "9963", "confidence": "haute"}]'::jsonb
    else '[{"cfc": "9961", "confidence": "haute"}]'::jsonb end,
  '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000032%';

-- P6 : un brouillon de A préparé d'office, sans décision. P7 : une lettre de A partie sans confirmation. P1 : un brouillon de
-- C (écarter sous une note le met de côté, l'annulation le rend). P8 : écarté pour tout le chantier (ancien chemin). P10 : un
-- message commun pour A. P11 : « plus tard » de C revenu (sa date passée).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email, send_error, sent_at) values
  ('00000000-0000-4000-8000-0000000033d6', '00000000-0000-4000-8000-000000003206', '00000000-0000-4000-8000-0000000031a0',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid', null, null),
  ('00000000-0000-4000-8000-0000000033d7', '00000000-0000-4000-8000-000000003207', '00000000-0000-4000-8000-0000000031a0',
   'prise_de_contact', 'envoye', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid',
   'Envoi en cours', now()),
  ('00000000-0000-4000-8000-0000000033d1', '00000000-0000-4000-8000-000000003201', '00000000-0000-4000-8000-0000000031c0',
   'prise_de_contact', 'pret', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid', null, null);
insert into public.project_company_triage (project_id, company_id, decision, reason, geste, origine, decided_by) values
  ('00000000-0000-4000-8000-000000003208', null, 'ecarter', 'trop_loin', gen_random_uuid(), 'reprise', null);
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, geste, origine, decided_by) values
  ('00000000-0000-4000-8000-000000003211', '00000000-0000-4000-8000-0000000031c0', 'plus_tard',
   (now() at time zone 'Europe/Zurich')::date - 1, gen_random_uuid(), 'entreprise', null);
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, status, content)
values ('00000000-0000-4000-8000-0000000034a0', '00000000-0000-4000-8000-000000003210', '00000000-0000-4000-8000-0000000031a0',
  '{00000000-0000-4000-8000-0000000031a0}', 'email', 'preparation', '{}'::jsonb);

-- Lecture courte : l'étape (ou l'état hors du rail) d'un chantier pour un choix d'entreprises, et une ligne du rail.
create function pg_temp.etape(p uuid, sel uuid[]) returns text language sql as $f$
  select coalesce(r.etape, r.hors_rail) from public.chantiers_rail(sel) r where r.project_id = p
$f$;

-- Nouveau sans seuil, Gardé par décision, Contacté par envoi confirmé, note du tri, fin proche, arrivés du matin.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000031a0';
  b constant uuid := '00000000-0000-4000-8000-0000000031b0';
  c constant uuid := '00000000-0000-4000-8000-0000000031c0';
  d constant uuid := '00000000-0000-4000-8000-0000000031d0';
  r record;
begin
  -- La note de l'IA : 9961 haute vaut 5 pour A et B, et moins de 3 pour C ; l'inverse sur P2.
  assert (select note from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000003201' and company_id = a) = 5,
    'note : A, P1';
  assert (select note from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000003201' and company_id = c) < 3,
    'note : C, P1';
  assert (select note from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000003202' and company_id = c) = 5,
    'note : C, P2';
  -- Chaque entreprise active, quelle que soit sa note, a P1 et P2 à trier ; jamais l'entreprise désactivée.
  assert (select count(*) from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003201')
    = (select count(*) from public.companies where is_active), 'P1 : à trier pour chaque entreprise active';
  assert not exists (select 1 from public.nouveaux_par_entreprise where company_id = d), 'entreprise désactivée : rien à trier';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003202', array[a]) = 'nouveau', 'P2 : Nouveau pour A, même notée bas';
  select * into r from public.chantiers_rail(array[a, c]) x where x.project_id = '00000000-0000-4000-8000-000000003202';
  assert r.note_tri = 5 and r.sous_etat = 'propose', 'P2 : note du tri, la meilleure des entreprises choisies';
  select * into r from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003202';
  assert r.note_tri < 3, 'P2 : la note de A seule';
  -- Fin proche : un appel d'offres dans 5 jours oui, dans 10 non, une enquête jamais.
  assert (select fin_proche from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003203'), 'P3 : fin proche';
  assert not (select fin_proche from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003204'), 'P4 : pas encore';
  assert not (select fin_proche from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003201'), 'P1 : enquête';
  -- Arrivés depuis la dernière collecte : P1 oui, P9 (créé avant elle) non.
  assert (select nouveau_du_matin from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003201'), 'P1 : du matin';
  assert not (select nouveau_du_matin from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003209'), 'P9 : d''avant';
  -- P5 fini : Clos pour chaque entreprise active, même peu notée.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003205', array[c]) = 'clos', 'P5 : clos pour C';
  -- P6 : le brouillon préparé d'office ne garde pas le chantier.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003206', array[a]) = 'nouveau', 'P6 : brouillon d''office, Nouveau';
  -- P7 : l'envoi pas confirmé ne compte pas.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003207', array[a]) = 'nouveau', 'P7 : envoi en cours, Nouveau';
  assert exists (select 1 from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003207' and company_id = a),
    'P7 : toujours à trier pour A';
  -- P8 : la décision pour tout le chantier vaut pour toutes les entreprises.
  assert not exists (select 1 from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003208'),
    'P8 : décidé pour tout le chantier';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003208', array[a]) = 'ecarte', 'P8 : écarté pour A (pertinente)';
  -- P10 : A est dans le message commun, les autres restent à trier ; avec toutes : Gardé, encore à trier pour les autres.
  assert not exists (select 1 from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003210' and company_id = a),
    'P10 : rien à trier pour A';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003210', array[b]) = 'nouveau', 'P10 : Nouveau pour B';
  select * into r from public.chantiers_rail(array[a, b, c]) x where x.project_id = '00000000-0000-4000-8000-000000003210';
  assert r.etape = 'garde' and r.encore_a_trier and r.encore_a_trier_pour @> array[b, c] and r.note_tri = 5,
    'P10 : Gardé, encore à trier pour B et C, note du tri de B';
  -- P11 : le « plus tard » de C revenu est Nouveau pour C.
  select * into r from public.chantiers_rail(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000003211';
  assert r.etape = 'nouveau' and r.sous_etat = 'revenu', 'P11 : plus tard revenu';
end;
$$;

-- Les écritures : un membre connecté.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null

-- Gardé par décision ; Contacté par envoi confirmé.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000031a0';
  j jsonb;
begin
  perform public.tri_decider('00000000-0000-4000-8000-000000003206', array[a], 'garder');
  assert pg_temp.etape('00000000-0000-4000-8000-000000003206', array[a]) = 'garde', 'P6 : gardé par décision';
  assert (select sous_etat from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003206') <> 'a_preparer',
    'P6 : son brouillon décrit la ligne';
  perform public.tri_decider('00000000-0000-4000-8000-000000003207', array[a], 'garder');
  assert (select etape = 'garde' and blocage is null from public.chantiers_rail(array[a]) x
          where x.project_id = '00000000-0000-4000-8000-000000003207'), 'P7 : gardé, l''envoi pas confirmé laisse Gardé, sans « lettre à préparer »';
  -- Gardé avec une lettre prête : pas de « lettre à préparer » (défaut du lot 11 corrigé).
  assert (select blocage is distinct from 'lettre_a_preparer' from public.chantiers_rail(array[a]) x
          where x.project_id = '00000000-0000-4000-8000-000000003206'), 'P6 : sa lettre dit ce qui manque';

  -- La page d'un chantier : la ligne seule, avec les notes, les décisions, les brouillons et les devis.
  j := public.chantiers_page(array[a], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000003206');
  assert (j ->> 'total')::int = 1 and jsonb_array_length(j -> 'lignes') = 1, 'page d''un chantier : une ligne';
  assert j -> 'lignes' -> 0 ->> 'cle' = 'p:00000000-0000-4000-8000-000000003206', 'page d''un chantier : la bonne';
  assert jsonb_array_length(j -> 'lignes' -> 0 -> 'notes') = (select count(*) from public.companies where is_active),
    'notes : chaque entreprise active';
  assert (select bool_and((e ->> 'choisie')::boolean = (e ->> 'entreprise' = a::text))
          from jsonb_array_elements(j -> 'lignes' -> 0 -> 'notes') e), 'notes : choisie';
  assert (select string_agg(e ->> 'nom_court', '|' order by o) from jsonb_array_elements(j -> 'lignes' -> 0 -> 'notes') with ordinality x(e, o))
    = (select string_agg(coalesce(short_name, name), '|' order by name, id) from public.companies where is_active), 'notes : ordre des entreprises';
  assert (select e ->> 'raison' is not null and (e ->> 'note')::int = 5 from jsonb_array_elements(j -> 'lignes' -> 0 -> 'notes') e
          where e ->> 'entreprise' = a::text), 'notes : note et raison de A';
  assert jsonb_array_length(j -> 'lignes' -> 0 -> 'decisions') = 1
    and j -> 'lignes' -> 0 -> 'decisions' -> 0 ->> 'decision' = 'garder', 'décisions : la ligne de A';
  assert j -> 'lignes' -> 0 -> 'brouillons' -> 0 ->> 'id' = '00000000-0000-4000-8000-0000000033d6'
    and not (j -> 'lignes' -> 0 -> 'brouillons' -> 0 ->> 'envoi_en_cours')::boolean, 'brouillons : celui de A';
  assert j -> 'lignes' -> 0 -> 'devis' = '[]'::jsonb, 'devis : aucun';
  j := public.chantiers_page(array[a], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000003207');
  assert (j -> 'lignes' -> 0 -> 'brouillons' -> 0 ->> 'envoi_en_cours')::boolean, 'brouillons : envoi en cours dit';
  assert (public.chantiers_page(array[a], null, 50, 0, null, 'p:00000000-0000-4000-8000-0000000032ff') ->> 'total')::int = 0,
    'page d''un chantier inconnu : vide';
  -- Paramètres refusés.
  begin
    perform public.chantiers_page(null, 'nouveau', 50, 0, null, 'p:00000000-0000-4000-8000-000000003206');
    assert false, 'chantier et liste ensemble';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.chantiers_page(null, null, 50, 0, null, 'x:1');
    assert false, 'clé abîmée';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.chantiers_page(null, null, 50, 0, 6);
    assert false, 'note minimale 6';
  exception when invalid_parameter_value then null;
  end;
  -- notes_des_chantiers : seulement ce qui est demandé.
  assert (select count(*) from public.notes_des_chantiers(array['00000000-0000-4000-8000-000000003201'::uuid], array[a])) = 1,
    'notes_des_chantiers : un chantier, une entreprise';
end;
$$;

reset role;
-- L'envoi confirmé (send_error vidé par src/offers/send.ts) : Contacté, plus rien à trier pour A.
update public.offer_drafts set send_error = null where id = '00000000-0000-4000-8000-0000000033d7';
do $$
begin
  assert pg_temp.etape('00000000-0000-4000-8000-000000003207', array['00000000-0000-4000-8000-0000000031a0'::uuid]) = 'contacte',
    'P7 : envoi confirmé, Contacté';
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null

-- Écarter tout ce qui est sous une note, puis l'annuler.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000031c0';
  d constant uuid := '00000000-0000-4000-8000-0000000031d0';
  v_avant jsonb := public.chantiers_chiffres(array[c]);
  v_compte jsonb := public.tri_compter_sous_note(c, 3);
  v_attendu integer;
  j jsonb;
  v_r jsonb;
  v_apres jsonb;
begin
  select count(*) into v_attendu
  from public.nouveaux_par_entreprise f
  join public.notes_par_entreprise n on n.project_id = f.project_id and n.company_id = f.company_id
  where f.company_id = c and n.note < 3;
  assert (v_compte ->> 'total')::int = v_attendu and v_attendu > 0, format('compter : %s, attendu %s', v_compte ->> 'total', v_attendu);
  assert (select array_agg(k order by k) from jsonb_object_keys(v_compte -> 'par_note') k) = array['0', '1', '2'], 'compter : notes 0 à 2';
  -- Avec une seule entreprise, chaque paire à trier est un chantier Nouveau (aucun devis ni envoi de C) : les nombres se
  -- correspondent note par note.
  assert (select bool_and((v_compte -> 'par_note' ->> k)::int = (v_avant -> 'nouveau_par_note' ->> k)::int) from unnest(array['0', '1', '2']) k),
    'compter : comme la répartition de Nouveau';

  j := public.tri_ecarter_sous_note(c, 3);
  assert (j ->> 'n')::int = v_attendu and j ->> 'geste' is not null and (j ->> 'brouillons_ecartes')::int = 1,
    format('écarter : %s lignes, %s brouillons', j ->> 'n', j ->> 'brouillons_ecartes');
  assert j -> 'par_note' = v_compte -> 'par_note', 'écarter : la même répartition que compter';
  -- Un seul geste, sa trace sur chaque ligne ; le « plus tard » revenu de P11 gardé pour l'annulation ; le brouillon de P1 mis
  -- de côté.
  assert (select count(*) = v_attendu and bool_and(geste_n = v_attendu and decision = 'ecarter' and reason = 'autre'
            and note = 'Écarté en bloc le ' || to_char((now() at time zone 'Europe/Zurich')::date, 'DD.MM.YYYY') || ' : notes sous 3'
            and origine = 'entreprise' and decided_by = 'e5a40000-0000-4000-8000-00000000b001')
          from public.project_company_triage where geste = (j ->> 'geste')::uuid), 'écarter : un geste, sa trace';
  assert (select avant ->> 'decision' from public.project_company_triage
          where project_id = '00000000-0000-4000-8000-000000003211' and company_id = c) = 'plus_tard', 'écarter : ligne d''avant gardée';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000033d1') = 'ignore', 'écarter : brouillon mis de côté';
  -- Plus rien à trier sous 3 pour C ; ce qui est au-dessus ne bouge pas ; P2 (5 pour C) reste Nouveau.
  v_apres := public.chantiers_chiffres(array[c]);
  assert (select bool_and((v_apres -> 'nouveau_par_note' ->> k)::int = case when k::int < 3 then 0 else (v_avant -> 'nouveau_par_note' ->> k)::int end)
          from unnest(array['0', '1', '2', '3', '4', '5']) k), 'écarter : notes 0 à 2 vidées, le reste intact';
  assert (public.tri_compter_sous_note(c, 3) ->> 'total')::int = 0, 'écarter : plus rien à compter';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003202', array[c]) = 'nouveau', 'écarter : P2 reste Nouveau';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003201', array[c]) = 'ecarte', 'écarter : P1 écarté pour C';
  -- Les autres entreprises ne bougent pas.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003201', array['00000000-0000-4000-8000-0000000031a0'::uuid]) = 'nouveau',
    'écarter : P1 reste Nouveau pour A';
  -- Redemandé : rien de plus (pas de règle permanente, rien à écarter).
  v_r := public.tri_ecarter_sous_note(c, 3);
  assert (v_r ->> 'n')::int = 0 and v_r ->> 'geste' is null, 'écarter redemandé : rien';

  -- Annuler le geste : tout revient (le « plus tard » revenu, le brouillon, les nombres).
  v_r := public.tri_annuler_geste((j ->> 'geste')::uuid);
  assert (v_r ->> 'n')::int = v_attendu and (v_r ->> 'brouillons_rendus')::int = 1, 'annuler : tout le geste';
  assert (select decision from public.project_company_triage
          where project_id = '00000000-0000-4000-8000-000000003211' and company_id = c) = 'plus_tard', 'annuler : plus tard rendu';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000033d1') = 'pret', 'annuler : brouillon rendu';
  v_apres := public.chantiers_chiffres(array[c]);
  assert v_apres -> 'nouveau_par_note' = v_avant -> 'nouveau_par_note' and v_apres -> 'etapes' = v_avant -> 'etapes',
    'annuler : les nombres d''avant';

  -- Contrôles et codes d'erreur de tri_decider.
  begin
    perform public.tri_ecarter_sous_note(c, 0);
    assert false, 'note 0';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_compter_sous_note(c, 6);
    assert false, 'note 6';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_ecarter_sous_note(null, 2);
    assert false, 'sans entreprise';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_ecarter_sous_note('00000000-0000-4000-8000-0000000031ff', 2);
    assert false, 'entreprise inconnue';
  exception when no_data_found then null;
  end;
  begin
    perform public.tri_ecarter_sous_note(d, 2);
    assert false, 'entreprise désactivée';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- Hors de l'équipe : refusé, rien d'écrit.
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b003","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin
    perform public.tri_ecarter_sous_note('00000000-0000-4000-8000-0000000031c0', 3);
    assert false, 'non membre : écarter';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.tri_compter_sous_note('00000000-0000-4000-8000-0000000031c0', 3);
    assert false, 'non membre : compter';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

rollback;

\echo 'tout_montrer : tous les essais passent'
