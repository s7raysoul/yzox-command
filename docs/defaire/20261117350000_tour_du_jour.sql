-- Défaire la migration 20261117350000_tour_du_jour (lot 6), en une seule transaction : la lecture tour_du_jour est
-- retirée ; puis la migration quitte supabase_migrations.schema_migrations.
--
-- Rien n'est perdu (une lecture, aucune donnée). Quand : après avoir remis le code d'avant (celui qui ne lit pas
-- tour_du_jour : l'accueil et l'écran du tour relisent alors lireAujourdhui). Ordre : avant les migrations plus anciennes
-- (voir la note de mise en ligne).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117350000_tour_du_jour.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117350000_tour_du_jour.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117350000') then
    raise exception 'une migration plus récente que 20261117350000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117350000') then
    raise exception 'la migration 20261117350000 n''est pas en place : rien à défaire';
  end if;
  raise notice 'aucune donnée perdue : une lecture retirée';
end;
$$;

drop function public.tour_du_jour(uuid[], integer, integer);

delete from supabase_migrations.schema_migrations where version = '20261117350000';

commit;
