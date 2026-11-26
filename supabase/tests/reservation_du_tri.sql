-- Essais de la migration 20261127100000 (« la réservation du tri ») sur la base locale, sans rien y laisser : tout tourne
-- dans une transaction annulée ; les avis factices portent « [Essai] » et des identifiants fixes. Une seule session : la
-- vraie concurrence (deux connexions en même temps, l'attente du verrou) se vérifie avec
-- supabase/tests/reservation_du_tri_verrous.sh.
--   1. La forme : table, RLS, droits ; fonctions security invoker, volatiles, search_path vide, lock_timeout ; la clé de
--      service seule ; hors de la file commune.
--   2. Deux prises ne se recoupent jamais ; l'ordre et la limite de projects_to_analyze ; une tâche ne reprend pas ce
--      qu'elle tient déjà.
--   3. Un avis déjà analysé n'est jamais rendu, réservé ou non, expiré ou non ; sa réservation est effacée au ménage.
--   4. Une réservation expirée se reprend ; elle dure 15 minutes.
--   5. Une réservation rendue se reprend tout de suite ; une tâche ne rend jamais celles d'une autre.
--   6. Le filtre des sources ; les paramètres refusés (22023).
--   7. L'avis supprimé emporte sa réservation.
--   8. Les droits sous les rôles de l'API : anon et authenticated refusés, service_role servi.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/reservation_du_tri.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  f record;
begin
  assert to_regclass('public.analyse_reservations') is not null, '1 : table absente';
  assert (select relrowsecurity from pg_class where oid = 'public.analyse_reservations'::regclass), '1 : RLS activée';
  assert not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'analyse_reservations'), '1 : aucune règle';
  assert not has_table_privilege('anon', 'public.analyse_reservations', 'select,insert,update,delete'), '1 : anon sans droit';
  assert not has_table_privilege('authenticated', 'public.analyse_reservations', 'select,insert,update,delete'), '1 : authenticated sans droit';
  assert has_table_privilege('service_role', 'public.analyse_reservations', 'select,insert,delete'), '1 : service_role lit, écrit, efface';
  assert not has_table_privilege('service_role', 'public.analyse_reservations', 'truncate'), '1 : service_role sans truncate';

  for f in
    select p.oid, p.oid::regprocedure::text as nom, p.prosecdef, p.provolatile, p.proconfig
    from pg_proc p
    where p.oid in ('public.analyse_reserver(uuid, integer, text[])'::regprocedure, 'public.analyse_rendre(uuid, uuid[])'::regprocedure)
  loop
    assert not f.prosecdef, '1 : ' || f.nom || ' security invoker';
    assert f.provolatile = 'v', '1 : ' || f.nom || ' volatile (appelée en écriture par l''API)';
    assert f.proconfig @> array['search_path=""', 'lock_timeout=5s'], format('1 : %s réglages %s', f.nom, f.proconfig);
    assert has_function_privilege('service_role', f.oid, 'execute'), '1 : ' || f.nom || ' pour service_role';
    assert not has_function_privilege('anon', f.oid, 'execute'), '1 : ' || f.nom || ' fermée à anon';
    assert not has_function_privilege('authenticated', f.oid, 'execute'), '1 : ' || f.nom || ' fermée à authenticated';
    assert not exists (select 1 from pg_proc pr, aclexplode(pr.proacl) a where pr.oid = f.oid and a.grantee = 0), '1 : ' || f.nom || ' sans droit pour public';
  end loop;
  assert (select prorettype = 'public.projects'::regtype and proretset from pg_proc where oid = 'public.analyse_reserver(uuid, integer, text[])'::regprocedure),
    '1 : analyse_reserver rend des lignes de projects';
  -- Légère : hors de la file commune (le crochet la laisse passer).
  assert position('analyse_' in (select prosrc from pg_proc where oid = 'public.file_commune()'::regprocedure)) = 0, '1 : hors de la file commune';
end $$;

-- =====================================================================================================================
-- Les avis déjà sans analyse sur cette base (il n'y en a d'ordinaire aucun) sont tenus par une tâche témoin : les essais ne
-- voient que les avis factices.
do $$
declare
  n integer;
begin
  loop
    select count(*) into n from public.analyse_reserver('bbbbbbbb-0000-4000-8000-000000000000', 1000);
    exit when n = 0;
  end loop;
end $$;

insert into public.projects (id, source, source_ref, kind, canton, title, published_on) values
  ('eeeeeeee-0000-4000-8000-000000000001', 'simap',    '[Essai] réservation 1', 'appel_offres', 'VD', '[Essai] réservation 1', '2099-01-08'),
  ('eeeeeeee-0000-4000-8000-000000000002', 'vd_camac', '[Essai] réservation 2', 'enquete',      'VD', '[Essai] réservation 2', '2099-01-07'),
  ('eeeeeeee-0000-4000-8000-000000000003', 'simap',    '[Essai] réservation 3', 'appel_offres', 'VD', '[Essai] réservation 3', '2099-01-06'),
  ('eeeeeeee-0000-4000-8000-000000000004', 'vd_camac', '[Essai] réservation 4', 'enquete',      'VD', '[Essai] réservation 4', '2099-01-05'),
  ('eeeeeeee-0000-4000-8000-000000000005', 'simap',    '[Essai] réservation 5', 'appel_offres', 'VD', '[Essai] réservation 5', '2099-01-04'),
  ('eeeeeeee-0000-4000-8000-000000000006', 'ge_sitg',  '[Essai] réservation 6', 'enquete',      'GE', '[Essai] réservation 6', '2099-01-03'),
  ('eeeeeeee-0000-4000-8000-000000000007', 'simap',    '[Essai] réservation 7', 'appel_offres', 'VD', '[Essai] réservation 7', null),
  ('eeeeeeee-0000-4000-8000-000000000008', 'vd_camac', '[Essai] réservation 8', 'enquete',      'VD', '[Essai] réservation 8', '2099-01-02');

-- Une prise : les numéros des avis rendus, dans l'ordre rendu (le dernier chiffre de l'identifiant).
create function pg_temp.prise(p_tache text, p_limite integer, p_sources text[] default null) returns text language sql as $f$
  -- with ordinality numérote les lignes dans l'ordre où la fonction les rend.
  select coalesce(string_agg(right(r.id::text, 1), ',' order by r.ordinality), '')
  from public.analyse_reserver(('aaaaaaaa-0000-4000-8000-00000000000' || p_tache)::uuid, p_limite, p_sources) with ordinality as r
$f$;
create function pg_temp.tache(p text) returns uuid language sql as $f$ select ('aaaaaaaa-0000-4000-8000-00000000000' || p)::uuid $f$;
create function pg_temp.avis(n integer) returns uuid language sql as $f$ select ('eeeeeeee-0000-4000-8000-00000000000' || n)::uuid $f$;
create function pg_temp.tient(n integer) returns text language sql as $f$
  select coalesce((select right(r.tache::text, 1) from public.analyse_reservations r where r.project_id = pg_temp.avis(n)), '-')
$f$;

-- =====================================================================================================================
-- 2. Deux prises ne se recoupent jamais ; l'ordre (published_on desc nulls last) et la limite.
do $$
declare
  v text;
begin
  -- La vue d'avant rend ces avis dans cet ordre-là (référence) : 1, 2, 3, 4, 5, 6, 8, puis 7 (sans date).
  select string_agg(right(id::text, 1), ',' order by published_on desc nulls last, id) into v
  from public.projects_to_analyze where source_ref like '[Essai] réservation %';
  assert v = '1,2,3,4,5,6,8,7', '2 : référence ' || v;

  v := pg_temp.prise('1', 3);
  assert v = '1,2,3', '2 : A reçoit les trois plus récents (' || v || ')';
  v := pg_temp.prise('2', 3);
  assert v = '4,5,6', '2 : B reçoit les trois suivants, aucun de A (' || v || ')';
  v := pg_temp.prise('1', 10);
  assert v = '8,7', '2 : A ne reprend pas ce qu''il tient, il reçoit le reste (' || v || ')';
  v := pg_temp.prise('3', 10);
  assert v = '', '2 : C ne reçoit rien, tout est tenu (' || v || ')';
  assert (select count(*) from public.analyse_reservations where project_id in (select id from public.projects where source_ref like '[Essai] réservation %')) = 8,
    '2 : une réservation par avis';
end $$;

-- =====================================================================================================================
-- 3. Un avis déjà analysé n'est jamais rendu.
insert into public.project_analyses (project_id, model, error) values
  (pg_temp.avis(5), '[Essai]', '[Essai] réservation'),
  (pg_temp.avis(6), '[Essai]', '[Essai] réservation');
-- L'avis 5 : sa réservation expirée ; l'avis 6 : sa réservation toujours valable.
update public.analyse_reservations set prise_le = clock_timestamp() - interval '20 minutes', expire_le = clock_timestamp() - interval '5 minutes'
where project_id = pg_temp.avis(5);
do $$
declare
  v text;
begin
  v := pg_temp.prise('3', 10);
  assert v = '', '3 : analysés, ni l''avis 5 (réservation expirée) ni l''avis 6 ne sont rendus (' || v || ')';
  assert pg_temp.tient(5) = '-' and pg_temp.tient(6) = '-', '3 : leurs réservations, sans effet, sont effacées au ménage';
  v := pg_temp.prise('3', 10, array['simap', 'ge_sitg']);
  assert v = '', '3 : même filtrés par leur source (' || v || ')';
end $$;

-- =====================================================================================================================
-- 4. Une réservation expirée se reprend ; elle dure 15 minutes.
do $$
declare
  v text;
begin
  assert (select bool_and(expire_le - prise_le = interval '15 minutes') from public.analyse_reservations), '4 : 15 minutes après la prise';
  assert (select bool_and(prise_le <= clock_timestamp() and prise_le > clock_timestamp() - interval '1 minute')
          from public.analyse_reservations where tache in (pg_temp.tache('1'), pg_temp.tache('2'))), '4 : prise à l''heure de la base';
  update public.analyse_reservations set prise_le = clock_timestamp() - interval '16 minutes', expire_le = clock_timestamp() - interval '1 minute'
  where project_id = pg_temp.avis(4);
  -- Encore valable trente secondes : non repris.
  update public.analyse_reservations set prise_le = clock_timestamp() - interval '14 minutes 30 seconds', expire_le = clock_timestamp() + interval '30 seconds'
  where project_id = pg_temp.avis(3);
  v := pg_temp.prise('3', 10);
  assert v = '4', '4 : C reprend l''avis 4 expiré, pas l''avis 3 encore tenu (' || v || ')';
  assert pg_temp.tient(4) = '3' and pg_temp.tient(3) = '1', '4 : l''avis 4 est à C, l''avis 3 toujours à A';
  assert (select expire_le > clock_timestamp() + interval '14 minutes' from public.analyse_reservations where project_id = pg_temp.avis(4)), '4 : nouvelle expiration';
end $$;

-- =====================================================================================================================
-- 5. Une réservation rendue se reprend tout de suite ; une tâche ne rend jamais celles d'une autre.
do $$
declare
  v text;
  n integer;
begin
  n := public.analyse_rendre(pg_temp.tache('1'), array[pg_temp.avis(2)]);
  assert n = 1, '5 : A rend l''avis 2 (' || n || ')';
  v := pg_temp.prise('4', 1);
  assert v = '2', '5 : D le reprend aussitôt (' || v || ')';
  n := public.analyse_rendre(pg_temp.tache('1'), array[pg_temp.avis(4), pg_temp.avis(2)]);
  assert n = 0, '5 : A ne rend ni l''avis 4 (à C) ni l''avis 2 (à D) (' || n || ')';
  assert pg_temp.tient(4) = '3' and pg_temp.tient(2) = '4', '5 : toujours tenus par C et D';
  n := public.analyse_rendre(pg_temp.tache('1'));
  assert n = 4, '5 : A rend tout ce qu''il tient : 1, 3, 7, 8 (' || n || ')';
  n := public.analyse_rendre(pg_temp.tache('1'));
  assert n = 0, '5 : rendre deux fois ne rend rien de plus';
  v := pg_temp.prise('4', 10);
  assert v = '1,3,8,7', '5 : D reprend tout de suite les avis rendus, dans l''ordre (' || v || ')';
  n := public.analyse_rendre(pg_temp.tache('9'));
  assert n = 0, '5 : une tâche qui ne tient rien ne rend rien';
end $$;

-- =====================================================================================================================
-- 6. Le filtre des sources ; les paramètres refusés.
do $$
declare
  v text;
begin
  perform public.analyse_rendre(pg_temp.tache('4'));
  perform public.analyse_rendre(pg_temp.tache('3'));
  v := pg_temp.prise('5', 10, array['simap']);
  assert v = '1,3,7', '6 : simap seulement (' || v || ')';
  v := pg_temp.prise('6', 10, array['vd_camac', 'ge_sitg']);
  assert v = '2,4,8', '6 : Vaud et Genève (l''avis 6 est analysé) (' || v || ')';
  v := pg_temp.prise('7', 10, array[]::text[]);
  assert v = '', '6 : aucune source, aucun avis';
  perform public.analyse_rendre(pg_temp.tache('5'));
  v := pg_temp.prise('7', 2);
  assert v = '1,3', '6 : la limite (' || v || ')';

  begin perform public.analyse_reserver(null, 10); assert false, '6 : tâche nulle';
  exception when invalid_parameter_value then null; end;
  begin perform public.analyse_reserver(pg_temp.tache('7'), 0); assert false, '6 : limite 0';
  exception when invalid_parameter_value then null; end;
  begin perform public.analyse_reserver(pg_temp.tache('7'), 1001); assert false, '6 : limite 1001';
  exception when invalid_parameter_value then null; end;
  begin perform public.analyse_reserver(pg_temp.tache('7'), null); assert false, '6 : limite nulle';
  exception when invalid_parameter_value then null; end;
  begin perform public.analyse_rendre(null); assert false, '6 : rendre sans tâche';
  exception when invalid_parameter_value then null; end;
end $$;

-- =====================================================================================================================
-- 7. L'avis supprimé emporte sa réservation.
delete from public.projects where id = pg_temp.avis(1);
do $$ begin
  assert pg_temp.tient(1) = '-', '7 : réservation partie avec l''avis';
end $$;

-- =====================================================================================================================
-- 8. Les droits sous les rôles de l'API.
set local role anon;
do $$ begin
  begin perform public.analyse_reserver('aaaaaaaa-0000-4000-8000-000000000008', 10); assert false, '8 : anon réserve';
  exception when insufficient_privilege then null; end;
  begin perform public.analyse_rendre('aaaaaaaa-0000-4000-8000-000000000007'); assert false, '8 : anon rend';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.analyse_reservations; assert false, '8 : anon lit les réservations';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role authenticated;
do $$ begin
  begin perform public.analyse_reserver('aaaaaaaa-0000-4000-8000-000000000008', 10); assert false, '8 : authenticated réserve';
  exception when insufficient_privilege then null; end;
  begin perform public.analyse_rendre('aaaaaaaa-0000-4000-8000-000000000007'); assert false, '8 : authenticated rend';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.analyse_reservations; assert false, '8 : authenticated lit les réservations';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
do $$
declare
  v text;
  n integer;
begin
  n := public.analyse_rendre('aaaaaaaa-0000-4000-8000-000000000007');
  assert n = 1, '8 : la clé de service rend (l''avis 3 ; l''avis 1 est parti) (' || n || ')';
  select string_agg(right(r.id::text, 1), ',' order by r.ordinality) into v
  from public.analyse_reserver('aaaaaaaa-0000-4000-8000-000000000008', 10, array['simap']) with ordinality as r;
  assert v = '3,7', '8 : la clé de service réserve (' || v || ')';
end $$;
reset role;

rollback;

\echo 'reservation_du_tri : tous les essais passent'
