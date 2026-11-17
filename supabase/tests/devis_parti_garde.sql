-- Essais de la migration 20261117250000 (un devis parti chez le client ne se supprime plus, il s'abandonne ; une
-- entreprise qui a des devis envoyés non plus) sur la base locale, sans rien y laisser : transaction annulée. Entreprises,
-- comptes et devis « [Essai] » (code 9987). Et la façon dont un agent nettoie ses propres lignes « [Essai] ».
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_parti_garde.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b60000-0000-4000-8000-00000000fa01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-parti-membre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5b60000-0000-4000-8000-00000000fa02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-parti-admin@exemple.local', '{"full_name":"[Essai] Administrateur"}');
update public.profiles set role = 'membre' where id = 'e5b60000-0000-4000-8000-00000000fa01';
update public.profiles set role = 'admin' where id = 'e5b60000-0000-4000-8000-00000000fa02';
-- A : un devis envoyé et un jamais envoyé ; B : seulement un devis jamais envoyé (avec des postes) ; C : un devis dont
-- seul le journal dit qu'il est parti.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000faa0', '[Essai] Parti A', '[Essai] A', '{9987}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fab0', '[Essai] Parti B', '[Essai] B', '{9987}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fac0', '[Essai] Parti C', '[Essai] C', '{9987}', '{VD}', true);
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name,
  sent_at, sent_version, sent_channel, accept_token_hash, accept_until, outcome) values
  ('00000000-0000-4000-8000-0000000fa0a1', '00000000-0000-4000-8000-00000000faa0', '[Essai] envoyé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '2 days', 1, 'lien', repeat('a', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, 'devis'),
  ('00000000-0000-4000-8000-0000000fa0a2', '00000000-0000-4000-8000-00000000faa0', '[Essai] jamais envoyé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fa0b1', '00000000-0000-4000-8000-00000000fab0', '[Essai] B jamais envoyé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fa0c1', '00000000-0000-4000-8000-00000000fac0', '[Essai] C au journal', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', null, null, null, null, null, null);
insert into public.quote_envois (quote_id, version, sent_at, channel) values ('00000000-0000-4000-8000-0000000fa0c1', 1, now() - interval '3 days', 'main_propre');
-- Un devis d'essai signé en ligne chez C : sa preuve et son PDF signé (pour la recette de nettoyage).
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name,
  sent_at, sent_version, sent_channel, accept_token_hash, accept_until, outcome, accepted_at, accepted_name, accepted_version) values
  ('00000000-0000-4000-8000-0000000fa0a3', '00000000-0000-4000-8000-00000000fac0', '[Essai] signé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '2 days', 1, 'lien', repeat('b', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, 'gagne', now() - interval '1 day', '[Essai] Client', 1);
insert into public.quote_acceptances (quote_id, quote_version, accepted_name, consent_text, signature_png, accept_token_hash) values
  ('00000000-0000-4000-8000-0000000fa0a3', 1, '[Essai] Client', '[Essai] J''accepte.', '\x89504e47', repeat('b', 64));
insert into public.quote_sent_pdfs (quote_id, accept_token_hash, file_name, pdf) values ('00000000-0000-4000-8000-0000000fa0a3', repeat('b', 64), '[Essai].pdf', '\x25504446');

-- 1. Un devis envoyé : ni l'équipe, ni le serveur, ni l'administration ne le suppriment ; il s'abandonne.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b60000-0000-4000-8000-00000000fa01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin delete from public.quotes where id = '00000000-0000-4000-8000-0000000fa0a1'; assert false, 'membre : envoyé supprimé';
  exception when sqlstate 'YZ019' then assert sqlerrm = 'Ce devis est parti chez le client : abandonnez-le.', sqlerrm; end;
  update public.quotes set outcome = 'perdu', outcome_updated_at = now(), lost_reason = '[Essai] Trop cher' where id = '00000000-0000-4000-8000-0000000fa0a1';
  -- Un devis jamais envoyé, même avec des postes : il se supprime.
  delete from public.quotes where id = '00000000-0000-4000-8000-0000000fa0a2';
  assert not exists (select 1 from public.quotes where id = '00000000-0000-4000-8000-0000000fa0a2'), 'jamais envoyé : supprimé';
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$ begin
  begin delete from public.quotes where id = '00000000-0000-4000-8000-0000000fa0a1'; assert false, 'serveur : envoyé supprimé';
  exception when sqlstate 'YZ019' then null; end;
  begin delete from public.quotes where id = '00000000-0000-4000-8000-0000000fa0c1'; assert false, 'serveur : parti (journal) supprimé';
  exception when sqlstate 'YZ019' then null; end;
end; $$;
reset role;
do $$ begin
  begin delete from public.quotes where id = '00000000-0000-4000-8000-0000000fa0a1'; assert false, 'administration : envoyé supprimé';
  exception when sqlstate 'YZ019' then null; end;
end; $$;

-- 2. Les entreprises : A (un devis envoyé) et C (un devis au journal) ne se suppriment pas, avant toute cascade ; B (rien
-- d'envoyé) se supprime, son devis avec elle.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b60000-0000-4000-8000-00000000fa02","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000faa0'; assert false, 'A supprimée';
  exception when sqlstate 'YZ016' then assert sqlerrm = 'Cette entreprise a des devis envoyés : elle ne peut pas être supprimée.', sqlerrm; end;
  begin delete from public.companies where id = '00000000-0000-4000-8000-00000000fac0'; assert false, 'C supprimée';
  exception when sqlstate 'YZ016' then null; end;
  delete from public.companies where id = '00000000-0000-4000-8000-00000000fab0';
  assert not exists (select 1 from public.quotes where id = '00000000-0000-4000-8000-0000000fa0b1'), 'B : son devis parti avec elle';
end;
$$;
reset role;

-- 3. Le nettoyage d'un agent : ses seules lignes « [Essai] », les gardes coupées le temps de la transaction, puis remises.
alter table public.companies disable trigger companies_a_devis_signe_garde;
alter table public.quotes disable trigger quotes_signe_garde;
-- Un devis signé en ligne parmi elles : sa preuve et son PDF signé sont gardés eux aussi, même en cascade.
alter table public.quote_acceptances disable trigger quote_acceptances_garde;
alter table public.quote_sent_pdfs disable trigger quote_sent_pdfs_signe_garde;
delete from public.companies where id in ('00000000-0000-4000-8000-00000000faa0', '00000000-0000-4000-8000-00000000fac0') and left(name, 7) = '[Essai]';
alter table public.quote_sent_pdfs enable trigger quote_sent_pdfs_signe_garde;
alter table public.quote_acceptances enable trigger quote_acceptances_garde;
alter table public.quotes enable trigger quotes_signe_garde;
alter table public.companies enable trigger companies_a_devis_signe_garde;
do $$ begin
  assert not exists (select 1 from public.quotes where company_id in ('00000000-0000-4000-8000-00000000faa0', '00000000-0000-4000-8000-00000000fac0')), 'nettoyé';
  assert not exists (select 1 from public.quote_envois where quote_id = '00000000-0000-4000-8000-0000000fa0c1'), 'journal nettoyé';
  assert not exists (select 1 from public.quote_acceptances where quote_id = '00000000-0000-4000-8000-0000000fa0a3'), 'preuve d''essai nettoyée';
  assert (select count(*) = 4 and bool_and(tgenabled = 'O') from pg_trigger
          where tgname in ('quotes_signe_garde', 'companies_a_devis_signe_garde', 'quote_acceptances_garde', 'quote_sent_pdfs_signe_garde')), 'gardes remises';
end; $$;

rollback;

\echo 'devis_parti_garde : tous les essais passent'
