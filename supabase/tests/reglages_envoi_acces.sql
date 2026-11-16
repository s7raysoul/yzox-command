-- Réglages d'envoi des e-mails (correctif de sécurité) : l'action relit l'entreprise avec la session avant d'écrire par la clé de
-- service (src/mail/reglages-acces.ts). Ce fichier prouve que c'est bien la règle d'accès de la base qui décide : un membre de
-- l'équipe voit l'entreprise, un compte sans profil ne la voit pas ; et personne ne lit la table des réglages depuis le
-- navigateur. Tout tourne dans une transaction annulée, avec des lignes « [Essai] » à identifiants fixes ; rien ne reste.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/reglages_envoi_acces.sql

\set ON_ERROR_STOP on
begin;

-- Un membre (le déclencheur crée son profil) et un compte dont le profil a été retiré (hors de l'équipe).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('e5a36000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-reglages@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a36000-0000-4000-8000-00000000a002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-reglages-dehors@exemple.local', '{"full_name":"[Essai] Hors équipe"}');
delete from public.profiles where id = 'e5a36000-0000-4000-8000-00000000a002';

insert into public.companies (id, name, cfc_codes, cantons, project_sizes, is_active, wants_public_tenders)
values ('e5a36000-0000-4000-8000-000000000001', '[Essai] Entreprise réglages', '{999}', '{VD}', '{petit}', true, false);

insert into public.company_mail_settings (company_id, smtp_user, password_encrypted)
values ('e5a36000-0000-4000-8000-000000000001', 'essai-boite@exemple.local', '[Essai] pas un vrai secret');

do $$
begin
  assert exists (select 1 from public.profiles where id = 'e5a36000-0000-4000-8000-00000000a001'), 'le membre a un profil';
  assert not exists (select 1 from public.profiles where id = 'e5a36000-0000-4000-8000-00000000a002'), 'le compte hors équipe n''en a pas';
end;
$$;

set local role authenticated;

-- 1. Membre : l'entreprise est lue (l'action continue) ; la table des réglages reste fermée (aucune règle : clé de service seule).
select set_config('request.jwt.claims', '{"sub":"e5a36000-0000-4000-8000-00000000a001","role":"authenticated"}', true) is not null as "membre";
do $$
begin
  assert (select count(*) from public.companies where id = 'e5a36000-0000-4000-8000-000000000001') = 1, 'n° 1 : le membre lit l''entreprise';
  assert (select count(*) from public.company_mail_settings) = 0, 'n° 1 : le membre ne lit pas les réglages d''envoi';
end;
$$;

-- 2. Compte connecté dont le profil a été retiré : l'entreprise n'est pas lue (l'action s'arrête avant toute écriture).
select set_config('request.jwt.claims', '{"sub":"e5a36000-0000-4000-8000-00000000a002","role":"authenticated"}', true) is not null as "hors équipe";
do $$
begin
  assert (select count(*) from public.companies where id = 'e5a36000-0000-4000-8000-000000000001') = 0, 'n° 2 : hors équipe, entreprise invisible';
  assert (select count(*) from public.companies) = 0, 'n° 2 : hors équipe, aucune entreprise visible';
  assert (select count(*) from public.company_mail_settings) = 0, 'n° 2 : hors équipe, réglages invisibles';
end;
$$;

-- 3. Jeton d'un compte qui n'existe pas (aucun profil) : même refus.
select set_config('request.jwt.claims', '{"sub":"e5a36000-0000-4000-8000-00000000a003","role":"authenticated"}', true) is not null as "inconnu";
do $$
begin
  assert (select count(*) from public.companies) = 0, 'n° 3 : compte inconnu, aucune entreprise visible';
end;
$$;

reset role;
rollback;

-- Rien ne reste.
do $$
begin
  assert not exists (select 1 from auth.users where id::text like 'e5a36000-%'), 'aucun compte factice restant';
  assert not exists (select 1 from public.companies where id::text like 'e5a36000-%'), 'aucune entreprise factice restante';
  assert not exists (select 1 from public.company_mail_settings where company_id::text like 'e5a36000-%'), 'aucun réglage factice restant';
end;
$$;

select 'reglages_envoi_acces : tout est passé' as resultat;
