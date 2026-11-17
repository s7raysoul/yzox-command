-- Défaire la migration 20261115170000_collecte_du_matin (v4.0), en une seule transaction : retrait de la fonction
-- regler_collecte_du_matin, du déclencheur, de sa fonction et des trois colonnes de l'interrupteur de la collecte du matin,
-- puis de la migration dans supabase_migrations.schema_migrations. Ce qui se perd : la position de l'interrupteur et son dernier changement ; sans
-- elles, la tâche du matin repart sans condition (comportement d'avant).
--
-- Ordre pour défaire toute la v4.0 : 20261115180000, puis ce script, puis 20261115160000, 20261115150000, 20261115140000,
-- 20261115120000, 20261115110000, 20261115100000. Lancé quand une migration plus récente est en place, il s'arrête sur une
-- erreur claire, sans rien changer.
--
-- Quand : seulement APRÈS avoir republié un code qui ne lit ni n'écrit ces colonnes (docs/deploiement.md, « Défaire ») :
-- sinon la tâche du matin et les Réglages tomberaient en erreur (colonne inconnue).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115170000_collecte_du_matin.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115170000_collecte_du_matin.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il ne change rien.

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115170000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115170000') then
    raise exception 'une migration plus récente que 20261115170000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115170000') then
    raise exception '20261115170000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115170000') then
    raise exception 'une migration plus récente que 20261115170000 est en place : défaites-la d''abord';
  end if;
end;
$$;

drop function if exists public.regler_collecte_du_matin(boolean, uuid);
drop trigger if exists app_settings_collecte_changee on public.app_settings;
drop function if exists public.app_settings_collecte_changee();
alter table public.app_settings
  drop column if exists daily_collect_changed_by,
  drop column if exists daily_collect_changed_at,
  drop column if exists daily_collect_enabled;

delete from supabase_migrations.schema_migrations where version = '20261115170000';

commit;
