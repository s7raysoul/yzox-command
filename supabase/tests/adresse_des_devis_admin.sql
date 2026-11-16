-- Essais de la migration 20261117120000 (l'adresse des devis se règle par un administrateur) sur la base locale, sans
-- rien y laisser : transaction annulée. Un membre, un administrateur, une entreprise « [Essai] ».
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/adresse_des_devis_admin.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000fa01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-domaine-membre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5ae0000-0000-4000-8000-00000000fa02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-domaine-admin@exemple.local', '{"full_name":"[Essai] Administrateur"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000fa01';
update public.profiles set role = 'admin' where id = 'e5ae0000-0000-4000-8000-00000000fa02';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active, quote_domain) values
  ('00000000-0000-4000-8000-00000000faa0', '[Essai] Domaine A', '[Essai] A', '{9991}', '{VD}', true, 'devis.essai-admin-a.ch');
update public.companies set quote_domain_verified_at = '2026-11-17T08:00:00Z' where id = '00000000-0000-4000-8000-00000000faa0';

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$f$;

-- Un membre : il ne saisit, ne change, ne retire le domaine ni n'efface sa date ; il écrit le reste de la fiche.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fa01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant text := '''00000000-0000-4000-8000-00000000faa0''';
  r text;
  q text;
  n integer;
begin
  foreach q in array array[
    'update public.companies set quote_domain = ''devis.autre-a.ch'' where id = ' || a,
    'update public.companies set quote_domain = null where id = ' || a,
    'update public.companies set quote_domain = ''  '' where id = ' || a,
    'update public.companies set quote_domain_verified_at = null where id = ' || a,
    'insert into public.companies (name, cfc_codes, cantons, quote_domain) values (''[Essai] Domaine B'', ''{9991}'', ''{VD}'', ''devis.essai-admin-b.ch'')'] loop
    r := pg_temp.erreur(q);
    assert r = '42501 L''adresse des devis se règle par un administrateur.', format('membre refusé (%s) : %s', q, r);
  end loop;
  -- La date, toujours le serveur seul (le message d'avant, qui passe en premier).
  r := pg_temp.erreur('update public.companies set quote_domain_verified_at = now() where id = ' || a);
  assert r = '42501 La vérification du domaine des devis se fait par le serveur.', format('membre, date : %s', r);
  -- La fiche renvoyée telle quelle (même domaine, même date) et les autres colonnes : permis.
  update public.companies set quote_domain = 'devis.essai-admin-a.ch', quote_domain_verified_at = '2026-11-17T08:00:00Z',
    phone = '[Essai] 021 000 00 00', short_name = '[Essai] A2' where id = '00000000-0000-4000-8000-00000000faa0';
  get diagnostics n = row_count;
  assert n = 1, 'membre : fiche enregistrée';
  insert into public.companies (name, cfc_codes, cantons) values ('[Essai] Domaine C', '{9991}', '{VD}');
  insert into public.companies (name, cfc_codes, cantons, quote_domain) values ('[Essai] Domaine D', '{9991}', '{VD}', '');
  assert (select quote_domain = 'devis.essai-admin-a.ch' and quote_domain_verified_at = '2026-11-17T08:00:00Z' and phone like '[Essai]%'
          from public.companies where id = '00000000-0000-4000-8000-00000000faa0'), 'A : domaine et date intacts';
end;
$$;

-- Un administrateur : il change, retire, efface la date ; il ne pose pas la date.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fa02","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000faa0';
  r text;
begin
  update public.companies set quote_domain_verified_at = null where id = a;
  assert (select quote_domain_verified_at is null from public.companies where id = a), 'admin : date effacée';
  update public.companies set quote_domain = 'devis.autre-a.ch' where id = a;
  update public.companies set quote_domain = '' where id = a;
  assert (select quote_domain is null from public.companies where id = a), 'admin : domaine retiré';
  insert into public.companies (name, cfc_codes, cantons, quote_domain) values ('[Essai] Domaine E', '{9991}', '{VD}', 'devis.essai-admin-e.ch');
  update public.companies set quote_domain = 'devis.essai-admin-a.ch' where id = a;
  r := pg_temp.erreur('update public.companies set quote_domain_verified_at = now() where id = ''00000000-0000-4000-8000-00000000faa0''');
  assert r = '42501 La vérification du domaine des devis se fait par le serveur.', format('admin, date : %s', r);
end;
$$;

-- Le serveur : il change et vérifie.
reset role;
set local role service_role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000faa0';
begin
  update public.companies set quote_domain = 'devis.serveur-a.ch' where id = a;
  update public.companies set quote_domain_verified_at = '2026-11-17T09:00:00Z' where id = a;
  assert (select quote_domain = 'devis.serveur-a.ch' and quote_domain_verified_at = '2026-11-17T09:00:00Z' from public.companies where id = a),
    'serveur : changé et vérifié';
end;
$$;
reset role;

select 'adresse des devis, administrateurs : tous les essais passent' as resultat;
rollback;
