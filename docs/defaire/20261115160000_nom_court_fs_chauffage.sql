-- Défaire la migration 20261115160000_nom_court_fs_chauffage (v4.0) : elle n'a fait que poser un nom court vide
-- (« Chauffage » pour la fiche « FS Sanitaire et Chauffage ») ; ce nom court est laissé tel quel (c'est la valeur décidée
-- par le patron, et le script de 20261115100000 retire la colonne entière s'il faut aller plus loin). Seule la ligne de la
-- migration est retirée de supabase_migrations.schema_migrations. Passé une seconde fois, il s'arrête sans rien changer.
--
-- Ordre pour défaire toute la v4.0 : 20261115180000, 20261115170000, puis ce script, puis 20261115150000, 20261115140000,
-- 20261115120000, 20261115110000, 20261115100000.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115160000_nom_court_fs_chauffage.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115160000_nom_court_fs_chauffage.sql

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115160000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115160000') then
    raise exception 'une migration plus récente que 20261115160000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115160000') then
    raise exception '20261115160000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

delete from supabase_migrations.schema_migrations where version = '20261115160000';

commit;
