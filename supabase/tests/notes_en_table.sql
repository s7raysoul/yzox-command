-- Essais de la migration 20261117557000 (« La note et sa raison gardées en table ») sur la base locale, sans rien y laisser :
-- tout tourne dans une transaction annulée ; les lignes factices portent « [Essai] » et des identifiants fixes.
--
-- La référence de vérité est la vue notes_par_entreprise_calcul (le calcul d'avant) : après chaque écriture d'une source,
-- la table notes_des_paires lui est égale, ligne pour ligne et colonne pour colonne (écart = 0).
--   0. Structure, droits, RLS.
--   1. La base réelle : la table entière = le calcul de zéro (le contrôle du jour J, relançable n'importe quand).
--   2 à 9. Chaque source : un avis créé, modifié (chaque colonne lue, et une qui ne l'est pas), supprimé ; son analyse
--      créée, modifiée (chaque colonne), déplacée, réécrite en bloc (reanalyze), supprimée, vidée ; une entreprise créée
--      inactive puis active, modifiée (chaque colonne lue), désactivée, supprimée ; un référentiel (une phrase) changé.
--   10. Les droits sous la RLS : l'équipe lit tout, un non-membre rien, personne n'écrit, personne n'appelle le recalcul.
--   11. Le contrôle du matin (notes_verifier) : une table faussée à la main est vue, réparée, puis égale au calcul.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/notes_en_table.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- L'écart entre la table et le calcul, pour des avis et des entreprises (nul : tous) : les lignes de l'une qui ne sont pas
-- dans l'autre, dans les deux sens (les nuls comptent comme égaux).
create function pg_temp.ecart(p_projets uuid[] default null, p_entreprises uuid[] default null) returns bigint language sql as $f$
  with t as (select * from public.notes_des_paires n
             where (p_projets is null or n.project_id = any (p_projets)) and (p_entreprises is null or n.company_id = any (p_entreprises))),
       c as (select * from public.notes_par_entreprise_calcul n
             where (p_projets is null or n.project_id = any (p_projets)) and (p_entreprises is null or n.company_id = any (p_entreprises)))
  select (select count(*) from (select * from t except all select * from c) x) + (select count(*) from (select * from c except all select * from t) y);
$f$;
create function pg_temp.egal(p_quoi text, p_projets uuid[] default null, p_entreprises uuid[] default null) returns void language plpgsql as $f$
declare e bigint := pg_temp.ecart(p_projets, p_entreprises);
begin
  assert e = 0, format('%s : %s lignes d''écart entre la table et le calcul', p_quoi, e);
end;
$f$;

-- =====================================================================================================================
-- 0. Structure, droits, RLS.
do $$
declare
  f text;
begin
  assert to_regclass('public.notes_des_paires') is not null and to_regclass('public.notes_par_entreprise_calcul') is not null, 'table et calcul';
  assert (select relrowsecurity from pg_class where oid = 'public.notes_des_paires'::regclass), 'RLS activée';
  assert (select count(*) from pg_policies where schemaname = 'public' and tablename = 'notes_des_paires') = 1
     and (select cmd from pg_policies where schemaname = 'public' and tablename = 'notes_des_paires') = 'SELECT', 'une seule politique : la lecture';
  assert (select array_agg(a.attname order by a.attnum) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
          where i.indrelid = 'public.notes_des_paires'::regclass and i.indisprimary) = array['project_id', 'company_id']::name[], 'clé primaire';
  assert (select count(*) from pg_constraint where conrelid = 'public.notes_des_paires'::regclass and contype = 'f' and confdeltype = 'c') = 2,
    'clés étrangères en cascade vers les avis et les entreprises';
  assert not has_table_privilege('anon', 'public.notes_des_paires', 'select'), 'anon ne lit pas la table';
  foreach f in array array['authenticated', 'service_role'] loop
    assert has_table_privilege(f, 'public.notes_des_paires', 'select'), f || ' lit la table';
    assert not has_table_privilege(f, 'public.notes_des_paires', 'insert') and not has_table_privilege(f, 'public.notes_des_paires', 'update')
       and not has_table_privilege(f, 'public.notes_des_paires', 'delete') and not has_table_privilege(f, 'public.notes_des_paires', 'truncate'),
      f || ' n''écrit pas la table';
    assert not has_function_privilege(f, 'public.notes_recalculer(uuid[], uuid[])', 'execute'), f || ' n''appelle pas le recalcul';
  end loop;
  assert not has_function_privilege('anon', 'public.notes_recalculer(uuid[], uuid[])', 'execute'), 'anon n''appelle pas le recalcul';
  assert (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""']) from pg_proc p
          where p.oid in ('public.notes_recalculer(uuid[], uuid[])'::regprocedure, 'public.notes_suivre_avis()'::regprocedure,
                          'public.notes_suivre_analyses()'::regprocedure, 'public.notes_suivre_entreprises()'::regprocedure)),
    'fonctions du propriétaire, search_path vide';
  assert (select proconfig from pg_proc where oid = 'public.notes_recalculer(uuid[], uuid[])'::regprocedure)
       = array['search_path=""', 'plan_cache_mode=force_custom_plan'], 'le recalcul : un plan sur mesure à chaque appel';
  assert (select count(*) from pg_trigger where not tgisinternal and tgname like 'notes\_%'
          and tgrelid in ('public.projects'::regclass, 'public.project_analyses'::regclass, 'public.companies'::regclass)) = 11, 'onze déclencheurs';
  assert exists (select 1 from pg_depend d join pg_rewrite r on r.oid = d.objid
                 where r.ev_class = 'public.notes_par_entreprise'::regclass and d.refobjid = 'public.notes_des_paires'::regclass),
    'notes_par_entreprise lit la table';
  assert (select reloptions from pg_class where oid = 'public.notes_par_entreprise'::regclass) = array['security_invoker=true'], 'vue : droits de l''appelant';
end;
$$;

-- =====================================================================================================================
-- 1. La base réelle : la table entière = le calcul de zéro.
select pg_temp.egal('base réelle, tout');
do $$
begin
  assert (select count(*) from public.notes_des_paires)
       = (select count(*) from public.projects) * (select count(*) from public.companies where is_active), 'une ligne par avis et entreprise active';
end;
$$;

-- =====================================================================================================================
-- 2. Un avis créé : ses paires, sans analyse (pas encore lu).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, inquiry_end, lv95_east, lv95_north)
values ('e5b10000-0000-4000-8000-000000000001', 'vd_camac', '[Essai] note 1', 'enquete', 'VD', 'Essaiville', '[Essai] transformation d''une villa',
        (now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 20, 2538000, 1152000),
       ('e5b10000-0000-4000-8000-000000000002', 'simap', '[Essai] note 2', 'appel_offres', 'GE', 'Essaiville', '[Essai] lots de second œuvre',
        (now() at time zone 'Europe/Zurich')::date, null, 2500000, 1118000);
select pg_temp.egal('avis créés', array['e5b10000-0000-4000-8000-000000000001', 'e5b10000-0000-4000-8000-000000000002']::uuid[]);
do $$
begin
  assert (select count(*) from public.notes_des_paires where project_id = 'e5b10000-0000-4000-8000-000000000001')
       = (select count(*) from public.companies where is_active), 'avis créé : une paire par entreprise active';
  assert (select bool_and(motif = 'non_analyse' and note is null) from public.notes_des_paires where project_id = 'e5b10000-0000-4000-8000-000000000001'),
    'avis créé sans analyse : pas encore lu';
end;
$$;

-- =====================================================================================================================
-- 3. Son analyse : créée, puis chaque colonne lue modifiée.
insert into public.project_analyses (project_id, trades, model, work_type, size, summary, is_relevant_work)
values ('e5b10000-0000-4000-8000-000000000001',
        '[{"cfc":"281.6","confidence":"haute","reason":"Carrelage des salles de bains"},{"cfc":"273","confidence":"moyenne","reason":"Menuiseries intérieures"}]',
        '[Essai]', 'transformation', 'moyen', '[Essai] Transformation d''une villa avec salles de bains', true);
select pg_temp.egal('analyse créée', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
do $$
begin
  assert (select count(*) from public.notes_des_paires where project_id = 'e5b10000-0000-4000-8000-000000000001' and note >= 4) >= 2,
    'analyse créée : les métiers cités sont notés';
end;
$$;
update public.project_analyses set trades = '[{"cfc":"214","confidence":"haute","reason":"Charpente neuve"}]' where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : trades', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
update public.project_analyses set work_type = 'construction_neuve' where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : work_type', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
update public.project_analyses set size = 'grand' where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : size', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
update public.project_analyses set summary = '[Essai] Charpente et couverture d''un garage' where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : summary', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
update public.project_analyses set is_relevant_work = false where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : is_relevant_work', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
update public.project_analyses set error = '[Essai] lecture échouée' where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : error', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
update public.project_analyses set error = null, is_relevant_work = true where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : relue', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);
-- Une colonne que la note ne lit pas : rien ne change, la table reste juste.
update public.project_analyses set model = '[Essai] autre modèle' where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse : colonne non lue', array['e5b10000-0000-4000-8000-000000000001']::uuid[]);

-- Déplacée sur un autre avis (deux avis à recalculer), puis supprimée.
update public.project_analyses set project_id = 'e5b10000-0000-4000-8000-000000000002' where project_id = 'e5b10000-0000-4000-8000-000000000001';
select pg_temp.egal('analyse déplacée', array['e5b10000-0000-4000-8000-000000000001', 'e5b10000-0000-4000-8000-000000000002']::uuid[]);
delete from public.project_analyses where project_id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('analyse supprimée', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);

-- =====================================================================================================================
-- 4. La réanalyse en bloc (reanalyze) : des centaines d'analyses réécrites en une instruction.
create temp table t_bloc on commit drop as
  select a.project_id from public.project_analyses a where a.error is null order by md5(a.project_id::text) limit 300;
update public.project_analyses a
set trades = coalesce(a.trades, '[]'::jsonb) || '[{"cfc":"283.4","confidence":"moyenne","reason":"[Essai] faux plafonds"}]'::jsonb
where a.project_id in (select project_id from t_bloc);
select pg_temp.egal('réanalyse en bloc', array(select project_id from t_bloc));

-- =====================================================================================================================
-- 5. Un avis modifié : chaque colonne lue, puis une qui ne l'est pas.
insert into public.project_analyses (project_id, trades, model, work_type, is_relevant_work)
values ('e5b10000-0000-4000-8000-000000000002', '[{"cfc":"271","confidence":"haute","reason":"Plâtrerie"}]', '[Essai]', 'transformation', true);
update public.projects set kind = 'enquete', inquiry_end = (now() at time zone 'Europe/Zurich')::date + 5 where id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('avis : kind', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);
update public.projects set kind = 'appel_offres', inquiry_end = null, offer_deadline = now() + interval '10 days' where id = 'e5b10000-0000-4000-8000-000000000002';
-- Les lots de l'appel d'offres (raw, d'où lots_cfc est calculée).
update public.projects
set raw = '{"detail": {"procurement": {"bkpCodes": [{"code": "271", "label": {"fr": "Plâtrerie"}}, {"code": "281.6", "label": {"fr": "Carrelage"}}]}}}'
where id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('avis : raw (et lots_cfc)', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);
do $$
begin
  assert (select lots_cfc from public.projects where id = 'e5b10000-0000-4000-8000-000000000002') = array['271', '281.6'], 'les lots sont lus';
  assert exists (select 1 from public.notes_des_paires where project_id = 'e5b10000-0000-4000-8000-000000000002' and raison like 'Lot 271 Plâtrerie%'),
    'la raison cite le libellé du lot';
end;
$$;
-- raw seul (les mêmes lots, un autre libellé) : lots_cfc ne change pas, la raison si.
update public.projects
set raw = '{"detail": {"procurement": {"bkpCodes": [{"code": "271", "label": {"fr": "Plâtrerie et peinture"}}, {"code": "281.6", "label": {"fr": "Carrelage"}}]}}}'
where id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('avis : raw seul (libellé d''un lot)', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);
do $$
begin
  assert exists (select 1 from public.notes_des_paires where project_id = 'e5b10000-0000-4000-8000-000000000002' and raison like 'Lot 271 Plâtrerie et peinture%'),
    'le nouveau libellé du lot est dans la raison';
end;
$$;
update public.projects set canton = 'NE' where id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('avis : canton', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);
update public.projects set title = '[Essai] Rénovation d''un immeuble' where id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('avis : title', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);
update public.projects set lv95_east = 2600000, lv95_north = 1200000 where id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('avis : lv95', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);
update public.projects set commune = 'Autreville' where id = 'e5b10000-0000-4000-8000-000000000002';
select pg_temp.egal('avis : colonne non lue', array['e5b10000-0000-4000-8000-000000000002']::uuid[]);

-- =====================================================================================================================
-- 6. Une entreprise : créée inactive, activée, modifiée colonne par colonne, ses métiers, désactivée, supprimée.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active)
values ('e5b10000-0000-4000-8000-0000000000e1', '[Essai] Notes', '[Essai] N', '{211}', '{VD}', false);
do $$
begin
  assert not exists (select 1 from public.notes_des_paires where company_id = 'e5b10000-0000-4000-8000-0000000000e1'), 'inactive : aucune paire';
end;
$$;
select pg_temp.egal('entreprise créée inactive', null, array['e5b10000-0000-4000-8000-0000000000e1']::uuid[]);
update public.companies set is_active = true where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise activée : tout');
do $$
begin
  assert (select count(*) from public.notes_des_paires where company_id = 'e5b10000-0000-4000-8000-0000000000e1') = (select count(*) from public.projects),
    'activée : une paire par avis';
end;
$$;
update public.companies set cantons = '{VD,GE}' where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise : cantons', null, array['e5b10000-0000-4000-8000-0000000000e1']::uuid[]);
update public.companies set radius_km = 5, base_east = 2538000, base_north = 1152000 where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise : rayon et base', null, array['e5b10000-0000-4000-8000-0000000000e1']::uuid[]);
update public.companies set project_sizes = '{petit}' where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise : tailles', null, array['e5b10000-0000-4000-8000-0000000000e1']::uuid[]);
update public.companies set wants_public_tenders = not wants_public_tenders where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise : appels d''offres publics', null, array['e5b10000-0000-4000-8000-0000000000e1']::uuid[]);
-- Ses métiers : les lots d'un appel d'offres se jugent aussi d'après les métiers des autres entreprises actives.
update public.companies set cfc_codes = '{271.1,281}' where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise : métiers, tout');
update public.companies set phone = '021 000 00 00' where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise : colonne non lue', null, array['e5b10000-0000-4000-8000-0000000000e1']::uuid[]);
update public.companies set is_active = false where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise désactivée : tout');
do $$
begin
  assert not exists (select 1 from public.notes_des_paires where company_id = 'e5b10000-0000-4000-8000-0000000000e1'), 'désactivée : plus de paire';
end;
$$;
update public.companies set is_active = true where id = 'e5b10000-0000-4000-8000-0000000000e1';
delete from public.companies where id = 'e5b10000-0000-4000-8000-0000000000e1';
select pg_temp.egal('entreprise supprimée : tout');

-- =====================================================================================================================
-- 7. Un avis supprimé : ses paires partent avec lui.
delete from public.projects where id = 'e5b10000-0000-4000-8000-000000000001';
do $$
begin
  assert not exists (select 1 from public.notes_des_paires where project_id = 'e5b10000-0000-4000-8000-000000000001'), 'avis supprimé : plus de paire';
end;
$$;

-- =====================================================================================================================
-- 8. Un référentiel (une phrase) changé par une migration : la table diverge, le contrôle le voit ; notes_recalculer(null,
-- null), à la fin de cette migration, la remet juste.
do $$
declare
  def text := pg_get_functiondef('public.note_raison(text, text)'::regprocedure);
begin
  assert strpos(def, 'then t.s || ''.''') > 0, 'la phrase à changer';
  execute replace(def, 'then t.s || ''.''', 'then t.s || '' (essai).''');
end;
$$;
do $$
begin
  assert pg_temp.ecart() > 0, 'une phrase changée sans recalcul : le contrôle voit l''écart';
  perform public.notes_recalculer(null, null);
end;
$$;
select pg_temp.egal('phrase changée puis recalcul');

-- =====================================================================================================================
-- 9. Les analyses vidées (truncate) : tout est recalculé.
truncate public.project_analyses;
select pg_temp.egal('analyses vidées : tout');

-- =====================================================================================================================
-- 10. Les droits sous la RLS.
do $$
declare
  membre uuid := (select p.id from public.profiles p where p.role in ('membre', 'admin') order by p.id limit 1);
  total bigint := (select count(*) from public.notes_des_paires);
begin
  assert membre is not null, 'un membre de l''équipe dans la base';
  perform set_config('request.jwt.claims', json_build_object('sub', membre, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert (select count(*) from public.notes_des_paires) = total and (select count(*) from public.notes_par_entreprise) = total, 'l''équipe lit tout';
  begin
    insert into public.notes_des_paires (project_id, company_id) values ('e5b10000-0000-4000-8000-000000000002', (select id from public.companies limit 1));
    assert false, 'l''équipe a écrit dans la table';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.notes_recalculer(null, null);
    assert false, 'l''équipe a appelé le recalcul';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims', '{"sub":"e5b10000-0000-4000-8000-00000000a0a0","role":"authenticated"}', true);
  assert (select count(*) from public.notes_des_paires) = 0 and (select count(*) from public.notes_par_entreprise) = 0, 'un non-membre ne lit rien';
  reset role;
  set local role service_role;
  assert (select count(*) from public.notes_des_paires) = total, 'la clé de service lit tout';
  begin
    delete from public.notes_des_paires;
    assert false, 'la clé de service a écrit dans la table';
  exception when insufficient_privilege then null;
  end;
  reset role;
end;
$$;

-- =====================================================================================================================
-- 11. Le contrôle du matin (notes_verifier) : la clé de service seulement ; sans écart, rien ; une note faussée à la main
-- (droit du propriétaire, comme une migration qui aurait changé une phrase sans recalculer) : vue, réparée, puis 0.
do $$
declare
  r jsonb;
begin
  assert has_function_privilege('service_role', 'public.notes_verifier()', 'execute'), 'la clé de service appelle le contrôle';
  assert not has_function_privilege('authenticated', 'public.notes_verifier()', 'execute')
     and not has_function_privilege('anon', 'public.notes_verifier()', 'execute'), 'ni l''équipe ni anon';
  assert (select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.notes_verifier()'::regprocedure),
    'contrôle : droits du propriétaire, search_path vide';
  set local role service_role;
  r := public.notes_verifier();
  assert r = jsonb_build_object('ecarts', 0, 'repare', false, 'paires', (select count(*) from public.notes_des_paires)), format('sans écart : %s', r);
  reset role;
  -- Faussé à la main : une raison réécrite, une paire en moins, une paire en trop (une entreprise inactive).
  update public.notes_des_paires set raison = '[Essai] raison faussée'
  where (project_id, company_id) = (select project_id, company_id from public.notes_des_paires order by project_id, company_id limit 1);
  delete from public.notes_des_paires
  where (project_id, company_id) = (select project_id, company_id from public.notes_des_paires order by project_id desc, company_id limit 1);
  insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active)
  values ('e5b10000-0000-4000-8000-0000000000e9', '[Essai] Inactive', '[Essai] I', '{211}', '{VD}', false);
  insert into public.notes_des_paires (project_id, company_id, note, motif, raison)
  values ((select id from public.projects order by id limit 1), 'e5b10000-0000-4000-8000-0000000000e9', 5, 'metier_exact', '[Essai] en trop');
  assert pg_temp.ecart() = 4, format('trois fautes : %s lignes d''écart (une différente compte deux fois)', pg_temp.ecart());
  set local role service_role;
  r := public.notes_verifier();
  reset role;
  assert (r ->> 'ecarts')::int = 3 and (r ->> 'repare')::boolean, format('faussé : vu et réparé (%s)', r);
  assert pg_temp.ecart() = 0, 'après la réparation : table = calcul';
  set local role service_role;
  r := public.notes_verifier();
  reset role;
  assert (r ->> 'ecarts')::int = 0 and not (r ->> 'repare')::boolean, format('puis plus rien : %s', r);
end;
$$;

select pg_temp.egal('à la fin, tout');
select 'notes_en_table : tous les essais passent';
rollback;
