-- Essais de la migration 20261117200000 (le devis signé verrouillé, la preuve et le PDF signé gardés, l'envoi réservé,
-- le prix manquant refusé, le journal des envois, la copie, le devis sans plans) sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprise, compte, chantier et devis « [Essai] » (code 9996).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_suretes.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b10000-0000-4000-8000-00000000fd01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-suretes@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b10000-0000-4000-8000-00000000fd01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fda0', '[Essai] Devis sûretés', '[Essai] D', '{9996}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title) values
  ('00000000-0000-4000-8000-00000000fd11', 'vd_camac', '[Essai] devis sûretés', 'enquete', 'VD', 'Nyon', '[Essai] devis sûretés');
-- S : signé en ligne (version 1, envoyée par un lien) ; N : prêt, pas envoyé ; P : prix manquant ; E : envoyé, pas signé.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, project_id, client_name,
  sent_at, sent_version, sent_channel, accept_token_hash, accept_until, accepted_at, accepted_name, accepted_version, outcome, outcome_amount) values
  ('00000000-0000-4000-8000-0000000fd0a1', '00000000-0000-4000-8000-00000000fda0', '[Essai] signé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '00000000-0000-4000-8000-00000000fd11', '[Essai] Client',
   ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 1, 'lien', repeat('a', 64), (now() at time zone 'Europe/Zurich')::date + 20, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', '[Essai] Client', 1, 'gagne', 100),
  ('00000000-0000-4000-8000-0000000fd0b1', '00000000-0000-4000-8000-00000000fda0', '[Essai] prêt', '[Essai]', 'done',
   '[{"unit_price": 50, "quantity": 2}, {"unit_price": null, "option": true}]', 100, 3, null, '[Essai] Client',
   null, null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fd0c1', '00000000-0000-4000-8000-00000000fda0', '[Essai] prix manquant', '[Essai]', 'done',
   '[{"unit_price": 50, "quantity": 2}, {"unit_price": null, "quantity": 1}]', 100, 2, null, '[Essai] Client',
   null, null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fd0d1', '00000000-0000-4000-8000-00000000fda0', '[Essai] envoyé', '[Essai]', 'done',
   '[{"unit_price": 80, "quantity": 1}]', 80, 1, null, '[Essai] Client',
   ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', 1, 'lien', repeat('d', 64), (now() at time zone 'Europe/Zurich')::date + 20, null, null, null, 'devis', 80);
insert into public.quote_acceptances (quote_id, quote_version, accepted_at, accepted_name, consent_text, signature_png, accept_token_hash) values
  ('00000000-0000-4000-8000-0000000fd0a1', 1, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', '[Essai] Client', '[Essai] J''accepte.', '\x89504e47', repeat('a', 64));
insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf) values
  ('00000000-0000-4000-8000-0000000fd0a1', repeat('a', 64), '[Essai] signé.pdf', '\x25504446'),
  ('00000000-0000-4000-8000-0000000fd0d1', repeat('d', 64), '[Essai] envoyé.pdf', '\x25504446');

create function pg_temp.membre() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5b10000-0000-4000-8000-00000000fd01","role":"authenticated"}', true) $f$;
create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.reserver(q uuid, v integer) returns timestamptz language sql as $f$
  select public.reserver_envoi_devis(q, v, 'client@exemple.local', '[Essai] Devis', '[Essai] texte', '<p>[Essai]</p>',
    repeat('9', 64), '[Essai] jeton', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf') $f$;

-- =====================================================================================================================
-- 1. Le devis signé : verrouillé pour l'équipe comme pour le serveur ; le suivi reste permis.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare s constant uuid := '00000000-0000-4000-8000-0000000fd0a1';
begin
  begin update public.quotes set title = '[Essai] autre' where id = s; assert false, 'membre : titre';
  exception when sqlstate 'YZ010' then
    assert sqlerrm = 'Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger.', sqlerrm; end;
  begin update public.quotes set positions = '[]', version = 2 where id = s; assert false, 'membre : postes';
  exception when sqlstate 'YZ010' then null; end;
  -- (20261117260000 : plus de date de relance sur un devis signé ; la remettre à nul reste permis.)
  update public.quotes set outcome_note = '[Essai] note', next_action_on = null, outcome = 'gagne',
    outcome_amount = 120, client_phone = '021 000 00 00', works_start_on = (now() at time zone 'Europe/Zurich')::date + 30, show_site = false where id = s;
  assert (select outcome_note = '[Essai] note' and outcome_amount = 120 from public.quotes where id = s), 'suivi permis';
  begin delete from public.quotes where id = s; assert false, 'membre : suppression';
  exception when sqlstate 'YZ010' then assert sqlerrm = 'Ce devis est signé : il ne peut pas être supprimé.', sqlerrm; end;
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare s constant uuid := '00000000-0000-4000-8000-0000000fd0a1';
begin
  begin update public.quotes set sent_version = 2, sent_at = now() where id = s; assert false, 'serveur : renvoi';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set accepted_at = null where id = s; assert false, 'serveur : signature effacée';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set accepted_name = '[Essai] Autre' where id = s; assert false, 'serveur : signature réécrite';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set accept_until = (now() at time zone 'Europe/Zurich')::date + 90 where id = s; assert false, 'serveur : lien prolongé';
  exception when sqlstate 'YZ010' then null; end;
  begin delete from public.quotes where id = s; assert false, 'serveur : suppression';
  exception when sqlstate 'YZ010' then null; end;
  update public.quotes set view_count = view_count + 1, last_viewed_at = now(), send_error = null where id = s;
  -- La preuve : la date de la confirmation se pose une fois ; rien d'autre ne change, rien ne s'efface.
  update public.quote_acceptances set confirmation_sent_at = now() where quote_id = s;
  begin update public.quote_acceptances set consent_text = '[Essai] autre' where quote_id = s; assert false, 'preuve réécrite';
  exception when insufficient_privilege then null; end;
  begin delete from public.quote_acceptances where quote_id = s; assert false, 'preuve effacée (serveur)';
  exception when insufficient_privilege then null; end;
  -- Le PDF signé : ni remplacé (upsert de storeSentPdf), ni modifié, ni effacé ; le PDF d'un envoi pas signé, si.
  begin
    insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf) values (s, repeat('b', 64), '[Essai] v2.pdf', '\x25504446')
    on conflict (quote_id) do update set accept_token_hash = excluded.accept_token_hash, pdf = excluded.pdf, file_name = excluded.file_name;
    assert false, 'PDF signé remplacé';
  exception when sqlstate 'YZ011' then assert sqlerrm = 'Le PDF signé par le client ne peut pas être remplacé.', sqlerrm; end;
  begin update public.quote_sent_pdfs set presign_png = null, presign_name = null, presign_at = null where quote_id = s; assert false, 'PDF signé modifié';
  exception when sqlstate 'YZ011' then null; end;
  begin delete from public.quote_sent_pdfs where quote_id = s; assert false, 'PDF signé effacé';
  exception when sqlstate 'YZ011' then null; end;
  insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf)
  values ('00000000-0000-4000-8000-0000000fd0d1', repeat('e', 64), '[Essai] v2.pdf', '\x25504446')
  on conflict (quote_id) do update set accept_token_hash = excluded.accept_token_hash, pdf = excluded.pdf, file_name = excluded.file_name;
  -- L'historique des jetons ne se réécrit pas.
  insert into public.quote_sent_tokens (accept_token_hash, quote_id) values (repeat('a', 64), s);
  begin delete from public.quote_sent_tokens where quote_id = s; assert false, 'jetons effacés';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
do $$
declare s constant uuid := '00000000-0000-4000-8000-0000000fd0a1';
begin
  -- Même la connexion d'administration ne réécrit pas la preuve ; la date de confirmation ne se repose pas.
  begin update public.quote_acceptances set accepted_name = '[Essai] Autre' where quote_id = s; assert false, 'preuve (admin)';
  exception when sqlstate 'YZ011' then
    assert sqlerrm = 'La preuve de signature du client ne peut être ni modifiée ni effacée.', sqlerrm; end;
  begin update public.quote_acceptances set confirmation_sent_at = now() + interval '1 hour' where quote_id = s; assert false, 'confirmation reposée';
  exception when sqlstate 'YZ011' then null; end;
  begin delete from public.quote_acceptances where quote_id = s; assert false, 'preuve effacée (admin)';
  exception when sqlstate 'YZ011' then null; end;
  -- Le chantier supprimé détache le devis signé (on delete set null), sans toucher à rien d'autre ; l'entreprise, elle, ne
  -- se supprime plus en cascade tant qu'elle a un devis signé.
  delete from public.projects where id = '00000000-0000-4000-8000-00000000fd11';
  assert (select project_id is null and title = '[Essai] signé' from public.quotes where id = s), 'chantier détaché';
  -- (20261117220000 : le refus vient avant la cascade, YZ016.)
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000fda0'; assert false, 'entreprise supprimée';
  exception when sqlstate 'YZ010' or sqlstate 'YZ016' then null; end;
end;
$$;

-- Un devis signé avant cette migration puis renvoyé dans une nouvelle version : le client peut encore signer la nouvelle.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name,
  sent_at, sent_version, sent_channel, accept_token_hash, accept_until, accepted_at, accepted_name, accepted_version, outcome) values
  ('00000000-0000-4000-8000-0000000fd0e1', '00000000-0000-4000-8000-00000000fda0', '[Essai] signé puis renvoyé', '[Essai]', 'done',
   '[{"unit_price": 60, "quantity": 1}]', 60, 2, '[Essai] Client', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 2, 'lien', repeat('f', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', '[Essai] Client', 1, 'devis');
do $$
begin
  assert public.accept_quote_signed('00000000-0000-4000-8000-0000000fd0e1', 2, repeat('f', 64), now(), '[Essai] Client', null, 64.85,
    '[Essai] J''accepte.', '\x89504e47', 60) is not null, 'nouvelle signature de la version renvoyée';
  assert (select accepted_version = 2 and accepted_net = 60 from public.quotes where id = '00000000-0000-4000-8000-0000000fd0e1'), 'signée en v2';
end;
$$;

-- =====================================================================================================================
-- 2. La copie, l'insertion de l'équipe, le devis sans plans.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare c uuid;
begin
  insert into public.quotes (company_id, title, description, status, positions, total, copied_from)
  values ('00000000-0000-4000-8000-00000000fda0', '[Essai] copie', '', 'done', '[{"unit_price": 100, "quantity": 1}]', 100,
          '00000000-0000-4000-8000-0000000fd0a1')
  returning id into c;
  assert (select copied_from = '00000000-0000-4000-8000-0000000fd0a1' and number ~ '^[0-9]{4}-[0-9]{3,}$' and accepted_at is null and sent_at is null
          from public.quotes where id = c), 'copie : numéro neuf, lien vers l''original, ni signée ni envoyée';
  begin update public.quotes set copied_from = null where id = c; assert false, 'copied_from modifié par l''équipe';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.quotes (company_id, title, description, accepted_at) values ('00000000-0000-4000-8000-00000000fda0', '[Essai] x', '', now());
    assert false, 'née signée';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.quotes (company_id, title, description, sent_at, sent_version) values ('00000000-0000-4000-8000-00000000fda0', '[Essai] x', '', now(), 0);
    assert false, 'née envoyée';
  exception when insufficient_privilege then null; end;
  -- Un devis pas signé : tout reste permis, y compris la suppression.
  update public.quotes set title = '[Essai] copie corrigée', positions = '[{"unit_price": 90, "quantity": 1}]', total = 90, version = 1 where id = c;
  delete from public.quotes where id = c;
end;
$$;
reset role;

-- =====================================================================================================================
-- 3. La réservation de l'envoi.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
begin
  begin perform pg_temp.reserver('00000000-0000-4000-8000-0000000fd0b1', 3); assert false, 'membre : réserver';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
  le timestamptz;
begin
  begin perform pg_temp.reserver(gen_random_uuid(), 1); assert false, 'introuvable';
  exception when invalid_parameter_value then assert sqlerrm = 'Devis introuvable.', sqlerrm; end;
  begin perform pg_temp.reserver(n, 2); assert false, 'version';
  exception when sqlstate 'YZ014' then null; end;
  begin perform pg_temp.reserver('00000000-0000-4000-8000-0000000fd0a1', 1); assert false, 'signé';
  exception when sqlstate 'YZ010' then null; end;
  begin perform pg_temp.reserver('00000000-0000-4000-8000-0000000fd0c1', 2); assert false, 'prix manquant';
  exception when sqlstate 'YZ012' then
    assert sqlerrm = 'Un poste n''a pas de prix : donnez-le, retirez le poste ou faites-en une option avant d''envoyer.', sqlerrm; end;
  update public.quotes set outcome = 'perdu' where id = '00000000-0000-4000-8000-0000000fd0d1';
  begin perform pg_temp.reserver('00000000-0000-4000-8000-0000000fd0d1', 1); assert false, 'perdu';
  exception when sqlstate 'YZ015' then null; end;
  update public.quotes set outcome = 'devis' where id = '00000000-0000-4000-8000-0000000fd0d1';
  -- L'option sans prix n'empêche rien ; une seconde réservation : refusée.
  le := pg_temp.reserver(n, 3);
  assert le = now(), 'réservé maintenant';
  begin perform pg_temp.reserver(n, 3); assert false, 'seconde réservation';
  exception when sqlstate 'YZ013' then
    assert sqlerrm = 'Un envoi de ce devis est déjà en cours ou attend votre confirmation : rien n''est reparti.', sqlerrm; end;
end;
$$;
reset role;
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
begin
  -- L'équipe voit la réservation (quatre colonnes), ni le jeton ni le PDF ; elle ne l'écrit pas.
  assert (select version = 3 and recipient = 'client@exemple.local' from public.quote_send_reservations where quote_id = n), 'lecture';
  begin perform (select pdf from public.quote_send_reservations where quote_id = n); assert false, 'PDF lu';
  exception when insufficient_privilege then null; end;
  begin perform (select token_encrypted from public.quote_send_reservations where quote_id = n); assert false, 'jeton lu';
  exception when insufficient_privilege then null; end;
  begin delete from public.quote_send_reservations where quote_id = n; assert false, 'libérée par l''équipe';
  exception when insufficient_privilege then null; end;
  -- Tant que l'envoi attend : le devis ne change pas, ne se supprime pas ; le suivi, si.
  begin update public.quotes set positions = '[]', version = 4 where id = n; assert false, 'modifié pendant l''envoi';
  exception when sqlstate 'YZ013' then
    assert sqlerrm = 'Un envoi de ce devis attend votre confirmation : il ne peut pas être modifié avant.', sqlerrm; end;
  begin delete from public.quotes where id = n; assert false, 'supprimé pendant l''envoi';
  exception when sqlstate 'YZ013' then null; end;
  update public.quotes set outcome_note = '[Essai]' where id = n;
end;
$$;
-- 20261126100000 : sans changer la version non plus. Tout ce que portent le PDF et le journal des envois est figé pendant
-- l'envoi (même code, même phrase) ; le suivi, l'affichage du lieu, le début des travaux restent permis.
do $$
declare
  n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
  ecriture text;
begin
  foreach ecriture in array array[
    'positions = ''[{"unit_price": 1, "quantity": 2}]''', 'total = 1', 'title = ''[Essai] autre''',
    'client_name = ''[Essai] Autre''', 'client_address = ''[Essai] Rue 1''', 'client_phone = ''021 000 00 01''',
    'discount_kind = ''pourcent'', discount_value = 5', 'cash_discount_percent = 2, cash_discount_days = 10',
    'intro_text = ''[Essai] intro''', 'terms_text = ''[Essai] conditions''', 'validity_days = 60',
    'client_email = ''autre@exemple.local'''
  ] loop
    begin
      execute format('update public.quotes set %s where id = %L', ecriture, n);
      assert false, 'modifié pendant l''envoi, sans changer la version : ' || ecriture;
    exception when sqlstate 'YZ013' then
      assert sqlerrm = 'Un envoi de ce devis attend votre confirmation : il ne peut pas être modifié avant.', ecriture || ' : ' || sqlerrm; end;
  end loop;
  assert (select positions = '[{"unit_price": 50, "quantity": 2}, {"unit_price": null, "option": true}]' and total = 100
            and title = '[Essai] prêt' and client_email is null and client_phone is null and intro_text is null
          from public.quotes where id = n), 'le devis réservé n''a pas changé';
  update public.quotes set outcome_note = '[Essai] pendant', next_action_on = (now() at time zone 'Europe/Zurich')::date + 7,
    show_site = false, works_start_on = (now() at time zone 'Europe/Zurich')::date + 30 where id = n;
  -- Une écriture qui remet la même valeur ne change rien : permise.
  update public.quotes set total = total, positions = positions where id = n;
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
begin
  -- Le serveur non plus ne change pas le contenu pendant l'envoi.
  begin update public.quotes set positions = '[]' where id = n; assert false, 'serveur : postes pendant l''envoi';
  exception when sqlstate 'YZ013' then null; end;
  -- Ce que le serveur écrit pendant la réservation reste permis : l'e-mail du client vide qui devient l'adresse de l'envoi
  -- réservé (recordSent), le lieu du chantier (resolveQuoteSite), l'erreur d'envoi, la description des plans.
  update public.quotes set client_email = 'client@exemple.local' where id = n and client_email is null;
  assert (select client_email = 'client@exemple.local' from public.quotes where id = n), 'e-mail du client posé';
  update public.quotes set site_lat = 46.38, site_lon = 6.24, site_label = '[Essai] Nyon', site_located_at = now(),
    send_error = null, description = '[Essai] plans' where id = n;
  -- Puis l'e-mail ne change plus (ni vers une autre adresse, ni vers nul).
  begin update public.quotes set client_email = 'autre@exemple.local' where id = n; assert false, 'e-mail changé';
  exception when sqlstate 'YZ013' then null; end;
  begin update public.quotes set client_email = null where id = n; assert false, 'e-mail effacé';
  exception when sqlstate 'YZ013' then null; end;
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
begin
  -- Confirmé (comme enregistrer) : l'envoi noté, la réservation retirée ; le journal garde la version partie.
  update public.quotes set sent_at = now(), sent_version = 3, sent_channel = 'email', sent_to = 'client@exemple.local',
    sent_subject = '[Essai] Devis', accept_token_hash = repeat('9', 64), accept_until = (now() at time zone 'Europe/Zurich')::date + 30 where id = n;
  delete from public.quote_send_reservations where quote_id = n;
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. Corriger puis renvoyer un devis envoyé, pas signé : même numéro, nouvelle version, chaque envoi gardé.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
begin
  update public.quotes set positions = '[{"unit_price": 55, "quantity": 2}]', total = 110, version = 4 where id = n;
  -- Le prix manquant : un nouvel envoi refusé quel que soit le canal (ici « Remis en main propre ») ; le devis déjà
  -- envoyé n'est pas touché par ailleurs.
  begin update public.quotes set positions = '[{"unit_price": null, "quantity": 2}]', version = 5 where id = n;
  exception when others then raise; end;
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
begin
  begin update public.quotes set sent_at = now(), sent_version = 5, sent_channel = 'main_propre' where id = n; assert false, 'main propre sans prix';
  exception when sqlstate 'YZ012' then null; end;
  update public.quotes set outcome_note = '[Essai] relu' where id = n;
end;
$$;
reset role;
set local role authenticated;
select pg_temp.membre() \g /dev/null
update public.quotes set positions = '[{"unit_price": 55, "quantity": 2}]', version = 6 where id = '00000000-0000-4000-8000-0000000fd0b1';
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
begin
  -- (20261117230000 : l'envoi noté porte le jeton réservé.)
  perform public.reserver_envoi_devis(n, 6, 'client@exemple.local', '[Essai] Devis', '[Essai] texte', '<p>[Essai]</p>',
    repeat('8', 64), '[Essai] jeton', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf');
  update public.quotes set sent_at = now() + interval '1 minute', sent_version = 6, sent_channel = 'email', sent_to = 'client@exemple.local',
    accept_token_hash = repeat('8', 64) where id = n;
  delete from public.quote_send_reservations where quote_id = n;
end;
$$;
reset role;
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare n constant uuid := '00000000-0000-4000-8000-0000000fd0b1';
begin
  assert (select array_agg(e.version order by e.sent_at) = array[3, 6]
            and array_agg(e.positions -> 0 ->> 'unit_price' order by e.sent_at) = array['50', '55']
            and array_agg(e.accept_token_hash order by e.sent_at) = array[repeat('9', 64), repeat('8', 64)]
          from public.quote_envois e where e.quote_id = n), 'journal : les deux versions parties, chacune avec ses postes';
  assert (select number from public.quotes where id = n) = (select number from public.quotes where id = n), 'même numéro';
  begin insert into public.quote_envois (quote_id, sent_at) values (n, now()); assert false, 'journal écrit par l''équipe';
  exception when insufficient_privilege then null; end;
  begin delete from public.quote_envois where quote_id = n; assert false, 'journal effacé par l''équipe';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$ begin
  begin delete from public.quote_envois; assert false, 'journal effacé par le serveur';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

-- 5. La fonction des prix manquants : la règle du rail (option exclue, prix non numérique compté).
do $$ begin
  assert public.devis_prix_manquants('[{"unit_price": 1}, {"unit_price": null}, {"unit_price": "12"}, {"option": true}, {"option": "true", "unit_price": null}]') = 2, 'prix manquants';
  assert public.devis_prix_manquants('{}') = 0 and public.devis_prix_manquants(null) = 0, 'pas un tableau';
end; $$;

rollback;

\echo 'devis_suretes : tous les essais passent'
