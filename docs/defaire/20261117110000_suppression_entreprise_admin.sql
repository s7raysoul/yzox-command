-- Défaire la migration 20261117110000_suppression_entreprise_admin (lot 10), en une seule transaction : la règle
-- « Administrateurs : suppression des entreprises » redevient « Équipe : suppression des entreprises » (tout membre de
-- l'équipe peut de nouveau supprimer une entreprise par l'API) ; puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Perdu : rien (aucune donnée). Ordre : en premier, avant docs/defaire/20261117100000_adresse_des_devis.sql.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117110000_suppression_entreprise_admin.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117110000_suppression_entreprise_admin.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117110000') then
    raise exception 'une migration plus récente que 20261117110000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117110000') then
    raise exception 'la migration 20261117110000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

drop policy "Administrateurs : suppression des entreprises" on public.companies;
create policy "Équipe : suppression des entreprises" on public.companies
  for delete to authenticated using ((select public.is_team_member()));

delete from supabase_migrations.schema_migrations where version = '20261117110000';

commit;

notify pgrst, 'reload schema';
