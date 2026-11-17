-- Essais de la migration 20261117310000 (la trace du téléchargement du bordereau rempli) sur la base locale, sans rien y
-- laisser : transaction annulée. Une entreprise, un appel d'offres, une offre et son chiffrage « [Essai] ».
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/bordereau_telecharge.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000f401', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-bordereau@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000f401';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f4a0', '[Essai] Bordereau A', '[Essai] A', '{9991}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline) values
  ('00000000-0000-4000-8000-00000000f411', 'simap', '[Essai] bordereau téléchargé', 'appel_offres', 'VD', 'Nyon', '[Essai] bordereau téléchargé',
   ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich');
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
values ('00000000-0000-4000-8000-00000000f411', '00000000-0000-4000-8000-00000000f4a0', 'garder', gen_random_uuid(), 'entreprise');
insert into public.offer_drafts (id, project_id, company_id, kind, status, content) values
  ('00000000-0000-4000-8000-00000000f4d1', '00000000-0000-4000-8000-00000000f411', '00000000-0000-4000-8000-00000000f4a0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai]"}');
insert into public.estimates (id, project_id, company_id, status, file_name, positions, source_empreinte, lecture, source, confirmation) values
  ('00000000-0000-4000-8000-00000000f4e1', '00000000-0000-4000-8000-00000000f411', '00000000-0000-4000-8000-00000000f4a0', 'done', '[Essai].xlsx',
   '[{"designation": "[Essai] poste", "unit_price": 10}, {"designation": "[Essai] autre", "unit_price": 20}]', repeat('a', 64),
   '{"version": 1, "lue_le": "2026-11-16T08:00:00Z"}', 'depot',
   '{"version": 1, "empreinte": "aaaa", "feuilles": [{"rang": 1, "nom": "Série", "reponse": "oui"}]}');
-- updated_at d'avant (le déclencheur coupé le temps de cette écriture, dans la transaction annulée).
alter table public.estimates disable trigger estimates_updated_at;
update public.estimates set updated_at = '2026-11-16T09:00:00Z' where id = '00000000-0000-4000-8000-00000000f4e1';
alter table public.estimates enable trigger estimates_updated_at;

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return pg_temp.code_de(sqlstate, sqlerrm);
end;
$f$;
create function pg_temp.etat() returns text language sql security definer as $f$
  select concat_ws(' | ', coalesce(to_char(bordereau_telecharge_le, 'YYYY-MM-DD'), 'nul'), coalesce(bordereau_telecharge_prix::text, 'nul'),
    to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD HH24:MI'), coalesce(confirmation ->> 'empreinte', 'sans confirmation'))
  from public.estimates where id = '00000000-0000-4000-8000-00000000f4e1'
$f$;

-- =====================================================================================================================
-- Un membre note le téléchargement ; updated_at et la confirmation ne bougent pas.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f401","role":"authenticated"}', true) \g /dev/null
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000f4e1';
  j jsonb;
  l record;
begin
  j := public.bordereau_telecharge(e, 2);
  -- 20261117340000 : la réponse dit aussi la version du fichier et s'il est périmé.
  assert j - 'version' - 'perime' = jsonb_build_object('estimate', e, 'telecharge_le', now(), 'prix', 2)
    and (j ->> 'version')::int = (select version from public.estimates where id = e) and not (j ->> 'perime')::boolean, format('réponse : %s', j);
  assert pg_temp.etat() = to_char(now(), 'YYYY-MM-DD') || ' | 2 | 2026-11-16 09:00 | aaaa', format('posée, updated_at et confirmation intacts : %s', pg_temp.etat());
  -- Un second téléchargement : le dernier compte.
  j := public.bordereau_telecharge(e, 0);
  assert j ->> 'prix' = '0' and pg_temp.etat() like '% | 0 | 2026-11-16 09:00 | aaaa', format('second : %s', pg_temp.etat());
  j := public.bordereau_telecharge(e, 2);
  -- La lecture des lettres et offres le rend pour l'offre.
  select * into l from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000f4a0'::uuid]) x where x.kind = 'offre';
  assert l.draft_id = '00000000-0000-4000-8000-00000000f4d1' and l.bordereau_telecharge_le = now() and l.bordereau_telecharge_prix = 2,
    format('lettres_et_offres : %s %s', l.bordereau_telecharge_le, l.bordereau_telecharge_prix);
  -- Un membre ne les écrit jamais directement.
  assert pg_temp.erreur($q$update public.estimates set bordereau_telecharge_le = ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich' where id = '00000000-0000-4000-8000-00000000f4e1'$q$) = '42501', 'date directe';
  assert pg_temp.erreur($q$update public.estimates set bordereau_telecharge_prix = 9 where id = '00000000-0000-4000-8000-00000000f4e1'$q$) = '42501', 'prix direct';
  assert pg_temp.erreur($q$update public.estimates set bordereau_telecharge_le = null, bordereau_telecharge_prix = null where id = '00000000-0000-4000-8000-00000000f4e1'$q$) = '42501', 'effacer';
  -- Réécrire la ligne telle quelle (mêmes valeurs) passe ; changer les prix change updated_at, pas la trace.
  update public.estimates set positions = '[{"designation": "[Essai] poste", "unit_price": 11}]', bordereau_telecharge_prix = 2
  where id = e;
  assert pg_temp.etat() like to_char(now(), 'YYYY-MM-DD') || ' | 2 | ' || to_char(now() at time zone 'UTC', 'YYYY-MM-DD HH24:MI') || ' | aaaa',
    format('prix changés : %s', pg_temp.etat());
  -- Les refus.
  assert pg_temp.erreur('select public.bordereau_telecharge(''00000000-0000-4000-8000-00000000f4ff'', 1)') = 'P0002', 'introuvable';
  assert pg_temp.erreur('select public.bordereau_telecharge(''00000000-0000-4000-8000-00000000f4e1'', -1)') = '22023', 'négatif';
  assert pg_temp.erreur('select public.bordereau_telecharge(''00000000-0000-4000-8000-00000000f4e1'', null)') = '22023', 'nul';
end;
$$;

-- Un compte hors équipe : refusé (42501), rien d'écrit ; anon n'exécute pas la fonction.
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000f40ff","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert pg_temp.erreur('select public.bordereau_telecharge(''00000000-0000-4000-8000-00000000f4e1'', 5)') = '42501', 'hors équipe';
end;
$$;
reset role;
do $$
begin
  assert not has_function_privilege('anon', 'public.bordereau_telecharge(uuid, integer, integer)', 'execute'), 'anon';
  assert has_function_privilege('service_role', 'public.bordereau_telecharge(uuid, integer, integer)', 'execute'), 'serveur';
  assert not has_function_privilege('authenticated', 'public.estimates_bordereau_garde()', 'execute'), 'garde';
  assert pg_temp.etat() like '% | 2 | %', 'rien d''écrit hors équipe';
end;
$$;

-- =====================================================================================================================
-- Le serveur note aussi ; une nouvelle lecture remet tout à nul ; deux colonnes ensemble ; offre déposée : 55000.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000f4e1';
begin
  perform public.bordereau_telecharge(e, 1);
  assert pg_temp.etat() like '% | 1 | %', 'serveur';
  -- Seule la date, ou seul le nombre : refusé (les deux ensemble).
  assert pg_temp.erreur($q$update public.estimates set bordereau_telecharge_prix = null where id = '00000000-0000-4000-8000-00000000f4e1'$q$) = '23514', 'ensemble';
  -- Une nouvelle lecture : la trace et la confirmation tombent.
  update public.estimates set lecture = '{"version": 1, "lue_le": "2026-11-17T08:00:00Z"}' where id = e;
  assert pg_temp.etat() like 'nul | nul | % | sans confirmation', format('nouvelle lecture : %s', pg_temp.etat());
  perform public.bordereau_telecharge(e, 3);
  update public.estimates set source_empreinte = repeat('b', 64) where id = e;
  assert pg_temp.etat() like 'nul | nul | %', 'autre fichier';
  perform public.bordereau_telecharge(e, 3);
  -- Le statut seul (un chiffrage relancé, pas encore relu) ne l'efface pas.
  update public.estimates set status = 'processing' where id = e;
  update public.estimates set status = 'done' where id = e;
  assert pg_temp.etat() like '% | 3 | %', 'statut seul';
end;
$$;
reset role;
update public.offer_drafts set depose_le = now(), depose_par = 'simap' where id = '00000000-0000-4000-8000-00000000f4d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f401","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert pg_temp.erreur('select public.bordereau_telecharge(''00000000-0000-4000-8000-00000000f4e1'', 4)') = '55000', 'offre déposée';
  assert pg_temp.etat() like '% | 3 | %', 'déposée : inchangé';
end;
$$;
reset role;

select 'bordereau téléchargé : tous les essais passent' as resultat;
rollback;
