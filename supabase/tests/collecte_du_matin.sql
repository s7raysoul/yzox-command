-- Essais de la migration 20261115170000 (collecte du matin activable) sur la base locale, sans rien y laisser : transaction
-- annulée. La vraie ligne de app_settings est modifiée dans la transaction seulement ; le compte d'essai aussi.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/collecte_du_matin.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

-- Les colonnes, leurs valeurs par défaut, les règles d'accès inchangées.
do $$
begin
  assert (select string_agg(column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '-'), ' ' order by ordinal_position)
          from information_schema.columns
          where table_schema = 'public' and table_name = 'app_settings' and column_name like 'daily_collect%')
    = 'daily_collect_enabled:boolean:NO:true daily_collect_changed_at:timestamp with time zone:YES:- daily_collect_changed_by:uuid:YES:-',
    'colonnes de l''interrupteur';
  assert (select relrowsecurity from pg_class where oid = 'public.app_settings'::regclass), 'RLS toujours active';
  assert not exists (select 1 from pg_policy where polrelid = 'public.app_settings'::regclass), 'toujours aucune règle : clé de service seule';
  assert not has_function_privilege('authenticated', 'public.app_settings_collecte_changee()', 'execute'), 'fonction du déclencheur fermée';
  -- La ligne existante : collecte activée, jamais changée ; le reste des réglages ne bouge pas.
  if exists (select 1 from public.app_settings) then
    assert (select daily_collect_enabled and daily_collect_changed_at is null and daily_collect_changed_by is null from public.app_settings),
      'ligne existante : activée par défaut, sans changement';
  end if;
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-collecte@exemple.local', '{"full_name":"[Essai] Patron"}'),
  ('e5a40000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-collecte-2@exemple.local', '{"full_name":"[Essai] Membre"}');
insert into public.app_settings (id) values (true) on conflict (id) do nothing;

do $$
declare
  p constant uuid := 'e5a40000-0000-4000-8000-00000000f001';
  m constant uuid := 'e5a40000-0000-4000-8000-00000000f002';
  r public.app_settings;
  avant public.app_settings;
  j jsonb;
begin
  assert has_function_privilege('service_role', 'public.regler_collecte_du_matin(boolean, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.regler_collecte_du_matin(boolean, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.regler_collecte_du_matin(boolean, uuid)', 'execute'), 'clé de service seulement';
  select * into avant from public.app_settings;

  -- Hors de la fonction, l'interrupteur ne change pas (l'auteur ne pourrait pas rester celui d'avant).
  begin
    update public.app_settings set daily_collect_enabled = false where id;
    assert false, 'changement direct refusé';
  exception when insufficient_privilege then null;
  end;
  -- La position et l'auteur sont exigés ; l'auteur doit exister.
  begin
    perform public.regler_collecte_du_matin(null, p);
    assert false, 'position obligatoire';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.regler_collecte_du_matin(false, null);
    assert false, 'auteur obligatoire';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.regler_collecte_du_matin(false, '00000000-0000-4000-8000-0000000000ff');
    assert false, 'auteur inconnu';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;

  -- Arrêtée : date de la base, auteur donné ; les autres réglages ne bougent pas.
  j := public.regler_collecte_du_matin(false, p);
  select * into r from public.app_settings;
  assert not r.daily_collect_enabled and r.daily_collect_changed_at = now() and r.daily_collect_changed_by = p, 'arrêtée : date et auteur';
  assert (j ->> 'active')::boolean = false and (j ->> 'changed_by')::uuid = p, 'réponse de la fonction';
  assert (r.digest_enabled, r.digest_recipients, r.digest_sender_company_id, r.calendar_token)
    is not distinct from (avant.digest_enabled, avant.digest_recipients, avant.digest_sender_company_id, avant.calendar_token),
    'les autres réglages ne bougent pas';

  -- Un autre réglage enregistré ensuite (récapitulatif), ou une date et un auteur forcés : rien ne change.
  update public.app_settings set digest_recipients = digest_recipients where id;
  update public.app_settings set daily_collect_changed_by = m, daily_collect_changed_at = ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich' where id;
  select * into r from public.app_settings;
  assert r.daily_collect_changed_by = p and r.daily_collect_changed_at = now(), 'valeur inchangée : date et auteur du dernier vrai changement';
  -- La même position redemandée par un autre : rien ne change (ce n'est pas un changement).
  perform public.regler_collecte_du_matin(false, m);
  assert (select daily_collect_changed_by from public.app_settings) = p, 'position inchangée : l''auteur reste';

  -- Remise en marche par la même personne : elle reste l'auteur.
  perform public.regler_collecte_du_matin(true, p);
  select * into r from public.app_settings;
  assert r.daily_collect_enabled and r.daily_collect_changed_by = p and r.daily_collect_changed_at = now(), 'remise en marche, même auteur';

  -- L'auteur donné passe avant l'utilisateur connecté.
  perform set_config('request.jwt.claims', json_build_object('sub', m, 'role', 'authenticated')::text, true);
  perform public.regler_collecte_du_matin(false, p);
  assert (select daily_collect_changed_by from public.app_settings) = p, 'auteur donné avant l''utilisateur connecté';
  perform set_config('request.jwt.claims', '', true);

  -- Ligne unique absente : la fonction la crée, avec la date et l'auteur (même ordre de priorité à l'insertion).
  delete from public.app_settings;
  perform public.regler_collecte_du_matin(false, m);
  select * into r from public.app_settings;
  assert not r.daily_collect_enabled and r.daily_collect_changed_by = m and r.daily_collect_changed_at = now(), 'insertion : date et auteur';
  assert r.digest_enabled is false and r.digest_recipients = '{}', 'insertion : les autres réglages à leurs valeurs par défaut';

  -- Le compte de l'auteur supprimé : la suppression passe, l'auteur est vidé, la position et la date restent.
  delete from auth.users where id = m;
  select * into r from public.app_settings;
  assert not r.daily_collect_enabled and r.daily_collect_changed_by is null and r.daily_collect_changed_at = now(),
    'compte de l''auteur supprimé : auteur vidé';
end;
$$;

-- L'équipe et les visiteurs ne lisent ni n'écrivent la table (aucune règle) : rien à lire, rien de changé.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f002","role":"authenticated"}', true) \g /dev/null
do $$
declare
  n integer;
begin
  assert not exists (select 1 from public.app_settings), 'équipe : ne lit rien';
  update public.app_settings set daily_collect_enabled = true where id;
  get diagnostics n = row_count;
  assert n = 0, 'équipe : ne change rien';
end;
$$;
reset role;
set local role anon;
do $$
begin
  assert not exists (select 1 from public.app_settings), 'visiteur : ne lit rien';
end;
$$;
reset role;

rollback;

\echo 'collecte_du_matin : tous les essais passent'
