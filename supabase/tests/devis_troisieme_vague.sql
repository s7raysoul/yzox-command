-- Essais de la migration 20261117220000 (la raison d'un devis abandonné, la relance à la demande, la réponse gardée à une
-- question du client, envoi éteint ; l'entreprise qui a un devis signé ne se supprime pas) sur la base locale, sans rien y
-- laisser : transaction annulée. Entreprises, comptes, devis et messages « [Essai] » (code 9999).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_troisieme_vague.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b30000-0000-4000-8000-00000000ff01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-v3-membre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5b30000-0000-4000-8000-00000000ff02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-v3-admin@exemple.local', '{"full_name":"[Essai] Administrateur"}');
update public.profiles set role = 'membre' where id = 'e5b30000-0000-4000-8000-00000000ff01';
update public.profiles set role = 'admin' where id = 'e5b30000-0000-4000-8000-00000000ff02';
-- A : un devis signé ; B : un devis envoyé, pas signé.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000ffa0', '[Essai] Devis v3 A', '[Essai] A', '{9999}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000ffb0', '[Essai] Devis v3 B', '[Essai] B', '{9999}', '{VD}', true);
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name,
  sent_at, sent_version, sent_channel, accept_token_hash, accept_until, accepted_at, accepted_name, accepted_version, outcome) values
  ('00000000-0000-4000-8000-0000000ff0a1', '00000000-0000-4000-8000-00000000ffa0', '[Essai] signé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 1, 'lien', repeat('a', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', '[Essai] Client', 1, 'gagne'),
  ('00000000-0000-4000-8000-0000000ff0b1', '00000000-0000-4000-8000-00000000ffb0', '[Essai] envoyé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 1, 'lien', repeat('b', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, null, null, null, 'devis');
insert into public.quote_messages (id, quote_id, kind, body, quote_version) values
  ('00000000-0000-4000-8000-0000000ff0c1', '00000000-0000-4000-8000-0000000ff0b1', 'question', '[Essai] La pose est-elle comprise ?', 1),
  ('00000000-0000-4000-8000-0000000ff0c2', '00000000-0000-4000-8000-0000000ff0a1', 'question', '[Essai] Et le délai ?', 1);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b30000-0000-4000-8000-00000000ff01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  b constant uuid := '00000000-0000-4000-8000-0000000ff0b1';
  r uuid;
begin
  -- 1. La raison d'un devis abandonné.
  update public.quotes set outcome = 'perdu', outcome_updated_at = now(), lost_reason = '[Essai] Trop cher' where id = b;
  begin update public.quotes set lost_reason = '' where id = b; assert false, 'raison vide';
  exception when check_violation then null; end;
  update public.quotes set outcome = 'devis', lost_reason = null where id = b;

  -- 2. La relance à la demande : une au plus par devis ; une autre raison inconnue refusée.
  insert into public.follow_ups (quote_id, reason, status, body, subject) values (b, 'a_la_demande', 'a_valider', '[Essai] Relance', '[Essai]');
  begin insert into public.follow_ups (quote_id, reason, status, body, subject) values (b, 'a_la_demande', 'a_valider', '[Essai]', '[Essai]');
    assert false, 'deux relances à la demande';
  exception when unique_violation then null; end;
  begin insert into public.follow_ups (quote_id, reason, status, body, subject) values (b, 'autre', 'a_valider', '[Essai]', '[Essai]');
    assert false, 'raison inconnue';
  exception when check_violation then null; end;

  -- 3. La réponse à une question : préparée, corrigée, gardée ; une par question ; la question de ce devis seulement.
  insert into public.quote_message_replies (message_id, quote_id, body, recipient_email, created_by)
  values ('00000000-0000-4000-8000-0000000ff0c1', b, '[Essai] Oui, la pose est comprise.', 'client@exemple.local', 'e5b30000-0000-4000-8000-00000000ff01')
  returning id into r;
  assert (select status = 'a_valider' and sent_at is null from public.quote_message_replies where id = r), 'préparée, pas partie';
  update public.quote_message_replies set body = '[Essai] Oui, la pose est comprise dans le prix.' where id = r;
  begin insert into public.quote_message_replies (message_id, quote_id, body) values ('00000000-0000-4000-8000-0000000ff0c1', b, '[Essai] bis');
    assert false, 'deux réponses à une question';
  exception when unique_violation then null; end;
  begin insert into public.quote_message_replies (message_id, quote_id, body) values ('00000000-0000-4000-8000-0000000ff0c2', b, '[Essai]');
    assert false, 'question d''un autre devis';
  exception when foreign_key_violation then null; end;
  begin update public.quote_message_replies set body = '' where id = r; assert false, 'réponse vide';
  exception when check_violation then null; end;
  -- L'envoi est éteint : l'équipe ne note pas une réponse partie, ne la supprime pas.
  begin update public.quote_message_replies set status = 'envoye', sent_at = now() where id = r; assert false, 'notée partie par l''équipe';
  exception when insufficient_privilege then null; end;
  begin update public.quote_message_replies set send_error = 'Envoi en cours' where id = r; assert false, 'marque d''envoi par l''équipe';
  exception when insufficient_privilege then null; end;
  begin delete from public.quote_message_replies where id = r; assert false, 'supprimée par l''équipe';
  exception when insufficient_privilege then null; end;
  -- « Question traitée » : la question est marquée, la réponse gardée.
  update public.quote_messages set handled_at = now(), handled_by = 'e5b30000-0000-4000-8000-00000000ff01' where id = '00000000-0000-4000-8000-0000000ff0c1';
  assert exists (select 1 from public.quote_message_replies where id = r and status = 'a_valider'), 'réponse gardée';
end;
$$;
reset role;
set local role anon;
do $$ begin
  begin perform (select count(*) from public.quote_message_replies); assert false, 'anon lit les réponses';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare r uuid := (select id from public.quote_message_replies where message_id = '00000000-0000-4000-8000-0000000ff0c1');
begin
  -- Le jour où l'envoi sera ouvert (accord du patron), le serveur seul la note partie ; partie, elle ne se corrige plus.
  begin update public.quote_message_replies set status = 'envoye' where id = r; assert false, 'partie sans date';
  exception when check_violation then null; end;
  update public.quote_message_replies set status = 'envoye', sent_at = now(), send_error = null where id = r;
  begin update public.quote_message_replies set body = '[Essai] autre' where id = r; assert false, 'partie corrigée';
  exception when sqlstate 'YZ017' then
    assert sqlerrm = 'Cette réponse est partie chez le client : elle ne se modifie plus.', sqlerrm; end;
  begin delete from public.quote_message_replies where id = r; assert false, 'supprimée par le serveur';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
do $$ begin
  -- La question supprimée emporte sa réponse (cascade).
  delete from public.quote_messages where id = '00000000-0000-4000-8000-0000000ff0c1';
  assert not exists (select 1 from public.quote_message_replies where message_id = '00000000-0000-4000-8000-0000000ff0c1'), 'cascade';
end; $$;

-- 4. Une entreprise qui a un devis signé : même un administrateur ne la supprime pas, avec un refus clair ; l'autre, si.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b30000-0000-4000-8000-00000000ff02","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000ffa0'; assert false, 'administrateur : entreprise au devis signé supprimée';
  exception when sqlstate 'YZ016' then
    assert sqlerrm = 'Cette entreprise a un devis signé : elle ne peut pas être supprimée.', sqlerrm; end;
  -- (20261117250000 : B a un devis envoyé : elle ne se supprime pas non plus.)
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000ffb0'; assert false, 'entreprise au devis envoyé supprimée';
  exception when sqlstate 'YZ016' then
    assert sqlerrm = 'Cette entreprise a des devis envoyés : elle ne peut pas être supprimée.', sqlerrm; end;
  assert exists (select 1 from public.quotes where id = '00000000-0000-4000-8000-0000000ff0b1'), 'B gardée, son devis aussi';
end;
$$;
reset role;
do $$ begin
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000ffa0'; assert false, 'connexion d''administration';
  exception when sqlstate 'YZ016' then null; end;
  assert exists (select 1 from public.quotes where id = '00000000-0000-4000-8000-0000000ff0a1'), 'le devis signé reste';
end; $$;

rollback;

\echo 'devis_troisieme_vague : tous les essais passent'
