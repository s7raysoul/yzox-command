-- Essais de la migration 20261117240000 (le journal ne joint plus le PDF d'avant à une remise en main propre ; pas de
-- signature sur papier pendant un envoi réservé ; un devis signé garde « gagné ») sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprise, compte et devis « [Essai] » (code 9988). Les scénarios rejoués par le relecteur.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_seconde_relecture.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b50000-0000-4000-8000-00000000fb01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-seconde@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b50000-0000-4000-8000-00000000fb01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fba1', '[Essai] Seconde relecture', '[Essai] S', '{9988}', '{VD}', true);
-- M : lien puis main propre ; R : à signer sur papier pendant un e-mail réservé ; L : signé en ligne ; A : signé puis remis
-- à « Devis envoyé » avant le lot (ligne d'avant).
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, created_at,
  outcome, accepted_at, accepted_name, accepted_version, sent_at, sent_version, sent_channel, accept_token_hash, accept_until) values
  ('00000000-0000-4000-8000-0000000fb0a1', '00000000-0000-4000-8000-00000000fba1', '[Essai] lien puis main propre', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '3 days', null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fb0b1', '00000000-0000-4000-8000-00000000fba1', '[Essai] papier et e-mail', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '3 days', null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fb0c1', '00000000-0000-4000-8000-00000000fba1', '[Essai] signé en ligne', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '3 days', 'gagne', now() - interval '1 day', '[Essai] Client', 1,
   now() - interval '2 days', 1, 'lien', repeat('c', 64), (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000fb0d1', '00000000-0000-4000-8000-00000000fba1', '[Essai] signé puis rouvert', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 2, '[Essai] Client', now() - interval '9 days', 'devis', now() - interval '5 days', '[Essai] Client', 1,
   now() - interval '1 day', 2, 'lien', repeat('d', 64), (now() at time zone 'Europe/Zurich')::date + 20);

-- N1. Le rejeu : par lien en v1, corrigé en v2 (total 200), remis en main propre : la ligne v2 n'a pas le PDF v1.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare m constant uuid := '00000000-0000-4000-8000-0000000fb0a1';
begin
  update public.quotes set sent_at = now() - interval '2 hours', sent_version = 1, sent_channel = 'lien', accept_token_hash = repeat('1', 64),
    accept_until = (now() at time zone 'Europe/Zurich')::date + 30 where id = m;
  insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf) values (m, repeat('1', 64), '[Essai] v1.pdf', '\x2550444631');
  update public.quotes set positions = '[{"unit_price": 200, "quantity": 1}]', total = 200, version = 2 where id = m;
  update public.quotes set sent_at = now() - interval '1 hour', sent_version = 2, sent_channel = 'main_propre' where id = m;
  assert (select array_agg(e.version || ':' || e.channel || ':' || e.total || ':' || coalesce(encode(e.pdf, 'hex'), '-') order by e.sent_at)
          from public.quote_envois e where e.quote_id = m) = array['1:lien:100:2550444631', '2:main_propre:200:-'],
    format('journal : %s', (select array_agg(e.version || ':' || e.channel || ':' || coalesce(encode(e.pdf, 'hex'), '-')) from public.quote_envois e where e.quote_id = m));
  -- Le PDF du lien gardé de nouveau (même jeton) ne rejoint pas non plus la remise en main propre.
  update public.quote_sent_pdfs set pdf = '\x255044463162' where quote_id = m;
  assert (select pdf is null from public.quote_envois where quote_id = m and channel = 'main_propre'), 'main propre : pas de PDF';
  -- Ce qu'elle garde : les postes et le total de ce qui a été remis.
  assert (select positions -> 0 ->> 'unit_price' = '200' and total = 200 from public.quote_envois where quote_id = m and channel = 'main_propre'), 'main propre : postes';

  -- N2. Un e-mail réservé : pas de signature sur papier avant la réponse.
  perform public.reserver_envoi_devis('00000000-0000-4000-8000-0000000fb0b1', 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>',
    repeat('2', 64), '[Essai]', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf');
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b50000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  r constant uuid := '00000000-0000-4000-8000-0000000fb0b1';
  jour date := (now() at time zone 'Europe/Zurich')::date;
begin
  begin update public.quotes set signed_on_paper_on = jour where id = r; assert false, 'papier pendant la réservation';
  exception when sqlstate 'YZ013' then assert sqlerrm = 'Un envoi de ce devis est en cours : répondez d''abord s''il est parti.', sqlerrm; end;
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare r constant uuid := '00000000-0000-4000-8000-0000000fb0b1';
begin
  -- « Oui, il est parti » passe (rien n'a été signé entre-temps), puis la réservation est retirée.
  update public.quotes set sent_at = now() - interval '30 minutes', sent_version = 1, sent_channel = 'email', accept_token_hash = repeat('2', 64),
    accept_until = (now() at time zone 'Europe/Zurich')::date + 30 where id = r;
  delete from public.quote_send_reservations where quote_id = r;
end;
$$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b50000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  r constant uuid := '00000000-0000-4000-8000-0000000fb0b1';
  jour date := (now() at time zone 'Europe/Zurich')::date;
begin
  -- N3. Signé sur papier sans que le code pose le suivi : la base pose « gagné ».
  update public.quotes set outcome = 'perdu' where id = r;
  update public.quotes set signed_on_paper_on = jour where id = r;
  assert (select outcome from public.quotes where id = r) = 'gagne', 'papier : gagné posé';
  -- Le rejeu : « perdu » puis « devis » après la signature : refusés ; la note et le montant final, permis.
  begin update public.quotes set outcome = 'perdu' where id = r; assert false, 'papier : perdu';
  exception when sqlstate 'YZ010' then assert sqlerrm = 'Ce devis est signé : son suivi reste « Gagné ».', sqlerrm; end;
  begin update public.quotes set outcome = 'devis' where id = r; assert false, 'papier : devis';
  exception when sqlstate 'YZ010' then null; end;
  update public.quotes set outcome_note = '[Essai] signé au bureau', outcome_amount = 95, next_action_on = null where id = r;
  -- Signé en ligne : pareil.
  begin update public.quotes set outcome = 'perdu' where id = '00000000-0000-4000-8000-0000000fb0c1'; assert false, 'en ligne : perdu';
  exception when sqlstate 'YZ010' then null; end;
  update public.quotes set outcome_amount = 110 where id = '00000000-0000-4000-8000-0000000fb0c1';
  -- La ligne d'avant, signée puis remise à « Devis envoyé » : pas réécrite ; elle ne peut que revenir à « gagné ».
  assert (select outcome from public.quotes where id = '00000000-0000-4000-8000-0000000fb0d1') = 'devis', 'ligne d''avant gardée';
  begin update public.quotes set outcome = 'perdu' where id = '00000000-0000-4000-8000-0000000fb0d1'; assert false, 'ligne d''avant : perdu';
  exception when sqlstate 'YZ010' then null; end;
  update public.quotes set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000fb0d1';
end;
$$;
reset role;

rollback;

\echo 'devis_seconde_relecture : tous les essais passent'
