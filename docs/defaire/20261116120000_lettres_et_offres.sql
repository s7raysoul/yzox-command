-- Défaire la migration 20261116120000_lettres_et_offres (lot 4), en une seule transaction : la lecture de la carte
-- « Vos lettres et offres » (lettres_et_offres) est retirée ; puis la migration quitte supabase_migrations.schema_migrations.
-- Aucune donnée n'avait été écrite.
--
-- Ordre : après 20261116130000 (défaite d'abord), puis 20261116110000 et 20261116100000.
-- Quand : après avoir remis le code qui n'appelle plus lettres_et_offres.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261116120000_lettres_et_offres.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261116120000_lettres_et_offres.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261116120000') then
    raise exception 'une migration plus récente que 20261116120000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261116120000') then
    raise exception 'la migration 20261116120000 n''est pas en place : rien à défaire';
  end if;
  raise notice 'aucune donnée perdue : seule la lecture lettres_et_offres est retirée';
end;
$$;

drop function public.lettres_et_offres(uuid[]);

delete from supabase_migrations.schema_migrations where version = '20261116120000';

commit;
