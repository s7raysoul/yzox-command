-- Collecte du matin activable (demande du patron du 15.11.2026) : l'interrupteur de la tâche « daily », dans la ligne unique
-- de app_settings, avec la date et l'auteur de son dernier changement (« Collecte arrêtée depuis le … par … »).
--
--   - daily_collect_enabled : vrai par défaut, aussi pour la ligne existante : rien ne change à la mise en ligne tant que
--     personne n'y touche ;
--   - daily_collect_changed_at, daily_collect_changed_by : nuls tant que l'interrupteur n'a jamais changé ;
--   - regler_collecte_du_matin(p_active, p_auteur) : la seule façon de changer l'interrupteur, appelable par la clé de
--     service seulement ; elle exige la position et l'auteur (un compte existant) et refuse sinon. Le déclencheur pose la
--     date de la base à chaque changement de valeur (et seulement alors) et refuse un changement fait autrement ; l'auteur
--     est celui que l'écriture donne, sinon l'utilisateur connecté, à l'insertion comme à la modification. La suppression
--     du compte de l'auteur vide l'auteur.
--
-- Mêmes règles d'accès que le reste de la table : aucune règle pour l'équipe ni les visiteurs (lue et écrite seulement
-- avec la clé de service, comme les réglages du récapitulatif, src/digest/settings.ts). Le code en ligne (v3.5) et celui
-- de refonte-v4 ne lisent pas ces colonnes : ils ne voient aucune différence. Aucune donnée n'est réécrite (la valeur par
-- défaut remplit la ligne existante).
--
-- Défaire la v4.0 : 20261115180000, puis ce script (docs/defaire/20261115170000_collecte_du_matin.sql), puis
-- 20261115160000, 20261115150000, 20261115140000, 20261115120000, 20261115110000, 20261115100000.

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

-- Date et auteur du dernier changement, posés seulement quand la valeur change ; un changement qui ne passe pas par
-- regler_collecte_du_matin (réglage local erigo.collecte_regle) est refusé : l'auteur ne peut pas rester celui d'avant.
create function public.app_settings_collecte_changee()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_par_la_fonction boolean := coalesce(current_setting('erigo.collecte_regle', true), '') = 'on';
begin
  if tg_op = 'INSERT' then
    if new.daily_collect_enabled is distinct from true then
      if not v_par_la_fonction then
        raise exception 'la collecte du matin se règle par regler_collecte_du_matin' using errcode = '42501';
      end if;
      new.daily_collect_changed_at := now();
      -- L'auteur donné, sinon l'utilisateur connecté.
      new.daily_collect_changed_by := coalesce(new.daily_collect_changed_by, (select auth.uid()));
    else
      new.daily_collect_changed_at := null;
      new.daily_collect_changed_by := null;
    end if;
  elsif new.daily_collect_enabled is distinct from old.daily_collect_enabled then
    if not v_par_la_fonction then
      raise exception 'la collecte du matin se règle par regler_collecte_du_matin' using errcode = '42501';
    end if;
    new.daily_collect_changed_at := now();
    -- L'auteur donné (regler_collecte_du_matin le donne toujours), sinon l'utilisateur connecté.
    new.daily_collect_changed_by := coalesce(new.daily_collect_changed_by, (select auth.uid()));
  else
    -- Valeur inchangée : la date et l'auteur du dernier vrai changement restent ; un auteur vidé (compte supprimé, clé
    -- étrangère « on delete set null ») reste vide.
    new.daily_collect_changed_at := old.daily_collect_changed_at;
    if new.daily_collect_changed_by is not null then
      new.daily_collect_changed_by := old.daily_collect_changed_by;
    end if;
  end if;
  return new;
end;
$$;

create trigger app_settings_collecte_changee
before insert or update on public.app_settings
for each row execute function public.app_settings_collecte_changee();

revoke execute on function public.app_settings_collecte_changee() from public, anon, authenticated;

-- Change l'interrupteur : la position et l'auteur (un compte existant) sont exigés. Pour la clé de service seulement (le
-- serveur, après avoir vérifié qui demande). Rend {active, changed_at, changed_by} ; une position inchangée garde la date
-- et l'auteur du dernier vrai changement.
create function public.regler_collecte_du_matin(p_active boolean, p_auteur uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.app_settings;
begin
  if p_active is null then
    raise exception 'la position de l''interrupteur est obligatoire' using errcode = '22023';
  end if;
  if p_auteur is null then
    raise exception 'l''auteur du changement est obligatoire' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_auteur) then
    raise exception 'auteur introuvable' using errcode = 'P0002';
  end if;
  perform set_config('erigo.collecte_regle', 'on', true);
  -- Modifier d'abord, insérer seulement si la ligne unique manque (un « upsert » passerait la ligne proposée par le
  -- déclencheur d'insertion, qui viderait l'auteur d'une position « active »).
  update public.app_settings a set daily_collect_enabled = p_active, daily_collect_changed_by = p_auteur
  where a.id
  returning a.* into v;
  if not found then
    insert into public.app_settings as a (id, daily_collect_enabled, daily_collect_changed_by)
    values (true, p_active, p_auteur)
    on conflict (id) do nothing
    returning a.* into v;
    if not found then
      update public.app_settings a set daily_collect_enabled = p_active, daily_collect_changed_by = p_auteur
      where a.id
      returning a.* into v;
    end if;
  end if;
  perform set_config('erigo.collecte_regle', 'off', true);
  return jsonb_build_object('active', v.daily_collect_enabled, 'changed_at', v.daily_collect_changed_at,
    'changed_by', v.daily_collect_changed_by);
end;
$$;

revoke execute on function public.regler_collecte_du_matin(boolean, uuid) from public, anon, authenticated;
grant execute on function public.regler_collecte_du_matin(boolean, uuid) to service_role;
