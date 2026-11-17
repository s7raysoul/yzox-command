-- Essais de la migration 20261117440000 (les gains comptés une fois, offres déposées comprises) sur la base locale, sans
-- rien y laisser : transaction annulée. Entreprises, compte, chantiers, envois et devis « [Essai] » (code 9978). Les dates
-- sont celles de maintenant au jour de Zurich (année et mois en cours) : le test tient à toute heure (rejoué avec l'horloge
-- d'essai, supabase/tests/outils/horloge_essai.sql, à 00 h 15, 12 h 00 et 23 h 45).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/gains_comptes_une_fois.sql
--
-- Les trois cas : 1. une offre déposée (pas « envoyée ») puis gagnée compte ; 2. un chantier gagné par une lettre et par un
-- devis signé pour la même entreprise compte une fois (le devis, son montant) ; 3. le gain d'une autre entreprise du même
-- chantier reste. Puis la règle de l'équipe : un seul nombre par sujet, égal au nombre de lignes de sa liste (le mois de
-- l'accueil et le mur ; « Signé » de day_counts et ses gestes).

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5bb0000-0000-4000-8000-00000000ac01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-gains-une-fois@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5bb0000-0000-4000-8000-00000000ac01';
-- A et B : deux entreprises du groupe.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000aca0', '[Essai] Gains A', '[Essai] GA', '{9978}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000acb0', '[Essai] Gains B', '[Essai] GB', '{9978}', '{VD}', true);
-- P : un appel d'offres (l'offre de A y est déposée) ; Q : une mise à l'enquête (lettres de A et de B, devis de A).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline) values
  ('00000000-0000-4000-8000-00000000ac01', 'simap', '[Essai] gains P', 'appel_offres', 'VD', '[Essai] Gainsville', '[Essai] gains P', now() + interval '20 days');
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000ac02', 'vd_camac', '[Essai] gains Q', 'enquete', 'VD', '[Essai] Gainsville', '[Essai] gains Q', (now() at time zone 'Europe/Zurich')::date + 10);

-- 1. L'offre de A sur P : déposée (statut « brouillon », jamais envoyée par l'application), puis gagnée : 1 000.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content) values
  ('00000000-0000-4000-8000-0000000ac0a1', '00000000-0000-4000-8000-00000000ac01', '00000000-0000-4000-8000-00000000aca0', 'offre', 'brouillon', '{"cover_letter": "[Essai]"}');
update public.offer_drafts set depose_le = now(), depose_par = 'simap' where id = '00000000-0000-4000-8000-0000000ac0a1';
update public.offer_drafts set outcome = 'gagne', outcome_amount = 1000, outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000ac0a1';
-- 2. et 3. Les lettres de A et de B sur Q, parties puis notées « C'est signé » : 2 000 (A) et 3 000 (B).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, outcome, outcome_amount, outcome_updated_at) values
  ('00000000-0000-4000-8000-0000000ac0b1', '00000000-0000-4000-8000-00000000ac02', '00000000-0000-4000-8000-00000000aca0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now(), 'gagne', 2000, now()),
  ('00000000-0000-4000-8000-0000000ac0c1', '00000000-0000-4000-8000-00000000ac02', '00000000-0000-4000-8000-00000000acb0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now(), 'gagne', 3000, now());
-- Le devis de A sur Q, remis en main propre et gagné : 2 500 (le montant final diffère de celui noté sur la lettre).
insert into public.quotes (id, company_id, project_id, title, description, status, positions, total, version, client_name,
  sent_at, sent_version, sent_channel, outcome, outcome_amount, outcome_updated_at) values
  ('00000000-0000-4000-8000-0000000ac0d1', '00000000-0000-4000-8000-00000000aca0', '00000000-0000-4000-8000-00000000ac02', '[Essai] gains devis', '[Essai]', 'done',
   '[{"unit_price": 2500, "quantity": 1}]', 2500, 1, '[Essai] Client', now(), 1, 'main_propre', 'gagne', 2500, now());

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bb0000-0000-4000-8000-00000000ac01","role":"authenticated"}', true) \g /dev/null

create function pg_temp.mur(c uuid) returns table (kind text, id uuid, amount numeric) language sql as $f$
  select w.kind, w.id, w.amount_ht from public.won_wall(extract(year from now() at time zone 'Europe/Zurich')::int) w
  where w.company_id = c order by w.id
$f$;
create function pg_temp.stats(c uuid) returns record language sql as $f$
  select (s.sent, s.won, s.won_amount) from public.outcome_stats(now() - interval '1 day') s where s.dimension = 'company' and s.key = c::text
$f$;

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000aca0';
  b constant uuid := '00000000-0000-4000-8000-00000000acb0';
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
  mois constant integer := extract(month from now() at time zone 'Europe/Zurich')::int;
  annee constant integer := extract(year from now() at time zone 'Europe/Zurich')::int;
  s record;
  j jsonb;
  c uuid;
  n_mur integer;
  m_mur numeric;
begin
  -- Le mur (« Gagné depuis le 1er janvier ») : A = l'offre déposée (1) et le devis (2) ; sa lettre ne compte plus. B = sa
  -- lettre (3), malgré le devis de A sur le même chantier.
  assert array(select row(m.kind, m.id, m.amount)::text from pg_temp.mur(a) m) = array[
      row('envoi', '00000000-0000-4000-8000-0000000ac0a1'::uuid, 1000::numeric)::text,
      row('devis', '00000000-0000-4000-8000-0000000ac0d1'::uuid, 2500::numeric)::text],
    format('mur A : %s', array(select row(m.kind, m.id, m.amount)::text from pg_temp.mur(a) m));
  assert array(select row(m.kind, m.id, m.amount)::text from pg_temp.mur(b) m) = array[
      row('envoi', '00000000-0000-4000-8000-0000000ac0c1'::uuid, 3000::numeric)::text],
    format('mur B : %s', array(select row(m.kind, m.id, m.amount)::text from pg_temp.mur(b) m));

  -- Les statistiques par entreprise : A = 3 partis (offre déposée, lettre, devis), 2 gagnés, 3 500 ; B = 1, 1, 3 000.
  select * into s from pg_temp.stats(a) as (sent bigint, won bigint, won_amount numeric);
  assert s.sent = 3 and s.won = 2 and s.won_amount = 3500, format('stats A : %s', s);
  select * into s from pg_temp.stats(b) as (sent bigint, won bigint, won_amount numeric);
  assert s.sent = 1 and s.won = 1 and s.won_amount = 3000, format('stats B : %s', s);
  -- Communes : l'offre déposée de A compte (3 gagnés à Gainsville : l'offre, les deux lettres ; les devis n'y sont pas).
  assert (select t.won from public.outcome_top(now() - interval '1 day', 'commune', 100) t where t.key = '[Essai] Gainsville') = 3, 'communes';

  -- Un seul nombre : « Gagné ce mois » de l'accueil = les lignes du mois du mur (nombre et montant), pour toutes les
  -- entreprises et pour chacune (pour A : 2, 3 500 ; pour B : 1, 3 000).
  foreach c in array array[null, a, b] loop
    j := public.day_stakes(aujourdhui, c) -> 'won_month';
    select count(*), coalesce(sum(w.amount_ht), 0) into n_mur, m_mur from public.won_wall(annee) w
    where w.month = mois and (c is null or w.company_id = c);
    assert (j ->> 'count')::integer = n_mur and (j ->> 'amount')::numeric = m_mur, format('mois %s : %s, mur %s %s', c, j, n_mur, m_mur);
  end loop;
  assert (public.day_stakes(aujourdhui, a) -> 'won_month') = '{"count": 2, "amount": 3500}'::jsonb, 'mois A';
  assert (public.day_stakes(aujourdhui, b) -> 'won_month') = '{"count": 1, "amount": 3000}'::jsonb, 'mois B';

  -- « Signé » à l'accueil (noter le début des travaux) : A = l'offre déposée et le devis ; B = sa lettre ; et day_counts
  -- compte ces lignes.
  assert array(select g.ref || ':' || g.id from public.day_gestures(aujourdhui, a) g where g.kind = 'signe' order by g.id) = array[
      'envoi:00000000-0000-4000-8000-0000000ac0a1', 'devis:00000000-0000-4000-8000-0000000ac0d1'],
    format('signé A : %s', array(select g.ref || ':' || g.id from public.day_gestures(aujourdhui, a) g where g.kind = 'signe'));
  assert array(select g.ref || ':' || g.id from public.day_gestures(aujourdhui, b) g where g.kind = 'signe') = array['envoi:00000000-0000-4000-8000-0000000ac0c1'],
    'signé B';
  foreach c in array array[null, a, b] loop
    assert (public.day_counts(aujourdhui, c) ->> 'g_signe')::integer = (select count(*) from public.day_gestures(aujourdhui, c) g where g.kind = 'signe'),
      format('day_counts signé %s', c);
  end loop;
  -- Une offre déposée sans relance due n'ajoute pas de « suivi » (sa relance reste lue par lettres_et_offres).
  assert not exists (select 1 from public.day_gestures(aujourdhui, a) g where g.kind = 'suivi' and g.id = '00000000-0000-4000-8000-0000000ac0a1'), 'pas de suivi';

  -- Le rail : un seul chantier Q à l'étape Signé, pour les deux entreprises ; le chiffre « signe » est le nombre de lignes.
  assert (select count(*) from jsonb_array_elements(public.chantiers_page(array[a, b], 'signe', 500, 0, null, null, false) -> 'lignes') l
          where l.value ->> 'project_id' = '00000000-0000-4000-8000-00000000ac02') = 1, 'Q une fois à Signé';
  assert ((public.chantiers_page(array[a, b], null, 0, 0) -> 'chiffres' -> 'etapes') ->> 'signe')::integer
       = ((public.chantiers_page(array[a, b], 'signe', 500, 0, null, null, false)) ->> 'total')::integer, 'chiffre signé';
end;
$$;

-- Le devis de A perdu après coup : la lettre gagnée de A revient (un gain, celui de la lettre).
reset role;
update public.quotes set outcome = 'perdu', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000ac0d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bb0000-0000-4000-8000-00000000ac01","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert array(select m.id from pg_temp.mur('00000000-0000-4000-8000-00000000aca0') m) = array[
      '00000000-0000-4000-8000-0000000ac0a1'::uuid, '00000000-0000-4000-8000-0000000ac0b1'::uuid], 'mur A, devis perdu';
end; $$;
reset role;

rollback;

\echo 'gains_comptes_une_fois : tous les essais passent'
