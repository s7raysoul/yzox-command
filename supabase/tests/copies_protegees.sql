-- Essais de la migration 20261115260000 (copies protégées) sur la base locale, sans rien y laisser : transaction annulée.
-- Les scénarios de la relecture de 20261115220000 (E1 à E5, E2 bis, E3 bis et ter), rejoués avec ce qui est attendu
-- maintenant ; puis les états de la collecte du matin, la suppression d'une entreprise et les raisons. Entreprises,
-- compte et chantiers « [Essai] » au code 9981 ; visas de l'ancien chemin posés une heure plus tôt (horodatage forcé).
--
-- 20261117560000 : le registre (tri_visas_du_jour) et « Annuler la liasse » (undo_liasse) sont retirés, et l'équipe n'écrit
-- plus elle-même le résumé (project_triage). Les retraits (tri_retirer_decision) sur des visas d'avant restent essayés ; le
-- registre est lu par sa copie (pg_temp.visas_du_jour) ; les vérifications par « Annuler la liasse » (E1, E4, E2 bis, E2,
-- et E5 tout entier : un visa ne s'annule plus) sont parties avec elle ; un effacement direct du résumé est refusé dès les
-- droits (42501), avant le déclencheur (55000).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/copies_protegees.sql

\set ON_ERROR_STOP on
-- L'heure des lignes d'essai « une heure plus tôt » ne passe jamais la veille (minuit à Zurich) : au plus tôt, la moitié
-- du temps écoulé depuis le début du jour de Zurich. Les visas du jour cherchent le jour de Zurich.
\set debut_du_jour '((now() at time zone ''Europe/Zurich'')::date::timestamp at time zone ''Europe/Zurich'')'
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

do $$
begin
  assert exists (select 1 from pg_trigger where tgname = 'companies_tri_avant_suppression'), 'déclencheur avant suppression';
  assert not has_function_privilege('authenticated', 'public.tri_entreprise_avant_suppression()', 'execute'), 'déclencheur : interne';
  assert pg_get_functiondef('public.project_triage_verrou()'::regprocedure) like '%(''entreprise'', ''recopie'', ''depot'')%', 'garde-fou : les copies (et, depuis 20261116150000, les « Garder » d''un dépôt) comptent';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000d001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-copies@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000d001';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000081a0', '[Essai] A', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000081b0', '[Essai] B', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000081c0', '[Essai] C', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000081d0', '[Essai] Z', '{9982}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-0000000082' || lpad(g::text, 2, '0'))::uuid, 'vd_camac', '[Essai] R' || g, 'enquete', 'VD', 'Vevey', '[Essai] R' || g,
  (now() at time zone 'Europe/Zurich')::date + 20 from generate_series(1, 9) g;
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9981", "confidence": "haute"}]'::jsonb, '[Essai]' from public.projects p where p.source_ref like '[Essai] R%';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-0000000083b5', '00000000-0000-4000-8000-000000008205', '00000000-0000-4000-8000-0000000081b0',
   'prise_de_contact', 'ignore', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'essai@example.invalid');
-- Visas de l'ancien chemin, une heure plus tôt : V1 (R1, R2), V2 (R3), V3 (R4), V4 (R5, avec la lettre v3.5 de B), V5 (R8),
-- V6 (R9, pour E3 ter).
insert into public.triage_visas (id, regle, n, decided_at)
select ('00000000-0000-4000-8000-0000000084f' || g)::uuid, 'sans_contact', case g when 1 then 2 else 1 end, now() - least(interval '1 hour', (now() - :debut_du_jour) / 2) from generate_series(1, 6) g;
insert into public.project_triage (project_id, decision, company_ids, reason, snooze_until, decided_at, liasse, liasse_regle, undo)
select x.p::uuid, 'plus_tard', '{}', null, (now() at time zone 'Europe/Zurich')::date + 80, now() - least(interval '1 hour', (now() - :debut_du_jour) / 2), x.v::uuid, 'sans_contact', x.u::jsonb
from (values
  ('00000000-0000-4000-8000-000000008201', '00000000-0000-4000-8000-0000000084f1', null),
  ('00000000-0000-4000-8000-000000008202', '00000000-0000-4000-8000-0000000084f1', null),
  ('00000000-0000-4000-8000-000000008203', '00000000-0000-4000-8000-0000000084f2', null),
  ('00000000-0000-4000-8000-000000008204', '00000000-0000-4000-8000-0000000084f3', null),
  ('00000000-0000-4000-8000-000000008205', '00000000-0000-4000-8000-0000000084f4',
   '{"projectId": "00000000-0000-4000-8000-000000008205", "previous": null, "drafts": [{"id": "00000000-0000-4000-8000-0000000083b5", "status": "pret"}]}'),
  ('00000000-0000-4000-8000-000000008208', '00000000-0000-4000-8000-0000000084f5', null),
  ('00000000-0000-4000-8000-000000008209', '00000000-0000-4000-8000-0000000084f6', null)) x(p, v, u);
-- Nouveau chemin (comme tri_mettre_de_cote l'écrit) : W sur R6 et R7, pour A et B.
insert into public.triage_visas (id, regle, n, decided_at) values ('00000000-0000-4000-8000-0000000084e1', 'sans_contact', 2, now() - least(interval '1 hour', (now() - :debut_du_jour) / 2));
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, liasse, liasse_regle, geste, geste_n, origine, decided_at)
select p::uuid, c::uuid, 'plus_tard', (now() at time zone 'Europe/Zurich')::date + 80, '00000000-0000-4000-8000-0000000084e1', 'sans_contact',
  '00000000-0000-4000-8000-0000000084e1', 4, 'entreprise', now() - least(interval '1 hour', (now() - :debut_du_jour) / 2)
from unnest(array['00000000-0000-4000-8000-000000008206','00000000-0000-4000-8000-000000008207']) p,
     unnest(array['00000000-0000-4000-8000-0000000081a0','00000000-0000-4000-8000-0000000081b0']) c;
select public.tri_resumer('00000000-0000-4000-8000-000000008206'), public.tri_resumer('00000000-0000-4000-8000-000000008207') \g /dev/null

-- La copie du registre (tri_visas_du_jour, telle qu'avant 20261117560000).
create function pg_temp.visas_du_jour(p_jour date DEFAULT NULL::date, p_company uuid DEFAULT NULL::uuid)
 RETURNS TABLE(liasse uuid, regle text, n integer, restants integer, chantiers uuid[], concernes integer, nouveau_chemin boolean, decided_at timestamp with time zone, decided_by uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select v.id, v.regle, v.n,
    (select count(distinct l.project_id)::int from public.project_company_triage l where l.liasse = v.id),
    (select coalesce(array_agg(distinct l.project_id order by l.project_id), '{}'::uuid[])
     from public.project_company_triage l where l.liasse = v.id),
    case when p_company is not null then (
      select count(distinct l.project_id)::int
      from public.project_company_triage l
      where l.liasse = v.id and (l.company_id = p_company or l.company_id is null)
        and exists (select 1 from public.project_matches m where m.project_id = l.project_id and m.company_id = p_company and m.score >= 2)
    ) end,
    exists (select 1 from public.project_company_triage l where l.liasse = v.id and l.origine = 'entreprise'),
    v.decided_at, v.decided_by
  from public.triage_visas v
  where v.annule_at is null
    and v.decided_at >= coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date)::timestamp at time zone 'Europe/Zurich'
    and v.decided_at < (coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) + 1)::timestamp at time zone 'Europe/Zurich'
  order by v.decided_at desc, v.id;
$function$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000d001","role":"authenticated"}', true) \g /dev/null
create function pg_temp.restants(v text) returns integer language sql as $f$
  select restants from pg_temp.visas_du_jour() where liasse = ('00000000-0000-4000-8000-0000000084' || v)::uuid
$f$;
create function pg_temp.lignes(v text) returns bigint language sql as $f$
  select count(distinct project_id) from public.project_company_triage where liasse = ('00000000-0000-4000-8000-0000000084' || v)::uuid
$f$;
create function pg_temp.etape(p uuid, sel uuid[]) returns text language sql as $f$
  select coalesce(r.etape, r.hors_rail) from public.chantiers_rail(sel) r where r.project_id = p
$f$;

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000081a0';
  b constant uuid := '00000000-0000-4000-8000-0000000081b0';
  c constant uuid := '00000000-0000-4000-8000-0000000081c0';
  z constant uuid := '00000000-0000-4000-8000-0000000081d0';
  actives integer := (select count(*) from public.companies where is_active);
  j jsonb;
  g uuid;
begin
  -- E1 : ancien chemin, deux retraits sur R1 : le registre annonce encore les deux chantiers du visa.
  perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008201', a);
  perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008201', b);
  assert pg_temp.restants('f1') = 2, 'E1 : deux chantiers restants';

  -- E4 : nouveau chemin, deux retraits sur R6 : le registre suit, puis « Annuler la liasse » défait le reste.
  perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008206', a);
  assert pg_temp.restants('e1') = 2, 'E4 : après un retrait, deux chantiers';
  perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008206', b);
  assert pg_temp.restants('e1') = 1, 'E4 : après deux retraits, R7 seul';

  -- E2 bis (sérieux) : V2 sur R3, Z décide seule puis « Annuler » : le registre annonce R3, « Annuler la liasse » le défait.
  g := (public.tri_decider('00000000-0000-4000-8000-000000008203', array[z], 'garder') ->> 'geste')::uuid;
  perform public.tri_annuler_geste(g);
  assert pg_temp.restants('f2') = 1, 'E2 bis : un chantier restant';

  -- E3 (bloquant) : retrait de A sur R5 (lettre v3.5 de B gardée dans sa copie), puis effacement du résumé comme le fait
  -- l'ancien chemin : refusé (55000), les copies et la lettre de B restent.
  perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008205', a);
  assert (select brouillons @> '[{"id": "00000000-0000-4000-8000-0000000083b5"}]'::jsonb from public.project_company_triage
          where project_id = '00000000-0000-4000-8000-000000008205' and company_id = b), 'E3 : la trace dans la copie de B';
  begin
    delete from public.project_triage where project_id = '00000000-0000-4000-8000-000000008205';
    -- Le résumé d'un chantier où A est à trier n'existe pas : rien à effacer ; on efface alors la ligne pour tout le
    -- chantier comme l'ancien chemin le ferait par son déclencheur, en recopiant : refusé de même plus bas (E3 ter).
  exception when insufficient_privilege then null;
    when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  assert (select count(*) from public.project_company_triage where project_id = '00000000-0000-4000-8000-000000008205') = actives - 1,
    'E3 : les copies restent';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000083b5') = 'ignore'
    and pg_temp.restants('f4') = 1, 'E3 : la lettre de B et le registre';
end;
$$;

-- E3 bis et ter : un résumé est remis par l'ancien chemin sur un chantier qui a des copies (ici, comme une restauration
-- de l'ancien Tri), puis effacé : refusé (55000), rien n'est perdu.
reset role;
insert into public.project_triage (project_id, decision, company_ids, snooze_until, decided_at, liasse, liasse_regle)
select '00000000-0000-4000-8000-000000008209', 'plus_tard', '{}', (now() at time zone 'Europe/Zurich')::date + 80, now() - least(interval '1 hour', (now() - :debut_du_jour) / 2),
  '00000000-0000-4000-8000-0000000084f6', 'sans_contact'
on conflict (project_id) do nothing;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000d001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  z constant uuid := '00000000-0000-4000-8000-0000000081d0';
  actives integer := (select count(*) from public.companies where is_active);
  v_resume integer;
begin
  -- E3 ter : retrait de Z sur R9, le résumé reste (les autres l'ont de côté) ; puis l'effacer, à son heure.
  perform public.tri_retirer_decision('00000000-0000-4000-8000-000000008209', z);
  select count(*) into v_resume from public.project_triage where project_id = '00000000-0000-4000-8000-000000008209';
  -- Z (active) n'a rien décidé : le chantier est encore à trier pour elle, il n'a plus de résumé (avant la correction de
  -- tri_resumer, Z hors de son métier ne comptait pas et le résumé « plus tard » restait, effaçable avec les copies).
  assert v_resume = 0, 'E3 ter : plus de résumé, R9 à trier pour Z';
  assert (select count(*) from public.project_company_triage where project_id = '00000000-0000-4000-8000-000000008209') = actives - 1
    and pg_temp.restants('f6') = 1, 'E3 ter : les copies et le registre restent';
end;
$$;
-- E3 : un résumé remis à la main sur R5, puis effacé comme « Remettre à trier » de l'ancien chemin : refusé.
reset role;
select set_config('erigo.tri_resume', 'on', true) \g /dev/null
insert into public.project_triage (project_id, decision, company_ids, snooze_until, decided_at)
values ('00000000-0000-4000-8000-000000008205', 'plus_tard', '{}', (now() at time zone 'Europe/Zurich')::date + 80, now())
on conflict (project_id) do nothing;
select set_config('erigo.tri_resume', 'off', true) \g /dev/null
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000d001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  actives integer := (select count(*) from public.companies where is_active);
begin
  begin
    delete from public.project_triage where project_id = '00000000-0000-4000-8000-000000008205';
    assert false, 'E3 : effacement du résumé refusé';
  -- 20261117560000 : refusé dès les droits (42501) ; avant, par le déclencheur (55000).
  exception when insufficient_privilege then null;
    when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  assert (select count(*) from public.project_company_triage where project_id = '00000000-0000-4000-8000-000000008205') = actives - 1,
    'E3 : aucune copie effacée';
end;
$$;

-- (E5 : un visa annulé par « Annuler la liasse », retirée par 20261117560000 : parti avec elle.)

-- E2 (sérieux) : V3 sur R4, Z décide seule, puis Z est supprimée (les verrous d'abord) : « Annuler la liasse » défait R4.
do $$
begin
  perform public.tri_decider('00000000-0000-4000-8000-000000008204', array['00000000-0000-4000-8000-0000000081d0'::uuid], 'garder');
end;
$$;
reset role;
delete from public.companies where id = '00000000-0000-4000-8000-0000000081d0';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000d001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  j jsonb;
begin
  assert pg_temp.restants('f3') = 1, 'E2 : un chantier restant';
end;
$$;
reset role;

-- La collecte de ce matin : en_cours, en_erreur après deux heures, la première tâche qui a collecté reste celle du jour.
create temp table t_m on commit drop as select (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich' as m;
-- « Il y a p_age », sans jamais passer la veille ni changer l'ordre : à plus d'une heure du début du jour de Zurich, l'heure
-- exacte ; avant, les âges (une heure au plus) sont ramenés en proportion entre minuit et maintenant.
create function pg_temp.il_y_a(p_age interval) returns timestamptz language sql as $f$
  select case when now() - x.m >= interval '1 hour' then now() - p_age
    else x.m + (now() - x.m) * (1 - least(extract(epoch from p_age) / 3600, 1)) end
  from t_m x
$f$;
create function pg_temp.matin(p_etat text, p_age interval, p_sources text) returns uuid language plpgsql as $f$
declare
  v_id uuid := gen_random_uuid();
begin
  insert into public.jobs (id, type, status, payload, result, created_at)
  values (v_id, 'daily', p_etat, '{"matin": true}', '{"started": []}', pg_temp.il_y_a(p_age));
  insert into public.jobs (type, status, payload, created_at)
  select 'collect', s, jsonb_build_object('sources', jsonb_build_array('simap'), 'daily', v_id), now()
  from unnest(string_to_array(p_sources, ',')) s where p_sources is not null;
  return v_id;
end;
$f$;
do $$
declare
  m timestamptz := (select x.m from t_m x);
begin
  delete from public.jobs where type in ('daily', 'collect') and (payload ->> 'matin' = 'true' or payload ? 'daily') and created_at >= m;
  assert (select etat from public.collecte_du_matin()) = 'pas_encore', 'aucune tâche : pas_encore';
  perform pg_temp.matin('running', interval '10 minutes', null);
  assert (select etat from public.collecte_du_matin()) = 'en_cours', 'tâche en cours : en_cours';
  delete from public.jobs where type = 'daily' and created_at >= m;
  perform pg_temp.matin('done', interval '10 minutes', 'done,running');
  assert (select etat from public.collecte_du_matin()) = 'en_cours', 'une source en cours : en_cours';
  delete from public.jobs where type in ('daily', 'collect') and created_at >= m;
  if now() - m > interval '2 hours 5 minutes' then
    perform pg_temp.matin('running', interval '2 hours 5 minutes', null);
    assert (select etat from public.collecte_du_matin()) = 'en_erreur', 'en cours depuis plus de deux heures : en_erreur';
    delete from public.jobs where type in ('daily', 'collect') and created_at >= m;
  end if;
  perform pg_temp.matin('done', interval '10 minutes', 'done,done');
  assert (select etat from public.collecte_du_matin()) = 'faite', 'toutes les sources finies : faite';
  -- Une seconde tâche du matin, arrêtée, ne remplace pas la première qui a collecté.
  insert into public.jobs (type, status, payload, result, created_at)
  values ('daily', 'done', '{"matin": true}', '{"skipped": "Collecte du matin arrêtée"}', now());
  assert (select etat from public.collecte_du_matin()) = 'faite', 'seconde tâche du matin : la première reste';
end;
$$;

-- Le lot du matin en erreur, puis une collecte relancée à la main : seule une collecte complète, après lui, finie sans
-- erreur, lève l'erreur ; « faite » depuis le début de ce lot à la main.
create function pg_temp.a_la_main(p_etat text, p_age interval, p_sources text) returns timestamptz language plpgsql as $f$
declare
  v_id uuid := gen_random_uuid();
  v_at timestamptz := pg_temp.il_y_a(p_age);
begin
  insert into public.jobs (id, type, status, payload, result, created_at) values (v_id, 'daily', p_etat, '{}', '{"started": []}', v_at);
  insert into public.jobs (type, status, payload, created_at)
  select 'collect', s, jsonb_build_object('sources', jsonb_build_array('simap'), 'daily', v_id), v_at
  from unnest(string_to_array(p_sources, ',')) s where p_sources is not null;
  return v_at;
end;
$f$;
do $$
declare
  m timestamptz := (select x.m from t_m x);
  v_main timestamptz;
  c record;
begin
  delete from public.jobs where type in ('daily', 'collect') and created_at >= m;
  perform pg_temp.matin('error', interval '20 minutes', null);
  assert (select etat from public.collecte_du_matin()) = 'en_erreur', 'matin en erreur';
  -- Une seule source relancée à la main : pas assez.
  insert into public.jobs (type, status, payload, created_at) values ('collect', 'done', '{"sources": ["simap"]}', pg_temp.il_y_a(interval '5 minutes'));
  assert (select etat from public.collecte_du_matin()) = 'en_erreur', 'une source à la main : toujours en erreur';
  -- Une collecte complète encore en cours, ou finie avec toutes ses sources en erreur : toujours en erreur.
  perform pg_temp.a_la_main('running', interval '5 minutes', null);
  assert (select etat from public.collecte_du_matin()) = 'en_erreur', 'collecte complète en cours : toujours en erreur';
  perform pg_temp.a_la_main('done', interval '5 minutes', 'done,running');
  assert (select etat from public.collecte_du_matin()) = 'en_erreur', 'collecte complète, une source en cours : toujours en erreur';
  perform pg_temp.a_la_main('done', interval '5 minutes', 'error,error');
  assert (select etat from public.collecte_du_matin()) = 'en_erreur', 'collecte complète, toutes les sources en erreur : toujours en erreur';
  -- Finie, une source sans erreur : faite, depuis son début.
  v_main := pg_temp.a_la_main('done', interval '4 minutes', 'done,error');
  select * into c from public.collecte_du_matin();
  assert c.etat = 'faite' and c.debut = v_main, format('collecte complète réussie à la main : faite depuis son début (%s, %s)', c.etat, c.debut);
  assert (public.chantiers_chiffres(null) ->> 'collecte_du_matin') = 'faite', 'les chiffres disent faite';
  -- Une seconde réussie plus tard ne change pas le début (la première qui a réussi).
  perform pg_temp.a_la_main('done', interval '1 minute', 'done');
  assert (select debut from public.collecte_du_matin()) = v_main, 'la première collecte à la main réussie donne le début';

  -- Une collecte à la main réussie avant le lot du matin ne compte pas.
  delete from public.jobs where type in ('daily', 'collect') and created_at >= m;
  perform pg_temp.a_la_main('done', interval '30 minutes', 'done');
  perform pg_temp.matin('error', interval '20 minutes', null);
  assert (select etat from public.collecte_du_matin()) = 'en_erreur', 'à la main avant le matin : en erreur';
  -- Le lot du matin jamais fini (plus de deux heures) puis une collecte complète réussie : faite.
  if now() - m > interval '2 hours 10 minutes' then
    delete from public.jobs where type in ('daily', 'collect') and created_at >= m;
    perform pg_temp.matin('running', interval '2 hours 10 minutes', null);
    v_main := pg_temp.a_la_main('done', interval '5 minutes', 'done');
    assert (select etat || ' ' || (debut = v_main) from public.collecte_du_matin()) = 'faite true', 'matin jamais fini, puis à la main : faite';
  end if;
  -- Le matin arrêté, ou fait : une collecte à la main n'y change rien.
  delete from public.jobs where type in ('daily', 'collect') and created_at >= m;
  insert into public.jobs (type, status, payload, result, created_at)
  values ('daily', 'done', '{"matin": true}', '{"skipped": "Collecte du matin arrêtée"}', pg_temp.il_y_a(interval '20 minutes'));
  perform pg_temp.a_la_main('done', interval '5 minutes', 'done');
  assert (select etat from public.collecte_du_matin()) = 'arretee', 'matin arrêté, à la main : arretee';
  -- Aucune tâche du matin, une collecte à la main : pas_encore.
  delete from public.jobs where type = 'daily' and payload ->> 'matin' = 'true' and created_at >= m;
  assert (select etat from public.collecte_du_matin()) = 'pas_encore', 'pas de lot du matin, à la main : pas_encore';
end;
$$;

-- La suppression d'une entreprise : le résumé de ses chantiers est refait (avec les verrous pris avant la cascade).
do $$
begin
  assert not exists (select 1 from public.project_triage t where t.project_id = '00000000-0000-4000-8000-000000008204' and t.decision = 'garder'),
    'Z supprimée : plus de résumé gardé pour elle';
end;
$$;

-- Le résumé de l'ancienne table : « écarter » seulement quand toutes les entreprises actives ont écarté ; et le refus
-- « La liste a changé » de tri_ecarter_sous_note avec le code d'application YZ001 (jamais 40001, que l'API relance).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000d001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  r constant uuid := '00000000-0000-4000-8000-000000008207';
  a constant uuid := '00000000-0000-4000-8000-0000000081a0';
  toutes uuid[] := (select array_agg(c.id order by c.id) from public.companies c where c.is_active);
  j jsonb;
  v_etat text;
begin
  -- R7 : W de côté pour A et B (nouveau chemin), à trier pour les autres : pas de résumé.
  assert not exists (select 1 from public.project_triage where project_id = r), 'deux entreprises sur toutes : pas de résumé';
  perform public.tri_decider(r, array[a], 'ecarter', 'trop_loin');
  assert not exists (select 1 from public.project_triage where project_id = r), 'une entreprise écarte seule : pas de résumé';
  perform public.tri_decider(r, toutes, 'ecarter', 'trop_loin');
  assert (select decision from public.project_triage where project_id = r) = 'ecarter'
    and (select company_ids from public.project_triage where project_id = r) @> toutes, 'toutes écartent : résumé « écarter »';
  perform public.tri_retirer_decision(r, a);
  assert not exists (select 1 from public.project_triage where project_id = r), 'A revient : plus de résumé';
  -- Garder reste écrit dès qu'une entreprise garde, avec elle seule.
  perform public.tri_decider(r, array[a], 'garder');
  assert (select decision || ':' || array_to_string(company_ids, ',') from public.project_triage where project_id = r) = 'garder:' || a,
    'une entreprise garde : résumé « garder » pour elle';

  -- Écarter sous une note pour A seule : aucun résumé sur ses chantiers (à trier pour les autres).
  j := public.tri_compter_sous_note(a, 5);
  j := public.tri_ecarter_sous_note(a, 5, j ->> 'empreinte');
  assert (j ->> 'n')::int > 0, format('écarter sous 5 pour A : des chantiers (%s)', j ->> 'n');
  assert not exists (select 1 from public.project_triage t join public.project_company_triage l on l.project_id = t.project_id
                     where l.geste = (j ->> 'geste')::uuid and t.decision = 'ecarter'), 'écarter sous une note pour A : aucun résumé « écarter »';
  -- La liste a changé : YZ001, même texte.
  begin
    perform public.tri_ecarter_sous_note(a, 5, repeat('0', 32));
    assert false, 'liste changée : refusé';
  exception when sqlstate 'YZ001' then
    get stacked diagnostics v_etat = message_text;
    assert v_etat = 'La liste a changé : relisez le nombre avant d''écarter.', 'liste changée : le texte';
  end;
end;
$$;
reset role;

-- Les raisons : degrés en mots entiers ; coupe sans petit mot avant « … ».
do $$
begin
  assert not 'Pose de panneaux solaires PV sur toiture' ~* public.note_raison_degres(), '« sur » n''est pas un degré';
  assert not 'Mesure des surfaces, fissure à reprendre' ~* public.note_raison_degres(), '« mesure », « fissure » non plus';
  assert not 'Certaines cloisons à reprendre' ~* public.note_raison_degres(), '« certaines » non plus';
  assert 'Carrelage sûr' ~* public.note_raison_degres() and 'Probablement des cloisons' ~* public.note_raison_degres()
    and 'Cloisons possibles' ~* public.note_raison_degres(), 'les vrais degrés';
  assert public.note_raison('Probable', 'Pose de panneaux solaires PV sur toiture') = 'Probable : pose de panneaux solaires PV sur toiture.',
    'degré ajouté';
  assert public.note_raison_coupe('Travaux voisins de votre métier : revêtements de sol possiblement renouvelés lors de la rénovation', 90)
    = 'Travaux voisins de votre métier : revêtements de sol possiblement renouvelés…', 'pas de petit mot avant « … »';
  assert not exists (select 1 from public.notes_par_entreprise
    where raison ~* '\s(le|la|les|un|une|des|de|du|et|ou|à|au|aux|en|pour|par|sur|selon|avec|dans|sans|lors|chez|vers|entre|sous|autour)…$'), 'aucune raison réelle coupée sur un petit mot';
  assert not exists (select 1 from public.notes_par_entreprise where length(raison) > 90 or raison !~ '[.…]$'), 'raisons : 90 au plus, finies';
end;
$$;

rollback;

\echo 'copies_protegees : tous les essais passent'
