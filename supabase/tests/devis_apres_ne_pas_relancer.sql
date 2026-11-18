-- Essais de la migration 20261117540000 (après « Ne pas relancer », le devis ne réclame plus rien ; une relance de devis à
-- valider compte dans la pastille) sur la base locale, sans rien y laisser : transaction annulée. Entreprises, compte,
-- chantiers, devis, lettres et relances « [Essai] » (code 9960), plus les lignes réelles de la base locale (comparées,
-- jamais à une valeur fixe). Les dates sont prises au jour de Zurich.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_apres_ne_pas_relancer.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c70000-0000-4000-8000-00000000de01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-ne-pas-relancer@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c70000-0000-4000-8000-00000000de01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000dea0', '[Essai] Devis relance', '[Essai] DR', '{9960}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000deb0', '[Essai] Lettres relance', '[Essai] LR', '{9960}', '{VD}', true);

-- Entreprise A, des devis seulement, tous envoyés il y a 12 jours dans leur dernière version, en attente de réponse :
--  1 sans date, aucune relance · 2 sans date, relance écartée · 3 date à venir, relance écartée · 4 date arrivée, relance
--  écartée (la tâche du matin la reprendra) · 5 date à venir, relance à valider · 6 sans date, relance à valider · 7 perdu,
--  sans date, relance écartée · 8 gagné, relance à valider puis écartée d'office · 9 date arrivée et relance à valider.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, client_email,
  outcome, outcome_amount, next_action_on, sent_at, sent_version, sent_channel, sent_to)
select ('00000000-0000-4000-8000-0000000de0a' || n)::uuid, '00000000-0000-4000-8000-00000000dea0', '[Essai] devis ' || n, '[Essai]', 'done',
  '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', 'client@exemple.local', 'devis', 100,
  case when n in (3, 5) then (now() at time zone 'Europe/Zurich')::date + 6 when n in (4, 9) then (now() at time zone 'Europe/Zurich')::date - 1 end,
  now() - interval '12 days' - (n || ' minutes')::interval, 1, 'main_propre', 'client@exemple.local'
from generate_series(1, 9) n;
insert into public.follow_ups (quote_id, reason, status, subject, body, recipient_email)
select ('00000000-0000-4000-8000-0000000de0a' || n)::uuid, 'sans_reponse', case when n in (2, 3, 4, 7) then 'ignore' else 'a_valider' end,
  '[Essai]', '[Essai]', 'client@exemple.local'
from unnest(array[2, 3, 4, 5, 6, 7, 8, 9]) n;
-- Les écarts du patron (« Ne pas relancer », relance_ecarter) : ici posés directement, puis signés « patron » (une écriture
-- qui écarte d'elle-même est un écart d'office, 20261117550000 ; la trace ne s'écrit pas à la main : le déclencheur est
-- suspendu le temps de ces données d'essai, transaction annulée). L'écart efface la date de relance (20261117550000) : les
-- dates de 3 (à venir) et 4 (arrivée) ont été posées après l'écart.
alter table public.follow_ups disable trigger follow_ups_trace_ecart;
update public.follow_ups set ecartee_par = 'patron' where status = 'ignore' and quote_id::text like '00000000-0000-4000-8000-0000000de0a%';
alter table public.follow_ups enable trigger follow_ups_trace_ecart;
update public.quotes set outcome = 'perdu', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000de0a7';
update public.quotes set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000de0a8';

-- Entreprise B, des lettres envoyées sans date de relance : L1 avec une relance écartée par le patron, L2 sans relance, L3
-- avec une relance écartée d'office (le scénario de la relecture : la lettre gagnée, une relance qui partait échoue, le
-- déclencheur follow_ups_suivi_termine l'écarte avec le message de l'échec ; puis la lettre est rouverte).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-00000000de0' || n)::uuid, 'vd_camac', '[Essai] ne pas relancer ' || n, 'enquete', 'VD', 'Nyon',
  '[Essai] ne pas relancer ' || n, (now() at time zone 'Europe/Zurich')::date + 10
from generate_series(1, 3) n;
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_email, sent_at, sent_via)
select ('00000000-0000-4000-8000-0000000de0b' || n)::uuid, ('00000000-0000-4000-8000-00000000de0' || n)::uuid, '00000000-0000-4000-8000-00000000deb0',
  'prise_de_contact', 'envoye', 'email', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'client@exemple.local',
  now() - interval '12 days', 'app'
from generate_series(1, 3) n;
insert into public.follow_ups (draft_id, reason, status, subject, body, recipient_email) values
  ('00000000-0000-4000-8000-0000000de0b1', 'sans_reponse', 'ignore', '[Essai]', '[Essai]', 'client@exemple.local');
alter table public.follow_ups disable trigger follow_ups_trace_ecart;
update public.follow_ups set ecartee_par = 'patron' where draft_id = '00000000-0000-4000-8000-0000000de0b1';
alter table public.follow_ups enable trigger follow_ups_trace_ecart;
-- L3 : la relance part (« Envoi en cours »), la lettre est notée gagnée, l'envoi échoue (comme src/followups/send.ts : à
-- valider, le message de l'échec) : le déclencheur l'écarte d'office ; puis la lettre est rouverte.
insert into public.follow_ups (id, draft_id, reason, status, subject, body, recipient_email, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000de0c3', '00000000-0000-4000-8000-0000000de0b3', 'sans_reponse', 'envoye', '[Essai]', '[Essai]',
   'client@exemple.local', now(), 'Envoi en cours');
update public.offer_drafts set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000de0b3';
update public.follow_ups set status = 'a_valider', sent_at = null, send_error = '[Essai] Envoi impossible : boîte pleine'
where id = '00000000-0000-4000-8000-0000000de0c3';
do $$ begin
  assert (select status from public.follow_ups where id = '00000000-0000-4000-8000-0000000de0c3') = 'ignore', 'L3 : écartée d''office';
end; $$;
update public.offer_drafts set outcome = null, outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000de0b3';

-- Le geste de chaque devis (une seule sorte par devis), son « ce qui bloque » dans la liste des chantiers, et les nombres.
create function pg_temp.gestes() returns text language sql stable as $f$
  select string_agg(right(g.id::text, 1) || ':' || g.kind, ' ' order by g.id, g.kind)
  from public.day_gestures((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000000dea0') g where g.ref = 'devis'
$f$;
create function pg_temp.blocages() returns text language sql stable as $f$
  select string_agg(right(x.quote_id::text, 1) || ':' || coalesce(x.blocage, '-') || ':' || x.relance_a_faire, ' ' order by x.quote_id)
  from public.chantiers_rail_partiel(array['00000000-0000-4000-8000-00000000dea0'::uuid], null, null, false, null) x where x.quote_id is not null
$f$;
create function pg_temp.verifier(qui text) returns void language plpgsql as $f$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000dea0';
  b constant uuid := '00000000-0000-4000-8000-00000000deb0';
  t constant date := (now() at time zone 'Europe/Zurich')::date;
  c jsonb;
  k text;
begin
  -- 1 réclame une suite ; 2, 3 (relance écartée, sans date ou date à venir) rien ; 4 (date arrivée) suivi ; 5, 6 (relance à
  -- valider, date plus loin ou pas de date) suivi ; 7 perdu rien ; 8 gagné : son « Signé », jamais suivi ; 9 suivi, une fois.
  assert pg_temp.gestes() = '1:sans_suite 4:suivi 5:suivi 6:suivi 8:signe 9:suivi', format('%s : %s', qui, pg_temp.gestes());
  assert pg_temp.blocages() = '1:relance_a_dater:false 2:-:false 3:-:false 4:relance_due:true 5:relance_due:true 6:relance_due:true 7:-:false 8:-:false 9:relance_due:true',
    format('%s : %s', qui, pg_temp.blocages());
  -- Les nombres : day_counts = day_gestures = la liste des chantiers (« Relances »), pour l'entreprise et pour toutes.
  c := public.day_counts(t, a);
  assert (c ->> 'g_suivi')::integer = 4 and (c ->> 'g_sans_suite')::integer = 1, format('%s : %s %s', qui, c ->> 'g_suivi', c ->> 'g_sans_suite');
  assert (c ->> 'g_suivi')::integer = ((public.chantiers_page(array[a], null, 0, 0) -> 'chiffres') ->> 'relances')::integer,
    qui || ' : suivis = relances de la liste des chantiers';
  assert (c ->> 'g_suivi')::integer = (public.chantiers_page(array[a], 'relances', 500, 0, null, null, false) ->> 'total')::integer,
    qui || ' : suivis = la liste « Relances »';
  foreach k in array array['suivi', 'sans_suite'] loop
    assert (c -> 'toutes' ->> ('g_' || k))::integer = (public.day_counts(t) ->> ('g_' || k))::integer
       and (public.day_counts(t) ->> ('g_' || k))::integer = (select count(*) from public.day_gestures(t) g where g.kind = k),
      format('%s : %s, toutes', qui, k);
  end loop;
  -- Aucun devis compté deux fois, ici comme dans toute la base.
  assert not exists (select 1 from public.day_gestures(t) g where g.ref = 'devis' group by g.id having count(*) > 1), qui || ' : un geste par devis';
  -- Lettres : L1 (relance écartée par le patron, pas de date) ne réclame rien ; L2 garde « Pas de date de relance » ; L3
  -- (écartée d'office, rouverte) le redemande.
  assert (select string_agg(right(x.project_id::text, 1) || ':' || coalesce(x.blocage, '-'), ' ' order by x.project_id)
          from public.chantiers_rail_partiel(array[b], array['00000000-0000-4000-8000-00000000de01'::uuid, '00000000-0000-4000-8000-00000000de02', '00000000-0000-4000-8000-00000000de03'], null, false, null) x) = '1:- 2:relance_a_dater 3:relance_a_dater',
    format('%s, lettres : %s', qui, (select string_agg(right(x.project_id::text, 1) || ':' || coalesce(x.blocage, '-'), ' ' order by x.project_id)
          from public.chantiers_rail_partiel(array[b], array['00000000-0000-4000-8000-00000000de01'::uuid, '00000000-0000-4000-8000-00000000de02', '00000000-0000-4000-8000-00000000de03'], null, false, null) x));
end;
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c70000-0000-4000-8000-00000000de01","role":"authenticated"}', true) \g /dev/null
select pg_temp.verifier('équipe') \g /dev/null
reset role;
-- La clé de service (l'alerte et le récapitulatif du matin) : les mêmes gestes et les mêmes nombres.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
select pg_temp.verifier('clé de service') \g /dev/null
reset role;
select set_config('request.jwt.claims', '{"sub":"e5c70000-0000-4000-8000-00000000de01","role":"authenticated"}', true) \g /dev/null

-- Le patron pose une date sur 2 (relance écartée) : il redevient un devis daté comme les autres. À venir : rien à faire
-- aujourd'hui ; arrivée : suivi. Il efface la date de 1 (jamais rien écarté) : il réclame toujours une suite.
update public.quotes set next_action_on = (now() at time zone 'Europe/Zurich')::date + 3 where id = '00000000-0000-4000-8000-0000000de0a2';
set local role authenticated;
do $$ begin
  assert pg_temp.gestes() = '1:sans_suite 4:suivi 5:suivi 6:suivi 8:signe 9:suivi', 'date à venir : ' || pg_temp.gestes();
  assert pg_temp.blocages() like '1:relance_a_dater:false 2:-:false %', 'date à venir : ' || pg_temp.blocages();
end; $$;
reset role;
update public.quotes set next_action_on = (now() at time zone 'Europe/Zurich')::date where id = '00000000-0000-4000-8000-0000000de0a2';
set local role authenticated;
do $$ begin
  assert pg_temp.gestes() = '1:sans_suite 2:suivi 4:suivi 5:suivi 6:suivi 8:signe 9:suivi', 'date arrivée : ' || pg_temp.gestes();
  assert pg_temp.blocages() like '1:relance_a_dater:false 2:relance_due:true %', 'date arrivée : ' || pg_temp.blocages();
end; $$;
reset role;
-- Renvoyé (src/quotes/send.ts efface ses relances), sans date : il réclame de nouveau une suite.
delete from public.follow_ups where quote_id = '00000000-0000-4000-8000-0000000de0a3';
update public.quotes set next_action_on = null where id = '00000000-0000-4000-8000-0000000de0a3';
set local role authenticated;
do $$ begin
  assert pg_temp.gestes() like '1:sans_suite 2:suivi 3:sans_suite %', 'sans relance : ' || pg_temp.gestes();
end; $$;
reset role;
rollback;

\echo 'devis_apres_ne_pas_relancer : tous les essais passent'
