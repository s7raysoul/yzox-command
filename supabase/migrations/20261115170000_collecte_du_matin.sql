-- Collecte du matin activable (demande du patron du 15.11.2026) : l'interrupteur de la tâche « daily », dans la ligne unique
-- de app_settings, avec la date et l'auteur de son dernier changement (« Collecte arrêtée depuis le … par … »).
--
--   - daily_collect_enabled : vrai par défaut, aussi pour la ligne existante : rien ne change à la mise en ligne tant que
--     personne n'y touche ;
--   - daily_collect_changed_at, daily_collect_changed_by : nuls tant que l'interrupteur n'a jamais changé. Un déclencheur
--     les pose à chaque changement de valeur (et seulement alors) : la date est celle de la base ; l'auteur est celui que
--     l'écriture donne (le client admin, seul à écrire cette table, doit le passer : il n'a pas d'utilisateur connecté),
--     sinon l'utilisateur connecté, sinon nul.
--
-- Mêmes règles d'accès que le reste de la table : aucune règle pour l'équipe ni les visiteurs (lue et écrite seulement
-- avec la clé de service, comme les réglages du récapitulatif, src/digest/settings.ts). Le code en ligne (v3.5) et celui
-- de refonte-v4 ne lisent pas ces colonnes : ils ne voient aucune différence. Aucune donnée n'est réécrite (la valeur par
-- défaut remplit la ligne existante).
--
-- Défaire la v4.0 : ce script d'abord (docs/defaire/20261115170000_collecte_du_matin.sql), puis 20261115160000,
-- 20261115150000, 20261115140000, 20261115120000, 20261115110000, 20261115100000.

alter table public.app_settings
  add column daily_collect_enabled boolean not null default true,
  add column daily_collect_changed_at timestamptz,
  add column daily_collect_changed_by uuid references auth.users (id) on delete set null;

comment on column public.app_settings.daily_collect_enabled is
  'Collecte automatique de chaque matin (tâche daily) : vrai, elle part ; faux, arrêtée depuis les Réglages.';
comment on column public.app_settings.daily_collect_changed_at is
  'Dernier changement de daily_collect_enabled (posé par le déclencheur) ; nul s''il n''a jamais changé.';
comment on column public.app_settings.daily_collect_changed_by is
  'Auteur du dernier changement de daily_collect_enabled (donné par l''écriture, sinon l''utilisateur connecté).';

-- Date et auteur du dernier changement, posés seulement quand la valeur change.
create function public.app_settings_collecte_changee()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.daily_collect_enabled is distinct from true then
      new.daily_collect_changed_at := now();
      new.daily_collect_changed_by := coalesce(new.daily_collect_changed_by, (select auth.uid()));
    else
      new.daily_collect_changed_at := null;
      new.daily_collect_changed_by := null;
    end if;
  elsif new.daily_collect_enabled is distinct from old.daily_collect_enabled then
    new.daily_collect_changed_at := now();
    -- L'auteur donné par cette écriture, sinon l'utilisateur connecté (jamais l'auteur du changement d'avant).
    if new.daily_collect_changed_by is not distinct from old.daily_collect_changed_by then
      new.daily_collect_changed_by := (select auth.uid());
    end if;
  else
    -- Valeur inchangée : la date et l'auteur du dernier vrai changement restent.
    new.daily_collect_changed_at := old.daily_collect_changed_at;
    new.daily_collect_changed_by := old.daily_collect_changed_by;
  end if;
  return new;
end;
$$;

create trigger app_settings_collecte_changee
before insert or update on public.app_settings
for each row execute function public.app_settings_collecte_changee();

revoke execute on function public.app_settings_collecte_changee() from public, anon, authenticated;
