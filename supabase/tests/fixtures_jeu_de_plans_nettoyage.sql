-- Retire les données factices des essais de bout en bout du Jeu de plans (fixtures_jeu_de_plans.sql) et tout ce que les
-- essais ont écrit dessus : relances, PDF envoyés, jetons, preuves d'acceptation, brouillons, messages communs, décisions
-- du tri (suppressions en cascade depuis les devis et les projets « [Essai] »).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -1 -v ON_ERROR_STOP=1 < supabase/tests/fixtures_jeu_de_plans_nettoyage.sql
--
-- Les lignes de project_places des projets réels écrites pendant les essais (données publiques de geo.admin.ch, dont celle
-- de Crissier) sont gardées : décision du chef de projet, elles évitent une nouvelle lecture des services publics.

\set ON_ERROR_STOP on

create temp table t_removed (what text, n int) on commit drop;

with gone as (
  delete from public.quotes
  where id in ('e5a30000-0000-4000-8000-000000000101', 'e5a30000-0000-4000-8000-000000000102', 'e5a30000-0000-4000-8000-000000000103')
    -- Copies et variantes créées depuis les devis factices pendant les essais.
    or (title like '[Essai]%' and company_id = 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631')
  returning 1
)
insert into t_removed select 'devis', count(*) from gone;

with gone as (
  delete from public.projects
  where id in ('e5a30000-0000-4000-8000-000000000301', 'e5a30000-0000-4000-8000-000000000302')
  returning 1
)
insert into t_removed select 'projets', count(*) from gone;

do $$
begin
  assert not exists (select 1 from public.quotes where id::text like 'e5a30000-%'), 'devis factices retirés';
  assert not exists (select 1 from public.projects where id::text like 'e5a30000-%'), 'projets factices retirés';
  assert not exists (select 1 from public.offer_drafts where id::text like 'e5a30000-%' or project_id::text like 'e5a30000-%'), 'brouillons factices retirés';
  assert not exists (select 1 from public.follow_ups where id::text like 'e5a30000-%'), 'relance factice retirée';
end;
$$;

select string_agg(what || ' : ' || n, ', ') as retires from t_removed;
