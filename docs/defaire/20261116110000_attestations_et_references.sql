-- Défaire la migration 20261116110000_attestations_et_references (lot 4), en une seule transaction : les lectures des
-- attestations (attestations_demandees, attestations_de, attestations_a_renouveler) et la table company_references sont
-- retirées (les références rangées sont perdues : les relever avant si besoin) ; puis la migration quitte
-- supabase_migrations.schema_migrations. company_documents (les attestations elles-mêmes) n'est pas touchée.
--
-- Ordre : après 20261116130000 et 20261116120000 (défaites d'abord), avant 20261116100000.
-- Quand : après avoir remis le code qui n'appelle plus ces lectures ni la table company_references.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261116110000_attestations_et_references.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261116110000_attestations_et_references.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261116110000') then
    raise exception 'une migration plus récente que 20261116110000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261116110000') then
    raise exception 'la migration 20261116110000 n''est pas en place : rien à défaire';
  end if;
  -- Ce qui sera perdu : affiché avant (les attestations elles-mêmes restent).
  raise notice 'références de chantiers (perdues) : %', (select count(*) from public.company_references);
end;
$$;

drop table public.company_references;
drop function public.attestations_a_renouveler(uuid[], date);
drop function public.attestations_de(uuid, date);
drop function public.attestations_demandees();

delete from supabase_migrations.schema_migrations where version = '20261116110000';

commit;
