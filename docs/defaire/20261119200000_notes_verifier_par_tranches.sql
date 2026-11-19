-- Défaire la migration 20261119200000_notes_verifier_par_tranches, en une seule transaction : la fonction
-- public.notes_verifier_tranche(integer, integer) est retirée, puis la migration quitte
-- supabase_migrations.schema_migrations. Rien d'autre ne change : notes_verifier(), la table notes_des_paires et le calcul
-- restent tels quels ; aucune note n'est touchée. Ordre : après toute migration plus récente défaite. Le code qui appelle
-- notes_verifier_tranche (la tâche du matin) doit être retiré avant, ou il échouera (« function … does not exist ») et le
-- contrôle du matin dira « impossible ».
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261119200000_notes_verifier_par_tranches.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261119200000_notes_verifier_par_tranches.sql
--
-- Aucune méta-commande psql : passe tel quel dans SQL Editor. Une erreur annule tout ; passé une seconde fois, il s'arrête
-- sans rien changer (« 20261119200000 n'est pas en place »).

begin;
set local lock_timeout = '5s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261119200000') then
    raise exception 'une migration plus récente que 20261119200000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261119200000') then
    raise exception '20261119200000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

drop function public.notes_verifier_tranche(integer, integer);

delete from supabase_migrations.schema_migrations where version = '20261119200000';

commit;
