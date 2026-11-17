-- Défaire la migration 20261115200000_gestes_du_jour (v4.0), en une seule transaction : retrait de la fonction
-- tri_gestes_du_jour, puis de la migration dans supabase_migrations.schema_migrations. Aucune donnée n'avait été écrite.
--
-- Ordre pour défaire toute la v4.0 : 20261115260000, 20261115250000, 20261115240000, 20261115230000, 20261115220000, 20261115210000, puis ce script, puis 20261115190000, 20261115180000, 20261115170000,
-- 20261115160000, 20261115150000, 20261115140000, 20261115120000, 20261115110000, 20261115100000. Lancé quand une
-- migration plus récente est en place, il s'arrête sur une erreur claire, sans rien changer.
--
-- Quand : seulement APRÈS avoir republié un code qui n'appelle pas tri_gestes_du_jour.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115200000_gestes_du_jour.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115200000_gestes_du_jour.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il ne change rien.

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115200000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115200000') then
    raise exception 'une migration plus récente que 20261115200000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115200000') then
    raise exception '20261115200000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115200000') then
    raise exception 'une migration plus récente que 20261115200000 est en place : défaites-la d''abord';
  end if;
end;
$$;

drop function if exists public.tri_gestes_du_jour(date, uuid);

delete from supabase_migrations.schema_migrations where version = '20261115200000';

commit;
