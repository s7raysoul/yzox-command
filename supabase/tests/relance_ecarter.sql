-- Essais de la migration 20261117550000, partie 4 (« Ne pas relancer » en une seule fois : relance_ecarter, et le garde de la
-- reprise) sur la base locale, sans rien y laisser : transaction annulée. Entreprises, compte, chantier, lettre, devis et
-- relances « [Essai] » (code 9956). La course avec la tâche du matin (deux sessions) :
-- supabase/tests/relance_ecarter_verrous.sh.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/relance_ecarter.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;
create function pg_temp.statut_de(p_etat text, p_detail text) returns integer language sql immutable as $aide$
  select case when p_etat = 'PGRST' then (p_detail::jsonb ->> 'status')::integer end
$aide$;
-- Le refus d'une instruction : « code statut message », ou « ok ».
create function pg_temp.refus(q text) returns text language plpgsql as $f$
declare v_detail text;
begin
  execute q;
  return 'ok';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return pg_temp.code_de(sqlstate, sqlerrm) || ' ' || coalesce(pg_temp.statut_de(sqlstate, v_detail)::text, '-') || ' ' || pg_temp.message_de(sqlstate, sqlerrm);
end;
$f$;

do $$
begin
  assert has_function_privilege('authenticated', 'public.relance_ecarter(uuid, uuid)', 'execute')
     and not has_function_privilege('anon', 'public.relance_ecarter(uuid, uuid)', 'execute')
     and not has_function_privilege('service_role', 'public.relance_ecarter(uuid, uuid)', 'execute'), 'relance_ecarter : l''équipe seule';
  assert (select not prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.relance_ecarter(uuid, uuid)'::regprocedure),
    'droits de l''appelant, search_path vide';
  assert exists (select 1 from pg_trigger where tgrelid = 'public.follow_ups'::regclass and tgname = 'follow_ups_reprise_garde'), 'garde de la reprise';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5cb0000-0000-4000-8000-00000000f101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relance-ecarter@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5cb0000-0000-4000-8000-00000000f101';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f1a0', '[Essai] Écarter A', '[Essai] EA', '{9956}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000f1b0', '[Essai] Écarter B', '[Essai] EB', '{9956}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000f101', 'vd_camac', '[Essai] écarter', 'enquete', 'VD', 'Nyon', '[Essai] écarter', (now() at time zone 'Europe/Zurich')::date + 10);
-- L : une lettre partie, sa date de relance posée par l'application à l'envoi, à venir (dans 5 jours).
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_email, sent_at, sent_via, next_action_on) values
  ('00000000-0000-4000-8000-0000000f1001', '00000000-0000-4000-8000-00000000f101', '00000000-0000-4000-8000-00000000f1a0', 'prise_de_contact', 'envoye', 'email',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'client@exemple.local', now() - interval '12 days', 'app', (now() at time zone 'Europe/Zurich')::date + 5);
-- D1 : un devis en attente, sa date posée à l'envoi, à venir. D2 : gagné (sa date n'est jamais touchée). D3 : sa relance est
-- partie. D4 : sa relance est déjà écartée. D5 : une relance « à la demande » (« Relancer »), écartée puis redemandée.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, client_email,
  outcome, outcome_amount, next_action_on, sent_at, sent_version, sent_channel, sent_to)
select ('00000000-0000-4000-8000-0000000f110' || n)::uuid, '00000000-0000-4000-8000-00000000f1a0', '[Essai] écarter ' || n, '[Essai]', 'done',
  '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', 'client@exemple.local', 'devis', 100,
  (now() at time zone 'Europe/Zurich')::date + 5, now() - interval '12 days', 1, 'main_propre', 'client@exemple.local'
from generate_series(1, 5) n;
insert into public.follow_ups (id, draft_id, quote_id, reason, status, subject, body, recipient_email, sent_at) values
  ('00000000-0000-4000-8000-0000000f1215', null, '00000000-0000-4000-8000-0000000f1105', 'a_la_demande', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null),
  ('00000000-0000-4000-8000-0000000f1201', '00000000-0000-4000-8000-0000000f1001', null, 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null),
  ('00000000-0000-4000-8000-0000000f1211', null, '00000000-0000-4000-8000-0000000f1101', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null),
  ('00000000-0000-4000-8000-0000000f1212', null, '00000000-0000-4000-8000-0000000f1102', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null),
  ('00000000-0000-4000-8000-0000000f1213', null, '00000000-0000-4000-8000-0000000f1103', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', 'client@exemple.local', now()),
  ('00000000-0000-4000-8000-0000000f1214', null, '00000000-0000-4000-8000-0000000f1104', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null);
update public.quotes set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000f1102';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5cb0000-0000-4000-8000-00000000f101","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f1a0';
  t constant date := (now() at time zone 'Europe/Zurich')::date;
  j jsonb;
begin
  -- La lettre : écartée, datée, signée « patron », sa date à venir (posée par l'application) effacée, en une fois.
  j := public.relance_ecarter('00000000-0000-4000-8000-0000000f1201', a);
  assert j = jsonb_build_object('relance', '00000000-0000-4000-8000-0000000f1201', 'ecartee_le', now(), 'date_effacee', t + 5), format('lettre : %s', j);
  assert (select status = 'ignore' and ecartee_par = 'patron' and ecartee_le = now() from public.follow_ups where id = '00000000-0000-4000-8000-0000000f1201'), 'lettre : l''écart';
  assert (select next_action_on is null from public.offer_drafts where id = '00000000-0000-4000-8000-0000000f1001'), 'lettre : date effacée';
  -- Le devis : de même ; il se tait (ni geste, ni « Pas de date de relance »).
  j := public.relance_ecarter('00000000-0000-4000-8000-0000000f1211', a);
  assert j ->> 'date_effacee' = (t + 5)::text and (select next_action_on is null from public.quotes where id = '00000000-0000-4000-8000-0000000f1101'), format('devis : %s', j);
  assert not exists (select 1 from public.day_gestures(t, a) g where g.id = '00000000-0000-4000-8000-0000000f1101'), 'devis : rien à faire';
  assert (select x.blocage from public.chantiers_rail_partiel(array[a], null, null, false, null) x where x.quote_id = '00000000-0000-4000-8000-0000000f1101') is null,
    'devis : pas de « Pas de date de relance »';
  -- Gagné : la relance s'écarte, la date n'est pas touchée.
  j := public.relance_ecarter('00000000-0000-4000-8000-0000000f1212', a);
  assert j -> 'date_effacee' = 'null'::jsonb and (select next_action_on = t + 5 from public.quotes where id = '00000000-0000-4000-8000-0000000f1102'), format('gagné : %s', j);
  -- Les refus : partie, déjà écartée, introuvable, d'une autre entreprise.
  assert pg_temp.refus(format('select public.relance_ecarter(%L, %L)', '00000000-0000-4000-8000-0000000f1213', a))
       = '55000 409 Cette relance vient de partir : elle ne s''écarte plus.', 'partie';
  assert pg_temp.refus(format('select public.relance_ecarter(%L, %L)', '00000000-0000-4000-8000-0000000f1201', a))
       = '55000 409 Cette relance a été écartée : rechargez la page.', 'déjà écartée';
  assert pg_temp.refus(format('select public.relance_ecarter(%L, %L)', '00000000-0000-4000-8000-0000000f12ff', a)) = 'P0002 404 Relance introuvable.', 'introuvable';
  assert pg_temp.refus(format('select public.relance_ecarter(%L, %L)', '00000000-0000-4000-8000-0000000f1214', '00000000-0000-4000-8000-00000000f1b0'))
       = 'P0002 404 Relance introuvable.', 'autre entreprise';
  assert (select status from public.follow_ups where id = '00000000-0000-4000-8000-0000000f1214') = 'a_valider', 'refusée : rien n''a changé';
  -- Une écriture directe qui écarte, même en se disant « patron », est un écart d'office ; il ne fait pas taire le devis.
  update public.follow_ups set status = 'ignore', ecartee_par = 'patron' where id = '00000000-0000-4000-8000-0000000f1214';
  assert (select ecartee_par = 'office' from public.follow_ups where id = '00000000-0000-4000-8000-0000000f1214'), 'écriture directe : office';
  -- La trace ne se réécrit pas à la main : ni « patron » et une autre date sur une ligne déjà écartée, ni effacée.
  update public.follow_ups set ecartee_par = 'patron', ecartee_le = now() - interval '40 days' where id = '00000000-0000-4000-8000-0000000f1214';
  assert (select ecartee_par = 'office' and ecartee_le = now() from public.follow_ups where id = '00000000-0000-4000-8000-0000000f1214'), 'trace : pas réécrite';
  update public.follow_ups set ecartee_par = null, ecartee_le = null where id = '00000000-0000-4000-8000-0000000f1201';
  assert (select ecartee_par = 'patron' and ecartee_le = now() from public.follow_ups where id = '00000000-0000-4000-8000-0000000f1201'), 'trace : pas effacée';
  insert into public.follow_ups (quote_id, reason, status, subject, body, recipient_email, ecartee_par, ecartee_le)
  values ('00000000-0000-4000-8000-0000000f1104', 'a_la_demande', 'ignore', '[Essai]', '[Essai]', 'client@exemple.local', 'patron', now() - interval '40 days');
  assert (select ecartee_par = 'office' and ecartee_le = now() from public.follow_ups where quote_id = '00000000-0000-4000-8000-0000000f1104' and reason = 'a_la_demande'),
    'trace : pas d''insertion « patron »';

  -- « Relancer » (src/quotes/relance.ts : la même ligne « à la demande », de nouveau à valider, avec la session de l'équipe)
  -- après « Ne pas relancer », sans date posée : passe ; l'écart d'avant ne compte plus ; le devis est suivi.
  j := public.relance_ecarter('00000000-0000-4000-8000-0000000f1215', a);
  assert (select next_action_on is null from public.quotes where id = '00000000-0000-4000-8000-0000000f1105'), 'D5 : écarté, date effacée';
  update public.follow_ups set status = 'a_valider', sent_at = null, send_error = null
  where id = '00000000-0000-4000-8000-0000000f1215' and status <> 'a_valider';
  assert (select status = 'a_valider' and ecartee_le is null and ecartee_par is null from public.follow_ups where id = '00000000-0000-4000-8000-0000000f1215'),
    'D5 : « Relancer » passe, plus de trace d''écart';
  assert exists (select 1 from public.day_gestures(t, a) g where g.id = '00000000-0000-4000-8000-0000000f1105' and g.kind = 'suivi'), 'D5 : suivi';
  assert not exists (select 1 from public.day_gestures(t + 40, a) g where g.id = '00000000-0000-4000-8000-0000000f1105' and g.kind = 'rappel_devis'),
    'D5 : pas de rappel fondé sur l''écart d''avant';
end;
$$;

-- La reprise : la tâche du matin (clé de service) ne reprend pas une relance écartée par le patron sans date posée depuis ;
-- l'écart d'office, lui, se reprend.
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
begin
  assert pg_temp.refus($q$update public.follow_ups set status = 'a_valider' where id = '00000000-0000-4000-8000-0000000f1211' and status = 'ignore'$q$)
       = '55000 409 Cette relance a été écartée : rechargez la page.', 'devis : pas de reprise sans date';
  assert pg_temp.refus($q$update public.follow_ups set status = 'a_valider' where id = '00000000-0000-4000-8000-0000000f1201' and status = 'ignore'$q$)
       = '55000 409 Cette relance a été écartée : rechargez la page.', 'lettre : pas de reprise sans date';
  assert (select count(*) from public.follow_ups where id in ('00000000-0000-4000-8000-0000000f1211', '00000000-0000-4000-8000-0000000f1201') and status = 'ignore') = 2,
    'toujours écartées';
  assert pg_temp.refus($q$update public.follow_ups set status = 'a_valider' where id = '00000000-0000-4000-8000-0000000f1214' and status = 'ignore'$q$) = 'ok',
    'écart d''office : repris';
end;
$$;
reset role;

-- Le patron pose une date après l'écart : la tâche du matin reprend la relance (à valider, l'écart effacé), le devis est
-- suivi.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5cb0000-0000-4000-8000-00000000f101","role":"authenticated"}', true) \g /dev/null
update public.quotes set next_action_on = (now() at time zone 'Europe/Zurich')::date where id = '00000000-0000-4000-8000-0000000f1101';
update public.offer_drafts set next_action_on = (now() at time zone 'Europe/Zurich')::date where id = '00000000-0000-4000-8000-0000000f1001';
reset role;
set local role service_role;
do $$
begin
  assert pg_temp.refus($q$update public.follow_ups set status = 'a_valider' where id in ('00000000-0000-4000-8000-0000000f1211', '00000000-0000-4000-8000-0000000f1201') and status = 'ignore'$q$) = 'ok',
    'date posée après l''écart : reprise';
  assert (select bool_and(status = 'a_valider' and ecartee_le is null and ecartee_par is null) from public.follow_ups
          where id in ('00000000-0000-4000-8000-0000000f1211', '00000000-0000-4000-8000-0000000f1201')), 'reprises : l''écart effacé';
  assert exists (select 1 from public.day_gestures((now() at time zone 'Europe/Zurich')::date) g
                 where g.id = '00000000-0000-4000-8000-0000000f1101' and g.kind = 'suivi'), 'le devis repris est suivi';
end;
$$;
reset role;

-- Hors de l'équipe : 42501 ; anon et la clé de service : pas le droit d'appeler.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5cb0000-0000-4000-8000-00000000f1ff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert pg_temp.refus(format('select public.relance_ecarter(%L, %L)', '00000000-0000-4000-8000-0000000f1214', '00000000-0000-4000-8000-00000000f1a0')) like '42501 %', 'hors équipe';
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.relance_ecarter('00000000-0000-4000-8000-0000000f1214', '00000000-0000-4000-8000-00000000f1a0'); assert false, 'anon';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role service_role;
do $$ begin
  begin perform public.relance_ecarter('00000000-0000-4000-8000-0000000f1214', '00000000-0000-4000-8000-00000000f1a0'); assert false, 'clé de service';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'relance_ecarter : tous les essais passent'
