-- Essais de la migration 20261116230000 (l'échec d'un chiffrage se voit ; la date du premier export remise par le serveur)
-- sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte, chantier, offre, lettre, séries et
-- chiffrage « [Essai] » (code 9990).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/echec_et_export.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ad0000-0000-4000-8000-00000000fd01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-echec@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ad0000-0000-4000-8000-00000000fd01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000e1a0', '[Essai] Échec', '[Essai] E', '{9990}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, inquiry_end) values
  ('00000000-0000-4000-8000-00000000e101', 'simap', '[Essai] échec 1', 'appel_offres', 'VD', 'Nyon', '[Essai] échec 1', ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich', null),
  ('00000000-0000-4000-8000-00000000e102', 'vd_camac', '[Essai] échec 2', 'enquete', 'VD', 'Nyon', '[Essai] échec 2', null, (now() at time zone 'Europe/Zurich')::date + 20);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-00000000e1a0', 'garder', gen_random_uuid(), 'entreprise' from public.projects p where p.source_ref like '[Essai] échec %';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, created_at) values
  ('00000000-0000-4000-8000-0000000ef101', '00000000-0000-4000-8000-00000000e101', '00000000-0000-4000-8000-00000000e1a0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000ef102', '00000000-0000-4000-8000-00000000e102', '00000000-0000-4000-8000-00000000e1a0', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich');
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000ed101', '00000000-0000-4000-8000-00000000e101', 'dossier-series/00000000-0000-4000-8000-00000000e101/a/[Essai] s1.xlsx',
   '[Essai] s1.xlsx', repeat('1', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich');
insert into public.estimates (id, project_id, company_id, status, file_name, positions, serie_id, source_empreinte, lecture, source, error) values
  ('00000000-0000-4000-8000-0000000ee101', '00000000-0000-4000-8000-00000000e101', '00000000-0000-4000-8000-00000000e1a0', 'done', '[Essai] s1.xlsx',
   '[{"unit_price": 1}, {"unit_price": null}]', '00000000-0000-4000-8000-0000000ed101', repeat('1', 64), '{"version": 1}', 'dossier',
   'La série ne se lit pas.');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ad0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null

-- 1. Le dernier chiffrage a échoué, l'ancien reste affiché : un état à part, la raison en clair, les prix toujours là.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-00000000e1a0';
  r record;
begin
  select * into r from public.lettres_et_offres(array[c]) x where x.project_id = '00000000-0000-4000-8000-00000000e101';
  assert r.bordereau = 'dernier_echec'
    and r.bordereau_raison = 'Le dernier chiffrage a échoué : La série ne se lit pas. Le chiffrage affiché est celui de « [Essai] s1.xlsx ».'
    and r.prix_postes = 2 and r.prix_sans_valeur = 1, format('échec : %s / %s', r.bordereau, r.bordereau_raison);
end;
$$;
-- Une ancienne ligne qui porte déjà le préfixe : il n'est pas répété.
reset role;
update public.estimates set error = 'Le dernier chiffrage a échoué : La série ne se lit pas.' where id = '00000000-0000-4000-8000-0000000ee101';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ad0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert (select x.bordereau_raison from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000e1a0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-00000000e101')
    = 'Le dernier chiffrage a échoué : La série ne se lit pas. Le chiffrage affiché est celui de « [Essai] s1.xlsx ».', 'préfixe pas répété';
end;
$$;
-- La boucle d'avant : une série plus récente, choisie, puis l'essai échoue de nouveau : l'échec se dit d'abord.
reset role;
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000ed102', '00000000-0000-4000-8000-00000000e101', 'dossier-series/00000000-0000-4000-8000-00000000e101/b/[Essai] s2.xlsx',
   '[Essai] s2.xlsx', repeat('2', 64), 1, 'xlsx', true, true, now());
insert into public.dossier_series_choix (project_id, company_id, serie_id)
values ('00000000-0000-4000-8000-00000000e101', '00000000-0000-4000-8000-00000000e1a0', '00000000-0000-4000-8000-0000000ed102');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ad0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert (select x.bordereau from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000e1a0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-00000000e101') = 'dernier_echec', 'échec avant « autre série choisie »';
end;
$$;
-- L'erreur effacée (un chiffrage réussi) : de nouveau l'état d'un chiffrage terminé (ici, une autre série est choisie).
reset role;
update public.estimates set error = null where id = '00000000-0000-4000-8000-0000000ee101';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ad0000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert (select x.bordereau from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000e1a0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-00000000e101') = 'a_relancer', 'sans échec : autre série choisie';
end;
$$;

-- 2. La date du premier export : le serveur seulement la remet (la plus ancienne), jamais un membre.
do $$
declare
  l constant uuid := '00000000-0000-4000-8000-0000000ef102';
begin
  perform public.lettre_exportee(l);
  begin perform public.lettre_exportee_remettre(l, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'); assert false, 'membre';
  exception when insufficient_privilege then null; end;
  begin update public.offer_drafts set exportee_le = ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich' where id = l; assert false, 'écriture directe';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  l constant uuid := '00000000-0000-4000-8000-0000000ef102';
  avant timestamptz := (select updated_at from public.offer_drafts where id = '00000000-0000-4000-8000-0000000ef102');
begin
  perform public.lettre_exportee_remettre(l, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich');
  assert (select exportee_le = ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich' and updated_at = avant from public.offer_drafts where id = l), 'date d''origine remise';
  -- Une date plus récente ne remplace pas la plus ancienne ; une date à venir est refusée.
  perform public.lettre_exportee_remettre(l, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich');
  assert (select exportee_le = ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich' from public.offer_drafts where id = l), 'la plus ancienne reste';
  begin perform public.lettre_exportee_remettre(l, now() + interval '1 hour'); assert false, 'date à venir';
  exception when invalid_parameter_value then null; end;
end;
$$;

rollback;

\echo 'echec_et_export : tous les essais passent'
