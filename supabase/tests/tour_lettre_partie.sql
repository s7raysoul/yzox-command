-- Essais de la migration 20261117510000, partie « Faire le tour » : chaque ligne de tour_du_jour dit si une lettre a pu
-- partir (lettre_a_pu_partir), et pour chaque entreprise de notes. Sur la base locale, sans rien y laisser : transaction
-- annulée. Entreprises T et U, compte, chantiers, analyses et lettre « [Essai] ». Les dates sont prises au jour de Zurich.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/tour_lettre_partie.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c30000-0000-4000-8000-00000000da01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tour-lettre-partie@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c30000-0000-4000-8000-00000000da01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000daa0', '[Essai] Lettre partie T', '[Essai] LT', '{271}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000dab0', '[Essai] Lettre partie U', '[Essai] LU', '{211}', '{VD}', true);
-- X1 : enquête qui ferme demain (analyse sans lot : note 1) ; X2 : appel d'offres demain 10 h (aucun lot : note 1) ; X3 :
-- appel d'offres demain 12 h, lot 271 (note 5 pour T) ; X4 : enquête dans 2 jours, pas encore lue par l'IA (sans note) ;
-- X5 : enquête dans 9 jours (pas pressée) ; X6 : appel d'offres demain 14 h, lot 211 (note 5 pour U, 1 pour T).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline, published_on, created_at, raw)
values
  ('00000000-0000-4000-8000-0000000da001', 'vd_camac', '[Essai] lettre 1', 'enquete', 'VD', 'Nyon', '[Essai] lettre 1',
   (now() at time zone 'Europe/Zurich')::date + 1, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000da002', 'simap', '[Essai] lettre 2', 'appel_offres', 'VD', 'Nyon', '[Essai] lettre 2', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '10:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000da003', 'simap', '[Essai] lettre 3', 'appel_offres', 'VD', 'Nyon', '[Essai] lettre 3', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '12:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', '271')))))),
  ('00000000-0000-4000-8000-0000000da004', 'vd_camac', '[Essai] lettre 4', 'enquete', 'VD', 'Nyon', '[Essai] lettre 4',
   (now() at time zone 'Europe/Zurich')::date + 2, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000da005', 'vd_camac', '[Essai] lettre 5', 'enquete', 'VD', 'Nyon', '[Essai] lettre 5',
   (now() at time zone 'Europe/Zurich')::date + 9, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000da006', 'simap', '[Essai] lettre 6', 'appel_offres', 'VD', 'Nyon', '[Essai] lettre 6', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '14:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', '211'))))));
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model) values
  ('00000000-0000-4000-8000-0000000da001', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000da002', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000da003', '[Essai]', 'petit', 'transformation', true, '[{"cfc": "271", "confidence": "haute", "reason": "[Essai]"}]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000da005', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000da006', '[Essai]', 'petit', 'transformation', true, '[{"cfc": "211", "confidence": "haute", "reason": "[Essai]"}]', '[Essai]');
-- La lettre de T sur X1 (noté 1 pour T et U, qui ferme demain) a été imprimée : elle a pu être postée.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, lettre_imprimee_le) values
  ('00000000-0000-4000-8000-0000000da0d1', '00000000-0000-4000-8000-0000000da001', '00000000-0000-4000-8000-00000000daa0', 'prise_de_contact', 'pret',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'courrier', now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c30000-0000-4000-8000-00000000da01","role":"authenticated"}', true) \g /dev/null

do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000daa0';
  u constant uuid := '00000000-0000-4000-8000-00000000dab0';
  x1 constant text := 'p:00000000-0000-4000-8000-0000000da001';
  j jsonb;
  l jsonb;
begin
  -- Pour T et U : X1 a sa propre carte (lettre de T), la ligne le dit ; dans notes, T oui, U non.
  j := public.tour_du_jour(array[t, u], 2, 100, 0, 100);
  select x into l from jsonb_array_elements(j -> 'lignes') x where x ->> 'cle' = x1;
  assert l is not null, 'X1 : une carte';
  assert (l ->> 'lettre_a_pu_partir')::boolean, format('X1 : la lettre a pu partir : %s', l -> 'lettre_a_pu_partir');
  assert (select (n ->> 'lettre_a_pu_partir')::boolean from jsonb_array_elements(l -> 'notes') n where (n ->> 'entreprise')::uuid = t), 'notes : T';
  assert not (select (n ->> 'lettre_a_pu_partir')::boolean from jsonb_array_elements(l -> 'notes') n where (n ->> 'entreprise')::uuid = u), 'notes : U';
  assert (select bool_and(n ? 'lettre_a_pu_partir' and n ? 'choisie') from jsonb_array_elements(l -> 'notes') n), 'notes : chaque entreprise';
  -- Toutes les lignes le disent ; la carte groupée, jamais vrai (par construction).
  assert (select bool_and(x ? 'lettre_a_pu_partir') from jsonb_array_elements(j -> 'lignes') x), 'chaque ligne';
  assert (select coalesce(bool_and(x ? 'lettre_a_pu_partir' and not (x ->> 'lettre_a_pu_partir')::boolean), true)
          from jsonb_array_elements(j -> 'mal_notes' -> 'lignes') x), 'carte groupée : faux';
  assert not exists (select 1 from jsonb_array_elements(j -> 'lignes') x where x ->> 'cle' <> x1 and x ->> 'project_id' like '00000000-0000-4000-8000-0000000da0%'
                     and (x ->> 'lettre_a_pu_partir')::boolean), 'les autres chantiers d''essai : faux';
  -- Pour U seule : la lettre de T ne compte pas (U n'en a pas) ; X1 est mal noté pour U, dans la carte groupée.
  j := public.tour_du_jour(array[u], 2, 100, 0, 100);
  assert exists (select 1 from jsonb_array_elements(j -> 'mal_notes' -> 'lignes') x where x ->> 'cle' = x1 and not (x ->> 'lettre_a_pu_partir')::boolean),
    'U : X1 dans la carte groupée';
  -- La même règle que la carte groupée : la paire.
  assert public.lettre_a_pu_partir_du_chantier('00000000-0000-4000-8000-0000000da001', t)
     and not public.lettre_a_pu_partir_du_chantier('00000000-0000-4000-8000-0000000da001', u), 'la paire';
end;
$$;
reset role;
set local role anon;
do $$ begin
  begin perform public.lettre_a_pu_partir_du_chantier(gen_random_uuid(), gen_random_uuid()); assert false, 'anon'; exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'tour_lettre_partie : tous les essais passent'
