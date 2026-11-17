-- Essais de la migration 20261117460000 (le résultat et les relances) sur la base locale, sans rien y laisser : transaction
-- annulée. Entreprises, compte, chantiers, lettres, offre, relances et devis « [Essai] » (code 9976). Les dates sont prises
-- au jour de Zurich : le test tient à toute heure (rejoué avec l'horloge d'essai, supabase/tests/outils/horloge_essai.sql,
-- à 00 h 15, 12 h 00 et 23 h 45). Le croisement de deux sessions : supabase/tests/resultat_et_relances_verrous.sh.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/resultat_et_relances.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
-- Un refus de public.refuser lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent.
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;
-- Écrit (insert ou update) et rend le refus lu : « code|message », ou « ok ».
create function pg_temp.essai(p_sql text) returns text language plpgsql as $aide$
begin
  execute p_sql;
  return 'ok';
exception when sqlstate 'PGRST' then
  return pg_temp.code_de(sqlstate, sqlerrm) || '|' || pg_temp.message_de(sqlstate, sqlerrm);
end;
$aide$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5bd0000-0000-4000-8000-00000000ae01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-resultat-relances@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5bd0000-0000-4000-8000-00000000ae01';
-- A, B, C : trois entreprises du groupe.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000aea0', '[Essai] Relances A', '[Essai] RA', '{9976}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000aeb0', '[Essai] Relances B', '[Essai] RB', '{9976}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000aec0', '[Essai] Relances C', '[Essai] RC', '{9976}', '{VD}', true);
-- P : un appel d'offres gardé pour A (l'offre O, questions parties) ; Q : une mise à l'enquête (lettres de A, B et C).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline) values
  ('00000000-0000-4000-8000-00000000ae01', 'simap', '[Essai] relances P', 'appel_offres', 'VD', 'Nyon', '[Essai] relances P', now() + interval '20 days');
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000ae02', 'vd_camac', '[Essai] relances Q', 'enquete', 'VD', 'Nyon', '[Essai] relances Q', (now() at time zone 'Europe/Zurich')::date + 10);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine) values
  ('00000000-0000-4000-8000-00000000ae01', '00000000-0000-4000-8000-00000000aea0', 'garder', gen_random_uuid(), 'entreprise'),
  ('00000000-0000-4000-8000-00000000ae01', '00000000-0000-4000-8000-00000000aeb0', 'garder', gen_random_uuid(), 'entreprise'),
  ('00000000-0000-4000-8000-00000000ae02', '00000000-0000-4000-8000-00000000aea0', 'garder', gen_random_uuid(), 'entreprise');
-- O : l'offre de A sur P, questions parties, relance due aujourd'hui et proposée. L : la lettre de A sur Q, relance proposée.
-- LB : la lettre de B sur P, relance proposée. LR : la lettre de C sur Q, relance réservée (« Envoi en cours »).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, recipient_email, next_action_on) values
  ('00000000-0000-4000-8000-0000000ae0a1', '00000000-0000-4000-8000-00000000ae01', '00000000-0000-4000-8000-00000000aea0', 'offre', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'adjudicateur@exemple.local', (now() at time zone 'Europe/Zurich')::date),
  ('00000000-0000-4000-8000-0000000ae0b1', '00000000-0000-4000-8000-00000000ae02', '00000000-0000-4000-8000-00000000aea0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local', null),
  ('00000000-0000-4000-8000-0000000ae0c1', '00000000-0000-4000-8000-00000000ae01', '00000000-0000-4000-8000-00000000aeb0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local', (now() at time zone 'Europe/Zurich')::date),
  ('00000000-0000-4000-8000-0000000ae0d1', '00000000-0000-4000-8000-00000000ae02', '00000000-0000-4000-8000-00000000aec0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local', null);
insert into public.follow_ups (id, draft_id, reason, status, subject, body, recipient_email, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000ae1a1', '00000000-0000-4000-8000-0000000ae0a1', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'adjudicateur@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000ae1b1', '00000000-0000-4000-8000-0000000ae0b1', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000ae1b2', '00000000-0000-4000-8000-0000000ae0b1', 'a_la_demande', 'ignore', '[Essai]', '[Essai]', 'client@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000ae1c1', '00000000-0000-4000-8000-0000000ae0c1', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000ae1c2', '00000000-0000-4000-8000-0000000ae0c1', 'a_la_demande', 'ignore', '[Essai]', '[Essai]', 'client@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000ae1d1', '00000000-0000-4000-8000-0000000ae0d1', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', 'client@exemple.local', now(), 'Envoi en cours');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bd0000-0000-4000-8000-00000000ae01","role":"authenticated"}', true) \g /dev/null

-- 2. « À relancer » : l'offre O (questions parties, relance proposée) y est, et reste dans « offres à préparer » ; le nombre
-- d'une famille est ses lignes (une seule lecture). LB (B, gardé) y est aussi, avant l'écart.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000aea0';
  b constant uuid := '00000000-0000-4000-8000-00000000aeb0';
begin
  assert array(select l.famille from public.lettres_et_offres(array[a]) l where l.draft_id = '00000000-0000-4000-8000-0000000ae0a1' order by l.famille)
       = array['a_relancer', 'offres_a_preparer'], format('O : %s',
         array(select l.famille from public.lettres_et_offres(array[a]) l where l.draft_id = '00000000-0000-4000-8000-0000000ae0a1'));
  assert (select l.relance_proposee from public.lettres_et_offres(array[a]) l
          where l.draft_id = '00000000-0000-4000-8000-0000000ae0a1' and l.famille = 'a_relancer'), 'O : relance proposée';
  assert exists (select 1 from public.lettres_et_offres(array[b]) l where l.draft_id = '00000000-0000-4000-8000-0000000ae0c1' and l.famille = 'a_relancer'), 'LB à relancer';
  -- Les rangs d'une famille vont de 1 au nombre de ses lignes (le nombre de la carte est celui de ses lignes).
  assert not exists (
    select 1 from (select l.famille, count(*) n, max(l.rang) m, count(distinct l.rang) d from public.lettres_et_offres(array[a, b]) l group by l.famille) f
    where f.n <> f.m or f.n <> f.d), 'rangs des familles';
end;
$$;

-- 1. « C'est signé » sur L (A, Q) : sa relance proposée est retirée dans la même écriture ; une autre relance ne se prépare
-- ni ne s'envoie plus. « Perdue » sur O : de même, avec la phrase de « perdu ».
update public.offer_drafts set outcome = 'gagne', outcome_amount = 2000, outcome_updated_at = now(), next_action_on = null
where id = '00000000-0000-4000-8000-0000000ae0b1';
update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now(), next_action_on = null
where id = '00000000-0000-4000-8000-0000000ae0a1';
do $$
declare
  r text;
begin
  assert not exists (select 1 from public.follow_ups where id in ('00000000-0000-4000-8000-0000000ae1a1', '00000000-0000-4000-8000-0000000ae1b1')),
    'relances proposées retirées';
  assert (select status from public.follow_ups where id = '00000000-0000-4000-8000-0000000ae1b2') = 'ignore', 'une relance écartée reste';
  -- Envoyer (ou remettre à valider) une relance de L : refusé.
  r := pg_temp.essai($q$update public.follow_ups set status = 'envoye', sent_at = now(), send_error = 'Envoi en cours' where id = '00000000-0000-4000-8000-0000000ae1b2'$q$);
  assert r = '55000|Ce chantier est signé : il n''y a plus de relance à prévoir.', format('envoyer, signé : %s', r);
  r := pg_temp.essai($q$update public.follow_ups set status = 'a_valider' where id = '00000000-0000-4000-8000-0000000ae1b2'$q$);
  assert r = '55000|Ce chantier est signé : il n''y a plus de relance à prévoir.', format('remettre à valider, signé : %s', r);
  -- Préparer une relance pour O (perdue) : refusé, la phrase de « perdu ».
  r := pg_temp.essai($q$insert into public.follow_ups (draft_id, reason, status, subject, body, recipient_email)
    values ('00000000-0000-4000-8000-0000000ae0a1', 'permis_delivre', 'a_valider', '[Essai]', '[Essai]', 'adjudicateur@exemple.local')$q$);
  assert r = '55000|Ce chantier est perdu : il n''y a plus de relance à prévoir.', format('préparer, perdu : %s', r);
  -- O n'est plus à relancer (perdue) ; elle n'est plus à préparer non plus si elle n'est plus gardée — ici elle l'est.
  assert not exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000aea0'::uuid]) l
                     where l.draft_id = '00000000-0000-4000-8000-0000000ae0a1' and l.famille = 'a_relancer'), 'O perdue : pas à relancer';
end;
$$;

-- Une réservation en cours sur LR (C) quand le résultat est noté : elle reste (elle part peut-être) ; si son envoi échoue,
-- elle devient « ignore » au lieu de revenir à valider ; sa confirmation (« Oui, elle est partie ») reste permise.
update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000ae0d1';
do $$ begin
  assert (select status from public.follow_ups where id = '00000000-0000-4000-8000-0000000ae1d1') = 'envoye', 'réservée : reste';
  update public.follow_ups set send_error = null where id = '00000000-0000-4000-8000-0000000ae1d1';
  update public.follow_ups set status = 'a_valider', sent_at = null, send_error = '[Essai] refusé par le serveur' where id = '00000000-0000-4000-8000-0000000ae1d1';
  assert (select status from public.follow_ups where id = '00000000-0000-4000-8000-0000000ae1d1') = 'ignore', 'réservation relâchée : écartée';
end; $$;

-- Le chantier P écarté pour B (une décision « ecarter ») : la relance proposée de LB est retirée ; la tâche du matin n'en
-- prépare pas d'autre (rien n'est écrit, sans erreur) ; l'envoyer est refusé ; LB n'est plus « à relancer ».
reset role;
update public.project_company_triage set decision = 'ecarter', reason = 'autre'
where project_id = '00000000-0000-4000-8000-00000000ae01' and company_id = '00000000-0000-4000-8000-00000000aeb0';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bd0000-0000-4000-8000-00000000ae01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  r text;
begin
  assert not exists (select 1 from public.follow_ups where id = '00000000-0000-4000-8000-0000000ae1c1'), 'écarté : relance retirée';
  r := pg_temp.essai($q$update public.follow_ups set status = 'envoye', sent_at = now(), send_error = 'Envoi en cours' where id = '00000000-0000-4000-8000-0000000ae1c2'$q$);
  assert r = '55000|Ce chantier est écarté : il n''y a plus de relance à prévoir.', format('envoyer, écarté : %s', r);
  assert not exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000aeb0'::uuid]) l
                     where l.draft_id = '00000000-0000-4000-8000-0000000ae0c1' and l.famille = 'a_relancer'), 'LB écartée : pas à relancer';
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
insert into public.follow_ups (draft_id, reason, status, subject, body, recipient_email)
values ('00000000-0000-4000-8000-0000000ae0c1', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local')
on conflict (draft_id, reason) do nothing;
do $$ begin
  assert not exists (select 1 from public.follow_ups where draft_id = '00000000-0000-4000-8000-0000000ae0c1' and reason = 'sans_reponse'), 'matin : rien écrit';
end; $$;
reset role;

-- 3. Le montant gagné d'une ligne Signé (signe_ht) : Q, avec la lettre de A gagnée (2 000) et un devis gagné de A (2 500) :
-- le devis seul ; avec la lettre de C gagnée (3 000) en plus : 5 500 pour A et C, 3 000 pour C seule ; sans montant noté :
-- nul. Une ligne d'une autre étape : nul.
insert into public.quotes (id, company_id, project_id, title, description, status, positions, total, version, client_name,
  sent_at, sent_version, sent_channel, outcome, outcome_amount, outcome_updated_at) values
  ('00000000-0000-4000-8000-0000000ae2a1', '00000000-0000-4000-8000-00000000aea0', '00000000-0000-4000-8000-00000000ae02', '[Essai] relances devis', '[Essai]', 'done',
   '[{"unit_price": 2500, "quantity": 1}]', 2500, 1, '[Essai] Client', now(), 1, 'main_propre', 'gagne', 2500, now());
create function pg_temp.signe_ht(c uuid[]) returns numeric language sql as $f$
  select (l.value ->> 'signe_ht')::numeric
  from jsonb_array_elements(public.chantiers_page(c, 'signe', 500, 0, null, null, false) -> 'lignes') l
  where l.value ->> 'project_id' = '00000000-0000-4000-8000-00000000ae02'
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bd0000-0000-4000-8000-00000000ae01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000aea0';
  c constant uuid := '00000000-0000-4000-8000-00000000aec0';
begin
  assert pg_temp.signe_ht(array[a]) = 2500, format('A : %s', pg_temp.signe_ht(array[a]));
  -- Le même montant que le mur pour ce chantier (devis de A ; la lettre de A ne compte pas deux fois).
  assert pg_temp.signe_ht(array[a]) = (select sum(w.amount_ht) from public.won_wall(extract(year from now() at time zone 'Europe/Zurich')::int) w
                                       where w.project_id = '00000000-0000-4000-8000-00000000ae02' and w.company_id = a), 'A = mur';
end;
$$;
reset role;
update public.offer_drafts set outcome = 'gagne', outcome_amount = 3000, outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000ae0d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bd0000-0000-4000-8000-00000000ae01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000aea0';
  c constant uuid := '00000000-0000-4000-8000-00000000aec0';
begin
  assert pg_temp.signe_ht(array[a, c]) = 5500, format('A et C : %s', pg_temp.signe_ht(array[a, c]));
  assert pg_temp.signe_ht(array[c]) = 3000, format('C : %s', pg_temp.signe_ht(array[c]));
end;
$$;
reset role;
update public.offer_drafts set outcome_amount = null where id = '00000000-0000-4000-8000-0000000ae0d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bd0000-0000-4000-8000-00000000ae01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert pg_temp.signe_ht(array['00000000-0000-4000-8000-00000000aec0'::uuid]) is null, 'C sans montant : nul';
  -- P (Contacté ou Gardé pour A et B) n'est pas Signé : pas de montant.
  assert not exists (
    select 1 from jsonb_array_elements(public.chantiers_page(array['00000000-0000-4000-8000-00000000aea0'::uuid], null, 500, 0, null, null, false) -> 'lignes') l
    where l.value ->> 'project_id' = '00000000-0000-4000-8000-00000000ae01' and l.value ->> 'signe_ht' is not null), 'P : nul';
end; $$;
reset role;

rollback;

\echo 'resultat_et_relances : tous les essais passent'
