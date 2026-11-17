-- Défaire la migration 20261117430000_plans_un_seul_devis (lot 5), en une seule transaction : l'index unique partiel
-- quotes_plans_folder_key disparaît (seule reste la vérification du code, PLANS_DEJA_LUS) ; puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Rien n'est perdu (un index). Ordre : d'abord (la plus récente), puis 20261117420000. Quand : à tout moment ; le code qui
-- traduit le 23505 en « Ces plans sont déjà en cours de lecture… » ne le reçoit plus, sa propre vérification reste.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117430000_plans_un_seul_devis.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117430000_plans_un_seul_devis.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117430000') then
    raise exception 'une migration plus récente que 20261117430000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117430000') then
    raise exception '20261117430000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

drop index if exists public.quotes_plans_folder_key;
delete from supabase_migrations.schema_migrations where version = '20261117430000';

commit;
