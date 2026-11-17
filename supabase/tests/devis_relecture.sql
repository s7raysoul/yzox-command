-- Essais de la migration 20261117230000 (le journal garde tout ce que le client a reçu, PDF compris ; le devis signé sur
-- papier ; les brèches fermées) sur la base locale, sans rien y laisser : transaction annulée. Entreprises, compte et
-- devis « [Essai] » (code 9989).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_relecture.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b40000-0000-4000-8000-00000000fc01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-relecture@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b40000-0000-4000-8000-00000000fc01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fca0', '[Essai] Relecture A', '[Essai] A', '{9989}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fcb0', '[Essai] Relecture B', '[Essai] B', '{9989}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fcc0', '[Essai] Relecture C', '[Essai] C', '{9989}', '{VD}', true);
-- R : rabais 5 %, à envoyer ; L : par lien ; V : sans poste ; O : que des options ; P : à signer sur papier ;
-- N : signé, version nulle (ligne d'avant) ; G : gagné à la main (entreprise B) ; S : réservé.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, created_at,
  discount_kind, discount_value, intro_text, terms_text, validity_days, cash_discount_percent, cash_discount_days, outcome,
  accepted_at, accepted_name, accepted_version, sent_at, sent_version, sent_channel, accept_token_hash, accept_until) values
  ('00000000-0000-4000-8000-0000000fc0a1', '00000000-0000-4000-8000-00000000fca0', '[Essai] rabais', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 2}]', 190, 1, '[Essai] Client', now() - interval '3 days',
   'pourcent', 5, '[Essai] Introduction', '[Essai] Conditions', 45, 2, 10, null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fc0b1', '00000000-0000-4000-8000-00000000fca0', '[Essai] lien', '[Essai]', 'done',
   '[{"unit_price": 50, "quantity": 1}]', 50, 1, '[Essai] Client', now() - interval '3 days',
   null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fc0c1', '00000000-0000-4000-8000-00000000fca0', '[Essai] vide', '', 'done',
   '[]', 0, 1, '[Essai] Client', now() - interval '3 days',
   null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fc0d1', '00000000-0000-4000-8000-00000000fca0', '[Essai] options', '[Essai]', 'done',
   '[{"unit_price": 50, "quantity": 1, "option": true}]', 0, 1, '[Essai] Client', now() - interval '3 days',
   null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fc0e1', '00000000-0000-4000-8000-00000000fcc0', '[Essai] papier', '[Essai]', 'done',
   '[{"unit_price": 80, "quantity": 1}]', 80, 1, '[Essai] Client', now() - interval '3 days',
   null, null, null, null, null, null, null, null, null, null, null, now() - interval '2 days', 1, 'lien', repeat('e', 64), (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000fc0f1', '00000000-0000-4000-8000-00000000fca0', '[Essai] signé, version nulle', '[Essai]', 'done',
   '[{"unit_price": 80, "quantity": 1}]', 80, 1, '[Essai] Client', now() - interval '3 days',
   null, null, null, null, null, null, null, 'gagne', now() - interval '1 day', '[Essai] Client', null, now() - interval '2 days', 1, 'lien',
   repeat('f', 64), (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000fc101', '00000000-0000-4000-8000-00000000fcb0', '[Essai] gagné à la main', '[Essai]', 'done',
   '[{"unit_price": 80, "quantity": 1}]', 80, 1, '[Essai] Client', now() - interval '3 days',
   null, null, null, null, null, null, null, 'gagne', null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fc111', '00000000-0000-4000-8000-00000000fca0', '[Essai] réservé', '[Essai]', 'done',
   '[{"unit_price": 80, "quantity": 1}]', 80, 1, '[Essai] Client', now() - interval '3 days',
   null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null);
-- P a un poste sans prix au départ (corrigé plus bas).
update public.quotes set positions = '[{"unit_price": null, "quantity": 1}]' where id = '00000000-0000-4000-8000-0000000fc0e1';

-- =====================================================================================================================
-- G2. Le journal : tout ce que le client a reçu, et le PDF de chaque envoi.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  r constant uuid := '00000000-0000-4000-8000-0000000fc0a1';
  l constant uuid := '00000000-0000-4000-8000-0000000fc0b1';
  e record;
begin
  -- Par e-mail (comme enregistrer) : le PDF d'abord, puis l'envoi noté.
  insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf) values (r, repeat('1', 64), '[Essai] v1.pdf', '\x255044460a31');
  update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'email', sent_to = 'client@exemple.local',
    accept_token_hash = repeat('1', 64), accept_until = (now() at time zone 'Europe/Zurich')::date + 45 where id = r;
  select * into e from public.quote_envois where quote_id = r;
  assert e.discount_kind = 'pourcent' and e.discount_value = 5 and e.intro_text = '[Essai] Introduction'
    and e.terms_text = '[Essai] Conditions' and e.validity_days = 45 and e.cash_discount_percent = 2 and e.cash_discount_days = 10
    and e.accept_until = (now() at time zone 'Europe/Zurich')::date + 45 and e.total = 190 and e.pdf = '\x255044460a31'
    and e.file_name = '[Essai] v1.pdf', format('journal, e-mail : %s', row_to_json(e));
  -- Corrigé (v2, sans rabais) puis renvoyé : deux envois, chacun avec son rabais, son total et son PDF ; le premier PDF
  -- reste dans le journal même si quote_sent_pdfs n'a plus que le dernier.
  update public.quotes set positions = '[{"unit_price": 110, "quantity": 2}]', total = 220, discount_kind = null, discount_value = null, version = 2 where id = r;
  insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf) values (r, repeat('2', 64), '[Essai] v2.pdf', '\x255044460a32')
  on conflict (quote_id) do update set accept_token_hash = excluded.accept_token_hash, pdf = excluded.pdf, file_name = excluded.file_name;
  update public.quotes set sent_at = now() + interval '1 minute', sent_version = 2, accept_token_hash = repeat('2', 64) where id = r;
  assert (select array_agg(x.version || ':' || coalesce(x.discount_value::text, '-') || ':' || x.total || ':' || encode(x.pdf, 'hex') order by x.sent_at)
          from public.quote_envois x where x.quote_id = r) = array['1:5:190:255044460a31', '2:-:220:255044460a32'], 'journal : chaque version partie';
  -- Par un lien (l'envoi noté avant le PDF) : le PDF rejoint sa ligne du journal dès qu'il est gardé.
  update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'lien', accept_token_hash = repeat('3', 64),
    accept_until = (now() at time zone 'Europe/Zurich')::date + 30 where id = l;
  assert (select pdf is null from public.quote_envois where quote_id = l), 'lien : pas encore de PDF';
  insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf) values (l, repeat('3', 64), '[Essai] lien.pdf', '\x2550444633');
  assert (select pdf = '\x2550444633' from public.quote_envois where quote_id = l), 'lien : PDF rejoint le journal';
  -- Le même lien renvoyé dans la même version (nouveau jeton) : une ligne de plus.
  update public.quotes set accept_token_hash = repeat('4', 64) where id = l;
  assert (select count(*) from public.quote_envois where quote_id = l) = 2, 'nouveau lien, même version : noté';

  -- 3. Sans poste du devis de base : refusé, réservation comme envoi.
  begin update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'main_propre' where id = '00000000-0000-4000-8000-0000000fc0c1';
    assert false, 'sans poste';
  exception when sqlstate 'YZ018' then assert sqlerrm = 'Ce devis n''a encore aucun poste.', sqlerrm; end;
  begin update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'main_propre' where id = '00000000-0000-4000-8000-0000000fc0d1';
    assert false, 'que des options';
  exception when sqlstate 'YZ018' then null; end;
  begin perform public.reserver_envoi_devis('00000000-0000-4000-8000-0000000fc0d1', 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>',
    repeat('5', 64), '[Essai]', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf'); assert false, 'réservé sans poste';
  exception when sqlstate 'YZ018' then null; end;
  -- 4. Le lien remplacé dans la même version, avec un prix manquant : refusé.
  update public.quotes set positions = '[{"unit_price": null, "quantity": 1}]' where id = l;
  begin update public.quotes set accept_token_hash = repeat('6', 64) where id = l; assert false, 'nouveau lien, prix manquant';
  exception when sqlstate 'YZ012' then null; end;

  -- 5. Une réservation d'e-mail en cours : ni lien ni main propre ; l'e-mail réservé, lui, s'enregistre (à sa date).
  perform public.reserver_envoi_devis('00000000-0000-4000-8000-0000000fc111', 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>',
    repeat('7', 64), '[Essai]', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf', p_dated_at => now() - interval '2 hours');
  assert (select dated_at = now() - interval '2 hours' from public.quote_send_reservations where quote_id = '00000000-0000-4000-8000-0000000fc111'), 'dated_at';
  begin update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'lien', accept_token_hash = repeat('8', 64)
    where id = '00000000-0000-4000-8000-0000000fc111'; assert false, 'lien pendant la réservation';
  exception when sqlstate 'YZ013' then null; end;
  begin update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'main_propre' where id = '00000000-0000-4000-8000-0000000fc111';
    assert false, 'main propre pendant la réservation';
  exception when sqlstate 'YZ013' then null; end;
  update public.quotes set sent_at = now() - interval '2 hours', sent_version = 1, sent_channel = 'email', accept_token_hash = repeat('7', 64)
  where id = '00000000-0000-4000-8000-0000000fc111';
  delete from public.quote_send_reservations where quote_id = '00000000-0000-4000-8000-0000000fc111';
  -- 5b. Renvoyé par e-mail, puis « Oui, il est parti » (sans identifiant de message) : noté e-mail, pas lien.
  perform public.reserver_envoi_devis('00000000-0000-4000-8000-0000000fc111', 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>',
    repeat('d', 64), '[Essai]', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf');
  update public.quotes set sent_at = now() - interval '1 hour', sent_version = 1, sent_channel = 'email', sent_message_id = null,
    accept_token_hash = repeat('d', 64) where id = '00000000-0000-4000-8000-0000000fc111';
  assert (select sent_channel from public.quotes where id = '00000000-0000-4000-8000-0000000fc111') = 'email', 'confirmé : e-mail';
  delete from public.quote_send_reservations where quote_id = '00000000-0000-4000-8000-0000000fc111';

  -- 2. Une signature d'avant sans version : elle ne se réécrit pas.
  begin update public.quotes set accepted_name = '[Essai] Autre', accepted_version = 1 where id = '00000000-0000-4000-8000-0000000fc0f1';
    assert false, 'signature à version nulle réécrite';
  exception when sqlstate 'YZ010' then null; end;
  -- 1. Pas de signature en ligne pendant une lecture de plans : rien n'est écrit.
  update public.quotes set status = 'processing' where id = l;
  assert public.accept_quote_signed(l, 1, repeat('4', 64), now(), '[Essai] Client', null, 54.05, '[Essai] J''accepte.', '\x89504e47', 50) is null, 'en lecture';
  assert (select accepted_at is null from public.quotes where id = l), 'rien écrit';
end;
$$;
reset role;
-- La lecture d'équipe de la réservation : cinq colonnes, dated_at comprise.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b40000-0000-4000-8000-00000000fc01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  perform (select dated_at from public.quote_send_reservations limit 1);
end; $$;

-- =====================================================================================================================
-- 6. Le devis signé sur papier.
do $$
declare
  p constant uuid := '00000000-0000-4000-8000-0000000fc0e1';
  jour date := (now() at time zone 'Europe/Zurich')::date;
begin
  begin update public.quotes set signed_on_paper_on = jour where id = p; assert false, 'papier, prix manquant';
  exception when sqlstate 'YZ012' then null; end;
  update public.quotes set positions = '[{"unit_price": 80, "quantity": 1}]', version = 2 where id = p;
  begin update public.quotes set signed_on_paper_on = jour + 1 where id = p; assert false, 'papier, demain';
  exception when invalid_parameter_value then assert sqlerrm = 'La date de la signature ne peut pas être dans le futur.', sqlerrm; end;
  begin update public.quotes set signed_on_paper_on = jour - 10 where id = p; assert false, 'papier, avant le devis';
  exception when invalid_parameter_value then null; end;
  begin update public.quotes set signed_on_paper_on = jour where id = '00000000-0000-4000-8000-0000000fc0c1'; assert false, 'papier, sans poste';
  exception when sqlstate 'YZ018' then null; end;
  -- Noté (avec le suivi, comme noterSigneSurPapier) : par qui, quel jour.
  update public.quotes set signed_on_paper_on = jour, outcome = 'gagne', outcome_amount = 80, outcome_updated_at = now() where id = p;
  assert (select signed_on_paper_by = 'e5b40000-0000-4000-8000-00000000fc01' from public.quotes where id = p), 'qui';
  -- Verrouillé comme un devis signé : ni contenu, ni date, ni suppression ; note et montant final, si.
  begin update public.quotes set title = '[Essai] autre' where id = p; assert false, 'papier : titre';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set signed_on_paper_on = jour - 1 where id = p; assert false, 'papier : date changée';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set signed_on_paper_on = null where id = p; assert false, 'papier : retirée';
  exception when sqlstate 'YZ010' then null; end;
  update public.quotes set outcome_note = '[Essai] signé au bureau', outcome_amount = 85 where id = p;
  begin delete from public.quotes where id = p; assert false, 'papier : supprimé';
  exception when sqlstate 'YZ010' then null; end;
  -- Un membre ne crée pas un devis déjà signé sur papier.
  begin insert into public.quotes (company_id, title, description, signed_on_paper_on) values ('00000000-0000-4000-8000-00000000fca0', '[Essai] x', '', jour);
    assert false, 'né signé sur papier';
  exception when insufficient_privilege then null; end;
  -- m. Un devis gagné à la main ne se supprime pas.
  begin delete from public.quotes where id = '00000000-0000-4000-8000-0000000fc101'; assert false, 'gagné supprimé';
  exception when sqlstate 'YZ010' then assert sqlerrm = 'Ce devis est noté gagné : il ne peut pas être supprimé.', sqlerrm; end;
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare p constant uuid := '00000000-0000-4000-8000-0000000fc0e1';
begin
  -- Signé sur papier : plus de signature en ligne (rien écrit), plus d'envoi.
  assert public.accept_quote_signed(p, 1, repeat('e', 64), now(), '[Essai] Client', null, 86.5, '[Essai] J''accepte.', '\x89504e47', 80) is null, 'papier : pas en ligne';
  assert not exists (select 1 from public.quote_acceptances where quote_id = p), 'aucune preuve fabriquée';
  begin perform public.reserver_envoi_devis(p, 2, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>', repeat('9', 64), '[Essai]',
    (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf'); assert false, 'papier : réservé';
  exception when sqlstate 'YZ010' then null; end;
end;
$$;
reset role;
do $$ begin
  -- m. Les entreprises : signé sur papier (C), gagné à la main (B) : refus clair, avant la cascade.
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000fcc0'; assert false, 'entreprise au devis signé sur papier';
  exception when sqlstate 'YZ016' then assert sqlerrm = 'Cette entreprise a un devis signé : elle ne peut pas être supprimée.', sqlerrm; end;
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000fcb0'; assert false, 'entreprise au devis gagné';
  exception when sqlstate 'YZ016' then assert sqlerrm = 'Cette entreprise a un devis noté gagné : elle ne peut pas être supprimée.', sqlerrm; end;
end; $$;

-- q. Le lien à partager et « Remis en main propre » prennent la même réservation le temps d'écrire leur envoi.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name) values
  ('00000000-0000-4000-8000-0000000fc121', '00000000-0000-4000-8000-00000000fca0', '[Essai] lien réservé', '[Essai]', 'done',
   '[{"unit_price": 80, "quantity": 1}]', 80, 1, '[Essai] Client');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare q constant uuid := '00000000-0000-4000-8000-0000000fc121';
begin
  -- Un e-mail sans son contenu : refusé ; un canal inconnu aussi.
  begin perform public.reserver_envoi_devis(p_quote_id => q, p_version => 1); assert false, 'e-mail incomplet';
  exception when invalid_parameter_value then assert sqlerrm = 'Envoi par e-mail incomplet.', sqlerrm; end;
  begin perform public.reserver_envoi_devis(p_quote_id => q, p_version => 1, p_channel => 'fax'); assert false, 'canal inconnu';
  exception when invalid_parameter_value then null; end;
  -- Le lien : réservé (rien de l'e-mail), puis seul un envoi par lien s'enregistre ; un e-mail réservé entre-temps : refusé.
  perform public.reserver_envoi_devis(p_quote_id => q, p_version => 1, p_channel => 'lien');
  assert (select channel = 'lien' and recipient is null and pdf is null from public.quote_send_reservations where quote_id = q), 'lien réservé';
  begin perform public.reserver_envoi_devis(q, 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>', repeat('a', 64), '[Essai]',
    (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf'); assert false, 'e-mail pendant le lien';
  exception when sqlstate 'YZ013' then null; end;
  begin update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'main_propre' where id = q; assert false, 'main propre pendant le lien';
  exception when sqlstate 'YZ013' then null; end;
  update public.quotes set sent_at = now(), sent_version = 1, sent_channel = 'lien', accept_token_hash = repeat('b', 64),
    accept_until = (now() at time zone 'Europe/Zurich')::date + 30 where id = q;
  delete from public.quote_send_reservations where quote_id = q;
  -- « Remis en main propre » : réservé, puis seule la remise s'enregistre.
  perform public.reserver_envoi_devis(p_quote_id => q, p_version => 1, p_channel => 'main_propre');
  begin update public.quotes set sent_at = now() + interval '1 minute', accept_token_hash = repeat('c', 64) where id = q; assert false, 'lien pendant la main propre';
  exception when sqlstate 'YZ013' then null; end;
  update public.quotes set sent_at = now() + interval '1 minute', sent_channel = 'main_propre' where id = q;
  delete from public.quote_send_reservations where quote_id = q;
  assert (select array_agg(channel order by sent_at) from public.quote_envois where quote_id = q) = array['lien', 'main_propre'], 'journal';
end;
$$;
reset role;

rollback;

\echo 'devis_relecture : tous les essais passent'
