-- Essais de la migration 20261117110000 (suppression d'une entreprise réservée aux administrateurs) sur la base locale,
-- sans rien y laisser : transaction annulée. Deux comptes (un membre, un administrateur) et deux entreprises « [Essai] ».
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/suppression_entreprise_admin.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000fb01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-suppr-membre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5ae0000-0000-4000-8000-00000000fb02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-suppr-admin@exemple.local', '{"full_name":"[Essai] Administrateur"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000fb01';
update public.profiles set role = 'admin' where id = 'e5ae0000-0000-4000-8000-00000000fb02';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fba0', '[Essai] Suppression A', '[Essai] A', '{9991}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fbb0', '[Essai] Suppression B', '[Essai] B', '{9991}', '{VD}', true);

do $$
begin
  assert not exists (select 1 from pg_policies where tablename = 'companies' and policyname = 'Équipe : suppression des entreprises'),
    'ancienne règle retirée';
  assert (select count(*) from pg_policies where tablename = 'companies' and cmd = 'DELETE') = 1, 'une seule règle de suppression';
end;
$$;

-- Un membre : il lit et modifie toujours, il ne supprime pas (0 ligne, sans erreur).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  n integer;
begin
  assert (select count(*) from public.companies where id = '00000000-0000-4000-8000-00000000fba0') = 1, 'membre lit';
  update public.companies set phone = '[Essai] 021 000 00 00' where id = '00000000-0000-4000-8000-00000000fba0';
  get diagnostics n = row_count;
  assert n = 1, 'membre modifie';
  delete from public.companies where id = '00000000-0000-4000-8000-00000000fba0';
  get diagnostics n = row_count;
  assert n = 0, 'membre : rien supprimé';
  delete from public.companies where name like '[Essai] Suppression %';
  get diagnostics n = row_count;
  assert n = 0, 'membre : rien supprimé, même en bloc';
end;
$$;
reset role;
do $$
begin
  assert (select count(*) from public.companies where name like '[Essai] Suppression %') = 2, 'les deux restent';
end;
$$;

-- Un compte hors équipe, et anon : rien.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000fb0ff","role":"authenticated"}', true) \g /dev/null
do $$
declare
  n integer;
begin
  delete from public.companies where name like '[Essai] Suppression %';
  get diagnostics n = row_count;
  assert n = 0, 'hors équipe : rien supprimé';
end;
$$;
reset role;
set local role anon;
do $$
declare
  n integer;
begin
  delete from public.companies where name like '[Essai] Suppression %';
  get diagnostics n = row_count;
  assert n = 0, 'anon : rien supprimé';
end;
$$;
reset role;

-- Un administrateur : il supprime.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fb02","role":"authenticated"}', true) \g /dev/null
do $$
declare
  n integer;
begin
  delete from public.companies where id = '00000000-0000-4000-8000-00000000fba0';
  get diagnostics n = row_count;
  assert n = 1, 'administrateur : supprimée';
end;
$$;
reset role;
do $$
begin
  assert not exists (select 1 from public.companies where id = '00000000-0000-4000-8000-00000000fba0'), 'A partie';
  assert exists (select 1 from public.companies where id = '00000000-0000-4000-8000-00000000fbb0'), 'B reste';
end;
$$;

-- Le serveur (clé de service) supprime toujours.
set local role service_role;
do $$
declare
  n integer;
begin
  delete from public.companies where id = '00000000-0000-4000-8000-00000000fbb0';
  get diagnostics n = row_count;
  assert n = 1, 'serveur : supprimée';
end;
$$;
reset role;

select 'suppression des entreprises : tous les essais passent' as resultat;
rollback;
