-- Essais de la migration 20261212100000 (« les recherches par session ») sur la base locale, sans rien y laisser :
-- transaction annulée ; fiches « [Essai] ».
--   1. La forme : la fonction sœur (definer, search_path vide, clé de service seulement), coordonnees_reserver inchangée
--      (elle refuse « session » et un coût de 0), les contrôles de la table.
--   2. Une réservation « session » : accordée avec un plafond à 0 et avec un plafond épuisé, à 0 $, modèle « session de
--      travail » ; le reste du plafond ne bouge pas.
--   3. Les refus gardés : « ne plus contacter », déjà en cours (session puis session, payante puis session, session puis
--      payante), membre et anon refusés.
--   4. Le solde : 0 $ accepté (recherches web notées) ; un coût ou des jetons refusés pour une ligne « session » ; une ligne
--      payante se solde comme avant ; une ligne « session » ne peut pas recevoir de coût, même en postgres.
--   5. Le plafond du mois : recherches et en_cours ne comptent que les payantes ; recherches_session à part ; le dépensé
--      ne bouge pas.
--   6. Une ligne « session » périmée est soldée d'office à 0 $.
--   7. Les vraies fiches n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/recherches_par_session.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- Les recherches déjà au registre (vraies) sont reculées de deux mois DANS CETTE TRANSACTION ANNULÉE, pour compter le mois
-- à partir de zéro.
update public.architectes_recherches set cherche_le = cherche_le - interval '62 days';

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$f$;

create temp table t_avant on commit drop as
  select (select count(*) from public.architects) as n,
         (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a) as empreinte;
create temp table t_ids (cle text primary key, id uuid) on commit drop;
grant select on t_avant to service_role;
grant select, insert on t_ids to service_role;

create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.id(k text) returns uuid language sql as $f$
  select id from public.architects where name_key = k $f$;
create function pg_temp.session(k text) returns jsonb language sql as $f$
  select public.coordonnees_reserver_session(pg_temp.id(k), array['email', 'telephone']) $f$;
create function pg_temp.payante(k text, c numeric) returns jsonb language sql as $f$
  select public.coordonnees_reserver(pg_temp.id(k), c, 'matin', '[Essai] modèle', array['email', 'telephone']) $f$;
grant execute on function pg_temp.erreur(text), pg_temp.serveur(), pg_temp.id(text), pg_temp.session(text),
  pg_temp.payante(text, numeric) to service_role;

-- =====================================================================================================================
-- 1. La forme.
do $$
begin
  assert to_regprocedure('public.coordonnees_reserver_session(uuid,text[])') is not null, 'la fonction sœur existe';
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.coordonnees_reserver_session(uuid,text[])'::regprocedure),
    'definer, search_path vide';
  assert has_function_privilege('service_role', 'public.coordonnees_reserver_session(uuid,text[])', 'execute')
     and not has_function_privilege('authenticated', 'public.coordonnees_reserver_session(uuid,text[])', 'execute')
     and not has_function_privilege('anon', 'public.coordonnees_reserver_session(uuid,text[])', 'execute'), 'clé de service seulement';
  assert has_function_privilege('service_role', 'public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])', 'execute')
     and not has_function_privilege('authenticated', 'public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])', 'execute')
     and not has_function_privilege('anon', 'public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])', 'execute'),
    'solde : clé de service seulement (droits gardés)';
  assert to_regprocedure('public.coordonnees_reserver(uuid,numeric,text,text,text[])') is not null
     and position('''session''' in pg_get_functiondef('public.coordonnees_reserver(uuid,numeric,text,text,text[])'::regprocedure)) = 0,
    'coordonnees_reserver ne connaît pas « session »';
  -- Une seule version de chaque fonction (pas d'appel ambigu par l'API).
  assert (select count(*) from pg_proc where proname = 'coordonnees_solder' and pronamespace = 'public'::regnamespace) = 1
     and (select count(*) from pg_proc where proname = 'coordonnees_reserver' and pronamespace = 'public'::regnamespace) = 1
     and (select count(*) from pg_proc where proname = 'coordonnees_reserver_session' and pronamespace = 'public'::regnamespace) = 1, 'une version de chaque';
end;
$$;

insert into public.architects (name, name_key) values
  ('[Essai] Session Un SA', 'essai session un'), ('[Essai] Session Deux SA', 'essai session deux'),
  ('[Essai] Session Trois SA', 'essai session trois'), ('[Essai] Session Marquee SA', 'essai session marquee'),
  ('[Essai] Session Payante SA', 'essai session payante');
update public.architects set ne_plus_contacter = true, ne_plus_contacter_raison = '[Essai]' where name_key = 'essai session marquee';

-- La réservation payante refuse « session » et un coût de 0, comme avant.
update public.app_settings set coordonnees_budget_usd = 5 where id;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
begin
  assert pg_temp.erreur(format('select public.coordonnees_reserver(%L, 0.5, %L, %L)', pg_temp.id('essai session un'), 'session', '[Essai] modèle'))
    like '22023 Déclencheur inconnu%', 'payante : « session » refusé';
  assert pg_temp.erreur(format('select public.coordonnees_reserver(%L, 0, %L, %L)', pg_temp.id('essai session un'), 'matin', '[Essai] modèle'))
    like '22023 Le coût au pire%', 'payante : coût 0 refusé';
  assert pg_temp.erreur(format('select public.coordonnees_reserver_session(%L, array[%L])', pg_temp.id('essai session un'), 'adresse'))
    like '22023 La demande%', 'session : demande inconnue refusée';
  assert pg_temp.erreur('select public.coordonnees_reserver_session(null)') like '22023 %', 'session : fiche obligatoire';
  assert pg_temp.erreur(format('select public.coordonnees_reserver_session(%L)', gen_random_uuid())) like 'P0002 %', 'session : fiche introuvable';
end;
$$;
reset role;

-- =====================================================================================================================
-- 2. Réservée hors plafond : plafond à 0, puis plafond épuisé.
update public.app_settings set coordonnees_budget_usd = 0 where id;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
  r public.architectes_recherches;
begin
  assert pg_temp.payante('essai session un', 0.75) ->> 'raison' = 'plafond_a_zero', 'payante : plafond à zéro';
  j := pg_temp.session('essai session un');
  assert (j ->> 'accorde')::boolean and j ->> 'recherche_id' is not null, 'session : accordée avec un plafond à 0 : ' || j::text;
  insert into t_ids values ('un', (j ->> 'recherche_id')::uuid);
  select * into r from public.architectes_recherches where id = (j ->> 'recherche_id')::uuid;
  assert r.declenchee_par = 'session' and r.etat = 'en_cours' and r.cout_usd = 0 and r.cout_reserve_usd = 0
     and r.modele = 'session de travail' and r.demande = array['email', 'telephone'], 'la ligne : session, 0 $ : ' || row_to_json(r)::text;
end;
$$;
reset role;

update public.app_settings set coordonnees_budget_usd = 1 where id;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
begin
  j := pg_temp.payante('essai session payante', 1);
  assert (j ->> 'accorde')::boolean, 'payante : réservée, plafond épuisé';
  insert into t_ids values ('payante', (j ->> 'recherche_id')::uuid);
  assert pg_temp.payante('essai session deux', 0.5) ->> 'raison' = 'plafond_atteint', 'payante : plafond atteint';
  j := pg_temp.session('essai session deux');
  assert (j ->> 'accorde')::boolean, 'session : accordée avec un plafond épuisé : ' || j::text;
  insert into t_ids values ('deux', (j ->> 'recherche_id')::uuid);
  assert (public.coordonnees_budget() ->> 'reste_usd')::numeric = 0 and (public.coordonnees_budget() ->> 'depense_usd')::numeric = 1,
    'le dépensé ne compte que la payante';
end;
$$;
reset role;

-- =====================================================================================================================
-- 3. Les refus gardés.
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
begin
  j := pg_temp.session('essai session marquee');
  assert not (j ->> 'accorde')::boolean and j ->> 'raison' = 'ne_plus_contacter', 'session : ne plus contacter';
  j := pg_temp.session('essai session un');
  assert j ->> 'raison' = 'deja_en_cours', 'session puis session : déjà en cours';
  j := pg_temp.session('essai session payante');
  assert j ->> 'raison' = 'deja_en_cours', 'payante puis session : déjà en cours';
end;
$$;
reset role;
update public.app_settings set coordonnees_budget_usd = 10 where id;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
begin
  assert pg_temp.payante('essai session un', 0.75) ->> 'raison' = 'deja_en_cours', 'session puis payante : déjà en cours';
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert pg_temp.erreur(format('select public.coordonnees_reserver_session(%L)', '00000000-0000-0000-0000-000000000001')) like '42501 %', 'membre : refusé';
end;
$$;
reset role;
set local role anon;
do $$
begin
  assert pg_temp.erreur(format('select public.coordonnees_reserver_session(%L)', '00000000-0000-0000-0000-000000000001')) like '42501 %', 'anon : refusé';
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. Le solde.
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
begin
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.01)', (select id from t_ids where cle = 'un'), 'rien'))
    like '22023 Une recherche depuis la session%', 'session : un coût refusé';
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0, p_jetons_entree => 10)', (select id from t_ids where cle = 'un'), 'rien'))
    like '22023 Une recherche depuis la session%', 'session : des jetons refusés';
  j := public.coordonnees_solder((select id from t_ids where cle = 'un'), 'partiel', 0, p_recherches_web => 2,
         p_telephone_trouve => true, p_motifs => array['email:modele_rien_rendu']);
  assert (j -> 'recherche' ->> 'cout_usd')::numeric = 0 and j -> 'recherche' ->> 'etat' = 'solde'
     and (j -> 'recherche' ->> 'recherches_web')::integer = 2 and j -> 'recherche' ->> 'modele' = 'session de travail'
     and (j -> 'recherche' ->> 'telephone_trouve')::boolean, 'session : soldée à 0 $ : ' || j::text;
  j := public.coordonnees_solder((select id from t_ids where cle = 'payante'), 'rien', 0.31, 20000, 800, 2);
  assert (j -> 'recherche' ->> 'cout_usd')::numeric = 0.31, 'payante : soldée comme avant';
end;
$$;
reset role;
-- Même en postgres : une ligne « session » ne porte jamais de coût.
do $$
begin
  assert pg_temp.erreur(format('update public.architectes_recherches set cout_usd = 0.2 where id = %L', (select id from t_ids where cle = 'un')))
    like '23514 %', 'contrôle de la table : session gratuite';
  assert pg_temp.erreur(format('update public.architectes_recherches set declenchee_par = %L where id = %L', 'session', (select id from t_ids where cle = 'payante')))
    like '23514 %', 'une ligne payante ne devient pas « session »';
  assert pg_temp.erreur(format('update public.architectes_recherches set declenchee_par = %L where id = %L', 'autre', (select id from t_ids where cle = 'un')))
    like '23514 %', 'déclencheur inconnu refusé';
end;
$$;

-- =====================================================================================================================
-- 5. Le plafond du mois.
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  b jsonb;
begin
  b := public.coordonnees_budget();
  -- Payantes : une soldée (0,31). Session : deux (une soldée, une en cours).
  assert (b ->> 'recherches')::integer = 1 and (b ->> 'recherches_session')::integer = 2, 'recherches : payantes à part : ' || b::text;
  assert (b ->> 'en_cours')::integer = 0 and (b ->> 'en_cours_usd')::numeric = 0 and b ->> 'en_cours_depuis' is null,
    'en cours : la session en cours n''est pas comptée : ' || b::text;
  assert (b ->> 'depense_usd')::numeric = 0.31 and (b ->> 'reste_usd')::numeric = 9.69, 'dépensé : la payante seulement : ' || b::text;
end;
$$;
reset role;

-- =====================================================================================================================
-- 6. Une ligne « session » périmée : soldée d'office à 0 $ ; la fiche redevient réservable.
update public.architectes_recherches set cherche_le = now() - interval '25 minutes' where id = (select id from t_ids where cle = 'deux');
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
  r public.architectes_recherches;
begin
  j := pg_temp.session('essai session deux');
  assert (j ->> 'accorde')::boolean, 'fiche réservable après le solde d''office : ' || j::text;
  select * into r from public.architectes_recherches where id = (select id from t_ids where cle = 'deux');
  assert r.etat = 'solde' and r.resultat = 'echec' and r.cout_usd = 0, 'soldée d''office à 0 $ : ' || row_to_json(r)::text;
end;
$$;
reset role;

-- =====================================================================================================================
-- 7. Les vraies fiches.
do $$
begin
  assert (select count(*) from public.architects where name not like '[Essai]%') = (select n from t_avant)
     and (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a where name not like '[Essai]%')
       = (select empreinte from t_avant), 'les vraies fiches';
end;
$$;

rollback;

\echo 'recherches_par_session : tous les essais passent'
