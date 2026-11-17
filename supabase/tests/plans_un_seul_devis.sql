-- Essais de la migration 20261117430000 (un dossier de plans n'est lu que pour un seul devis à la fois) sur la base locale,
-- sans rien y laisser : transaction annulée. Entreprise, compte et devis « [Essai] » (code 9979). Le croisement de deux
-- sessions : supabase/tests/plans_un_seul_devis_verrous.sh.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/plans_un_seul_devis.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ba0000-0000-4000-8000-00000000ab01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-plans-un-devis@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ba0000-0000-4000-8000-00000000ab01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000aba0', '[Essai] Plans', '[Essai] P', '{9979}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000abb0', '[Essai] Plans B', '[Essai] PB', '{9979}', '{VD}', true);
insert into public.quotes (id, company_id, title, description, status, positions, total, version) values
  ('00000000-0000-4000-8000-0000000ab0a1', '00000000-0000-4000-8000-00000000aba0', '[Essai] A', '[Essai]', 'done', '[]', 0, 1),
  ('00000000-0000-4000-8000-0000000ab0b1', '00000000-0000-4000-8000-00000000aba0', '[Essai] B', '[Essai]', 'done', '[]', 0, 1),
  ('00000000-0000-4000-8000-0000000ab0c1', '00000000-0000-4000-8000-00000000abb0', '[Essai] C', '[Essai]', 'done', '[]', 0, 1);

-- L'index : unique, partiel (plans_folder non nul), sur quotes.plans_folder.
do $$ begin
  assert exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'quotes' and indexname = 'quotes_plans_folder_key'
                 and indexdef = 'CREATE UNIQUE INDEX quotes_plans_folder_key ON public.quotes USING btree (plans_folder) WHERE (plans_folder IS NOT NULL)'),
    'index quotes_plans_folder_key';
end; $$;

-- 1. Avec la clé de service (joindrePlans, l'ancien « Nouveau devis ») : le second devis qui prend le même dossier est refusé.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000ab0a1';
  b constant uuid := '00000000-0000-4000-8000-0000000ab0b1';
  c constant uuid := '00000000-0000-4000-8000-0000000ab0c1';
  x constant text := 'plans/00000000-0000-4000-8000-00000000aba0/00000000-0000-4000-8000-0000000ab001';
  y constant text := 'plans/00000000-0000-4000-8000-00000000aba0/00000000-0000-4000-8000-0000000ab002';
  z constant text := 'plans/00000000-0000-4000-8000-00000000abb0/00000000-0000-4000-8000-0000000ab003';
  v_contrainte text;
  v_detail text;
begin
  update public.quotes set status = 'processing', plans_folder = x where id = a;
  begin
    update public.quotes set status = 'processing', plans_folder = x where id = b;
    assert false, 'B a pris les plans de A';
  exception when unique_violation then
    get stacked diagnostics v_contrainte = constraint_name, v_detail = pg_exception_detail;
    assert sqlstate = '23505' and v_contrainte = 'quotes_plans_folder_key', format('%s %s', sqlstate, v_contrainte);
    assert sqlerrm = 'duplicate key value violates unique constraint "quotes_plans_folder_key"', sqlerrm;
    assert v_detail = format('Key (plans_folder)=(%s) already exists.', x), v_detail;
  end;
  assert (select plans_folder from public.quotes where id = b) is null, 'B inchangé';
  -- Le même devis qui repose son propre dossier : pas de conflit avec lui-même.
  update public.quotes set plans_folder = x, description = '[Essai] encore' where id = a;
  -- D'autres dossiers (les copies d'un dépôt pour plusieurs entreprises) : permis.
  update public.quotes set status = 'processing', plans_folder = y where id = b;
  update public.quotes set status = 'processing', plans_folder = z where id = c;
  -- Une entreprise différente ne change rien : un dossier est unique pour tous les devis.
  begin
    update public.quotes set plans_folder = x where id = c;
    assert false, 'C a pris les plans de A';
  exception when unique_violation then null;
  end;
  -- Fin de lecture (plans_folder remis à nul) : plusieurs nuls permis, et le dossier redevient libre.
  update public.quotes set status = 'done', plans_folder = null where id in (a, b, c);
  update public.quotes set status = 'processing', plans_folder = x where id = b;
  update public.quotes set status = 'done', plans_folder = null where id = b;
end;
$$;
reset role;

-- 2. En membre de l'équipe (le droit d'ajouter un devis avec plans_folder) : même refus.
reset role;
update public.quotes set status = 'processing', plans_folder = 'plans/00000000-0000-4000-8000-00000000aba0/00000000-0000-4000-8000-0000000ab004'
where id = '00000000-0000-4000-8000-0000000ab0a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ba0000-0000-4000-8000-00000000ab01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  begin
    insert into public.quotes (company_id, title, description, plans_folder)
    values ('00000000-0000-4000-8000-00000000aba0', '[Essai] D', '[Essai]', 'plans/00000000-0000-4000-8000-00000000aba0/00000000-0000-4000-8000-0000000ab004');
    assert false, 'D a pris les plans de A';
  exception when unique_violation then null;
  end;
  insert into public.quotes (company_id, title, description, plans_folder)
  values ('00000000-0000-4000-8000-00000000aba0', '[Essai] E', '[Essai]', 'plans/00000000-0000-4000-8000-00000000aba0/00000000-0000-4000-8000-0000000ab005');
end; $$;
reset role;

-- 3. Supprimer le devis libère son dossier.
delete from public.quotes where id = '00000000-0000-4000-8000-0000000ab0a1';
update public.quotes set plans_folder = 'plans/00000000-0000-4000-8000-00000000aba0/00000000-0000-4000-8000-0000000ab004'
where id = '00000000-0000-4000-8000-0000000ab0b1';

rollback;

\echo 'plans_un_seul_devis : tous les essais passent'
