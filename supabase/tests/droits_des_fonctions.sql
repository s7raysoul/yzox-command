-- Essai des droits des fonctions de public (migration 20261126100000) : aucune n'est exécutable par anon, sauf le crochet
-- de l'API (file_commune, appelé avant chaque requête, anonymes comprises) ; aucune security definer sans search_path.
-- Une fonction de déclencheur sans le droit d'anon se déclenche quand même pour anon. Sans rien laisser : transaction
-- annulée, une table temporaire.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/droits_des_fonctions.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

do $$
declare
  v_anon text;
  v_definer text;
begin
  -- Les fonctions des extensions (pg_depend 'e') ne sont pas les nôtres.
  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into v_anon
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f', 'p')
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and has_function_privilege('anon', p.oid, 'execute')
    and p.oid <> 'public.file_commune()'::regprocedure;
  assert v_anon is null, 'exécutables par anon : ' || v_anon;
  assert has_function_privilege('anon', 'public.file_commune()', 'execute'), 'le crochet de l''API garde anon';

  select string_agg(p.oid::regprocedure::text, ', ' order by 1) into v_definer
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  assert v_definer is null, 'security definer sans search_path : ' || v_definer;

  assert (select proconfig = array['search_path=""'] from pg_proc where oid = 'public.set_updated_at()'::regprocedure), 'set_updated_at : search_path vide';
  -- Les calculs des devis restent à l'équipe et au serveur.
  assert has_function_privilege('authenticated', 'public.devis_prix_manquants(jsonb)', 'execute')
     and has_function_privilege('service_role', 'public.devis_prix_manquants(jsonb)', 'execute')
     and has_function_privilege('authenticated', 'public.devis_postes_de_base(jsonb)', 'execute')
     and has_function_privilege('service_role', 'public.devis_postes_de_base(jsonb)', 'execute'), 'devis : équipe et serveur';
end;
$$;

-- Un déclencheur set_updated_at se déclenche pour anon, sans droit d'exécution sur la fonction.
create temp table essai_date (id integer primary key, valeur text, updated_at timestamptz not null default now() - interval '1 day');
create trigger essai_date_updated_at before update on essai_date for each row execute function public.set_updated_at();
insert into essai_date (id, valeur) values (1, '[Essai]');
grant select, update on essai_date to anon;
set local role anon;
do $$ begin
  assert not has_function_privilege('anon', 'public.set_updated_at()', 'execute'), 'anon sans le droit';
  update essai_date set valeur = '[Essai] modifié' where id = 1;
  assert (select updated_at = now() from essai_date where id = 1), 'date posée par le déclencheur';
  begin perform public.devis_prix_manquants('[]'); assert false, 'anon : devis_prix_manquants';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'droits_des_fonctions : tous les essais passent'
