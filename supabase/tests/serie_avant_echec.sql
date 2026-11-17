-- Essais de la migration 20261116240000 (une série lisible plus récente que la série chiffrée passe avant l'échec du
-- dernier chiffrage) sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte, chantier, offre,
-- séries et chiffrage « [Essai] » (code 9992). Le scénario du relecteur : A chiffrée, le rectificatif D arrive, un essai
-- échoue. Sans série choisie, pour tenir avant comme après la migration 20261116250000 (le choix par entreprise).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/serie_avant_echec.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5af0000-0000-4000-8000-00000000ff01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-serie-avant-echec@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5af0000-0000-4000-8000-00000000ff01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f2a0', '[Essai] Série avant échec', '[Essai] S', '{9992}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline) values
  ('00000000-0000-4000-8000-00000000f201', 'simap', '[Essai] série avant échec', 'appel_offres', 'VD', 'Nyon', '[Essai] série avant échec', ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich');
insert into public.project_company_triage (project_id, company_id, decision, geste, origine) values
  ('00000000-0000-4000-8000-00000000f201', '00000000-0000-4000-8000-00000000f2a0', 'garder', gen_random_uuid(), 'entreprise');
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, created_at) values
  ('00000000-0000-4000-8000-0000000ff2d1', '00000000-0000-4000-8000-00000000f201', '00000000-0000-4000-8000-00000000f2a0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich');
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000fe2a1', '00000000-0000-4000-8000-00000000f201', 'dossier-series/00000000-0000-4000-8000-00000000f201/a/[Essai] A.xlsx',
   '[Essai] A.xlsx', repeat('a', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich');
insert into public.estimates (id, project_id, company_id, status, file_name, positions, serie_id, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-0000000ff2e1', '00000000-0000-4000-8000-00000000f201', '00000000-0000-4000-8000-00000000f2a0', 'done', '[Essai] A.xlsx',
   '[{"unit_price": 10}]', '00000000-0000-4000-8000-0000000fe2a1', repeat('a', 64), '{"version": 1, "lue_le": "2026-11-14T10:00:00Z"}', 'dossier');

create function pg_temp.bordereau() returns text language sql as $f$
  select x.bordereau || coalesce(' / ' || x.bordereau_raison, '')
  from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000f2a0'::uuid]) x
  where x.project_id = '00000000-0000-4000-8000-00000000f201' and x.kind = 'offre'
$f$;

-- 1. A seule, chiffrée : « chiffre ».
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5af0000-0000-4000-8000-00000000ff01","role":"authenticated"}', true) \g /dev/null
do $$ begin assert pg_temp.bordereau() = 'chiffre', format('A chiffrée : %s', pg_temp.bordereau()); end; $$;

-- 2. Le rectificatif D arrive : « a_choisir ».
reset role;
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000fe2d1', '00000000-0000-4000-8000-00000000f201', 'dossier-series/00000000-0000-4000-8000-00000000f201/d/[Essai] D.xlsx',
   '[Essai] D.xlsx', repeat('e', 64), 1, 'xlsx', true, true, now());
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5af0000-0000-4000-8000-00000000ff01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert pg_temp.bordereau() = 'a_choisir / Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.', format('D arrive : %s', pg_temp.bordereau());
end; $$;

-- 3. Un essai échoue (D toujours là) : toujours « a_choisir », la raison dit les deux ; avant la 240000, « dernier_echec » cachait D.
reset role;
update public.estimates set error = 'La série ne se lit pas.' where id = '00000000-0000-4000-8000-0000000ff2e1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5af0000-0000-4000-8000-00000000ff01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert pg_temp.bordereau()
    = 'a_choisir / Une série de prix plus récente est arrivée : choisissez laquelle chiffrer. Le dernier chiffrage a échoué : La série ne se lit pas.',
    format('D et l''échec : %s', pg_temp.bordereau());
end; $$;
-- Une ancienne ligne qui porte déjà le préfixe : il n'est pas répété.
reset role;
update public.estimates set error = 'Le dernier chiffrage a échoué : La série ne se lit pas.' where id = '00000000-0000-4000-8000-0000000ff2e1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5af0000-0000-4000-8000-00000000ff01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert pg_temp.bordereau()
    = 'a_choisir / Une série de prix plus récente est arrivée : choisissez laquelle chiffrer. Le dernier chiffrage a échoué : La série ne se lit pas.',
    format('préfixe pas répété : %s', pg_temp.bordereau());
end; $$;

-- 4. D ne se lit pas : plus rien de plus récent n'attend : l'échec se dit seul, « dernier_echec ».
reset role;
update public.dossier_series set lisible = false, remplissable = false, raison = '[Essai] illisible' where id = '00000000-0000-4000-8000-0000000fe2d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5af0000-0000-4000-8000-00000000ff01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert pg_temp.bordereau()
    = 'dernier_echec / Le dernier chiffrage a échoué : La série ne se lit pas. Le chiffrage affiché est celui de « [Essai] A.xlsx ».',
    format('échec seul : %s', pg_temp.bordereau());
end; $$;

-- 5. Une série plus récente mais déposée avant A : rien n'attend non plus.
reset role;
update public.dossier_series set lisible = true, remplissable = true, raison = null, deposee_le = ((now() at time zone 'Europe/Zurich') - interval '4 days') at time zone 'Europe/Zurich' where id = '00000000-0000-4000-8000-0000000fe2d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5af0000-0000-4000-8000-00000000ff01","role":"authenticated"}', true) \g /dev/null
do $$ begin assert pg_temp.bordereau() like 'dernier_echec / %', format('D plus ancienne : %s', pg_temp.bordereau()); end; $$;

rollback;

\echo 'serie_avant_echec : tous les essais passent'
