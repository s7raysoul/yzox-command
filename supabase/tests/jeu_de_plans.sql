-- Essais de la migration 20261104100000 (« Le Jeu de plans ») sur la base locale, sans rien y laisser : tout tourne dans une
-- transaction annulée, avec des données factices à identifiants fixes (titres « [Essai] »). La base contient des données
-- réelles : les décomptes sont comparés à leur valeur d'avant les données factices de chaque partie.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/jeu_de_plans.sql
--
-- p_today est le jour suisse de l'essai ; les délais et fenêtres factices en dépendent.

\set ON_ERROR_STOP on
begin;

create temp table t_ctx on commit drop as
select
  (now() at time zone 'Europe/Zurich')::date as today,
  (date_trunc('month', (now() at time zone 'Europe/Zurich')::date)::date::timestamp at time zone 'Europe/Zurich') as m0;

-- Comptes de l'équipe : un membre (profil créé par le déclencheur, rôle posé ensuite).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values ('e5a20000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-jeu@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a20000-0000-4000-8000-00000000a001';

-- Entreprises factices : des CFC que rien de réel ne porte (999.x), les projets factices ne correspondent qu'à elles.
-- La troisième a une commune prioritaire (Projets).
insert into public.companies (id, name, cfc_codes, communes, is_active, signatory_name, phone, email)
values
  ('e5a20000-0000-4000-8000-000000000001', '[Essai] Jeu de plans SA', '{999.9}', '{}', true, 'Essai Signataire', '021 000 00 00', 'essai@exemple.local'),
  ('e5a20000-0000-4000-8000-000000000002', '[Essai] Seconde Sàrl', '{999.8}', '{}', true, 'Essai Signataire', '021 000 00 00', 'essai@exemple.local'),
  ('e5a20000-0000-4000-8000-000000000003', '[Essai] Projets SA', '{999.7}', '{Essaiville}', true, 'Essai Signataire', '021 000 00 00', 'essai@exemple.local');

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';

-- =====================================================================================================================
-- 1. Rattrapage du canal et du HT accepté

do $$
begin
  assert (select tgenabled from pg_trigger where tgname = 'quotes_updated_at') = 'O', 'quotes_updated_at réactivé après le rattrapage';
  assert (select convalidated from pg_constraint where conname = 'quotes_sent_channel_present') is true, 'contrainte quotes_sent_channel_present validée';
  assert not exists (select 1 from public.quotes where sent_at is not null and sent_channel is null), 'aucun devis envoyé sans canal';
  assert not exists (select 1 from public.quotes where sent_at is null and sent_channel is not null), 'aucun canal sans envoi';
  assert not exists (select 1 from public.quotes where accepted_at is not null and accepted_net is distinct from outcome_amount),
    'HT accepté = montant du suivi pour les devis acceptés';
  -- Base locale du 1er novembre 2026 : MS 2026-002 et 2026-003 envoyés par e-mail, FS 2026-001 remis en main propre.
  if exists (select 1 from public.quotes where id = '894a09f7-37cb-48f7-9d29-1ca62e320def') then
    assert (select sent_channel from public.quotes where id = '894a09f7-37cb-48f7-9d29-1ca62e320def') = 'email', 'MS 2026-002 : email';
    assert (select sent_channel from public.quotes where id = '14e66ea5-974d-44f8-a027-8c1aebf18d0c') = 'email', 'MS 2026-003 : email';
    assert (select sent_channel from public.quotes where id = 'dc4b07c1-0267-4574-ac8b-9ce8dff88ddb') = 'main_propre', 'FS 2026-001 : main_propre';
    assert (select accepted_net from public.quotes where id = '894a09f7-37cb-48f7-9d29-1ca62e320def') = 18980.25, 'MS 2026-002 : 18980.25';
    assert (select accepted_net from public.quotes where id = '14e66ea5-974d-44f8-a027-8c1aebf18d0c') = 15910.84, 'MS 2026-003 : 15910.84';
  end if;
end;
$$;

-- =====================================================================================================================
-- 2. Déclencheurs : canal d'un envoi écrit sans canal, HT accepté figé à la signature

insert into public.quotes (id, company_id, title, description, status, total, version)
select v.id::uuid, 'e5a20000-0000-4000-8000-000000000001', '[Essai] ' || v.label, 'Essai', 'done', 100, 0
from (values
  ('e5a20000-0000-4000-8000-000000000101', 'mise à jour : e-mail'),
  ('e5a20000-0000-4000-8000-000000000102', 'mise à jour : lien'),
  ('e5a20000-0000-4000-8000-000000000103', 'mise à jour : main propre'),
  ('e5a20000-0000-4000-8000-000000000104', 'mise à jour : canal écrit')
) as v (id, label);

insert into public.quotes (id, company_id, title, description, status, total, sent_at, sent_message_id, accept_token_hash, sent_channel)
values
  ('e5a20000-0000-4000-8000-000000000111', 'e5a20000-0000-4000-8000-000000000001', '[Essai] insertion envoyée', 'Essai', 'done', 100, now(), null, null, null),
  ('e5a20000-0000-4000-8000-000000000112', 'e5a20000-0000-4000-8000-000000000001', '[Essai] insertion e-mail', 'Essai', 'done', 100, now(), '<essai-112@exemple.local>', null, null),
  ('e5a20000-0000-4000-8000-000000000113', 'e5a20000-0000-4000-8000-000000000001', '[Essai] insertion lien', 'Essai', 'done', 100, now(), null, encode(sha256('essai-113'::bytea), 'hex'), null),
  ('e5a20000-0000-4000-8000-000000000114', 'e5a20000-0000-4000-8000-000000000001', '[Essai] insertion canal écrit', 'Essai', 'done', 100, now(), null, null, 'email'),
  ('e5a20000-0000-4000-8000-000000000115', 'e5a20000-0000-4000-8000-000000000001', '[Essai] insertion non envoyée', 'Essai', 'done', 100, null, null, null, null);

do $$
declare
  hash_a text := encode(sha256('essai-a'::bytea), 'hex');
  hash_b text := encode(sha256('essai-b'::bytea), 'hex');
  channel text;
begin
  update public.quotes set sent_at = now(), sent_message_id = '<essai-101@exemple.local>' where id = 'e5a20000-0000-4000-8000-000000000101';
  update public.quotes set sent_at = now(), accept_token_hash = hash_a where id = 'e5a20000-0000-4000-8000-000000000102';
  update public.quotes set sent_at = now() where id = 'e5a20000-0000-4000-8000-000000000103';
  update public.quotes set sent_at = now(), sent_channel = 'lien' where id = 'e5a20000-0000-4000-8000-000000000104';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000101') = 'email', 'mise à jour avec identifiant de message : email';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000102') = 'lien', 'mise à jour avec nouveau jeton : lien';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000103') = 'main_propre', 'mise à jour sans l''un ni l''autre : main_propre';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000104') = 'lien', 'canal écrit : gardé';

  -- Nouvel envoi du devis parti par e-mail, avec un nouveau jeton seulement (sans canal écrit) : lien.
  update public.quotes set sent_at = now() + interval '1 second', accept_token_hash = hash_b where id = 'e5a20000-0000-4000-8000-000000000101';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000101') = 'lien', 'renvoi avec nouveau jeton : lien';
  -- Mise à jour qui ne touche pas sent_at : le canal ne bouge pas.
  update public.quotes set title = '[Essai] titre changé' where id = 'e5a20000-0000-4000-8000-000000000101';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000101') = 'lien', 'sans nouvel envoi : canal inchangé';

  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000111') = 'main_propre', 'insertion envoyée sans canal : main_propre';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000112') = 'email', 'insertion avec identifiant de message : email';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000113') = 'lien', 'insertion avec jeton : lien';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000114') = 'email', 'insertion avec canal écrit : gardé';
  assert (select sent_channel from public.quotes where id = 'e5a20000-0000-4000-8000-000000000115') is null, 'insertion non envoyée : pas de canal';

  -- Invariant : un devis envoyé garde un canal.
  begin
    update public.quotes set sent_channel = null where id = 'e5a20000-0000-4000-8000-000000000111';
    assert false, 'un devis envoyé ne doit pas perdre son canal';
  exception when check_violation then null;
  end;
  begin
    update public.quotes set sent_channel = 'whatsapp' where id = 'e5a20000-0000-4000-8000-000000000111';
    assert false, 'canal inconnu refusé';
  exception when check_violation then null;
  end;
end;
$$;

-- HT accepté : figé quand accepted_version change (signature en ligne), jamais par un changement du montant du suivi.
insert into public.quotes (id, company_id, title, description, status, total, version, sent_version, sent_at, accept_token_hash, accept_until, outcome, outcome_amount)
select 'e5a20000-0000-4000-8000-000000000121'::uuid, 'e5a20000-0000-4000-8000-000000000001'::uuid, '[Essai] signé à la main', 'Essai', 'done', 800, 0, 0, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich',
  encode(sha256('essai-121'::bytea), 'hex'), c.today + 10, 'devis', 800::numeric
from t_ctx c
union all
select 'e5a20000-0000-4000-8000-000000000122'::uuid, 'e5a20000-0000-4000-8000-000000000001'::uuid, '[Essai] signé en ligne', 'Essai', 'done', 1000, 0, 0, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich',
  encode(sha256('essai-122'::bytea), 'hex'), c.today + 10, 'devis', null
from t_ctx c;

do $$
declare
  proof uuid;
begin
  update public.quotes set accepted_at = now(), accepted_version = 0, outcome = 'gagne', outcome_amount = 777 where id = 'e5a20000-0000-4000-8000-000000000121';
  assert (select accepted_net from public.quotes where id = 'e5a20000-0000-4000-8000-000000000121') = 777, 'accepted_net figé à la signature';
  update public.quotes set outcome_amount = 555 where id = 'e5a20000-0000-4000-8000-000000000121';
  assert (select accepted_net from public.quotes where id = 'e5a20000-0000-4000-8000-000000000121') = 777, 'montant du suivi changé : accepted_net inchangé';
  -- Ré-acceptation d'une nouvelle version : le HT accepté est refigé. 20261117200000 : un devis signé ne change plus de
  -- version ; seul un devis signé puis renvoyé dans une nouvelle version avant elle peut être signé de nouveau : cet état
  -- d'avant est posé sans les déclencheurs, puis la nouvelle signature passe par le verrou.
  execute 'set local session_replication_role = replica';
  update public.quotes set version = 1, sent_version = 1 where id = 'e5a20000-0000-4000-8000-000000000121';
  execute 'set local session_replication_role = origin';
  update public.quotes set accepted_version = 1, outcome_amount = 888 where id = 'e5a20000-0000-4000-8000-000000000121';
  assert (select accepted_net from public.quotes where id = 'e5a20000-0000-4000-8000-000000000121') = 888, 'nouvelle version acceptée : refigé';

  -- La vraie fonction d'acceptation, inchangée : le déclencheur fige p_net.
  proof := public.accept_quote_signed(
    'e5a20000-0000-4000-8000-000000000122', 0, encode(sha256('essai-122'::bytea), 'hex'), now(), '[Essai] Client', '[Essai] signé en ligne',
    1081.00, 'J''accepte (essai)', '\x89504e47'::bytea, 1000.00, '[]'::jsonb);
  assert proof is not null, 'acceptation enregistrée';
  assert (select accepted_net from public.quotes where id = 'e5a20000-0000-4000-8000-000000000122') = 1000, 'accept_quote_signed : accepted_net = p_net';
  assert (select outcome_amount from public.quotes where id = 'e5a20000-0000-4000-8000-000000000122') = 1000, 'accept_quote_signed : outcome_amount = p_net';
end;
$$;

-- =====================================================================================================================
-- 3. draft_readiness : une seule définition de « peut partir »

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, inquiry_end, offer_deadline)
select v.id::uuid, 'vd_camac', '[Essai] ' || v.ref, v.kind, 'VD', 'Essaiville', '[Essai] ' || v.ref, c.today - 5,
  case when v.kind = 'enquete' then c.today + v.window_days end,
  case when v.kind = 'appel_offres' then now() + v.deadline end
from t_ctx c,
  (values
    ('e5a20000-0000-4000-8000-000000000301', 'destinataire vide', 'enquete', 30, null::interval),
    ('e5a20000-0000-4000-8000-000000000302', 'destinataire en espaces', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-000000000303', 'à compléter', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-000000000304', 'À COMPLÉTER', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-000000000305', 'question à compléter', 'appel_offres', null, interval '10 days'),
    ('e5a20000-0000-4000-8000-000000000306', 'objet à compléter', 'appel_offres', null, interval '10 days'),
    ('e5a20000-0000-4000-8000-000000000307', 'offre sans question', 'appel_offres', null, interval '10 days'),
    ('e5a20000-0000-4000-8000-000000000308', 'délai passé d''une heure', 'appel_offres', null, interval '-1 hour'),
    ('e5a20000-0000-4000-8000-000000000309', 'enquête close hier', 'enquete', -1, null),
    ('e5a20000-0000-4000-8000-00000000030a', 'message commun prêt', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-00000000030b', 'message commun envoyé', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-00000000030c', 'prise de contact complète', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-00000000030d', 'brouillon envoyé', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-00000000030e', 'objet sans texte', 'enquete', 30, null),
    ('e5a20000-0000-4000-8000-00000000030f', 'enquête sans fin connue', 'enquete', null, null),
    ('e5a20000-0000-4000-8000-000000000310', 'enquête qui ferme aujourd''hui', 'enquete', 0, null)
  ) as v (id, ref, kind, window_days, deadline);

insert into public.project_contacts (id, project_id, lead_company_id, company_ids, status, sent_at)
values
  ('e5a20000-0000-4000-8000-000000000401', 'e5a20000-0000-4000-8000-00000000030a', 'e5a20000-0000-4000-8000-000000000002', '{e5a20000-0000-4000-8000-000000000002,e5a20000-0000-4000-8000-000000000001}', 'pret', null),
  ('e5a20000-0000-4000-8000-000000000402', 'e5a20000-0000-4000-8000-00000000030b', 'e5a20000-0000-4000-8000-000000000001', '{e5a20000-0000-4000-8000-000000000001}', 'envoye', now());

insert into public.offer_drafts (id, project_id, company_id, kind, status, recipient_email, content)
select ('e5a20000-0000-4000-8000-000000000' || v.n)::uuid, ('e5a20000-0000-4000-8000-000000000' || v.p)::uuid, 'e5a20000-0000-4000-8000-000000000001',
  v.kind, v.status, v.recipient, v.content::jsonb
from (values
  ('501', '301', 'prise_de_contact', 'brouillon', '', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('502', '302', 'prise_de_contact', 'pret', '   ', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('503', '303', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Signataire : [À compléter]"}'),
  ('504', '304', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet [a completer]", "email_body": "Téléphone : [À COMPLÉTER]"}'),
  ('505', '305', 'offre', 'brouillon', 'a@exemple.local', '{"questions": ["Quel est le délai ?", "Signataire [à compléter]"]}'),
  ('506', '306', 'offre', 'brouillon', 'a@exemple.local', '{"email_subject": "Questions — [à compléter]", "questions": ["Quel est le délai ?"]}'),
  ('507', '307', 'offre', 'brouillon', 'a@exemple.local', '{"questions": ["  "]}'),
  ('508', '308', 'offre', 'brouillon', 'a@exemple.local', '{"questions": ["Quel est le délai ?"]}'),
  ('509', '309', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('50a', '30a', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('50b', '30b', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('50c', '30c', 'prise_de_contact', 'pret', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('50d', '30d', 'prise_de_contact', 'envoye', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('50e', '30e', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet"}'),
  ('50f', '30f', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Texte"}'),
  ('510', '310', 'prise_de_contact', 'brouillon', 'a@exemple.local', '{"email_subject": "Objet", "email_body": "Texte"}')
) as v (n, p, kind, status, recipient, content);

do $$
declare
  today date := (select today from t_ctx);
  got jsonb;
  expected jsonb := '{
    "e5a20000-0000-4000-8000-000000000501": "f destinataire",
    "e5a20000-0000-4000-8000-000000000502": "f destinataire",
    "e5a20000-0000-4000-8000-000000000503": "f 1",
    "e5a20000-0000-4000-8000-000000000504": "f 2",
    "e5a20000-0000-4000-8000-000000000505": "f 1",
    "e5a20000-0000-4000-8000-000000000506": "t",
    "e5a20000-0000-4000-8000-000000000507": "f vide",
    "e5a20000-0000-4000-8000-000000000508": "f fenêtre",
    "e5a20000-0000-4000-8000-000000000509": "f fenêtre",
    "e5a20000-0000-4000-8000-00000000050a": "f message commun",
    "e5a20000-0000-4000-8000-00000000050b": "t",
    "e5a20000-0000-4000-8000-00000000050c": "t",
    "e5a20000-0000-4000-8000-00000000050e": "f vide",
    "e5a20000-0000-4000-8000-00000000050f": "t",
    "e5a20000-0000-4000-8000-000000000510": "t"
  }';
  r record;
begin
  -- Une lettre par cause : la cause principale lue comme À valider la lirait.
  select jsonb_object_agg(d.draft_id,
    case
      when d.sendable then 't'
      when d.missing_recipient then 'f destinataire'
      when d.placeholders > 0 then 'f ' || d.placeholders
      when d.empty_text then 'f vide'
      when d.window_closed_on is not null then 'f fenêtre'
      when d.common_message then 'f message commun'
      else 'f ?'
    end) into got
  from public.draft_readiness(today) d
  where d.draft_id::text like 'e5a20000-%';
  assert got = expected, format('draft_readiness : %s', got);

  select * into r from public.draft_readiness(today) d where d.draft_id = 'e5a20000-0000-4000-8000-000000000508';
  assert r.window_closed_on = ((now() - interval '1 hour') at time zone 'Europe/Zurich')::date, 'délai passé : jour de Zurich du délai';
  select * into r from public.draft_readiness(today) d where d.draft_id = 'e5a20000-0000-4000-8000-000000000509';
  assert r.window_closed_on = today - 1, 'enquête close hier';
  select * into r from public.draft_readiness(today) d where d.draft_id = 'e5a20000-0000-4000-8000-000000000501';
  assert r.kind = 'prise_de_contact' and r.company_id = 'e5a20000-0000-4000-8000-000000000001'
    and r.project_id = 'e5a20000-0000-4000-8000-000000000301' and r.placeholders = 0 and not r.empty_text, 'colonnes de la ligne';

  -- Un seul brouillon (p_draft) : une seule ligne ; un brouillon envoyé : aucune.
  assert (select count(*) from public.draft_readiness(today, 'e5a20000-0000-4000-8000-000000000503')) = 1, 'p_draft : une ligne';
  assert (select draft_id from public.draft_readiness(today, 'e5a20000-0000-4000-8000-000000000503')) = 'e5a20000-0000-4000-8000-000000000503', 'p_draft : la sienne';
  assert (select count(*) from public.draft_readiness(today, 'e5a20000-0000-4000-8000-00000000050d')) = 0, 'brouillon envoyé : aucune ligne';
  assert (select count(*) from public.draft_readiness(today) where draft_id = 'e5a20000-0000-4000-8000-00000000050d') = 0, 'brouillon envoyé : hors de la liste';
end;
$$;

-- =====================================================================================================================
-- 4. day_counts : jeu de clés exact, brouillons comptés par draft_readiness, nouvelles choses à faire comptées

do $$
declare
  today date := (select today from t_ctx);
  counts jsonb := public.day_counts(today);
  -- Les 25 clés de v3.3, les 17 de la v3.4 (20261105100000_mise_en_couleur), lettres_a_relancer (20261117530000) et
  -- g_rappel_devis (20261117550000).
  keys text[] := array[
    'companies_active', 'companies_incomplete', 'companies_sheet_incomplete', 'contacts_holes', 'contacts_ready_clean',
    'contacts_with_holes', 'documents_expiring', 'done_contacts_sent', 'done_followups_sent', 'done_quotes_sent', 'drafts_blocked',
    'drafts_holes', 'drafts_letters_ready', 'drafts_questions_ready', 'drafts_sendable', 'drafts_with_holes', 'followups_to_validate',
    'g_client', 'g_devis_pret', 'g_offre_gardee', 'g_part_non_envoyee', 'g_rappel_devis', 'g_relu', 'g_sans_suite', 'g_signe', 'g_suivi',
    'letters_to_post', 'lettres_a_relancer', 'profile_holes', 'profile_holes_drafts', 'ready_contacts', 'triage_closing_2d', 'triage_closing_today',
    'triage_decided_cards_today', 'triage_decided_today', 'triage_due', 'triage_en_liasse', 'triage_liasse_autre_metier',
    'triage_liasse_installateur', 'triage_liasse_sans_contact', 'triage_liasses', 'triage_missed_yesterday', 'triage_reachable',
    'triage_reserve'
  ];
begin
  assert (select array_agg(k order by k) from jsonb_object_keys(counts) k) = keys,
    format('day_counts : clés %s', (select array_agg(k order by k) from jsonb_object_keys(counts) k));
  assert (counts ->> 'drafts_sendable')::int = (select count(*) from public.draft_readiness(today) where sendable), 'drafts_sendable';
  assert (counts ->> 'drafts_blocked')::int = (select count(*) from public.draft_readiness(today) where not sendable), 'drafts_blocked';
  assert (counts ->> 'g_devis_pret')::int = (select count(*) from public.day_gestures(today) where kind = 'devis_pret'), 'g_devis_pret';
  assert (counts ->> 'g_offre_gardee')::int = (select count(*) from public.day_gestures(today) where kind = 'offre_gardee'), 'g_offre_gardee';
end;
$$;

-- =====================================================================================================================
-- 5. day_gestures : devis prêt et offre gardée

insert into public.quotes (id, company_id, title, description, status, total, sent_at, outcome, outcome_amount, outcome_updated_at, group_id, updated_at, next_action_on, works_start_on)
select v.id::uuid, 'e5a20000-0000-4000-8000-000000000001', '[Essai] ' || v.label, 'Essai', v.status, v.total, now() + v.sent, v.outcome, v.amount,
  now() + v.outcome_at, v.grp::uuid, now() + v.updated, c.today + v.next_days, c.today + v.start_days
from t_ctx c,
  (values
    ('e5a20000-0000-4000-8000-000000000601', 'devis prêt', 'done', 1234.5::numeric, null::interval, null, null::numeric, null::interval, null, interval '-2 hours', null::int, null::int),
    ('e5a20000-0000-4000-8000-000000000602', 'ne pas l''envoyer', 'done', 500, null, 'perdu', null, interval '-1 hour', null, interval '-1 hour', null, null),
    ('e5a20000-0000-4000-8000-000000000603', 'gagné sans envoi', 'done', 600, null, 'gagne', 600, interval '-90 days', null, interval '-1 day', null, 30),
    ('e5a20000-0000-4000-8000-000000000604', 'envoyé', 'done', 700, interval '-2 days', 'devis', null, interval '-2 days', null, interval '-2 days', 5, null),
    ('e5a20000-0000-4000-8000-000000000605', 'prêt depuis 61 jours', 'done', 800, null, null, null, null, null, interval '-61 days', null, null),
    ('e5a20000-0000-4000-8000-000000000606', 'part envoyée', 'done', 900, interval '-3 days', 'devis', null, interval '-3 days', 'e5a20000-0000-4000-8000-0000000006f1', interval '-3 days', 5, null),
    ('e5a20000-0000-4000-8000-000000000607', 'part non envoyée', 'done', 910, null, null, null, null, 'e5a20000-0000-4000-8000-0000000006f1', interval '-3 days', null, null),
    ('e5a20000-0000-4000-8000-000000000608', 'groupe refusé', 'done', 920, interval '-3 days', 'perdu', null, interval '-1 day', 'e5a20000-0000-4000-8000-0000000006f2', interval '-1 day', null, null),
    ('e5a20000-0000-4000-8000-000000000609', 'part d''un groupe refusé', 'done', 930, null, null, null, null, 'e5a20000-0000-4000-8000-0000000006f2', interval '-3 days', null, null),
    ('e5a20000-0000-4000-8000-00000000060a', 'groupe prêt, part A', 'done', 940, null, null, null, null, 'e5a20000-0000-4000-8000-0000000006f3', interval '-4 hours', null, null),
    ('e5a20000-0000-4000-8000-00000000060b', 'groupe prêt, part B', 'done', 950, null, null, null, null, 'e5a20000-0000-4000-8000-0000000006f3', interval '-4 hours', null, null),
    ('e5a20000-0000-4000-8000-00000000060c', 'en cours de chiffrage', 'processing', null, null, null, null, null, null, interval '-1 hour', null, null)
  ) as v (id, label, status, total, sent, outcome, amount, outcome_at, grp, updated, next_days, start_days);

-- Devis signé en ligne puis montant changé dans le Suivi : la chose « signe » garde le HT accepté.
insert into public.quotes (id, company_id, title, description, status, total, version, sent_version, sent_at, accept_token_hash, accept_until, outcome)
select 'e5a20000-0000-4000-8000-00000000060d', 'e5a20000-0000-4000-8000-000000000001', '[Essai] signé puis modifié', 'Essai', 'done', 5000, 0, 0,
  ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', encode(sha256('essai-60d'::bytea), 'hex'), c.today + 10, 'devis'
from t_ctx c;
update public.quotes set accepted_at = now() - interval '1 hour', accepted_version = 0, accepted_gross = 5405, outcome = 'gagne', outcome_amount = 5000,
  outcome_updated_at = now() - interval '1 hour'
where id = 'e5a20000-0000-4000-8000-00000000060d';
update public.quotes set outcome_amount = 4000 where id = 'e5a20000-0000-4000-8000-00000000060d';

-- Devis signé en ligne en version 0 (1'000), remis à « Devis envoyé » dans le Suivi, modifié (version 1, 1'200) puis renvoyé
-- par un lien : il attend une nouvelle signature. La chose « suivi » porte le HT du suivi, pas l'ancien HT accepté.
insert into public.quotes (id, company_id, title, description, status, total, version, sent_version, sent_at, sent_channel, accept_token_hash, accept_until, outcome, outcome_amount)
select 'e5a20000-0000-4000-8000-00000000060f', 'e5a20000-0000-4000-8000-000000000001', '[Essai] signé, rouvert, renvoyé', 'Essai', 'done', 1000, 0, 0,
  ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', 'lien', encode(sha256('essai-60f-v0'::bytea), 'hex'), c.today + 10, 'devis', 1000
from t_ctx c;
update public.quotes set accepted_at = ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', accepted_version = 0, accepted_gross = 1081, outcome = 'gagne',
  outcome_updated_at = ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'
where id = 'e5a20000-0000-4000-8000-00000000060f';
-- 20261117200000 : un devis signé ne se rouvre plus ; cet état d'avant (signé, rouvert, renvoyé) est posé sans les
-- déclencheurs, comme il peut exister dans les devis d'avant la migration.
set local session_replication_role = replica;
update public.quotes set outcome = 'devis', outcome_updated_at = ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', version = 1, total = 1200
where id = 'e5a20000-0000-4000-8000-00000000060f';
update public.quotes q set sent_at = now() - interval '1 hour', sent_version = 1, accept_token_hash = encode(sha256('essai-60f-v1'::bytea), 'hex'),
  accept_until = c.today + 30, outcome_amount = 1200, next_action_on = c.today
from t_ctx c where q.id = 'e5a20000-0000-4000-8000-00000000060f';
set local session_replication_role = origin;

-- Appels d'offres gardés au Tri.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, inquiry_end, offer_deadline)
select v.id::uuid, 'simap', '[Essai] ' || v.ref, v.kind, 'VD', 'Essaiville', '[Essai] ' || v.ref, c.today - 5,
  case when v.kind = 'enquete' then c.today + 30 end,
  case when v.kind = 'appel_offres' then now() + v.deadline end
from t_ctx c,
  (values
    ('e5a20000-0000-4000-8000-000000000701', 'offre gardée', 'appel_offres', interval '5 days'),
    ('e5a20000-0000-4000-8000-000000000702', 'offre partie', 'appel_offres', interval '5 days'),
    ('e5a20000-0000-4000-8000-000000000703', 'délai passé', 'appel_offres', interval '-1 hour'),
    ('e5a20000-0000-4000-8000-000000000704', 'écarté', 'appel_offres', interval '5 days'),
    ('e5a20000-0000-4000-8000-000000000705', 'devis sur plans envoyé', 'appel_offres', interval '5 days'),
    ('e5a20000-0000-4000-8000-000000000706', 'brouillon qui peut partir', 'appel_offres', interval '5 days'),
    ('e5a20000-0000-4000-8000-000000000707', 'brouillon bloqué', 'appel_offres', interval '5 days'),
    ('e5a20000-0000-4000-8000-000000000708', 'décision sans entreprise', 'appel_offres', interval '5 days'),
    ('e5a20000-0000-4000-8000-000000000709', 'délai inconnu', 'appel_offres', null),
    ('e5a20000-0000-4000-8000-00000000070a', 'enquête gardée', 'enquete', null)
  ) as v (id, ref, kind, deadline);

insert into public.project_triage (project_id, decision, reason, company_ids, decided_at)
values
  ('e5a20000-0000-4000-8000-000000000701', 'garder', null, '{e5a20000-0000-4000-8000-000000000001,e5a20000-0000-4000-8000-000000000002}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000702', 'garder', null, '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000703', 'garder', null, '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000704', 'ecarter', 'trop_petit', '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000705', 'garder', null, '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000706', 'garder', null, '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000707', 'garder', null, '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000708', 'garder', null, '{}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000709', 'garder', null, '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-00000000070a', 'garder', null, '{e5a20000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich');

insert into public.offer_drafts (id, project_id, company_id, kind, status, recipient_email, content, sent_at)
values
  ('e5a20000-0000-4000-8000-000000000801', 'e5a20000-0000-4000-8000-000000000702', 'e5a20000-0000-4000-8000-000000000001', 'offre', 'envoye', 'a@exemple.local', '{"questions": ["Q"]}', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'),
  ('e5a20000-0000-4000-8000-000000000802', 'e5a20000-0000-4000-8000-000000000706', 'e5a20000-0000-4000-8000-000000000001', 'offre', 'brouillon', 'a@exemple.local', '{"questions": ["Q"]}', null),
  ('e5a20000-0000-4000-8000-000000000803', 'e5a20000-0000-4000-8000-000000000707', 'e5a20000-0000-4000-8000-000000000002', 'offre', 'brouillon', null, '{"questions": ["Q"]}', null);

insert into public.quotes (id, company_id, title, description, status, total, sent_at, outcome, project_id)
values ('e5a20000-0000-4000-8000-00000000060e', 'e5a20000-0000-4000-8000-000000000001', '[Essai] devis sur plans', 'Essai', 'done', 300, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'devis',
  'e5a20000-0000-4000-8000-000000000705');

do $$
declare
  today date := (select today from t_ctx);
  r record;
  got jsonb;
begin
  -- Devis : le jeu exact des choses à faire des devis factices de cette partie.
  select coalesce(jsonb_object_agg(g.id, g.kind), '{}') into got
  from public.day_gestures(today) g
  where g.id::text between 'e5a20000-0000-4000-8000-000000000600' and 'e5a20000-0000-4000-8000-0000000006ff';
  assert got = '{
    "e5a20000-0000-4000-8000-000000000601": "devis_pret",
    "e5a20000-0000-4000-8000-000000000607": "part_non_envoyee",
    "e5a20000-0000-4000-8000-00000000060a": "devis_pret",
    "e5a20000-0000-4000-8000-00000000060b": "devis_pret",
    "e5a20000-0000-4000-8000-00000000060d": "signe",
    "e5a20000-0000-4000-8000-00000000060e": "sans_suite",
    "e5a20000-0000-4000-8000-00000000060f": "suivi"
  }'::jsonb, format('day_gestures (devis) : %s', got);

  select * into r from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-000000000601';
  assert r.ref = 'devis' and r.amount_ht = 1234.5 and r.amount_ttc is null and r.due_on is null
    and r.event_at = (select updated_at from public.quotes where id = 'e5a20000-0000-4000-8000-000000000601')
    and r.company_id = 'e5a20000-0000-4000-8000-000000000001', 'devis prêt : total HT et date du devis prêt';
  select * into r from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-00000000060d';
  assert r.amount_ht = 5000 and r.amount_ttc = 5405, format('signe : HT accepté (%s), pas le montant changé', r.amount_ht);
  select * into r from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-00000000060f';
  assert r.amount_ht = 1200 and r.amount_ttc is null, format('signé, rouvert, renvoyé : HT du suivi (%s), pas l''ancien HT accepté', r.amount_ht);

  -- Offres gardées.
  select coalesce(jsonb_object_agg(g.id, coalesce(g.company_id::text, 'aucune')), '{}') into got
  from public.day_gestures(today) g
  where g.kind = 'offre_gardee' and g.id::text like 'e5a20000-%';
  assert got = '{
    "e5a20000-0000-4000-8000-000000000701": "e5a20000-0000-4000-8000-000000000001",
    "e5a20000-0000-4000-8000-000000000707": "e5a20000-0000-4000-8000-000000000002",
    "e5a20000-0000-4000-8000-000000000708": "aucune",
    "e5a20000-0000-4000-8000-000000000709": "e5a20000-0000-4000-8000-000000000001"
  }'::jsonb, format('day_gestures (offres gardées) : %s', got);

  select * into r from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-000000000701';
  assert r.ref = 'projet' and r.project_id = r.id and r.amount_ht is null and r.amount_ttc is null
    and r.due_on = ((select offer_deadline from public.projects where id = r.id) at time zone 'Europe/Zurich')::date
    and r.event_at = (select offer_deadline from public.projects where id = r.id), 'offre gardée : délai d''offre';
  select * into r from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-000000000709';
  assert r.due_on is null and r.event_at = (select decided_at from public.project_triage where project_id = r.id), 'sans délai : date de la décision';

  -- La décision change : la chose disparaît.
  update public.project_triage set decision = 'ecarter', reason = 'autre' where project_id = 'e5a20000-0000-4000-8000-000000000701';
  assert not exists (select 1 from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-000000000701'), 'gardé puis écarté : disparaît';
  -- Le brouillon bloqué devient prêt : il passe dans « Relisez N brouillons », l'offre gardée disparaît.
  update public.offer_drafts set recipient_email = 'b@exemple.local' where id = 'e5a20000-0000-4000-8000-000000000803';
  assert not exists (select 1 from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-000000000707'), 'brouillon prêt : disparaît';
  -- « Ne pas l'envoyer » : le devis prêt devient perdu et sort de la règle.
  update public.quotes set outcome = 'perdu', outcome_updated_at = now() where id = 'e5a20000-0000-4000-8000-000000000601';
  assert not exists (select 1 from public.day_gestures(today) g where g.id = 'e5a20000-0000-4000-8000-000000000601'), 'devis écarté : disparaît';
end;
$$;

-- =====================================================================================================================
-- 6. day_stakes : « À signer » signable en ligne, devis remis en main propre, HT accepté

create temp table t_stakes on commit drop as select public.day_stakes(c.today) as stakes from t_ctx c;

insert into public.quotes (id, company_id, title, description, status, total, outcome_amount, version, sent_version, sent_at, sent_channel, accept_token_hash, accept_until, outcome, last_viewed_at)
select v.id::uuid, 'e5a20000-0000-4000-8000-000000000002', '[Essai] ' || v.label, 'Essai', 'done', v.total, v.amount, v.version, 0, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', v.channel,
  case when v.token then encode(sha256(convert_to(v.id, 'UTF8')), 'hex') end, c.today + v.valid_days, v.outcome, now() + v.viewed
from t_ctx c,
  (values
    ('e5a20000-0000-4000-8000-000000000901', 'remis en main propre', 1100::numeric, null::numeric, 0, 'main_propre', false, 10, 'devis', null::interval),
    ('e5a20000-0000-4000-8000-000000000902', 'partagé par lien', 1200, 1250, 0, 'lien', true, 10, 'devis', interval '-1 day'),
    ('e5a20000-0000-4000-8000-000000000903', 'e-mail échu', 1300, null, 0, 'email', true, -1, 'devis', null),
    ('e5a20000-0000-4000-8000-000000000904', 'e-mail sans jeton', 1400, null, 0, 'email', false, 10, 'devis', null),
    ('e5a20000-0000-4000-8000-000000000905', 'lien en visite', 1500, null, 0, 'lien', true, 10, 'visite', null),
    -- Corrigé après l'envoi sans être renvoyé : le lien du client ne s'ouvre plus (usableQuote, accept_quote_signed).
    ('e5a20000-0000-4000-8000-000000000906', 'lien, modifié depuis', 1600, null, 1, 'lien', true, 10, 'devis', interval '-1 day'),
    -- Sans fin de validité : la page du client ne l'ouvre pas non plus.
    ('e5a20000-0000-4000-8000-000000000907', 'lien sans validité', 1700, null, 0, 'lien', true, null, 'devis', interval '-1 day')
  ) as v (id, label, total, amount, version, channel, token, valid_days, outcome, viewed);

-- Envoi d'offre noté « Devis » dans le Suivi : plus jamais « à signer ».
insert into public.offer_drafts (id, project_id, company_id, kind, status, recipient_email, sent_at, outcome, outcome_amount)
values ('e5a20000-0000-4000-8000-000000000911', 'e5a20000-0000-4000-8000-00000000030b', 'e5a20000-0000-4000-8000-000000000002', 'prise_de_contact', 'envoye',
  'a@exemple.local', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'devis', 7000);

-- Gagné ce mois, signé en ligne, montant du Suivi changé après coup : compté avec son HT accepté.
insert into public.quotes (id, company_id, title, description, status, total, version, sent_version, sent_at, accept_token_hash, accept_until, outcome)
select 'e5a20000-0000-4000-8000-000000000921', 'e5a20000-0000-4000-8000-000000000002', '[Essai] gagné ce mois', 'Essai', 'done', 3000, 0, 0,
  greatest(c.m0, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'), encode(sha256('essai-921'::bytea), 'hex'), c.today + 10, 'devis'
from t_ctx c;
update public.quotes q set accepted_at = greatest(c.m0, now() - interval '1 minute'), accepted_version = 0, outcome = 'gagne', outcome_amount = 3000
from t_ctx c where q.id = 'e5a20000-0000-4000-8000-000000000921';
update public.quotes set outcome_amount = 2500 where id = 'e5a20000-0000-4000-8000-000000000921';

do $$
declare
  today date := (select today from t_ctx);
  before jsonb := (select stakes from t_stakes);
  after jsonb := public.day_stakes(today);
  delta int;
begin
  delta := (after -> 'to_sign' ->> 'count')::int - (before -> 'to_sign' ->> 'count')::int;
  assert delta = 1, format('to_sign : %s de plus (seul le devis partagé par lien, ni modifié depuis, ni sans validité)', delta);
  assert (after -> 'to_sign' ->> 'amount')::numeric - (before -> 'to_sign' ->> 'amount')::numeric = 1250, 'to_sign : montant du suivi du devis partagé';
  assert (after -> 'to_sign' ->> 'quote_id') is not distinct from
    case when (before -> 'to_sign' ->> 'count')::int = 0 then 'e5a20000-0000-4000-8000-000000000902' end, 'to_sign : quote_id du seul devis';
  assert (after -> 'read_week' ->> 'count')::int - (before -> 'read_week' ->> 'count')::int = 1,
    'read_week : le devis partagé, relu hier (pas ceux modifié depuis ou sans validité, relus eux aussi)';
  delta := (after -> 'handed' ->> 'count')::int - (before -> 'handed' ->> 'count')::int;
  assert delta = 1, format('handed : %s de plus', delta);
  assert (after -> 'handed' ->> 'quote_id') is not distinct from
    case when (before -> 'handed' ->> 'count')::int = 0 then 'e5a20000-0000-4000-8000-000000000901' end, 'handed : quote_id du seul devis';
  assert (after -> 'won_month' ->> 'count')::int - (before -> 'won_month' ->> 'count')::int = 1, 'won_month : un gain de plus';
  assert (after -> 'won_month' ->> 'amount')::numeric - (before -> 'won_month' ->> 'amount')::numeric = 3000, 'won_month : HT accepté, pas 2500';

  -- Le devis remis en main propre seul en attente : la case donne son identifiant (les autres, réels, passent à « visite »
  -- dans cette transaction annulée).
  update public.quotes set outcome = 'visite' where sent_channel = 'main_propre' and outcome = 'devis' and id <> 'e5a20000-0000-4000-8000-000000000901';
  assert public.day_stakes(today) -> 'handed' = '{"count": 1, "quote_id": "e5a20000-0000-4000-8000-000000000901"}'::jsonb,
    format('handed seul : %s', public.day_stakes(today) -> 'handed');
  -- Deux devis à signer : plus de quote_id.
  update public.quotes set outcome = 'devis' where id = 'e5a20000-0000-4000-8000-000000000905';
  assert public.day_stakes(today) -> 'to_sign' ->> 'quote_id' is null, 'deux devis à signer : pas de quote_id';
end;
$$;

-- Devis signé en ligne en version 0 (1'000), remis à « Devis envoyé » dans le Suivi, modifié (version 1, 1'200) puis renvoyé
-- par un lien : le client peut signer la version 1, « À signer » le compte avec le HT du suivi ; signé à nouveau, il compte
-- en gagné avec le HT de la version 1.
do $$
declare
  today date := (select today from t_ctx);
  before jsonb := public.day_stakes(today);
  after jsonb;
  q record;
begin
  insert into public.quotes (id, company_id, title, description, status, total, version, sent_version, sent_at, sent_channel, accept_token_hash, accept_until, outcome, outcome_amount)
  values ('e5a20000-0000-4000-8000-000000000931', 'e5a20000-0000-4000-8000-000000000002', '[Essai] signé, rouvert, renvoyé', 'Essai', 'done', 1000, 0, 0,
    ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', 'lien', encode(sha256('essai-931-v0'::bytea), 'hex'), today + 20, 'devis', 1000);
  assert public.accept_quote_signed('e5a20000-0000-4000-8000-000000000931', 0, encode(sha256('essai-931-v0'::bytea), 'hex'), ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich',
    '[Essai] Client', '[Essai] titre', 1081, 'ok', '\x89'::bytea, 1000, '[]'::jsonb) is not null, 'signature de la version 0';
  -- Suivi (« Devis envoyé »), éditeur (version 1), renvoi par un lien (recordSent : suivi ouvert, HT envoyé).
  -- 20261117200000 : un devis signé ne se rouvre plus ; cet état d'avant est posé sans les déclencheurs.
  execute 'set local session_replication_role = replica';
  update public.quotes set outcome = 'devis', outcome_updated_at = ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich' where id = 'e5a20000-0000-4000-8000-000000000931';
  update public.quotes set version = 1, total = 1200 where id = 'e5a20000-0000-4000-8000-000000000931';
  update public.quotes set sent_at = now() - interval '1 hour', sent_version = 1, accept_token_hash = encode(sha256('essai-931-v1'::bytea), 'hex'),
    accept_until = today + 30, outcome_amount = 1200, outcome_updated_at = now() - interval '1 hour'
  where id = 'e5a20000-0000-4000-8000-000000000931';
  execute 'set local session_replication_role = origin';
  after := public.day_stakes(today);
  assert (after -> 'to_sign' ->> 'count')::int - (before -> 'to_sign' ->> 'count')::int = 1, 'renvoyé après une signature : à signer';
  assert (after -> 'to_sign' ->> 'amount')::numeric - (before -> 'to_sign' ->> 'amount')::numeric = 1200, 'à signer : HT de la version renvoyée';
  assert after -> 'won_month' = before -> 'won_month', 'pas compté en gagné';
  assert after -> 'handed' = before -> 'handed', 'pas remis en main propre';

  -- Le client signe la version 1 : le HT accepté est refigé, le devis compte en gagné à 1'200.
  assert public.accept_quote_signed('e5a20000-0000-4000-8000-000000000931', 1, encode(sha256('essai-931-v1'::bytea), 'hex'), now(),
    '[Essai] Client', '[Essai] titre', 1297.2, 'ok', '\x89'::bytea, 1200, '[]'::jsonb) is not null, 'signature de la version 1';
  select accepted_net, accepted_version into q from public.quotes where id = 'e5a20000-0000-4000-8000-000000000931';
  assert q.accepted_net = 1200 and q.accepted_version = 1, format('HT accepté refigé : %s', q.accepted_net);
  after := public.day_stakes(today);
  assert after -> 'to_sign' = before -> 'to_sign', 'signé : plus à signer';
  assert (after -> 'won_month' ->> 'count')::int - (before -> 'won_month' ->> 'count')::int = 1, 'signé : gagné ce mois';
  assert (after -> 'won_month' ->> 'amount')::numeric - (before -> 'won_month' ->> 'amount')::numeric = 1200, 'gagné : HT de la version 1';
end;
$$;

-- =====================================================================================================================
-- 7. won_wall : mois de Zurich, envoi écarté quand un devis gagné du même projet et de la même entreprise compte (20261117440000 :
--    l'envoi gagné d'une autre entreprise reste), montants

insert into public.projects (id, source, source_ref, kind, canton, commune, title, description, published_on, inquiry_end)
values
  ('e5a20000-0000-4000-8000-000000000a01', 'vd_camac', '[Essai] mur, devis et envoi', 'enquete', 'VD', 'Essaiville', '[Essai] mur, devis et envoi', null, '2031-01-01', '2031-02-01'),
  ('e5a20000-0000-4000-8000-000000000a02', 'vd_camac', '[Essai] mur, envoi seul', 'enquete', 'VD', 'Essaiville', null, '[Essai] texte de l''avis', '2031-01-01', '2031-02-01');

insert into public.quotes (id, company_id, title, accepted_title, description, status, total, outcome, outcome_amount, accepted_net, accepted_at, outcome_updated_at, project_id)
values
  -- 31 octobre 2031 à 23 h 30 UTC : 1er novembre à 0 h 30 à Zurich (heure d'hiver).
  ('e5a20000-0000-4000-8000-000000000a11', 'e5a20000-0000-4000-8000-000000000001', '[Essai] mur signé', '[Essai] titre accepté', 'Essai', 'done', 1100, 'gagne', 900, 1000,
    '2031-10-31 23:30:00+00', '2031-10-31 23:30:00+00', null),
  ('e5a20000-0000-4000-8000-000000000a12', 'e5a20000-0000-4000-8000-000000000001', '[Essai] mur noté', null, 'Essai', 'done', 2000, 'gagne', 1800, null,
    null, '2031-03-15 10:00:00+00', null),
  ('e5a20000-0000-4000-8000-000000000a13', 'e5a20000-0000-4000-8000-000000000001', '[Essai] mur sur un projet', null, 'Essai', 'done', 3000, 'gagne', null, null,
    null, '2031-05-01 10:00:00+00', 'e5a20000-0000-4000-8000-000000000a01');

insert into public.offer_drafts (id, project_id, company_id, kind, status, sent_at, outcome, outcome_amount, outcome_updated_at)
values
  ('e5a20000-0000-4000-8000-000000000a21', 'e5a20000-0000-4000-8000-000000000a01', 'e5a20000-0000-4000-8000-000000000002', 'prise_de_contact', 'envoye',
    '2031-04-01 10:00:00+00', 'gagne', 5000, '2031-05-02 10:00:00+00'),
  ('e5a20000-0000-4000-8000-000000000a22', 'e5a20000-0000-4000-8000-000000000a02', 'e5a20000-0000-4000-8000-000000000002', 'prise_de_contact', 'envoye',
    '2031-04-01 10:00:00+00', 'gagne', 6000, '2031-06-10 10:00:00+00');

do $$
declare
  got jsonb;
begin
  select jsonb_agg(jsonb_build_array(w.month, w.kind, w.id, w.amount_ht, w.signed, w.title) order by w.won_at) into got
  from public.won_wall(2031) w
  where w.id::text like 'e5a20000-%';
  assert got = '[
    [3, "devis", "e5a20000-0000-4000-8000-000000000a12", 1800, false, "[Essai] mur noté"],
    [5, "devis", "e5a20000-0000-4000-8000-000000000a13", 3000, false, "[Essai] mur sur un projet"],
    [5, "envoi", "e5a20000-0000-4000-8000-000000000a21", 5000, false, "[Essai] mur, devis et envoi"],
    [6, "envoi", "e5a20000-0000-4000-8000-000000000a22", 6000, false, "[Essai] texte de l''avis"],
    [11, "devis", "e5a20000-0000-4000-8000-000000000a11", 1000, true, "[Essai] titre accepté"]
  ]'::jsonb, format('won_wall : %s', got);
  assert not exists (select 1 from public.won_wall(2030) w where w.id::text like 'e5a20000-%'), 'autre année : rien';
end;
$$;

-- =====================================================================================================================
-- 8. place_nearby : à 1 km sur 30 jours, au même point toutes dates

insert into public.projects (id, source, source_ref, kind, canton, title, published_on, inquiry_end, lv95_east, lv95_north)
select v.id::uuid, 'vd_camac', '[Essai] ' || v.ref, 'enquete', 'VD', '[Essai] ' || v.ref, c.today - v.age, c.today + 30, 2700000 + v.de, 1100000 + v.dn
from t_ctx c,
  (values
    ('e5a20000-0000-4000-8000-000000000b01', 'lieu', 5, 0, 0),
    ('e5a20000-0000-4000-8000-000000000b02', 'même point, il y a 40 jours', 40, 6, 8),
    ('e5a20000-0000-4000-8000-000000000b03', 'même point, récent', 3, -3, 4),
    ('e5a20000-0000-4000-8000-000000000b04', 'à 800 m', 10, 800, 0),
    ('e5a20000-0000-4000-8000-000000000b05', 'à 1,5 km', 2, 1500, 0),
    ('e5a20000-0000-4000-8000-000000000b06', 'coin à 1,2 km', 2, 900, 900)
  ) as v (id, ref, age, de, dn);

insert into public.projects (id, source, source_ref, kind, canton, title, published_on)
select 'e5a20000-0000-4000-8000-000000000b07', 'simap', '[Essai] sans coordonnées', 'appel_offres', 'VD', '[Essai] sans coordonnées', c.today from t_ctx c;

-- Le projet à 800 m est pertinent pour l'entreprise factice (score 3).
insert into public.project_analyses (project_id, trades, model)
values ('e5a20000-0000-4000-8000-000000000b04', '[{"cfc":"999.9","confidence":"haute","reason":"Essai"}]', 'essai');

do $$
declare
  today date := (select today from t_ctx);
  got jsonb := public.place_nearby('e5a20000-0000-4000-8000-000000000b01', today);
begin
  assert got ->> 'within_1km' = '2', format('within_1km : %s (récent au même point et à 800 m)', got);
  assert got ->> 'relevant_1km' = '1', format('relevant_1km : %s', got);
  assert got -> 'same_spot' = jsonb_build_array(
    jsonb_build_object('id', 'e5a20000-0000-4000-8000-000000000b03', 'published_on', today - 3),
    jsonb_build_object('id', 'e5a20000-0000-4000-8000-000000000b02', 'published_on', today - 40)
  ), format('same_spot : %s', got -> 'same_spot');
  assert public.place_nearby('e5a20000-0000-4000-8000-000000000b07', today) is null, 'sans coordonnées : null';
  assert public.place_nearby('e5a20000-0000-4000-8000-00000000ffff', today) is null, 'projet inconnu : null';
end;
$$;

-- =====================================================================================================================
-- 9. search_communes : début d'un mot, sans accents, graphie la plus fréquente, jamais de joker

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on)
values
  ('e5a20000-0000-4000-8000-000000000c01', 'vd_camac', '[Essai] commune 1', 'enquete', 'VD', '  Essaïon', '[Essai] commune 1', '2026-01-01'),
  ('e5a20000-0000-4000-8000-000000000c02', 'vd_camac', '[Essai] commune 2', 'enquete', 'VD', 'Essaïon', '[Essai] commune 2', '2026-01-01'),
  ('e5a20000-0000-4000-8000-000000000c03', 'vd_camac', '[Essai] commune 3', 'enquete', 'VD', 'essaion', '[Essai] commune 3', '2026-01-01'),
  ('e5a20000-0000-4000-8000-000000000c04', 'vd_camac', '[Essai] commune 4', 'enquete', 'VD', 'Grand-Essaïon', '[Essai] commune 4', '2026-01-01'),
  ('e5a20000-0000-4000-8000-000000000c05', 'vd_camac', '[Essai] commune 5', 'enquete', 'VD', 'Ausessaion', '[Essai] commune 5', '2026-01-01');

insert into public.project_analyses (project_id, trades, model)
values ('e5a20000-0000-4000-8000-000000000c02', '[{"cfc":"999.9","confidence":"haute","reason":"Essai"}]', 'essai');

do $$
declare
  got jsonb;
begin
  select jsonb_agg(jsonb_build_array(s.commune, s.canton, s.projects, s.relevant) order by s.projects desc, s.commune) into got
  from public.search_communes('essaion', 10) s;
  -- « Ausessaion » ne commence pas par le terme ; l'espace devant « Essaïon » est retirée, la graphie la plus fréquente gagne.
  assert got = '[["Essaïon", "VD", 3, 1], ["Grand-Essaïon", "VD", 1, 0]]'::jsonb, format('essaion : %s', got);
  assert (select count(*) from public.search_communes('ÉSSAÏON', 10)) = 2, 'sans casse ni accents';
  assert not exists (select 1 from public.search_communes('%', 10)), '« % » : rien';
  assert not exists (select 1 from public.search_communes('_', 10)), '« _ » : rien';
  assert not exists (select 1 from public.search_communes('\', 10)), '« \ » : rien';
  assert not exists (select 1 from public.search_communes('', 10)), 'terme vide : rien';
  assert (select count(*) from public.search_communes('essaion', 1)) = 1, 'limite';
  assert (select count(*) from public.search_communes('e', 50)) <= 10, 'limite bornée à 10';

  -- Base locale : Lancy et Grand-Lancy, Genève sans Düdingen, « Veyrier » plutôt que « veyrier ».
  if exists (select 1 from public.projects where commune = 'Lancy') then
    assert (select array_agg(commune order by commune) from public.search_communes('lancy', 10)) @> array['Grand-Lancy', 'Lancy'], 'lancy';
    assert not exists (select 1 from public.search_communes('gen', 10) where commune ilike '%dingen%'), 'gen : pas Düdingen';
    assert not exists (select 1 from public.search_communes('gen', 10) where commune <> btrim(commune)), 'gen : sans espace devant';
    assert (select commune from public.search_communes('veyrier', 10) limit 1) = 'Veyrier', 'Veyrier';
  end if;
end;
$$;

-- =====================================================================================================================
-- 10. project_overview : décomptes des quatre vues, recherche, commune, tri et bornes

create temp table t_overview on commit drop as select public.project_overview(c.today) as overview from t_ctx c;

insert into public.projects (id, source, source_ref, kind, canton, commune, title, description, published_on, inquiry_end, offer_deadline, created_at, raw, lv95_east, lv95_north)
select v.id::uuid, 'vd_camac', '[Essai] projets ' || v.n, v.kind, 'VD', v.commune, v.title, v.description, c.today - v.age,
  case when v.kind = 'enquete' then c.today + v.window_days end,
  case when v.kind = 'appel_offres' then (c.today + v.window_days)::timestamp at time zone 'Europe/Zurich' + interval '11 hours' end,
  case when v.fresh then now() else ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich' end, v.raw::jsonb, 2600000 + v.n * 10, 1150000
from t_ctx c,
  (values
    (1, 'e5a20000-0000-4000-8000-000000000d01', 'enquete', 'Écublens-Essai', '[Essai] Rabais 50% Zyx', null, 2, 3, true, null),
    (2, 'e5a20000-0000-4000-8000-000000000d02', 'enquete', 'Écublens-Essai', '[Essai] Pompe à chaleur Zyxwv', null, 1, 20, false, null),
    (3, 'e5a20000-0000-4000-8000-000000000d03', 'enquete', 'Autre-Essai', '[Essai] 50 pour cent', null, 1, 20, false, null),
    (4, 'e5a20000-0000-4000-8000-000000000d04', 'enquete', 'Essaiville', null, '[Essai] texte de l''avis', 30, 20, false, null),
    (5, 'e5a20000-0000-4000-8000-000000000d05', 'appel_offres', 'Autre-Essai', '[Essai] appel d''offres', null, 3, 2, false, '{"NO_FAO": "FAO-ESSAI-778899"}'),
    (6, 'e5a20000-0000-4000-8000-000000000d06', 'enquete', 'Autre-Essai', '[Essai] sans correspondance', null, 1, 20, false, null),
    (7, 'e5a20000-0000-4000-8000-000000000d07', 'enquete', 'Autre-Essai', null, null, 1, 20, false, null)
  ) as v (n, id, kind, commune, title, description, age, window_days, fresh, raw);

insert into public.project_analyses (project_id, trades, summary, model)
values
  ('e5a20000-0000-4000-8000-000000000d01', '[{"cfc":"999.7","confidence":"haute","reason":"Essai"}]', null, 'essai'),
  ('e5a20000-0000-4000-8000-000000000d02', '[{"cfc":"999.7","confidence":"moyenne","reason":"Essai"}]', null, 'essai'),
  ('e5a20000-0000-4000-8000-000000000d03', '[{"cfc":"999.7","confidence":"basse","reason":"Essai"}]', null, 'essai'),
  ('e5a20000-0000-4000-8000-000000000d04', '[{"cfc":"999.7","confidence":"haute","reason":"Essai"}]', E'[Essai] Rénovation\n  Qwertzu', 'essai'),
  ('e5a20000-0000-4000-8000-000000000d05', '[{"cfc":"999.7","confidence":"haute","reason":"Essai"}]', null, 'essai');

do $$
declare
  today date := (select today from t_ctx);
  company uuid := 'e5a20000-0000-4000-8000-000000000003';
  before jsonb := (select overview -> 'counts' from t_overview);
  after jsonb := public.project_overview(today) -> 'counts';
  got jsonb;
  view text;
begin
  -- Sans entreprise : pertinents d01, d02, d04, d05 ; ferment d01 (J+3) et d05 (J+2) ; nouveau d01 ; tous les sept.
  for view in select * from jsonb_object_keys('{"pertinents": 4, "ferment": 2, "nouveaux": 1, "tous": 7}'::jsonb) loop
    assert (after ->> view)::int - (before ->> view)::int = ('{"pertinents": 4, "ferment": 2, "nouveaux": 1, "tous": 7}'::jsonb ->> view)::int,
      format('project_overview.%s : %s de plus', view, (after ->> view)::int - (before ->> view)::int);
  end loop;

  -- Avec l'entreprise : seulement ses projets, au moins « possibles ».
  got := public.project_overview(today, 'pertinents', company);
  assert got -> 'counts' = '{"pertinents": 4, "ferment": 2, "nouveaux": 1, "tous": 5}'::jsonb, format('avec entreprise : %s', got -> 'counts');
  assert (got ->> 'total')::int = 4, 'total de la vue';
  -- Commune prioritaire d'abord (d04, la plus ancienne), puis par date de publication.
  assert (select jsonb_agg(i ->> 'id') from jsonb_array_elements(got -> 'items') i) = '[
    "e5a20000-0000-4000-8000-000000000d04", "e5a20000-0000-4000-8000-000000000d02", "e5a20000-0000-4000-8000-000000000d01", "e5a20000-0000-4000-8000-000000000d05"
  ]'::jsonb, format('ordre : %s', got -> 'items');
  -- Depuis la v3.4, chaque ligne porte aussi la décision du Tri et son visa (nuls pour un projet non trié).
  assert got -> 'items' -> 0 = jsonb_build_object('id', 'e5a20000-0000-4000-8000-000000000d04', 'best_score', 3, 'window_end', today + 20,
    'decision', null, 'reason', null, 'note', null, 'snooze_until', null, 'snooze_until_permit', null, 'decided_at', null,
    'decided_by', null, 'liasse', null, 'liasse_regle', null), 'ligne';
  -- Ferment d'ici 7 jours : la fin la plus proche d'abord.
  got := public.project_overview(today, 'ferment', company);
  assert (select jsonb_agg(i ->> 'id') from jsonb_array_elements(got -> 'items') i) = '["e5a20000-0000-4000-8000-000000000d05", "e5a20000-0000-4000-8000-000000000d01"]'::jsonb,
    format('ferment : %s', got -> 'items');
  assert got -> 'items' -> 0 ->> 'window_end' = (today + 2)::text, 'fin de fenêtre d''un appel d''offres : jour de Zurich du délai';
  assert (public.project_overview(today, 'nouveaux', company) ->> 'total')::int = 1, 'nouveaux';
  assert (public.project_overview(today, 'tous', company) ->> 'total')::int = 5, 'tous';
  assert public.project_overview(today, 'inconnue', company) -> 'items' = public.project_overview(today, 'pertinents', company) -> 'items', 'vue inconnue : pertinents';

  -- Recherche : titre, résumé de l'IA, n° FAO ; « % » et « _ » au pied de la lettre.
  assert (public.project_overview(today, 'tous', company, p_q => 'zyxwv') ->> 'total')::int = 1, 'titre';
  assert (public.project_overview(today, 'tous', company, p_q => 'QWERTZU') ->> 'total')::int = 1, 'résumé de l''IA';
  assert (public.project_overview(today, 'tous', company, p_q => 'essai-778899') ->> 'total')::int = 1, 'n° FAO';
  assert (public.project_overview(today, 'tous', company, p_q => '50%') ->> 'total')::int = 1, '« % » littéral';
  assert (public.project_overview(today, 'tous', company, p_q => '50 _our') ->> 'total')::int = 0, '« _ » littéral';
  assert (public.project_overview(today, 'tous', company, p_q => '  ') ->> 'total')::int = 5, 'recherche vide : ignorée';
  -- Commune sans accent ni casse.
  assert (public.project_overview(today, 'tous', company, p_commune => 'ecublens essai') ->> 'total')::int = 2, 'commune';
  assert (public.project_overview(today, 'tous', company, p_kind => 'appel_offres') ->> 'total')::int = 1, 'type';
  assert (public.project_overview(today, 'tous', company, p_canton => 'GE') ->> 'total')::int = 0, 'canton';

  -- Bornes de la page : 1 à 300 lignes.
  assert jsonb_array_length(public.project_overview(today, 'tous', p_limit => 1000) -> 'items')
    = least(300, (public.project_overview(today, 'tous') ->> 'total')::int), 'au plus 300 lignes';
  assert jsonb_array_length(public.project_overview(today, 'tous', company, p_limit => 0) -> 'items') = 1, 'au moins une ligne';
end;
$$;

-- =====================================================================================================================
-- 11. map_points : entreprise et score minimum, fin de fenêtre, titre de repli

do $$
declare
  today date := (select today from t_ctx);
  company uuid := 'e5a20000-0000-4000-8000-000000000003';
  r record;
begin
  assert (select array_agg(m.id order by m.id) from public.map_points(today - 60, company) m) =
    array['e5a20000-0000-4000-8000-000000000d01', 'e5a20000-0000-4000-8000-000000000d02', 'e5a20000-0000-4000-8000-000000000d04', 'e5a20000-0000-4000-8000-000000000d05']::uuid[],
    'entreprise, score 2 au moins';
  assert (select count(*) from public.map_points(today - 60, company, 1)) = 5, 'entreprise, score 1 au moins';
  assert (select count(*) from public.map_points(today - 10, company)) = 3, 'publiés depuis la date';
  select * into r from public.map_points(today - 60, company) m where m.id = 'e5a20000-0000-4000-8000-000000000d05';
  assert r.window_end = today + 2 and r.score = 3 and r.kind = 'appel_offres' and r.commune = 'Autre-Essai' and r.lat is not null, 'appel d''offres';
  select * into r from public.map_points(today - 60, company) m where m.id = 'e5a20000-0000-4000-8000-000000000d04';
  assert r.heading = '[Essai] Rénovation Qwertzu', format('résumé de l''IA, espaces réunis : %s', r.heading);
  select * into r from public.map_points(today - 60) m where m.id = 'e5a20000-0000-4000-8000-000000000d07';
  assert r.heading = 'Projet' and r.score is null, 'titre de repli, sans correspondance';
  assert (select count(*) from public.map_points(today - 60, company, p_kind => 'enquete')) = 3, 'type';
  assert (select count(*) from public.map_points(today - 60, p_limit => 0)) = 1, 'au moins un point';
end;
$$;

-- =====================================================================================================================
-- 12. Droits et RLS

insert into public.project_places (project_id, lv95_east, lv95_north, parcel, building, status)
values ('e5a20000-0000-4000-8000-000000000b01', 2700000, 1100000, '{"number": "952", "egrid": null, "canton": "VD", "rings": [], "point": "publie"}', null, 'partiel');

do $$
begin
  assert (select array_agg(privilege_type::text order by privilege_type) from information_schema.table_privileges
          where table_schema = 'public' and table_name = 'project_places' and grantee = 'authenticated') = array['SELECT'],
    'authenticated : lecture seule sur project_places';
  assert not exists (select 1 from information_schema.table_privileges where table_schema = 'public' and table_name = 'project_places' and grantee = 'anon'),
    'anon : aucun droit sur project_places';
  assert (select relrowsecurity from pg_class where oid = 'public.project_places'::regclass), 'RLS active';
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a20000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  assert (select count(*) from public.project_places where project_id = 'e5a20000-0000-4000-8000-000000000b01') = 1, 'un membre lit project_places';
  begin
    insert into public.project_places (project_id, lv95_east, lv95_north, status) values ('e5a20000-0000-4000-8000-000000000b02', 1, 1, 'vide');
    assert false, 'un membre ne doit pas écrire project_places';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.project_places set status = 'vide' where project_id = 'e5a20000-0000-4000-8000-000000000b01';
    assert false, 'un membre ne doit pas modifier project_places';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.quotes set sent_channel = 'lien' where id = 'e5a20000-0000-4000-8000-000000000111';
    assert false, 'un membre ne doit pas écrire sent_channel';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.quotes set accepted_net = 1 where id = 'e5a20000-0000-4000-8000-000000000121';
    assert false, 'un membre ne doit pas écrire accepted_net';
  exception when insufficient_privilege then null;
  end;
  -- « Ne pas l'envoyer » (dismissReadyQuote) : colonnes déjà modifiables par l'équipe.
  update public.quotes set outcome = 'perdu', outcome_updated_at = now()
  where id = 'e5a20000-0000-4000-8000-00000000060a' and status = 'done' and sent_at is null;
  get diagnostics n = row_count;
  assert n = 1, 'un membre classe « perdu » un devis prêt jamais envoyé';
  -- Les lectures de la version sont permises à l'équipe.
  perform public.draft_readiness((now() at time zone 'Europe/Zurich')::date);
  perform public.won_wall(2026);
  perform public.place_nearby('e5a20000-0000-4000-8000-000000000b01', (now() at time zone 'Europe/Zurich')::date);
  perform public.search_communes('essaion');
  perform public.project_overview((now() at time zone 'Europe/Zurich')::date);
  perform public.map_points((now() at time zone 'Europe/Zurich')::date - 1);
end;
$$;

reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare
  call text;
begin
  begin
    perform 1 from public.project_places limit 1;
    assert false, 'anon ne doit pas lire project_places';
  exception when insufficient_privilege then null;
  end;
  foreach call in array array[
    'select public.draft_readiness((now() at time zone ''Europe/Zurich'')::date)',
    'select public.won_wall(2026)',
    'select public.place_nearby(''e5a20000-0000-4000-8000-000000000b01'', (now() at time zone ''Europe/Zurich'')::date)',
    'select public.search_communes(''lancy'')',
    'select public.project_overview((now() at time zone ''Europe/Zurich'')::date)',
    'select public.map_points((now() at time zone ''Europe/Zurich'')::date)',
    'select public.day_counts((now() at time zone ''Europe/Zurich'')::date)',
    'select public.day_gestures((now() at time zone ''Europe/Zurich'')::date)',
    'select public.day_stakes((now() at time zone ''Europe/Zurich'')::date)'
  ] loop
    begin
      execute call;
      assert false, format('anon ne doit pas exécuter : %s', call);
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

reset role;

select 'jeu_de_plans.sql : tous les essais passent' as resultat;

rollback;
