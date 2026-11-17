-- Essais de la migration 20261117260000 (la signature efface la prochaine relance ; l'origine du montant final ; le lien
-- d'avant ne signe plus après une remise en main propre) sur la base locale, sans rien y laisser : transaction annulée.
-- Entreprise, compte et devis « [Essai] » (code 9986). Et deux vérifications du relecteur.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_derniere_relecture.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b70000-0000-4000-8000-00000000f901', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-derniere@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b70000-0000-4000-8000-00000000f901';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f9a0', '[Essai] Dernière relecture', '[Essai] D', '{9986}', '{VD}', true);
-- E : envoyé par lien, relance prévue ; P : à signer sur papier, relance prévue ; V : signé en v1, renvoyé en v2 avant le
-- lot (attend une nouvelle signature) ; M : lien en v1, remis en main propre en v2 ; N : jamais envoyé ; K : envoyé une fois.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, created_at,
  outcome, outcome_amount, next_action_on, accepted_at, accepted_name, accepted_version, sent_at, sent_version, sent_channel,
  accept_token_hash, accept_until) values
  ('00000000-0000-4000-8000-0000000f90a1', '00000000-0000-4000-8000-00000000f9a0', '[Essai] lien', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '5 days', 'devis', 100,
   (now() at time zone 'Europe/Zurich')::date + 2, null, null, null, now() - interval '2 days', 1, 'lien', repeat('a', 64),
   (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000f90b1', '00000000-0000-4000-8000-00000000f9a0', '[Essai] papier', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '5 days', 'devis', 100,
   (now() at time zone 'Europe/Zurich')::date + 2, null, null, null, now() - interval '2 days', 1, 'lien', repeat('b', 64),
   (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000f90c1', '00000000-0000-4000-8000-00000000f9a0', '[Essai] signé puis renvoyé', '[Essai]', 'done',
   '[{"unit_price": 120, "quantity": 1}]', 120, 2, '[Essai] Client', now() - interval '9 days', 'devis', 120,
   null, now() - interval '6 days', '[Essai] Client', 1, now() - interval '1 day', 2, 'lien', repeat('c', 64),
   (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000f90d1', '00000000-0000-4000-8000-00000000f9a0', '[Essai] lien puis main propre', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '5 days', null, null,
   null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000f90e1', '00000000-0000-4000-8000-00000000f9a0', '[Essai] jamais envoyé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '5 days', null, null,
   null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000f90f1', '00000000-0000-4000-8000-00000000f9a0', '[Essai] envoyé une fois', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '5 days', 'devis', 100,
   null, null, null, null, now() - interval '3 days', 1, 'lien', repeat('f', 64), (now() at time zone 'Europe/Zurich')::date + 20);
insert into public.follow_ups (quote_id, reason, status, subject, body) values
  ('00000000-0000-4000-8000-0000000f90a1', 'sans_reponse', 'a_valider', '[Essai]', '[Essai] Relance'),
  ('00000000-0000-4000-8000-0000000f90b1', 'a_la_demande', 'a_valider', '[Essai]', '[Essai] Relance');

-- r. La signature en ligne : plus de prochaine relance, ni de relance à valider, dans la même écriture.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare e constant uuid := '00000000-0000-4000-8000-0000000f90a1';
begin
  assert public.accept_quote_signed(e, 1, repeat('a', 64), now(), '[Essai] Client', null, 108.1, '[Essai] J''accepte.', '\x89504e47', 100) is not null, 'signé';
  assert (select next_action_on is null and outcome = 'gagne' and outcome_amount = 100 and outcome_amount_origine = 'envoi'
          and outcome_amount_saisi_le is null from public.quotes where id = e), 'signé : relance effacée, montant de l''envoi';
  assert not exists (select 1 from public.follow_ups where quote_id = e and status = 'a_valider'), 'relance à valider retirée';
  -- Une relance ne se prépare plus pour lui.
  begin insert into public.follow_ups (quote_id, reason, status, subject, body) values (e, 'a_la_demande', 'a_valider', '[Essai]', '[Essai]');
    assert false, 'relance d''un devis signé';
  exception when sqlstate 'YZ010' then assert sqlerrm = 'Le client a signé ce devis : relance caduque.', sqlerrm; end;
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b70000-0000-4000-8000-00000000f901","role":"authenticated"}', true) \g /dev/null
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-0000000f90a1';
  p constant uuid := '00000000-0000-4000-8000-0000000f90b1';
  jour date := (now() at time zone 'Europe/Zurich')::date;
begin
  begin update public.quotes set next_action_on = jour + 3 where id = e; assert false, 'relance sur un devis signé';
  exception when sqlstate 'YZ010' then assert sqlerrm = 'Ce devis est signé : il n''y a plus de relance à prévoir.', sqlerrm; end;
  update public.quotes set next_action_on = null where id = e;
  -- La signature sur papier : pareil.
  update public.quotes set signed_on_paper_on = jour where id = p;
  assert (select next_action_on is null and outcome = 'gagne' from public.quotes where id = p), 'papier : relance effacée';
  assert not exists (select 1 from public.follow_ups where quote_id = p and status = 'a_valider'), 'papier : relance retirée';
  begin update public.quotes set next_action_on = jour + 3 where id = p; assert false, 'relance sur un devis signé sur papier';
  exception when sqlstate 'YZ010' then null; end;
  -- Signé en v1, renvoyé en v2 avant le lot : il attend une nouvelle signature, une relance reste possible.
  update public.quotes set next_action_on = jour + 3 where id = '00000000-0000-4000-8000-0000000f90c1';

  -- u. L'origine du montant final : saisi à la main (avec sa date), jamais sans ; effacé avec le montant.
  update public.quotes set outcome_amount = 95, outcome_amount_origine = 'saisi', outcome_amount_saisi_le = now() where id = e;
  begin update public.quotes set outcome_amount_saisi_le = null where id = e; assert false, 'saisi sans date';
  exception when check_violation then null; end;
  begin update public.quotes set outcome_amount_origine = 'envoi' where id = e; assert false, 'envoi avec une date de saisie';
  exception when check_violation then null; end;
  begin update public.quotes set outcome_amount_origine = 'deviné', outcome_amount_saisi_le = null where id = e; assert false, 'origine inconnue';
  exception when check_violation then null; end;
  update public.quotes set outcome_amount = null where id = '00000000-0000-4000-8000-0000000f90f1';
  assert (select outcome_amount_origine is null and outcome_amount_saisi_le is null from public.quotes where id = '00000000-0000-4000-8000-0000000f90f1'), 'effacé';
end;
$$;
reset role;

-- 3a. Parti par un lien en v1, corrigé en v2, remis en main propre : le lien d'avant ne signe plus.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare m constant uuid := '00000000-0000-4000-8000-0000000f90d1';
begin
  update public.quotes set sent_at = now() - interval '2 hours', sent_version = 1, sent_channel = 'lien', accept_token_hash = repeat('d', 64),
    accept_until = (now() at time zone 'Europe/Zurich')::date + 30 where id = m;
  update public.quotes set positions = '[{"unit_price": 130, "quantity": 1}]', total = 130, version = 2 where id = m;
  update public.quotes set sent_at = now() - interval '1 hour', sent_version = 2, sent_channel = 'main_propre' where id = m;
  assert (select accept_token_hash = repeat('d', 64) from public.quotes where id = m), 'le jeton du lien d''avant reste';
  assert public.accept_quote_signed(m, 2, repeat('d', 64), now(), '[Essai] Client', null, 140.5, '[Essai] J''accepte.', '\x89504e47', 130) is null,
    'le lien d''avant ne signe pas la version remise en main propre';
  assert (select accepted_at is null from public.quotes where id = m), 'rien écrit';

  -- 3b. Un envoi réservé puis « Non, il n'est pas parti » : un devis jamais envoyé reste supprimable ; un devis déjà envoyé
  -- une fois, non.
  perform public.reserver_envoi_devis('00000000-0000-4000-8000-0000000f90e1', 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>',
    repeat('e', 64), '[Essai]', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf');
  delete from public.quote_send_reservations where quote_id = '00000000-0000-4000-8000-0000000f90e1';
  perform public.reserver_envoi_devis('00000000-0000-4000-8000-0000000f90f1', 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>',
    repeat('9', 64), '[Essai]', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf');
  delete from public.quote_send_reservations where quote_id = '00000000-0000-4000-8000-0000000f90f1';
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b70000-0000-4000-8000-00000000f901","role":"authenticated"}', true) \g /dev/null
do $$ begin
  delete from public.quotes where id = '00000000-0000-4000-8000-0000000f90e1';
  assert not exists (select 1 from public.quotes where id = '00000000-0000-4000-8000-0000000f90e1'), 'réservation abandonnée, jamais envoyé : supprimé';
  begin delete from public.quotes where id = '00000000-0000-4000-8000-0000000f90f1'; assert false, 'déjà envoyé une fois : supprimé';
  exception when sqlstate 'YZ019' then null; end;
end; $$;
reset role;

-- La reprise ne touche pas updated_at (le rejeu du relecteur) : un devis envoyé il y a 200 jours et corrigé il y a 150 jours,
-- avec un montant final d'avant la migration. La reprise rejouée telle que la migration l'écrit (quotes_updated_at coupé) :
-- il garde sa date et ne remonte pas à l'accueil.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, created_at, updated_at,
  outcome, outcome_amount, sent_at, sent_version, sent_channel, accept_token_hash, accept_until) values
  ('00000000-0000-4000-8000-0000000f9101', '00000000-0000-4000-8000-00000000f9a0', '[Essai] vieux devis corrigé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 2, '[Essai] Client', now() - interval '210 days', now() - interval '150 days',
   'devis', 100, now() - interval '200 days', 1, 'lien', repeat('7', 64), (now() at time zone 'Europe/Zurich')::date - 170);
alter table public.quotes disable trigger quotes_updated_at;
update public.quotes set outcome_amount_origine = 'avant' where outcome_amount is not null and id = '00000000-0000-4000-8000-0000000f9101';
alter table public.quotes enable trigger quotes_updated_at;
do $$ begin
  assert (select outcome_amount_origine = 'avant' and updated_at = now() - interval '150 days' from public.quotes
          where id = '00000000-0000-4000-8000-0000000f9101'), 'reprise : montant « avant », updated_at gardé';
  assert not exists (select 1 from public.day_gestures((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000000f9a0') g
                     where g.id = '00000000-0000-4000-8000-0000000f9101'), 'reprise : aucun geste à l''accueil';
  assert (select tgenabled = 'O' from pg_trigger where tgname = 'quotes_updated_at'), 'quotes_updated_at remis';
end; $$;

rollback;

\echo 'devis_derniere_relecture : tous les essais passent'
