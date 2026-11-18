-- Essais du plan du jour (migrations 20261103100000 et 20261104100000) sur la base locale, sans rien y laisser : tout tourne dans une
-- transaction annulée, avec des données factices à identifiants fixes (titres « [Essai] »). La base contient des données
-- réelles : chaque décompte est comparé à sa valeur d'avant les données factices.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/plan_du_jour.sql
--
-- p_today est passé à chaque appel : le jour suisse de l'essai (la file du tri suit l'horloge de la base), et le lundi
-- 2 novembre 2026, en heure d'hiver, pour le passage de minuit.

\set ON_ERROR_STOP on
begin;

create temp table t_ctx on commit drop as
select
  (now() at time zone 'Europe/Zurich')::date as today,
  -- Début du mois à minuit, heure de Zurich : les affaires gagnées factices tombent dans le mois en cours.
  (date_trunc('month', (now() at time zone 'Europe/Zurich')::date)::date::timestamp at time zone 'Europe/Zurich') as m0;

create temp table t_before on commit drop as
select
  public.day_counts(c.today) as counts,
  public.day_stakes(c.today) as stakes,
  public.triage_missed(c.today - 1, c.today - 1) as missed
from t_ctx c;

-- ---------------------------------------------------------------------------------------------------------------------
-- Données factices

-- Comptes de l'équipe : un membre et un administrateur (profils créés par le déclencheur, rôles posés ensuite).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('e5a10000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-membre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a10000-0000-4000-8000-00000000a002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-admin@exemple.local', '{"full_name":"[Essai] Administrateur"}');
update public.profiles set role = 'membre' where id = 'e5a10000-0000-4000-8000-00000000a001';
update public.profiles set role = 'admin' where id = 'e5a10000-0000-4000-8000-00000000a002';

-- Entreprises : CFC 999.9, que rien de réel ne porte (les projets factices ne correspondent qu'à elle).
insert into public.companies (id, name, cfc_codes, cantons, is_active, signatory_name, phone, email)
values
  ('e5a10000-0000-4000-8000-000000000001', '[Essai] Plan du jour SA', '{999.9}', '{VD,FR}', true, 'Essai Signataire', '021 000 00 00', 'essai@exemple.local'),
  ('e5a10000-0000-4000-8000-000000000002', '[Essai] Fiche incomplète', '{}', '{VD}', true, '  ', null, 'incomplete@exemple.local'),
  ('e5a10000-0000-4000-8000-000000000003', '[Essai] Entreprise inactive', '{}', '{VD}', false, null, null, null);

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';

insert into public.projects (id, source, source_ref, kind, canton, title, published_on, inquiry_end, applicant, created_at)
select v.id::uuid, v.source, v.ref, 'enquete', v.canton, '[Essai] ' || v.ref, c.today + v.published, c.today + v.window_end, v.applicant, now() - v.age
from t_ctx c,
  (values
    ('e5a10000-0000-4000-8000-000000000011', 'vd_camac', '[Essai] projet partagé', 'VD', -30, 60, null, interval '30 days'),
    ('e5a10000-0000-4000-8000-000000000012', 'vd_camac', '[Essai] envoi gagné', 'VD', -30, 60, null, interval '30 days'),
    ('e5a10000-0000-4000-8000-000000000013', 'vd_camac', '[Essai] message envoyé', 'VD', -30, 60, null, interval '30 days'),
    ('e5a10000-0000-4000-8000-000000000014', 'vd_camac', '[Essai] devis à signer', 'VD', -30, 60, null, interval '30 days'),
    ('e5a10000-0000-4000-8000-000000000015', 'vd_camac', '[Essai] devis et envoi gagnés', 'VD', -30, 60, null, interval '30 days'),
    ('e5a10000-0000-4000-8000-000000000016', 'vd_camac', '[Essai] message prêt', 'VD', -30, 60, null, interval '30 days'),
    ('e5a10000-0000-4000-8000-000000000017', 'vd_camac', '[Essai] lettre à poster', 'VD', -30, 60, null, interval '30 days'),
    ('e5a10000-0000-4000-8000-000000000018', 'vd_camac', '[Essai] envoi en suivi', 'VD', -30, 60, null, interval '30 days'),
    -- File du tri : du jour (ferme demain, requérant joignable par courrier), en réserve, déjà décidé.
    ('e5a10000-0000-4000-8000-000000000021', 'fr_fo', '[Essai] tri du jour', 'FR', 0, 1, 'Jean Essai, Route du Test 1, 1700 Fribourg', interval '1 hour'),
    ('e5a10000-0000-4000-8000-000000000022', 'vd_camac', '[Essai] tri en réserve', 'VD', -10, 20, null, interval '10 days'),
    ('e5a10000-0000-4000-8000-000000000023', 'vd_camac', '[Essai] tri décidé', 'VD', -10, 20, null, interval '10 days'),
    -- Fermés hier : sans décision (manqué), et avec une décision.
    ('e5a10000-0000-4000-8000-000000000024', 'vd_camac', '[Essai] fermé hier', 'VD', -20, -1, null, interval '20 days'),
    ('e5a10000-0000-4000-8000-000000000025', 'vd_camac', '[Essai] fermé hier décidé', 'VD', -20, -1, null, interval '20 days'),
    ('e5a10000-0000-4000-8000-000000000026', 'vd_camac', '[Essai] minuit 1', 'VD', -20, 60, null, interval '20 days'),
    ('e5a10000-0000-4000-8000-000000000027', 'vd_camac', '[Essai] minuit 2', 'VD', -20, 60, null, interval '20 days')
  ) as v (id, source, ref, canton, published, window_end, applicant, age);

insert into public.project_analyses (project_id, trades, model)
select id, '[{"cfc":"999.9","confidence":"haute","reason":"Essai"}]'::jsonb, 'essai'
from public.projects
where id in (
  'e5a10000-0000-4000-8000-000000000021', 'e5a10000-0000-4000-8000-000000000022', 'e5a10000-0000-4000-8000-000000000023',
  'e5a10000-0000-4000-8000-000000000024', 'e5a10000-0000-4000-8000-000000000025'
);

insert into public.project_triage (project_id, decision, reason, decided_at)
values
  ('e5a10000-0000-4000-8000-000000000023', 'ecarter', 'trop_petit', now()),
  ('e5a10000-0000-4000-8000-000000000025', 'ecarter', 'trop_petit', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich');

-- Devis (entreprise factice), un par règle de day_gestures et quelques cas qui ne doivent rien donner.
insert into public.quotes (
  id, company_id, title, description, status, sent_at, outcome, outcome_amount, total, accepted_at, accepted_gross,
  outcome_updated_at, next_action_on, last_viewed_at, view_count, group_id, project_id, accept_until, works_start_on,
  sent_channel, accept_token_hash, sent_version
)
select v.id::uuid, 'e5a10000-0000-4000-8000-000000000001', '[Essai] ' || v.label, 'Essai', v.status, v.sent_at, v.outcome,
  v.outcome_amount, v.total, v.accepted_at, v.accepted_gross, v.outcome_updated_at, v.next_action_on, v.last_viewed_at,
  v.view_count, v.group_id::uuid, v.project_id::uuid, v.accept_until, v.works_start_on,
  -- Devis à l'étape « devis » envoyés par e-mail avec un lien de signature (jeton factice distinct), dans leur version
  -- actuelle (0) et valables 10 jours : signables en ligne. Les autres devis envoyés reçoivent leur canal du déclencheur
  -- (sans identifiant de message ni jeton : main_propre).
  case when v.signable then 'email' end,
  case when v.signable then encode(sha256(convert_to(v.id, 'UTF8')), 'hex') end,
  case when v.signable then 0 end
from t_ctx c,
  lateral (values
    -- Question ouverte sur un devis signé : « client » l'emporte sur « signe ».
    ('e5a10000-0000-4000-8000-000000000101', 'client', 'done', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'gagne', 1000::numeric, 1000::numeric, c.m0 + interval '1 minute', 1080::numeric, c.m0 + interval '1 minute', null::date, null::timestamptz, 1, null, null, null::date, null::date, false::boolean),
    ('e5a10000-0000-4000-8000-000000000102', 'signé en ligne', 'done', ((now() at time zone 'Europe/Zurich') - interval '6 days') at time zone 'Europe/Zurich', 'gagne', 2000, 2000, c.m0 + interval '2 minutes', 2160, c.m0 + interval '2 minutes', null, null, 1, null, null, null, null, false),
    ('e5a10000-0000-4000-8000-000000000103', 'signé il y a 61 jours', 'done', ((now() at time zone 'Europe/Zurich') - interval '70 days') at time zone 'Europe/Zurich', 'gagne', 900, 900, null, null, ((now() at time zone 'Europe/Zurich') - interval '61 days') at time zone 'Europe/Zurich', null, null, 0, null, null, null, null, false),
    ('e5a10000-0000-4000-8000-000000000104', 'gagné, début fixé', 'done', ((now() at time zone 'Europe/Zurich') - interval '6 days') at time zone 'Europe/Zurich', 'gagne', 500, 500, null, null, c.m0 + interval '3 minutes', null, null, 0, null, null, null, c.today + 30, false),
    ('e5a10000-0000-4000-8000-000000000105', 'relu', 'done', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', 'devis', null, 3000, null, null, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', c.today + 3, now() - interval '2 hours', 2, null, null, c.today + 10, null, true),
    ('e5a10000-0000-4000-8000-000000000106', 'suivi échu', 'done', ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich', 'en_attente', 4000, 4100, null, null, ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich', c.today - 1, null, 0, null, null, null, null, false),
    ('e5a10000-0000-4000-8000-000000000107', 'sans suite', 'done', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'devis', null, 5000, null, null, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', null, null, 0, null, null, c.today + 10, null, true),
    -- 20261117540000 : envoyé (remis en main propre, sans lien à signer), sans date, sans aucune relance (ni à valider ni
    -- écartée) : « sans suite », au montant noté.
    ('e5a10000-0000-4000-8000-000000000114', 'sans suite, sans relance', 'done', ((now() at time zone 'Europe/Zurich') - interval '6 days') at time zone 'Europe/Zurich', 'devis', 5200, 5400, null, null, ((now() at time zone 'Europe/Zurich') - interval '6 days') at time zone 'Europe/Zurich', null, null, 0, null, null, null, null, false),
    ('e5a10000-0000-4000-8000-000000000108', 'groupe envoyé', 'done', ((now() at time zone 'Europe/Zurich') - interval '4 days') at time zone 'Europe/Zurich', 'devis', null, 700, null, null, ((now() at time zone 'Europe/Zurich') - interval '4 days') at time zone 'Europe/Zurich', c.today + 10, null, 0, 'e5a10000-0000-4000-8000-0000000001f0', null, c.today + 10, null, true),
    ('e5a10000-0000-4000-8000-000000000109', 'part non envoyée', 'done', null, null, null, 600, null, null, null, null, null, 0, 'e5a10000-0000-4000-8000-0000000001f0', null, null, null, false),
    ('e5a10000-0000-4000-8000-00000000010a', 'part perdue', 'done', null, 'perdu', null, 650, null, null, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', null, null, 0, 'e5a10000-0000-4000-8000-0000000001f0', null, null, null, false),
    -- Part envoyée puis perdue : elle ne compte pas dans l'envoi du groupe (la part non envoyée garde celui d'il y a 4 jours).
    ('e5a10000-0000-4000-8000-000000000111', 'part envoyée puis perdue', 'done', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'perdu', null, 750, null, null, now() - interval '1 hour', null, null, 0, 'e5a10000-0000-4000-8000-0000000001f0', null, null, null, false),
    -- Groupe refusé : la seule part envoyée est perdue, la part jamais envoyée (sans résultat possible) n'est plus signalée.
    ('e5a10000-0000-4000-8000-000000000112', 'groupe refusé', 'done', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', 'perdu', null, 900, null, null, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', null, null, 0, 'e5a10000-0000-4000-8000-0000000001f1', null, null, null, false),
    ('e5a10000-0000-4000-8000-000000000113', 'part d''un groupe refusé', 'done', null, null, null, 550, null, null, null, null, null, 0, 'e5a10000-0000-4000-8000-0000000001f1', null, null, null, false),
    ('e5a10000-0000-4000-8000-00000000010b', 'en cours de chiffrage', 'processing', null, null, null, null, null, null, null, null, null, 0, null, null, null, null, false),
    ('e5a10000-0000-4000-8000-00000000010c', 'suivi du projet partagé', 'done', ((now() at time zone 'Europe/Zurich') - interval '8 days') at time zone 'Europe/Zurich', 'devis', null, 8000, null, null, ((now() at time zone 'Europe/Zurich') - interval '8 days') at time zone 'Europe/Zurich', c.today, null, 0, null, 'e5a10000-0000-4000-8000-000000000011', c.today + 10, null, true),
    ('e5a10000-0000-4000-8000-00000000010d', 'envoyé aujourd''hui', 'done', now(), null, null, 100, null, null, null, null, null, 0, null, null, null, null, false),
    ('e5a10000-0000-4000-8000-00000000010e', 'échu', 'done', ((now() at time zone 'Europe/Zurich') - interval '40 days') at time zone 'Europe/Zurich', 'devis', null, 1200, null, null, ((now() at time zone 'Europe/Zurich') - interval '40 days') at time zone 'Europe/Zurich', c.today + 5, null, 0, null, null, c.today - 1, null, false),
    ('e5a10000-0000-4000-8000-00000000010f', 'gagné sur un projet', 'done', ((now() at time zone 'Europe/Zurich') - interval '9 days') at time zone 'Europe/Zurich', 'gagne', 3333, 3333, null, null, c.m0 + interval '5 minutes', null, null, 0, null, 'e5a10000-0000-4000-8000-000000000015', null, c.today + 60, false),
    -- Noté gagné à la main (aucune signature en ligne) : montant HT seulement.
    ('e5a10000-0000-4000-8000-000000000110', 'gagné à la main', 'done', ((now() at time zone 'Europe/Zurich') - interval '12 days') at time zone 'Europe/Zurich', 'gagne', 1500, 1600, null, null, c.m0 + interval '7 minutes', null, null, 0, null, null, null, null, false)
  ) as v (id, label, status, sent_at, outcome, outcome_amount, total, accepted_at, accepted_gross, outcome_updated_at, next_action_on, last_viewed_at, view_count, group_id, project_id, accept_until, works_start_on, signable);

insert into public.quote_messages (id, quote_id, kind, body, quote_version, created_at, handled_at)
values
  ('e5a10000-0000-4000-8000-000000000301', 'e5a10000-0000-4000-8000-000000000101', 'question', '[Essai] Quand commencez-vous ?', 0, now() - interval '10 minutes', null),
  ('e5a10000-0000-4000-8000-000000000302', 'e5a10000-0000-4000-8000-00000000010b', 'question', '[Essai] Devis pas prêt', 0, now() - interval '5 minutes', null),
  ('e5a10000-0000-4000-8000-000000000303', 'e5a10000-0000-4000-8000-000000000107', 'question', '[Essai] Déjà répondu', 0, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', now());

-- Envois d'offre et brouillons.
insert into public.offer_drafts (id, project_id, company_id, kind, status, outcome, outcome_amount, outcome_updated_at, next_action_on, group_member, recipient_email, works_start_on, sent_at, content)
select v.id::uuid, v.project_id::uuid, v.company_id::uuid, 'prise_de_contact', v.status, v.outcome, v.amount, v.updated_at, v.next_action_on, v.member, v.recipient, v.works_start_on,
  case when v.status = 'envoye' then ((now() at time zone 'Europe/Zurich') - interval '20 days') at time zone 'Europe/Zurich' end,
  -- Le brouillon au destinataire connu a un objet et un texte complets : il peut partir (draft_readiness). Les autres
  -- gardent le contenu vide par défaut.
  case when v.recipient is not null then '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte"}'::jsonb else '{}'::jsonb end
from t_ctx c,
  lateral (values
    -- Même projet qu'un devis en suivi : l'envoi cède la place (et n'est pas compté deux fois « à signer »).
    ('e5a10000-0000-4000-8000-000000000201', 'e5a10000-0000-4000-8000-000000000011', 'e5a10000-0000-4000-8000-000000000001', 'envoye', 'devis', 9999::numeric, ((now() at time zone 'Europe/Zurich') - interval '8 days') at time zone 'Europe/Zurich', c.today, false, null, null::date),
    ('e5a10000-0000-4000-8000-000000000202', 'e5a10000-0000-4000-8000-000000000012', 'e5a10000-0000-4000-8000-000000000001', 'envoye', 'gagne', 6000, c.m0 + interval '4 minutes', null, false, null, null),
    -- Ligne membre d'un message commun : jamais suivie pour elle-même.
    ('e5a10000-0000-4000-8000-000000000203', 'e5a10000-0000-4000-8000-000000000012', 'e5a10000-0000-4000-8000-000000000002', 'envoye', 'en_attente', null, ((now() at time zone 'Europe/Zurich') - interval '8 days') at time zone 'Europe/Zurich', c.today, true, null, null),
    ('e5a10000-0000-4000-8000-000000000204', 'e5a10000-0000-4000-8000-000000000014', 'e5a10000-0000-4000-8000-000000000001', 'envoye', 'devis', 7000, ((now() at time zone 'Europe/Zurich') - interval '8 days') at time zone 'Europe/Zurich', null, false, null, null),
    ('e5a10000-0000-4000-8000-000000000205', 'e5a10000-0000-4000-8000-000000000015', 'e5a10000-0000-4000-8000-000000000001', 'envoye', 'gagne', 7777, c.m0 + interval '6 minutes', null, false, null, c.today + 60),
    ('e5a10000-0000-4000-8000-000000000206', 'e5a10000-0000-4000-8000-000000000013', 'e5a10000-0000-4000-8000-000000000001', 'brouillon', null, null, null, null, false, 'destinataire@exemple.local', null),
    ('e5a10000-0000-4000-8000-000000000207', 'e5a10000-0000-4000-8000-000000000013', 'e5a10000-0000-4000-8000-000000000002', 'pret', null, null, null, null, false, null, null),
    -- Envoi seul sur son projet, prochaine action passée : suivi de l'envoi (le résultat en attente n'est pas « à signer »).
    ('e5a10000-0000-4000-8000-000000000208', 'e5a10000-0000-4000-8000-000000000018', 'e5a10000-0000-4000-8000-000000000001', 'envoye', 'en_attente', 4200, ((now() at time zone 'Europe/Zurich') - interval '8 days') at time zone 'Europe/Zurich', c.today - 1, false, null, null)
  ) as v (id, project_id, company_id, status, outcome, amount, updated_at, next_action_on, member, recipient, works_start_on);

insert into public.project_contacts (id, project_id, lead_company_id, company_ids, status, sent_at)
values
  ('e5a10000-0000-4000-8000-000000000401', 'e5a10000-0000-4000-8000-000000000016', 'e5a10000-0000-4000-8000-000000000001', '{e5a10000-0000-4000-8000-000000000001}', 'pret', null),
  ('e5a10000-0000-4000-8000-000000000402', 'e5a10000-0000-4000-8000-000000000017', 'e5a10000-0000-4000-8000-000000000001', '{e5a10000-0000-4000-8000-000000000001}', 'a_imprimer', null),
  ('e5a10000-0000-4000-8000-000000000403', 'e5a10000-0000-4000-8000-000000000013', 'e5a10000-0000-4000-8000-000000000001', '{e5a10000-0000-4000-8000-000000000001}', 'envoye', now());

insert into public.follow_ups (id, quote_id, reason, status, subject, body, sent_at)
values
  ('e5a10000-0000-4000-8000-000000000501', 'e5a10000-0000-4000-8000-000000000107', 'sans_reponse', 'a_valider', '[Essai]', 'Essai', null),
  ('e5a10000-0000-4000-8000-000000000502', 'e5a10000-0000-4000-8000-000000000105', 'sans_reponse', 'envoye', '[Essai]', 'Essai', now());

-- Documents : une attestation remplacée par une plus récente (ignorée), deux « autre » (le plus proche compte), une expirée.
insert into public.company_documents (company_id, doc_type, storage_path, file_name, expires_on)
select 'e5a10000-0000-4000-8000-000000000001', v.doc_type, 'essai/' || v.name, v.name, c.today + v.days
from t_ctx c,
  (values ('avs', 'avs-ancien.pdf', 10), ('avs', 'avs-nouveau.pdf', 400), ('autre', 'autre-proche.pdf', 5), ('autre', 'autre-loin.pdf', 40), ('suva', 'suva.pdf', -5))
    as v (doc_type, name, days);

-- ---------------------------------------------------------------------------------------------------------------------
-- day_gestures : une ligne au plus par devis ou envoi, la première règle vérifiée l'emporte.

do $$
declare
  today date := (select today from t_ctx);
  got jsonb;
  expected jsonb := jsonb_build_object(
    'e5a10000-0000-4000-8000-000000000101', 'client/devis',
    'e5a10000-0000-4000-8000-000000000102', 'signe/devis',
    'e5a10000-0000-4000-8000-000000000105', 'relu/devis',
    'e5a10000-0000-4000-8000-000000000106', 'suivi/devis',
    -- 20261117540000 : envoyé sans date, mais une relance à valider l'attend : suivi (avant : sans suite).
    'e5a10000-0000-4000-8000-000000000107', 'suivi/devis',
    'e5a10000-0000-4000-8000-000000000109', 'part_non_envoyee/devis',
    'e5a10000-0000-4000-8000-00000000010c', 'suivi/devis',
    'e5a10000-0000-4000-8000-000000000110', 'signe/devis',
    'e5a10000-0000-4000-8000-000000000114', 'sans_suite/devis',
    'e5a10000-0000-4000-8000-000000000202', 'signe/envoi',
    'e5a10000-0000-4000-8000-000000000208', 'suivi/envoi'
  );
  r record;
begin
  select coalesce(jsonb_object_agg(g.id, g.kind || '/' || g.ref), '{}') into got
  from public.day_gestures(today) g
  where g.id::text like 'e5a10000-%';
  assert got = expected, format('day_gestures : %s au lieu de %s', got, expected);

  -- Montants, échéances et instants de chaque règle.
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000101';
  assert r.amount_ht = 1000 and r.amount_ttc is null and r.event_at = now() - interval '10 minutes', 'client : montant HT et dernier message';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000102';
  assert r.amount_ht = 2000 and r.amount_ttc = 2160 and r.event_at = (select m0 from t_ctx) + interval '2 minutes', 'signe : HT, TTC signé et instant';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000110';
  assert r.amount_ht = 1500 and r.amount_ttc is null and r.event_at = (select m0 from t_ctx) + interval '7 minutes', 'signe à la main : HT seulement';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000105';
  assert r.amount_ht = 3000 and r.due_on = today + 3 and r.event_at = now() - interval '2 hours', 'relu : total, prochaine action, consultation';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000106';
  assert r.amount_ht = 4000 and r.due_on = today - 1 and r.event_at = (today - 1)::timestamp at time zone 'Europe/Zurich', 'suivi : montant noté et échéance';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000107';
  assert r.amount_ht = 5000 and r.due_on is null and r.event_at = ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'suivi sans date (relance à valider) : envoi';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000114';
  assert r.kind = 'sans_suite' and r.amount_ht = 5200 and r.amount_ttc is null and r.due_on is null
    and r.event_at = ((now() at time zone 'Europe/Zurich') - interval '6 days') at time zone 'Europe/Zurich', 'sans suite : montant noté, moment de l''envoi';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000109';
  assert r.amount_ht = 600 and r.event_at = ((now() at time zone 'Europe/Zurich') - interval '4 days') at time zone 'Europe/Zurich', 'part non envoyée : total et envoi du groupe, sans la part perdue';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000202';
  assert r.amount_ht = 6000 and r.amount_ttc is null and r.project_id = 'e5a10000-0000-4000-8000-000000000012', 'envoi gagné';
  select * into r from public.day_gestures(today) g where g.id = 'e5a10000-0000-4000-8000-000000000208';
  assert r.amount_ht = 4200 and r.amount_ttc is null and r.due_on = today - 1 and r.event_at = (today - 1)::timestamp at time zone 'Europe/Zurich'
    and r.project_id = 'e5a10000-0000-4000-8000-000000000018', 'suivi d''un envoi : montant noté et échéance';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- day_counts : chaque clé, comparée à sa valeur d'avant les données factices.

do $$
declare
  today date := (select today from t_ctx);
  before jsonb := (select counts from t_before);
  after jsonb := public.day_counts(today);
  expected jsonb := '{
    "triage_due": 1, "triage_reserve": 1, "triage_closing_2d": 1, "triage_reachable": 1, "triage_decided_today": 1,
    "triage_missed_yesterday": 1, "ready_contacts": 2, "letters_to_post": 1, "drafts_sendable": 1, "drafts_blocked": 1,
    "followups_to_validate": 1, "companies_active": 2, "companies_incomplete": 1, "documents_expiring": 2,
    "g_client": 1, "g_signe": 3, "g_relu": 1, "g_suivi": 4, "g_sans_suite": 1, "g_rappel_devis": 0, "g_part_non_envoyee": 1,
    "g_devis_pret": 0, "g_offre_gardee": 0,
    "done_contacts_sent": 1, "done_quotes_sent": 1, "done_followups_sent": 1,
    "triage_en_liasse": 0, "triage_liasses": 0, "triage_liasse_autre_metier": 0, "triage_liasse_installateur": 0,
    "triage_liasse_sans_contact": 0, "triage_decided_cards_today": 1, "triage_closing_today": 0,
    "drafts_letters_ready": 1, "drafts_questions_ready": 0, "drafts_holes": 0, "drafts_with_holes": 0,
    "profile_holes": 0, "profile_holes_drafts": 0, "companies_sheet_incomplete": 2,
    "contacts_ready_clean": 2, "contacts_holes": 0, "contacts_with_holes": 0,
    "lettres_a_relancer": 0
  }';
  -- lettres_a_relancer (20261117530000) : lu ici sans session (ni membre de l'équipe ni clé de service), lettres_et_offres ne
  -- rend rien : 0 de plus, voulu (le nombre est vérifié avec une session dans lettres_a_relancer.sql).
  key text;
begin
  assert (select array_agg(k order by k) from jsonb_object_keys(after) k) = (select array_agg(k order by k) from jsonb_object_keys(expected) k),
    format('day_counts : clés %s', (select array_agg(k order by k) from jsonb_object_keys(after) k));
  for key in select jsonb_object_keys(expected) loop
    assert jsonb_typeof(after -> key) = 'number' and (after ->> key)::numeric = trunc((after ->> key)::numeric), format('%s : entier attendu', key);
    assert (after ->> key)::int - (before ->> key)::int = (expected ->> key)::int,
      format('day_counts.%s : %s de plus au lieu de %s', key, (after ->> key)::int - (before ->> key)::int, expected ->> key);
  end loop;
end;
$$;

-- triage_decided_today : minuit à Zurich, en hiver (UTC+1), soit 23 h 00 UTC la veille.
do $$
declare
  before int := (public.day_counts('2026-11-02') ->> 'triage_decided_today')::int;
begin
  insert into public.project_triage (project_id, decision, reason, decided_at)
  values
    ('e5a10000-0000-4000-8000-000000000026', 'ecarter', 'autre', '2026-11-01 22:59:00+00'),
    ('e5a10000-0000-4000-8000-000000000027', 'ecarter', 'autre', '2026-11-01 23:01:00+00');
  assert (public.day_counts('2026-11-02') ->> 'triage_decided_today')::int = before + 1,
    'la décision de 23 h 59 (heure de Zurich) compte la veille, celle de 0 h 01 le jour même';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- triage_missed : un chantier pertinent fermé hier sans décision compte ; avec une décision, il ne compte plus.

do $$
declare
  today date := (select today from t_ctx);
  before int := (select missed from t_before);
begin
  assert public.triage_missed(today - 1, today - 1) = before + 1, 'le chantier fermé hier sans décision compte';
  assert public.triage_missed(today, today + 30) >= 0;
  insert into public.project_triage (project_id, decision, snooze_until) values ('e5a10000-0000-4000-8000-000000000024', 'plus_tard', today + 7);
  assert public.triage_missed(today - 1, today - 1) = before, 'avec une décision, il ne compte plus';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- day_stakes : seuls les devis signables en ligne sont « à signer » (canal e-mail ou lien, jeton, encore valables) ; un
-- envoi d'offre à l'étape « devis » n'y est plus compté ; un devis échu non plus ; un devis remis en main propre qui attend
-- compte dans « handed ».

do $$
declare
  today date := (select today from t_ctx);
  before jsonb := (select stakes from t_before);
  after jsonb := public.day_stakes(today);
  part text;
  -- to_sign : 105 (3'000), 107 (5'000), 108 (700) et 10c (8'000) ; ni l'envoi 204 (7'000), ni le devis échu 10e.
  expected jsonb := '{
    "to_sign": {"amount": 16700, "count": 4},
    "read_week": {"amount": 3000, "count": 1},
    "won_month": {"amount": 14333, "count": 6}
  }';
begin
  for part in select jsonb_object_keys(expected) loop
    assert (after -> part ->> 'count')::int - (before -> part ->> 'count')::int = (expected -> part ->> 'count')::int,
      format('day_stakes.%s : %s affaires de plus', part, (after -> part ->> 'count')::int - (before -> part ->> 'count')::int);
    assert (after -> part ->> 'amount')::numeric - (before -> part ->> 'amount')::numeric = (expected -> part ->> 'amount')::numeric,
      format('day_stakes.%s : CHF %s de plus', part, (after -> part ->> 'amount')::numeric - (before -> part ->> 'amount')::numeric);
  end loop;
  -- 10e et 114 : insérés envoyés sans canal (main_propre par le déclencheur), à l'étape « devis ».
  assert (after -> 'handed' ->> 'count')::int - (before -> 'handed' ->> 'count')::int = 2,
    format('day_stakes.handed : %s de plus', (after -> 'handed' ->> 'count')::int - (before -> 'handed' ->> 'count')::int);
  assert (select sent_channel from public.quotes where id = 'e5a10000-0000-4000-8000-00000000010e') = 'main_propre', '10e : remis en main propre';
  -- quote_id : seulement quand la case ne compte qu'un devis.
  assert (after -> 'to_sign' -> 'quote_id') = 'null'::jsonb, 'to_sign compte plusieurs devis : pas de quote_id';
  -- is not distinct from : avec un vrai devis déjà relu cette semaine, les deux côtés sont nuls (et null = null n'est pas vrai).
  assert (after -> 'read_week' ->> 'quote_id') is not distinct from case when (before -> 'read_week' ->> 'count')::int = 0 then 'e5a10000-0000-4000-8000-000000000105' end,
    'read_week : quote_id du seul devis relu';
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Droits (RLS et droits par colonne), comme un membre puis comme un administrateur connectés.

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a10000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  -- Un membre marque un message traité, mais ne réécrit pas le message du client.
  update public.quote_messages
  set handled_at = now(), handled_by = 'e5a10000-0000-4000-8000-00000000a001'
  where id = 'e5a10000-0000-4000-8000-000000000301';
  get diagnostics n = row_count;
  assert n = 1, 'un membre marque un message traité';
  begin
    update public.quote_messages set body = 'Réécrit' where id = 'e5a10000-0000-4000-8000-000000000301';
    assert false, 'un membre ne doit pas réécrire le message du client';
  exception when insufficient_privilege then null;
  end;

  -- Il fixe la date de début, le téléphone du client et la vue aérienne, mais pas la position géocodée.
  update public.quotes
  set works_start_on = (now() at time zone 'Europe/Zurich')::date + 14, client_phone = '079 000 00 00', show_site = false
  where id = 'e5a10000-0000-4000-8000-000000000102';
  get diagnostics n = row_count;
  assert n = 1, 'un membre fixe la date de début';
  begin
    update public.quotes set site_lat = 46.5, site_lon = 6.6 where id = 'e5a10000-0000-4000-8000-000000000102';
    assert false, 'un membre ne doit pas écrire la position du lieu des travaux';
  exception when insufficient_privilege then null;
  end;

  -- Il ne pose pas de signature d'entreprise.
  begin
    insert into public.company_signatures (company_id, png, signer_name)
    values ('e5a10000-0000-4000-8000-000000000001', '\x89504e47', 'Essai Signataire');
    assert false, 'un membre ne doit pas enregistrer de signature';
  exception when insufficient_privilege then null;
  end;

  -- Les PDF envoyés (et leur signature figée) restent au serveur.
  begin
    perform 1 from public.quote_sent_pdfs limit 1;
    assert false, 'l''équipe ne doit pas lire quote_sent_pdfs';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claims', '{"sub":"e5a10000-0000-4000-8000-00000000a002","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  insert into public.company_signatures (company_id, png, signer_name, updated_by)
  values ('e5a10000-0000-4000-8000-000000000001', '\x89504e47', 'Essai Signataire', 'e5a10000-0000-4000-8000-00000000a002');
  update public.company_signatures set presign_quotes = false where company_id = 'e5a10000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  assert n = 1, 'un administrateur modifie la signature';
end;
$$;

-- Le membre lit la signature enregistrée, sans pouvoir la modifier ni la supprimer.
select set_config('request.jwt.claims', '{"sub":"e5a10000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  n int;
begin
  assert (select count(*) from public.company_signatures where company_id = 'e5a10000-0000-4000-8000-000000000001') = 1, 'un membre lit la signature';
  update public.company_signatures set presign_quotes = true where company_id = 'e5a10000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'un membre ne modifie pas la signature';
  delete from public.company_signatures where company_id = 'e5a10000-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  assert n = 0, 'un membre ne supprime pas la signature';
end;
$$;

-- Hors de l'équipe (rôle anon) : aucune lecture des signatures.
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
begin
  begin
    perform 1 from public.company_signatures limit 1;
    assert false, 'anon ne doit pas lire company_signatures';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;

select 'plan_du_jour.sql : tous les essais passent' as resultat;

rollback;
