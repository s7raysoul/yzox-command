-- Essais de la migration 20261119300000 (« la file commune des lectures lourdes ») sur la base locale, sans rien y laisser :
-- tout tourne dans une transaction annulée, aucune ligne n'est écrite. Une seule session : ce fichier vérifie la forme, les
-- droits, le réglage et ce que fait le crochet pour chaque sorte de requête. L'attente entre deux sessions (l'ordre de
-- service, la renonciation YZ503 après 7 s, la lecture qui garde ses 8 s) se vérifie avec supabase/tests/file_commune_verrous.sh.
--   1. La fonction : forme, réglages, droits (les trois rôles de l'API, personne d'autre).
--   2. Le réglage du rôle authenticator : pgrst.db_pre_request = public.file_commune, pour toutes les bases.
--   3. La liste : chaque nom est une fonction de public (pas de faute de frappe qui laisserait une lecture hors de la file).
--   4. Ce que fait le crochet, sous les rôles de l'API comme PostgREST (rôle, puis request.path, puis le crochet) :
--      une fonction de la liste prend le verrou (7320, 1) et pose x-file-attente-ms ; une table, une écriture, une fonction
--      hors liste, une requête anonyme, une requête sans chemin ne prennent rien ; le lock_timeout du crochet ne déborde pas
--      sur la lecture qui suit.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/file_commune.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- =====================================================================================================================
-- 1. La fonction.
do $$
declare
  p record;
begin
  select pr.oid, pr.prorettype::regtype::text as rend, pr.pronargs, pr.prosecdef, pr.provolatile, pr.proconfig, l.lanname
  into p
  from pg_proc pr join pg_language l on l.oid = pr.prolang
  where pr.oid = to_regprocedure('public.file_commune()');
  assert p.oid is not null, '1 : public.file_commune() absente';
  assert p.rend = 'void' and p.pronargs = 0 and p.lanname = 'plpgsql', format('1 : forme inattendue (%s, %s, %s)', p.rend, p.pronargs, p.lanname);
  assert not p.prosecdef, '1 : le crochet tourne sous le rôle de la requête (pas security definer)';
  assert p.provolatile = 'v', '1 : volatile (il prend un verrou)';
  assert p.proconfig @> array['search_path=""', 'lock_timeout=7s'], format('1 : réglages %s', p.proconfig);
  -- Les trois rôles de l'API l'exécutent (sinon toute l'API tombe), personne d'autre.
  assert has_function_privilege('anon', p.oid, 'execute'), '1 : anon doit pouvoir appeler le crochet';
  assert has_function_privilege('authenticated', p.oid, 'execute'), '1 : authenticated doit pouvoir appeler le crochet';
  assert has_function_privilege('service_role', p.oid, 'execute'), '1 : service_role doit pouvoir appeler le crochet';
  assert not exists (select 1 from pg_proc pr, aclexplode(pr.proacl) a where pr.oid = p.oid and a.grantee = 0),
    '1 : aucun droit pour public';
end $$;

-- =====================================================================================================================
-- 2. Le réglage du rôle authenticator (pour toutes les bases : setdatabase = 0), et lui seul.
do $$
declare
  v text[];
begin
  select s.setconfig into v from pg_db_role_setting s
  where s.setrole = 'authenticator'::regrole and s.setdatabase = 0;
  assert v @> array['pgrst.db_pre_request=public.file_commune'], format('2 : réglage absent (%s)', v);
  -- Les réglages d'avant restent (coupure à 8 s, attente de verrou à 8 s).
  assert v @> array['statement_timeout=8s', 'lock_timeout=8s'], format('2 : réglages d''avant changés (%s)', v);
  assert (select count(*) from pg_db_role_setting s, unnest(s.setconfig) c where c like 'pgrst.db_pre_request=%') = 1,
    '2 : un seul réglage du crochet, sur authenticator';
end $$;

-- =====================================================================================================================
-- 3. La liste du crochet : chaque nom est une fonction de public.
do $$
declare
  v_source text := (select prosrc from pg_proc where oid = 'public.file_commune()'::regprocedure);
  v_liste text := substring(v_source from 'array\[(.*?)\]\)');
  v_noms text[];
  v_absents text[];
begin
  assert v_liste is not null, '3 : liste introuvable dans le crochet';
  select array_agg(m[1]) into v_noms from regexp_matches(v_liste, '''([a-z_0-9]+)''', 'g') m;
  -- 20261122100000 : chantiers_ecran ajoutée (18) ; 20261125100000 : pastille ajoutée (19).
  assert cardinality(v_noms) = 19, format('3 : %s fonctions dans la liste (19 attendues)', cardinality(v_noms));
  assert 'chantiers_ecran' = any (v_noms), '3 : chantiers_ecran dans la liste';
  assert 'pastille' = any (v_noms), '3 : pastille dans la liste';
  select array_agg(n) into v_absents from unnest(v_noms) n
  where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = n);
  assert v_absents is null, format('3 : noms de la liste sans fonction : %s', v_absents);
end $$;

-- =====================================================================================================================
-- 4. Ce que fait le crochet. Chaque cas dans son point de sauvegarde (le verrou pris y est rendu par le retour en arrière).
create function pg_temp.cas(p_role text, p_chemin text) returns jsonb language plpgsql as $f$
declare
  v_verrou boolean;
  v_entetes text;
  v_avant text;
  v_lock_timeout text;
begin
  perform set_config('response.headers', '', true);
  execute format('set local role %I', p_role);
  perform set_config('request.path', coalesce(p_chemin, ''), true);
  v_avant := current_setting('lock_timeout');
  perform public.file_commune();
  -- Le lock_timeout de 7 s ne vaut que dans le crochet : la lecture qui suit retrouve celui d'avant.
  v_lock_timeout := case when current_setting('lock_timeout') = v_avant then 'inchangé' else current_setting('lock_timeout') end;
  reset role;
  v_verrou := exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.classid = 7320 and l.objid = 1
                      and l.objsubid = 2 and l.pid = pg_backend_pid() and l.granted and l.mode = 'ExclusiveLock');
  v_entetes := nullif(current_setting('response.headers', true), '');
  return jsonb_build_object('verrou', v_verrou, 'entetes', v_entetes, 'lock_timeout', v_lock_timeout);
end;
$f$;

do $$
declare
  r jsonb;
  c record;
begin
  -- Les fonctions lourdes, pour chaque rôle qui les appelle (avec ou sans le préfixe /rest/v1 que l'API pourrait garder).
  for c in select * from (values
    ('authenticated', '/rpc/chantiers_page'),
    ('authenticated', '/rpc/accueil'),
    ('authenticated', '/rpc/chantiers_chiffres_par_entreprise'),
    ('authenticated', '/rpc/chantiers_ecran'),
    ('authenticated', '/rpc/pastille'),
    ('authenticated', '/rest/v1/rpc/tour_du_jour'),
    ('service_role', '/rpc/notes_verifier_tranche'),
    ('service_role', '/rpc/day_counts')) v(role, chemin)
  loop
    begin
      r := pg_temp.cas(c.role, c.chemin);
      assert (r ->> 'verrou')::boolean, format('4 : %s %s doit prendre le verrou (%s)', c.role, c.chemin, r);
      assert (r ->> 'entetes')::jsonb -> 0 ? 'x-file-attente-ms', format('4 : %s %s sans x-file-attente-ms (%s)', c.role, c.chemin, r);
      assert r ->> 'lock_timeout' = 'inchangé', format('4 : le lock_timeout du crochet a débordé sur la lecture (%s)', r);
      raise exception using errcode = 'P0100';  -- retour au point de départ : le verrou est rendu
    exception when sqlstate 'P0100' then null;
    end;
  end loop;
  assert not exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.classid = 7320 and l.pid = pg_backend_pid()),
    '4 : le verrou est rendu avec la transaction (ici, le point de sauvegarde)';

  -- Tout le reste : rien, aucun en-tête.
  for c in select * from (values
    ('authenticated', '/companies'),
    ('authenticated', '/projects'),
    ('authenticated', '/rpc/won_wall'),
    ('authenticated', '/rpc/search_communes'),
    ('authenticated', '/rpc/decide_liasse'),
    ('authenticated', '/rpc/chantiers_page_autre'),
    ('authenticated', '/'),
    ('authenticated', null),
    ('anon', '/rpc/chantiers_page'),
    ('anon', '/rpc/accueil'),
    ('anon', '/rpc/pastille'),
    ('authenticated', '/rpc/pastille_autre'),
    ('service_role', '/jobs')) v(role, chemin)
  loop
    begin
      r := pg_temp.cas(c.role, c.chemin);
      assert not (r ->> 'verrou')::boolean, format('4 : %s %s ne doit rien prendre (%s)', c.role, c.chemin, r);
      assert r ->> 'entetes' is null, format('4 : %s %s ne doit poser aucun en-tête (%s)', c.role, c.chemin, r);
      raise exception using errcode = 'P0100';
    exception when sqlstate 'P0100' then null;
    end;
  end loop;

  -- Deux lectures dans la même transaction (impossible par l'API, une requête = une transaction) : le verrou est le même,
  -- la seconde ne s'attend pas elle-même.
  begin
    r := pg_temp.cas('authenticated', '/rpc/chantiers_page');
    r := pg_temp.cas('authenticated', '/rpc/accueil');
    assert (r ->> 'verrou')::boolean, '4 : la seconde lecture de la même transaction passe';
    raise exception using errcode = 'P0100';
  exception when sqlstate 'P0100' then null;
  end;
end $$;

rollback;
\echo 'file_commune : tous les essais passent'
