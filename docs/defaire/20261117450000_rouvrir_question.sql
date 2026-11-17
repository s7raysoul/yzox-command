-- Défaire la migration 20261117450000_rouvrir_question (lot 5), en une seule transaction : la fonction rouvrir_question
-- disparaît ; puis la migration quitte supabase_migrations.schema_migrations.
--
-- Rien n'est perdu (une fonction). Ordre : d'abord (la plus récente), puis 20261117440000. Quand : après avoir remis le code
-- d'avant (celui qui rouvre puis relit), ou avec lui : le code qui appelle rouvrir_question recevrait une erreur.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117450000_rouvrir_question.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117450000_rouvrir_question.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117450000') then
    raise exception 'une migration plus récente que 20261117450000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117450000') then
    raise exception '20261117450000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

drop function if exists public.rouvrir_question(uuid, timestamptz);
delete from supabase_migrations.schema_migrations where version = '20261117450000';

commit;
