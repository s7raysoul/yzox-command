-- Essais de la migration 20261210100000 (« les réservations périmées ») sur la base locale, sans rien y laisser : transaction
-- annulée ; fiches et recherches « [Essai] » ; l'âge d'une réservation est posé en reculant cherche_le (en postgres).
--   1. La forme : délai de 20 minutes, une seule définition de « en cours », droits (rien pour anon ; le solde d'office pour
--      la clé de service seulement), signatures inchangées.
--   2. Une réservation de 21 minutes : la fiche est rendue par la file et n'est plus montrée en cours AVANT tout solde
--      (lectures), le reste du plafond ne bouge pas ; une nouvelle réservation (sur une autre fiche) la solde d'office en
--      échec au coût réservé ; la fiche redevient réservable ; solder ensuite répond « déjà soldée » (55000).
--   3. Une réservation de 19 minutes : ni soldée d'office, ni rendue par la file, toujours « déjà en cours ».
--   4. Toutes les fiches, pas seulement celle qu'on réserve ; le solde d'office à la main ; une ligne périmée pas encore
--      soldée d'office se solde au coût réel.
--   5. Les vraies fiches n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/reservations_perimees.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- Les recherches déjà au registre (vraies : essai payant du 4.12.2026) sont reculées de deux mois DANS CETTE TRANSACTION
-- ANNULÉE, pour que l'essai compte le mois à partir de zéro ; l'annulation finale les rend telles quelles (rien ne change
-- dans la base).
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
         (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a) as empreinte,
         (select count(*) from public.architectes_recherches) as n_recherches;
create temp table t_ids (cle text primary key, id uuid) on commit drop;
grant select on t_avant to service_role;
grant select, insert on t_ids to service_role;

create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.id(k text) returns uuid language sql as $f$
  select id from public.architects where name_key = k $f$;
create function pg_temp.reserver(k text, c numeric) returns jsonb language sql as $f$
  select public.coordonnees_reserver(pg_temp.id(k), c, 'matin', '[Essai] modèle', array['email', 'telephone']) $f$;
create function pg_temp.dans_la_file(k text) returns boolean language sql as $f$
  select exists (select 1 from jsonb_array_elements(public.coordonnees_a_chercher(500) -> 'fiches') f where (f ->> 'id')::uuid = pg_temp.id(k)) $f$;
create function pg_temp.vieillir(cle text, minutes integer) returns void language sql as $f$
  update public.architectes_recherches set cherche_le = now() - make_interval(mins => minutes) where id = (select id from t_ids where t_ids.cle = vieillir.cle) $f$;
grant execute on function pg_temp.erreur(text), pg_temp.serveur(), pg_temp.id(text), pg_temp.reserver(text, numeric),
  pg_temp.dans_la_file(text) to service_role;

do $$
begin
  assert not exists (select 1 from public.architectes_recherches
                     where cherche_le >= date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich'),
    'aucune recherche ce mois-ci dans la transaction de l''essai';
end;
$$;

-- =====================================================================================================================
-- 1. La forme.
do $$
begin
  assert public.coordonnees_delai_perime() = interval '20 minutes', 'délai : 20 minutes';
  assert has_function_privilege('service_role', 'public.coordonnees_solder_perimees()', 'execute')
     and not has_function_privilege('authenticated', 'public.coordonnees_solder_perimees()', 'execute')
     and not has_function_privilege('anon', 'public.coordonnees_solder_perimees()', 'execute'), 'solde d''office : clé de service seulement';
  assert not has_function_privilege('anon', 'public.recherche_en_cours(text,timestamptz)', 'execute')
     and not has_function_privilege('anon', 'public.coordonnees_delai_perime()', 'execute'), 'rien pour anon';
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.coordonnees_solder_perimees()'::regprocedure), 'definer, search_path vide';
  assert to_regprocedure('public.coordonnees_reserver(uuid,numeric,text,text,text[])') is not null
     and to_regprocedure('public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])') is not null
     and to_regprocedure('public.coordonnees_budget()') is not null
     and to_regprocedure('public.coordonnees_a_chercher(integer,integer,integer)') is not null, 'signatures inchangées';
  -- Les trois fonctions disent « en cours » par la même définition.
  assert position('recherche_en_cours' in pg_get_functiondef('public.coordonnees_reserver(uuid,numeric,text,text,text[])'::regprocedure)) > 0
     and position('recherche_en_cours' in pg_get_functiondef('public.coordonnees_budget()'::regprocedure)) > 0
     and position('recherche_en_cours' in pg_get_functiondef('public.coordonnees_a_chercher(integer,integer,integer)'::regprocedure)) > 0
     and position('coordonnees_solder_perimees' in pg_get_functiondef('public.coordonnees_reserver(uuid,numeric,text,text,text[])'::regprocedure)) > 0,
    'une seule définition, et le solde d''office dans la réservation';
end;
$$;

-- =====================================================================================================================
-- 2. et 3. Une réservation de 21 minutes, une de 19 minutes.
insert into public.architects (name, name_key) values
  ('[Essai] Perime Vieux SA', 'essai perime vieux'), ('[Essai] Perime Jeune SA', 'essai perime jeune'),
  ('[Essai] Perime Autre SA', 'essai perime autre'), ('[Essai] Perime Tiers SA', 'essai perime tiers');
update public.app_settings set coordonnees_budget_usd = 4 where id;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
begin
  j := pg_temp.reserver('essai perime vieux', 1.5);
  assert (j ->> 'accorde')::boolean, 'vieux : réservé';
  insert into t_ids values ('vieux', (j ->> 'recherche_id')::uuid);
  j := pg_temp.reserver('essai perime jeune', 1.5);
  assert (j ->> 'accorde')::boolean, 'jeune : réservé';
  insert into t_ids values ('jeune', (j ->> 'recherche_id')::uuid);
end;
$$;
reset role;
select pg_temp.vieillir('vieux', 21);
select pg_temp.vieillir('jeune', 19);
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  b jsonb;
  j jsonb;
  reste_avant numeric;
  r public.architectes_recherches;
begin
  -- Les lectures, avant tout solde d'office : la ligne de 21 minutes n'est plus « en cours » ; celle de 19, si.
  b := public.coordonnees_budget();
  reste_avant := (b ->> 'reste_usd')::numeric;
  assert reste_avant = 1 and (b ->> 'depense_usd')::numeric = 3, 'reste avant : 1 (les deux comptées à 1,5) : ' || b::text;
  assert (b ->> 'en_cours')::integer = 1 and (b ->> 'en_cours_usd')::numeric = 1.5, 'budget : seule la ligne de 19 minutes est en cours : ' || b::text;
  assert pg_temp.dans_la_file('essai perime vieux'), 'file : la fiche de 21 minutes est rendue';
  assert not pg_temp.dans_la_file('essai perime jeune'), 'file : la fiche de 19 minutes ne l''est pas';
  assert (select etat from public.architectes_recherches where id = (select id from t_ids where cle = 'vieux')) = 'en_cours', 'pas encore soldée';

  -- Une réservation sur une AUTRE fiche : la ligne de 21 minutes est soldée d'office, au coût réservé.
  j := pg_temp.reserver('essai perime autre', 1);
  assert (j ->> 'accorde')::boolean and (j ->> 'reste_usd')::numeric = 0, 'autre : réservé sur le reste de 1 : ' || j::text;
  select * into r from public.architectes_recherches where id = (select id from t_ids where cle = 'vieux');
  assert r.etat = 'solde' and r.resultat = 'echec' and r.cout_usd = 1.5 and r.cout_reserve_usd = 1.5 and r.solde_le is not null
     and r.erreur = 'Recherche interrompue : soldée d''office après 20 minutes sans solde.', 'vieux : soldé d''office au coût réservé : ' || row_to_json(r)::text;
  assert (select etat from public.architectes_recherches where id = (select id from t_ids where cle = 'jeune')) = 'en_cours', 'jeune : pas touché';
  -- Le dépensé est le même : 3 + 1 ; reste 0.
  b := public.coordonnees_budget();
  assert (b ->> 'depense_usd')::numeric = 4 and (b ->> 'reste_usd')::numeric = 0, 'dépensé inchangé par le solde d''office : ' || b::text;
  -- Solder ensuite la ligne soldée d'office : « déjà soldée ».
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.3)', (select id from t_ids where cle = 'vieux'), 'trouve'))
    = '55000 Cette recherche est déjà soldée.', 'solder après : déjà soldée';
  -- La fiche redevient réservable (refusée ici par le plafond, plus par « déjà en cours ») ; la jeune, toujours en cours.
  j := pg_temp.reserver('essai perime vieux', 1);
  assert j ->> 'raison' = 'plafond_atteint', 'vieux : de nouveau jugé sur le plafond : ' || j::text;
  j := pg_temp.reserver('essai perime jeune', 0.5);
  assert j ->> 'raison' = 'deja_en_cours', 'jeune (19 minutes) : toujours déjà en cours';
end;
$$;
reset role;

-- La fiche soldée d'office se réserve de nouveau quand le plafond le permet.
update public.app_settings set coordonnees_budget_usd = 10 where id;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
begin
  j := pg_temp.reserver('essai perime vieux', 1);
  assert (j ->> 'accorde')::boolean, 'vieux : réservable de nouveau';
  insert into t_ids values ('vieux2', (j ->> 'recherche_id')::uuid);
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. Toutes les fiches ; le ménage à la main ; une ligne périmée pas encore soldée se solde au coût réel.
select pg_temp.vieillir('jeune', 25);
select pg_temp.vieillir('vieux2', 30);
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
  b_avant jsonb;
begin
  -- La ligne « vieux2 » (30 minutes) soldée au coût réel par le code, juste à temps : acceptée (c'est la vérité).
  j := public.coordonnees_solder((select id from t_ids where cle = 'vieux2'), 'rien', 0.2);
  assert (j -> 'recherche' ->> 'cout_usd')::numeric = 0.2 and j -> 'recherche' ->> 'resultat' = 'rien', 'périmée pas encore soldée : coût réel';
  -- Le ménage à la main : la ligne « jeune » (25 minutes maintenant) est soldée, une seule ; le reste et le dépensé sont
  -- exactement les mêmes avant et après.
  b_avant := public.coordonnees_budget();
  assert public.coordonnees_solder_perimees() = 1, 'ménage : une ligne';
  assert (public.coordonnees_budget() ->> 'reste_usd') = (b_avant ->> 'reste_usd')
     and (public.coordonnees_budget() ->> 'depense_usd') = (b_avant ->> 'depense_usd')
     and (public.coordonnees_budget() ->> 'en_cours') = (b_avant ->> 'en_cours'), 'reste, dépensé, en cours : identiques avant et après le solde d''office';
  assert public.coordonnees_solder_perimees() = 0, 'ménage : sans effet la seconde fois';
  assert (select resultat = 'echec' and cout_usd = 1.5 from public.architectes_recherches where id = (select id from t_ids where cle = 'jeune')), 'jeune : soldée d''office';
  assert not exists (select 1 from public.architectes_recherches where etat = 'en_cours' and modele = '[Essai] modèle' and cherche_le < now() - interval '20 minutes'),
    'plus aucune ligne périmée en cours';
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.coordonnees_solder_perimees()$q$) like '42501 %', 'membre : pas de solde d''office';
end;
$$;
reset role;

-- =====================================================================================================================
-- 5. Les vraies fiches.
do $$
begin
  assert (select count(*) from public.architects where name not like '[Essai]%') = (select n from t_avant)
     and (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a where name not like '[Essai]%')
       = (select empreinte from t_avant), 'les vraies fiches';
end;
$$;

rollback;

\echo 'reservations_perimees : tous les essais passent'
