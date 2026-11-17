-- Essais de la migration 20261117480000 (le devis gagné l'emporte, envoyé ou non, dans outcome_stats comme dans won_wall)
-- sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte, chantier, lettre et devis « [Essai] »
-- (code 9974). Les dates sont celles de maintenant au jour de Zurich (le test tient à toute heure).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_gagne_l_emporte.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5bf0000-0000-4000-8000-00000000b001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-l-emporte@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5bf0000-0000-4000-8000-00000000b001';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000b0a0', '[Essai] L''emporte', '[Essai] LE', '{9974}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000b001', 'vd_camac', '[Essai] l''emporte', 'enquete', 'VD', 'Nyon', '[Essai] l''emporte', (now() at time zone 'Europe/Zurich')::date + 10);
-- La lettre partie et notée « C'est signé » (2 000) ; puis le devis de la même entreprise, jamais envoyé, signé sur papier
-- (2 500).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, outcome, outcome_amount, outcome_updated_at) values
  ('00000000-0000-4000-8000-0000000b00a1', '00000000-0000-4000-8000-00000000b001', '00000000-0000-4000-8000-00000000b0a0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now(), 'gagne', 2000, now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bf0000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null
create function pg_temp.stats() returns record language sql as $f$
  select (s.prepared, s.sent, s.won, s.won_amount) from public.outcome_stats(now() - interval '1 day') s
  where s.dimension = 'company' and s.key = '00000000-0000-4000-8000-00000000b0a0'
$f$;
create function pg_temp.mur() returns record language sql as $f$
  select (count(*), coalesce(sum(w.amount_ht), 0)) from public.won_wall(extract(year from now() at time zone 'Europe/Zurich')::int) w
  where w.company_id = '00000000-0000-4000-8000-00000000b0a0'
$f$;

do $$
declare s record; m record;
begin
  -- La lettre seule : un gain de 2 000, partout.
  select * into s from pg_temp.stats() as (prepared bigint, sent bigint, won bigint, won_amount numeric);
  select * into m from pg_temp.mur() as (n bigint, montant numeric);
  assert s.sent = 1 and s.won = 1 and s.won_amount = 2000 and m.n = 1 and m.montant = 2000, format('lettre : %s %s', s, m);
end;
$$;
reset role;
insert into public.quotes (id, company_id, project_id, title, description, status, positions, total, version, client_name,
  outcome, outcome_amount, outcome_updated_at, signed_on_paper_on) values
  ('00000000-0000-4000-8000-0000000b00b1', '00000000-0000-4000-8000-00000000b0a0', '00000000-0000-4000-8000-00000000b001', '[Essai] l''emporte devis', '[Essai]', 'done',
   '[{"unit_price": 2500, "quantity": 1}]', 2500, 1, '[Essai] Client', 'gagne', 2500, now(), (now() at time zone 'Europe/Zurich')::date);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bf0000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null
do $$
declare s record; m record;
begin
  assert (select sent_at is null and signed_on_paper_on is not null and outcome = 'gagne' from public.quotes where id = '00000000-0000-4000-8000-0000000b00b1'),
    'devis signé sur papier, jamais envoyé';
  -- Le devis l'emporte, envoyé ou non : un seul gain, 2 500, au mur comme aux Statistiques ; la lettre et le devis sont
  -- partis (préparés et partis : 2).
  select * into s from pg_temp.stats() as (prepared bigint, sent bigint, won bigint, won_amount numeric);
  select * into m from pg_temp.mur() as (n bigint, montant numeric);
  assert m.n = 1 and m.montant = 2500, format('mur : %s', m);
  assert s.won = m.n and s.won_amount = m.montant, format('stats = mur : %s / %s', s, m);
  assert s.sent = 2 and s.prepared = 2, format('partis : %s', s);
  -- Par source : le devis sous « devis_plans », la lettre n'y gagne plus.
  assert (select s2.won from public.outcome_stats(now() - interval '1 day') s2 where s2.dimension = 'source' and s2.key = 'devis_plans') >= 1, 'source devis';
end;
$$;
reset role;

rollback;

\echo 'devis_gagne_l_emporte : tous les essais passent'
