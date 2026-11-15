-- Défaire la migration 20261115140000_nom_court_fs_carrelage (v4.0) : elle n'a fait que poser un nom court là où il
-- était vide (« Carrelage » pour la fiche « FS Carrelage ») ; ce nom court est laissé tel quel (c'est la valeur décidée par le patron,
-- et le script de 20261115100000 retire la colonne entière s'il faut aller plus loin). Seule la ligne de la migration est
-- retirée de supabase_migrations.schema_migrations. Sans effet s'il est passé une seconde fois.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115140000_nom_court_fs_carrelage.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115140000_nom_court_fs_carrelage.sql

begin;

delete from supabase_migrations.schema_migrations where version = '20261115140000';

commit;
