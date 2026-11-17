-- Essais de la migration 20261117490000 (« Renvoyer » une relance après un résultat est refusé par la base) sur la base
-- locale, sans rien y laisser : transaction annulée. Entreprises, chantiers, lettres et relances « [Essai] » (code 9973).
-- Le croisement de deux sessions (un résultat noté pendant une réservation) est celui de 20261117460000 (même verrou :
-- supabase/tests/resultat_et_relances_verrous.sh).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/renvoi_apres_resultat.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
create function pg_temp.essai(p_sql text) returns text language plpgsql as $aide$
begin
  execute p_sql;
  return 'ok';
exception when sqlstate 'PGRST' then
  return (sqlerrm::jsonb ->> 'code') || '|' || (sqlerrm::jsonb ->> 'message');
end;
$aide$;

insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000d7a0', '[Essai] Renvoi A', '[Essai] RA', '{9973}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000d7b0', '[Essai] Renvoi B', '[Essai] RB', '{9973}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000d701', 'vd_camac', '[Essai] renvoi', 'enquete', 'VD', 'Nyon', '[Essai] renvoi', (now() at time zone 'Europe/Zurich')::date + 10);
-- Quatre lettres parties (L1 à L3 de A sur des chantiers à part, L4 de B), chacune avec une relance réservée il y a une heure
-- et jamais confirmée (« Envoi en cours »).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-00000000d70' || n)::uuid, 'vd_camac', '[Essai] renvoi ' || n, 'enquete', 'VD', 'Nyon', '[Essai] renvoi ' || n,
  (now() at time zone 'Europe/Zurich')::date + 10
from generate_series(2, 4) n;
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, recipient_email)
select ('00000000-0000-4000-8000-0000000d70a' || n)::uuid, ('00000000-0000-4000-8000-00000000d70' || n)::uuid,
  case when n = 4 then '00000000-0000-4000-8000-00000000d7b0'::uuid else '00000000-0000-4000-8000-00000000d7a0'::uuid end,
  'prise_de_contact', 'envoye', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local'
from generate_series(1, 4) n;
insert into public.follow_ups (id, draft_id, reason, status, subject, body, recipient_email, sent_at, send_error)
select ('00000000-0000-4000-8000-0000000d71a' || n)::uuid, ('00000000-0000-4000-8000-0000000d70a' || n)::uuid, 'sans_reponse', 'envoye',
  '[Essai]', '[Essai]', 'client@exemple.local', now() - interval '1 hour', 'Envoi en cours'
from generate_series(1, 4) n;

-- Les résultats : L1 signée, L2 perdue, L3 son chantier écarté pour A ; L4 sans résultat.
update public.offer_drafts set outcome = 'gagne', outcome_amount = 1000, outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000d70a1';
update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000d70a2';
insert into public.project_company_triage (project_id, company_id, decision, reason, geste, origine)
values ('00000000-0000-4000-8000-00000000d703', '00000000-0000-4000-8000-00000000d7a0', 'ecarter', 'autre', gen_random_uuid(), 'entreprise');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  r text;
  renvoi constant text := $q$update public.follow_ups set sent_at = now(), send_error = 'Envoi en cours' where id = '00000000-0000-4000-8000-0000000d71a%s'$q$;
begin
  -- Les relances déjà réservées au moment du résultat restent (elles partent peut-être : le patron les avait validées).
  assert (select count(*) from public.follow_ups where id::text like '00000000-0000-4000-8000-0000000d71a%' and status = 'envoye') = 4, 'réservées : restent';
  -- « Renvoyer » (une nouvelle réservation : la date avance) : refusé après un résultat, avec la phrase du résultat.
  r := pg_temp.essai(format(renvoi, 1));
  assert r = '55000|Ce chantier est signé : il n''y a plus de relance à prévoir.', format('renvoi, signé : %s', r);
  r := pg_temp.essai(format(renvoi, 2));
  assert r = '55000|Ce chantier est perdu : il n''y a plus de relance à prévoir.', format('renvoi, perdu : %s', r);
  r := pg_temp.essai(format(renvoi, 3));
  assert r = '55000|Ce chantier est écarté : il n''y a plus de relance à prévoir.', format('renvoi, écarté : %s', r);
  assert (select count(*) from public.follow_ups where id::text like '00000000-0000-4000-8000-0000000d71a%' and sent_at < now() - interval '30 minutes') = 4,
    'refus : rien écrit';
  -- Sans résultat : le renvoi passe.
  assert pg_temp.essai(format(renvoi, 4)) = 'ok', 'renvoi, sans résultat';

  -- Un renvoi qui échoue remet l'ancienne date (en arrière) : permis, même après un résultat.
  assert pg_temp.essai($q$update public.follow_ups set sent_at = now() - interval '2 hours' where id = '00000000-0000-4000-8000-0000000d71a1'$q$) = 'ok',
    'retour à l''ancienne date';
  -- « Oui, elle est partie » (la date ne change pas) et l'enregistrement d'un envoi réussi (même date) : permis.
  assert pg_temp.essai($q$update public.follow_ups set status = 'envoye', send_error = null where id = '00000000-0000-4000-8000-0000000d71a1'$q$) = 'ok',
    'oui, elle est partie, signé';
  assert pg_temp.essai($q$update public.follow_ups set status = 'envoye', send_error = null where id = '00000000-0000-4000-8000-0000000d71a2'$q$) = 'ok',
    'oui, elle est partie, perdu';
  assert (select count(*) from public.follow_ups where id in ('00000000-0000-4000-8000-0000000d71a1', '00000000-0000-4000-8000-0000000d71a2')
          and status = 'envoye' and send_error is null) = 2, 'confirmées';
  -- Une relance confirmée qui change de date (sans « Envoi en cours » avant) n'est pas une réservation : rien ne change pour elle.
  assert pg_temp.essai($q$update public.follow_ups set sent_at = now() where id = '00000000-0000-4000-8000-0000000d71a1'$q$) = 'ok', 'date d''une relance partie';
end;
$$;
reset role;

rollback;

\echo 'renvoi_apres_resultat : tous les essais passent'
