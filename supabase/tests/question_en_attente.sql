-- Essais de la migration 20261117410000 (une question du client qui attend ne fait plus apparaître le devis comme « à
-- relancer ») sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte et devis « [Essai] » (code
-- 9983). Les dates sont prises au jour de Zurich : le test tient à toute heure (rejoué avec l'horloge d'essai,
-- supabase/tests/outils/horloge_essai.sql, à 00 h 15, 12 h 00 et 23 h 45).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/question_en_attente.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b90000-0000-4000-8000-00000000f701', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-question-attente@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b90000-0000-4000-8000-00000000f701';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f7a0', '[Essai] Question', '[Essai] Q', '{9983}', '{VD}', true);
-- Q : envoyé par un lien il y a 10 jours, relance échue hier ; R : pareil, sans question (la relance reste).
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name,
  outcome, outcome_amount, next_action_on, sent_at, sent_version, sent_channel, accept_token_hash, accept_until) values
  ('00000000-0000-4000-8000-0000000f70a1', '00000000-0000-4000-8000-00000000f7a0', '[Essai] question', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', 'devis', 100, (now() at time zone 'Europe/Zurich')::date - 1,
   now() - interval '10 days', 1, 'lien', repeat('a', 64), (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000f70b1', '00000000-0000-4000-8000-00000000f7a0', '[Essai] sans question', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', 'devis', 100, (now() at time zone 'Europe/Zurich')::date - 1,
   now() - interval '10 days', 1, 'lien', repeat('b', 64), (now() at time zone 'Europe/Zurich')::date + 20);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b90000-0000-4000-8000-00000000f701","role":"authenticated"}', true) \g /dev/null

-- La ligne du rail d'un devis, et les nombres et la liste « relances » de l'entreprise (chantiers_page).
create function pg_temp.ligne(q uuid) returns record language sql as $f$
  select (x.relance_a_faire, x.blocage, x.sous_etat, x.relance_on)
  from public.chantiers_rail_partiel(array['00000000-0000-4000-8000-00000000f7a0'::uuid], null, null, false, null) x where x.quote_id = q
$f$;
create function pg_temp.relances() returns table (chiffre integer, liste integer) language sql as $f$
  select ((public.chantiers_page(array['00000000-0000-4000-8000-00000000f7a0'::uuid], null, 0, 0) -> 'chiffres') ->> 'relances')::integer,
    ((public.chantiers_page(array['00000000-0000-4000-8000-00000000f7a0'::uuid], 'relances', 500, 0, null, null, false)) ->> 'total')::integer
$f$;

do $$
declare
  q constant uuid := '00000000-0000-4000-8000-0000000f70a1';
  r constant uuid := '00000000-0000-4000-8000-0000000f70b1';
  l record;
  n record;
begin
  -- Avant la question : les deux sont à relancer.
  select * into l from pg_temp.ligne(q) as (relance boolean, blocage text, sous_etat text, relance_on date);
  assert l.relance and l.blocage = 'relance_due', format('avant : %s', l);
  select * into n from pg_temp.relances();
  assert n.chiffre = 2 and n.liste = 2, format('avant : %s', n);
  assert not public.devis_question_en_attente(q), 'pas de question';
end;
$$;

-- Le client pose une question (et demande une nouvelle version, qui ne compte pas comme une question).
reset role;
insert into public.quote_messages (quote_id, kind, body, quote_version) values
  ('00000000-0000-4000-8000-0000000f70a1', 'question', '[Essai] La pose est-elle comprise ?', 1),
  ('00000000-0000-4000-8000-0000000f70b1', 'nouvelle_version', null, 1);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b90000-0000-4000-8000-00000000f701","role":"authenticated"}', true) \g /dev/null
do $$
declare
  q constant uuid := '00000000-0000-4000-8000-0000000f70a1';
  r constant uuid := '00000000-0000-4000-8000-0000000f70b1';
  l record;
  n record;
begin
  assert public.devis_question_en_attente(q) and not public.devis_question_en_attente(r), 'la question de Q seule';
  -- Une question attend : pas dans les relances, ni « relance due » ni « relance à dater » ; la date de relance reste.
  select * into l from pg_temp.ligne(q) as (relance boolean, blocage text, sous_etat text, relance_on date);
  assert not l.relance and l.blocage is null and l.sous_etat = 'envoye' and l.relance_on = (now() at time zone 'Europe/Zurich')::date - 1,
    format('question : %s', l);
  -- Une demande de nouvelle version n'est pas une question : R reste à relancer.
  select * into l from pg_temp.ligne(r) as (relance boolean, blocage text, sous_etat text, relance_on date);
  assert l.relance and l.blocage = 'relance_due', format('nouvelle version : %s', l);
  -- Un seul nombre : le chiffre « relances » est le nombre de lignes de la liste.
  select * into n from pg_temp.relances();
  assert n.chiffre = 1 and n.liste = 1, format('question : %s', n);
  -- Sans date de relance non plus : rien à dater tant que la question attend.
  update public.quotes set next_action_on = null where id = q;
  select * into l from pg_temp.ligne(q) as (relance boolean, blocage text, sous_etat text, relance_on date);
  assert not l.relance and l.blocage is null, format('question, sans date : %s', l);
  update public.quotes set next_action_on = (now() at time zone 'Europe/Zurich')::date - 1 where id = q;
  -- La question traitée (réponse partie, ou « Question traitée ») : la relance revient.
  update public.quote_messages set handled_at = now(), handled_by = 'e5b90000-0000-4000-8000-00000000f701' where quote_id = q;
  select * into l from pg_temp.ligne(q) as (relance boolean, blocage text, sous_etat text, relance_on date);
  assert l.relance and l.blocage = 'relance_due', format('traitée : %s', l);
  select * into n from pg_temp.relances();
  assert n.chiffre = 2 and n.liste = 2, format('traitée : %s', n);
end;
$$;
reset role;
set local role anon;
do $$ begin
  begin perform public.devis_question_en_attente('00000000-0000-4000-8000-0000000f70a1'); assert false, 'anon';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'question_en_attente : tous les essais passent'
