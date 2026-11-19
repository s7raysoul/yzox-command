-- Essais de la migration 20261119200000 (« Le contrôle du matin des notes, par tranches ») sur la base locale, sans rien y
-- laisser : tout tourne dans une transaction annulée ; les seules lignes factices (une entreprise inactive, des notes
-- faussées) portent « [Essai] ».
--
--   0. Structure et droits : du propriétaire, search_path vide, la clé de service seulement ; notes_verifier() inchangée.
--   1. Paramètres invalides : refusés (22023).
--   2. Sans écart : chaque tranche rend 0 ; la somme des paires des tranches = les lignes de la table (1, 7 et 12 tranches).
--   3. Chaque paire dans une tranche et une seule (7 tranches, toutes les notes faussées).
--   4. Une note faussée : vue par sa tranche et par elle seule, réparée ; les autres tranches rendent 0.
--   5. Deux notes faussées dans deux tranches : la réparation de l'une laisse l'autre (seuls les avis en écart de la tranche
--      sont recalculés, jamais tout).
--   6. Une paire en moins, une paire en trop (une entreprise inactive), une paire dont l'avis n'existe plus : vues et réparées.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/notes_verifier_par_tranches.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- L'écart entre la table et le calcul pour des avis (nul : tous), comme dans notes_en_table.sql.
create function pg_temp.ecart(p_projets uuid[] default null) returns bigint language sql as $f$
  with t as (select * from public.notes_des_paires n where p_projets is null or n.project_id = any (p_projets)),
       c as (select * from public.notes_par_entreprise_calcul n where p_projets is null or n.project_id = any (p_projets))
  select (select count(*) from (select * from t except all select * from c) x) + (select count(*) from (select * from c except all select * from t) y);
$f$;

-- La réponse d'une tranche sans garder sa réparation : l'appel tourne dans une sous-transaction annulée (les variables
-- de plpgsql survivent à l'annulation).
create function pg_temp.voir(k integer, n integer) returns jsonb language plpgsql as $f$
declare
  r jsonb;
begin
  begin
    r := public.notes_verifier_tranche(k, n);
    raise exception 'annuler la réparation' using errcode = 'P0099';
  exception when sqlstate 'P0099' then
    null;
  end;
  return r;
end;
$f$;

-- Toutes les tranches vues (sans réparation), dans l'ordre.
create function pg_temp.voir_tout(n integer) returns jsonb[] language plpgsql as $f$
declare
  r jsonb[] := '{}';
begin
  for k in 0 .. n - 1 loop
    r := r || pg_temp.voir(k, n);
  end loop;
  return r;
end;
$f$;

-- =====================================================================================================================
-- 0. Structure et droits.
do $$
begin
  assert (select prosecdef and proconfig = array['search_path=""', 'plan_cache_mode=force_custom_plan']
          from pg_proc where oid = 'public.notes_verifier_tranche(integer, integer)'::regprocedure),
    'du propriétaire, search_path vide, un plan sur mesure à chaque appel';
  assert (select prorettype = 'jsonb'::regtype from pg_proc where oid = 'public.notes_verifier_tranche(integer, integer)'::regprocedure), 'rend du jsonb';
  assert (select count(*) from pg_proc where proname = 'notes_verifier_tranche' and pronamespace = 'public'::regnamespace) = 1, 'une seule signature';
  assert has_function_privilege('service_role', 'public.notes_verifier_tranche(integer, integer)', 'execute'), 'la clé de service l''appelle';
  assert not has_function_privilege('authenticated', 'public.notes_verifier_tranche(integer, integer)', 'execute'), 'pas l''équipe';
  assert not has_function_privilege('anon', 'public.notes_verifier_tranche(integer, integer)', 'execute'), 'pas anon';
  assert not exists (select 1 from pg_proc p, aclexplode(p.proacl) a
                     where p.oid = 'public.notes_verifier_tranche(integer, integer)'::regprocedure and a.grantee = 0), 'pas public';
  -- notes_verifier() reste celle de 20261117557000.
  assert (select prosecdef and proconfig = array['search_path=""'] and pronargs = 0 from pg_proc where oid = 'public.notes_verifier()'::regprocedure),
    'notes_verifier() inchangée';
  assert has_function_privilege('service_role', 'public.notes_verifier()', 'execute')
     and not has_function_privilege('authenticated', 'public.notes_verifier()', 'execute')
     and not has_function_privilege('anon', 'public.notes_verifier()', 'execute'), 'notes_verifier() : mêmes droits';
end;
$$;

-- anon et authenticated ne peuvent pas l'exécuter (la vraie erreur, pas seulement le catalogue).
do $$
declare
  f text;
begin
  foreach f in array array['anon', 'authenticated'] loop
    begin
      execute format('set local role %I', f);
      perform public.notes_verifier_tranche(0, 1);
      raise exception '% a pu exécuter notes_verifier_tranche', f;
    exception when insufficient_privilege then
      null;
    end;
    reset role;
  end loop;
end;
$$;

-- =====================================================================================================================
-- 1. Paramètres invalides : refusés, avec le code 22023.
do $$
declare
  a integer[];
begin
  foreach a slice 1 in array array[[0, 0], [0, -1], [-1, 3], [3, 3], [4, 3], [2147483647, 12]] loop
    begin
      perform public.notes_verifier_tranche(a[1], a[2]);
      raise exception 'tranche % sur % acceptée', a[1], a[2];
    exception when invalid_parameter_value then
      null;
    end;
  end loop;
  begin
    perform public.notes_verifier_tranche(null, 3);
    raise exception 'tranche nulle acceptée';
  exception when invalid_parameter_value then
    null;
  end;
  begin
    perform public.notes_verifier_tranche(0, null);
    raise exception 'nombre de tranches nul accepté';
  exception when invalid_parameter_value then
    null;
  end;
end;
$$;

-- =====================================================================================================================
-- 2. Sans écart : tout à 0, et la somme des paires des tranches = les lignes de la table (1 et 12 tranches ; 7 en 3).
do $$
declare
  total bigint := (select count(*) from public.notes_des_paires);
  r jsonb;
  rs jsonb[];
begin
  assert pg_temp.ecart() = 0, 'au départ, table = calcul';
  assert total > 0, 'la base locale a des notes';
  set local role service_role;
  r := public.notes_verifier_tranche(0, 1);
  reset role;
  assert r = jsonb_build_object('ecarts', 0, 'repare', false, 'paires', total), format('une tranche : tout (%s)', r);
  rs := pg_temp.voir_tout(12);
  assert (select bool_and(x = jsonb_build_object('ecarts', 0, 'repare', false, 'paires', (x ->> 'paires')::bigint)) from unnest(rs) x),
    format('12 tranches sans écart : %s', rs);
  assert (select sum((x ->> 'paires')::bigint) from unnest(rs) x) = total, format('12 tranches : la somme des paires = %s', total);
  assert (select count(*) from unnest(rs) x where (x ->> 'paires')::bigint > 0) = 12, 'aucune des 12 tranches n''est vide';
end;
$$;

-- =====================================================================================================================
-- 3. Chaque paire dans une tranche et une seule : toutes les notes faussées, 7 tranches.
--    a) vues sans réparer : la somme des écarts des tranches = toutes les paires (une paire vue par deux tranches
--       compterait deux fois) ;
--    b) puis réparées tranche après tranche : à la fin, table = calcul (une paire vue par aucune tranche resterait faussée).
--    Avec a), chaque paire est vue au moins une fois et, au total, autant de fois qu'il y a de paires : une fois chacune.
do $$
declare
  total bigint := (select count(*) from public.notes_des_paires);
  rs jsonb[];
  r jsonb;
  repares bigint := 0;
begin
  set local client_min_messages = error;
  update public.notes_des_paires set raison = coalesce(raison, '') || ' [Essai] faussée';
  rs := pg_temp.voir_tout(7);
  assert (select sum((x ->> 'ecarts')::bigint) from unnest(rs) x) = total, format('7 tranches : chaque paire faussée vue une fois (%s)', rs);
  assert (select sum((x ->> 'paires')::bigint) from unnest(rs) x) = total, '7 tranches : la somme des paires = les lignes de la table';
  assert (select bool_and((x ->> 'ecarts')::bigint = (x ->> 'paires')::bigint and (x ->> 'repare')::boolean) from unnest(rs) x),
    'dans chaque tranche, toutes ses paires sont en écart';
  set local role service_role;
  for k in 0 .. 6 loop
    r := public.notes_verifier_tranche(k, 7);
    repares := repares + (r ->> 'ecarts')::bigint;
  end loop;
  reset role;
  assert repares = total, format('réparées tranche après tranche : %s sur %s', repares, total);
  assert pg_temp.ecart() = 0, 'après les 7 tranches : table = calcul';
  assert (select count(*) from public.notes_des_paires) = total, 'aucune paire perdue ni ajoutée';
end;
$$;

-- =====================================================================================================================
-- 4. Une note faussée (le plus petit avis) : vue par sa tranche et par elle seule, réparée.
do $$
declare
  a uuid := (select id from public.projects order by id limit 1);
  rs jsonb[];
  k integer;
  r jsonb;
begin
  set local client_min_messages = error;
  update public.notes_des_paires set raison = '[Essai] raison faussée'
  where (project_id, company_id) = (select project_id, company_id from public.notes_des_paires where project_id = a order by company_id limit 1);
  rs := pg_temp.voir_tout(12);
  assert (select count(*) from unnest(rs) x where (x ->> 'ecarts')::int > 0) = 1, format('une seule tranche voit l''écart : %s', rs);
  select o - 1 into k from unnest(rs) with ordinality u(x, o) where (x ->> 'ecarts')::int > 0;
  assert rs[k + 1] ->> 'ecarts' = '1' and (rs[k + 1] ->> 'repare')::boolean, format('vue une fois : %s', rs[k + 1]);
  assert k = 0, format('le plus petit avis est dans la première tranche (%s)', k);
  set local role service_role;
  r := public.notes_verifier_tranche(k, 12);
  reset role;
  assert (r ->> 'ecarts')::int = 1 and (r ->> 'repare')::boolean, format('réparée : %s', r);
  assert pg_temp.ecart(array[a]) = 0 and pg_temp.ecart() = 0, 'après la réparation : table = calcul';
  set local role service_role;
  r := public.notes_verifier_tranche(k, 12);
  reset role;
  assert (r ->> 'ecarts')::int = 0 and not (r ->> 'repare')::boolean, format('puis plus rien : %s', r);
end;
$$;

-- =====================================================================================================================
-- 5. Deux notes faussées dans deux tranches (le plus petit et le plus grand avis) : réparer la tranche de l'un laisse
--    l'autre faussé.
do $$
declare
  a uuid := (select id from public.projects order by id limit 1);
  b uuid := (select id from public.projects order by id desc limit 1);
  rs jsonb[];
  r jsonb;
begin
  set local client_min_messages = error;
  update public.notes_des_paires set raison = '[Essai] raison faussée'
  where (project_id, company_id) = (select project_id, company_id from public.notes_des_paires where project_id = a order by company_id limit 1);
  update public.notes_des_paires set note = coalesce(note, 0) + 1
  where (project_id, company_id) = (select project_id, company_id from public.notes_des_paires where project_id = b order by company_id limit 1);
  rs := pg_temp.voir_tout(12);
  assert rs[1] ->> 'ecarts' = '1' and rs[12] ->> 'ecarts' = '1'
     and (select count(*) from unnest(rs) x where (x ->> 'ecarts')::int > 0) = 2, format('la première et la dernière tranche : %s', rs);
  set local role service_role;
  r := public.notes_verifier_tranche(0, 12);
  reset role;
  assert (r ->> 'ecarts')::int = 1, format('première tranche : %s', r);
  assert pg_temp.ecart(array[a]) = 0, 'le plus petit avis réparé';
  assert pg_temp.ecart(array[b]) = 2, 'le plus grand avis toujours faussé : la réparation n''a pas tout recalculé';
  set local role service_role;
  r := public.notes_verifier_tranche(11, 12);
  reset role;
  assert (r ->> 'ecarts')::int = 1, format('dernière tranche : %s', r);
  assert pg_temp.ecart() = 0, 'table = calcul';
end;
$$;

-- =====================================================================================================================
-- 6. Une paire en moins, une paire en trop (une entreprise inactive), une paire dont l'avis n'existe plus (clé étrangère
--    coupée le temps de l'écrire : impossible autrement) : vues par leurs tranches, réparées.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active)
values ('e5b10000-0000-4000-8000-0000000000f1', '[Essai] Inactive', '[Essai] I', '{211}', '{VD}', false);
do $$
declare
  c uuid := (select id from public.projects order by id offset (select count(*) / 2 from public.projects) limit 1);
  d uuid := (select id from public.projects order by id offset (select count(*) / 3 from public.projects) limit 1);
  total bigint := (select count(*) from public.notes_des_paires);
  rs jsonb[];
  r jsonb;
  vus bigint := 0;
begin
  set local client_min_messages = error;
  delete from public.notes_des_paires
  where (project_id, company_id) = (select project_id, company_id from public.notes_des_paires where project_id = c order by company_id limit 1);
  insert into public.notes_des_paires (project_id, company_id, note, motif, raison)
  values (d, 'e5b10000-0000-4000-8000-0000000000f1', 5, 'metier_exact', '[Essai] en trop');
  set local session_replication_role = replica;
  insert into public.notes_des_paires (project_id, company_id, note, motif, raison)
  values ('e5b10000-0000-4000-8000-ffffffffffff', (select id from public.companies where is_active order by id limit 1), 5, 'metier_exact', '[Essai] avis disparu');
  set local session_replication_role = origin;
  assert pg_temp.ecart() = 3, format('trois fautes : %s', pg_temp.ecart());
  rs := pg_temp.voir_tout(12);
  assert (select sum((x ->> 'ecarts')::int) from unnest(rs) x) = 3, format('les trois vues, une fois chacune : %s', rs);
  -- « paires » se compte après la réparation de la tranche : une revenue, deux parties.
  assert (select sum((x ->> 'paires')::bigint) from unnest(rs) x) = total, 'la somme des paires réparées = les lignes du départ';
  set local role service_role;
  for k in 0 .. 11 loop
    if (rs[k + 1] ->> 'ecarts')::int > 0 then
      r := public.notes_verifier_tranche(k, 12);
      assert (r ->> 'repare')::boolean, format('tranche %s réparée : %s', k, r);
      vus := vus + (r ->> 'ecarts')::int;
    end if;
  end loop;
  reset role;
  assert vus = 3, format('réparées : %s', vus);
  assert pg_temp.ecart() = 0, 'après la réparation : table = calcul';
  assert not exists (select 1 from public.notes_des_paires where project_id = 'e5b10000-0000-4000-8000-ffffffffffff'), 'la paire de l''avis disparu est partie';
  assert not exists (select 1 from public.notes_des_paires where company_id = 'e5b10000-0000-4000-8000-0000000000f1'), 'la paire de l''entreprise inactive est partie';
  assert (select count(*) from public.notes_des_paires) = total, 'une paire revenue, deux parties : le compte du départ';
end;
$$;

select 'notes_verifier_par_tranches : tous les essais passent';
rollback;
