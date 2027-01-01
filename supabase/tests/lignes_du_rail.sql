-- Essais de la migration 20261115110000 (« Lignes du rail », v4.0 lot 1c) sur la base locale, sans rien y laisser : tout tourne
-- dans une transaction annulée. Cas factices « [Essai] » à identifiants fixes, portés par E et F (actives, métiers CFC 9951
-- et 9952 qu'aucune vraie entreprise ni aucun vrai projet n'a) et G (inactive). Les dates sont tirées du jour de Zurich.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/lignes_du_rail.sql

\set ON_ERROR_STOP on
-- Une seule photo de la base pour tout le fichier : une écriture d'une autre session (l'application ouverte) pendant les
-- essais ne peut pas faire différer deux lectures d'un même nombre.
begin isolation level repeatable read;
set local client_min_messages = warning;

create temp table t_ctx on commit drop as
select (now() at time zone 'Europe/Zurich')::date as today;

-- =====================================================================================================================
-- 1. Fonctions et colonnes

do $$
declare
  f text;
begin
  foreach f in array array['public.titre_court(text, text)', 'public.lots_en_clair(jsonb)', 'public.logements_du_texte(text)',
    'public.jour_limite(timestamptz)', 'public.rail_fin_suivie(text, timestamptz, date, date, timestamptz)',
    'public.chantiers_rail(uuid[])', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'] loop
    assert to_regprocedure(f) is not null, format('%s existe', f);
    assert not has_function_privilege('anon', f, 'execute'), format('anon ne doit pas exécuter %s', f);
    assert has_function_privilege('authenticated', f, 'execute'), format('authenticated exécute %s', f);
    assert (select not p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = to_regprocedure(f)),
      format('%s : security invoker, search_path vide', f);
  end loop;
  assert (select bool_and(provolatile = 'i') from pg_proc where oid in ('public.titre_court(text, text)'::regprocedure,
    'public.lots_en_clair(jsonb)'::regprocedure, 'public.logements_du_texte(text)'::regprocedure,
    'public.jour_limite(timestamptz)'::regprocedure)), 'fonctions simples immuables';
  -- Les colonnes du lot 1b restent, dans le même ordre ; celles du lot 1c suivent.
  assert pg_get_function_result('public.chantiers_rail(uuid[])'::regprocedure) like 'TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer,%listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid%',
    pg_get_function_result('public.chantiers_rail(uuid[])'::regprocedure);

  -- Titre court : la première proposition du résumé, sans la commune, 70 caractères au plus ; sinon nul.
  assert public.titre_court('Démolition et construction d''un EMS à Bex, avec fourniture et pose de faux-plafonds.', 'Bex')
    = 'Démolition et construction d''un EMS', 'titre court : avec, commune';
  assert public.titre_court('Construction de deux villas mitoyennes à La Chaux-de-Fonds, dans le cadre d''un plan.', 'La Chaux-de-Fonds')
    = 'Construction de deux villas mitoyennes', 'titre court : commune à tirets';
  assert public.titre_court('Transformation d''un garage en studio à Villeneuve, avec fenêtres.', 'Villeneuve (VD)')
    = 'Transformation d''un garage en studio', 'titre court : commune avec canton';
  assert public.titre_court('Démolition d''un bâtiment, puis construction de trois logements.', 'Payerne')
    = 'Démolition d''un bâtiment, puis construction de trois logements', 'titre court : « puis » gardé';
  assert public.titre_court(repeat('Très long texte sans coupure ', 5), 'Bex') is null, 'titre court : trop long, nul';
  -- Point 4 : un mot seul ou moins de 20 caractères : nul ; la première partie d'un nom composé de commune est retirée.
  assert public.titre_court('Transformation à Bex, avec cuisine.', 'Bex') is null, 'titre court : un seul mot';
  assert public.titre_court('Mise en conformité à Bex.', 'Bex') is null, 'titre court : moins de 20 caractères';
  assert public.titre_court('Prolongation du permis de construire à Bex.', 'Bex') = 'Prolongation du permis de construire', 'titre court : deux mots et plus';
  assert public.titre_court('Agrandissement d''un hangar à Yverdon, avec quai.', 'Yverdon-les-Bains') = 'Agrandissement d''un hangar',
    'titre court : commune écrite autrement (première partie)';
  assert public.titre_court('Rénovation d''une ferme à Val-de-Charmey.', 'Val-de-Charmey') = 'Rénovation d''une ferme',
    'titre court : commune composée entière';
  assert public.titre_court(null, 'Bex') is null and public.titre_court('', null) is null, 'titre court : vide';
  -- Lots en clair.
  assert public.lots_en_clair('{"detail": {"procurement": {"bkpCodes": [{"code": "283", "label": {"fr": "Faux-plafonds"}}, {"code": "271"}]}}}')
    = array['283 Faux-plafonds', '271'], 'lots en clair';
  assert public.lots_en_clair('{}') is null and public.lots_en_clair(null) is null, 'lots en clair : aucun';
  -- Logements : le nombre du chantier, ou nul dans le doute (point 3).
  assert public.logements_du_texte('Construction de deux immeubles totalisant 53 logements avec parking') = 53, 'logements : chiffres';
  assert public.logements_du_texte('Construction d''un bâtiment de trois logements') = 3, 'logements : lettres';
  assert public.logements_du_texte('Création de deux appartements') = 2, 'logements : appartements';
  assert public.logements_du_texte('Construction de deux bâtiments de 36 logements et activités chacun, avec parking') is null, 'logements : chacun';
  assert public.logements_du_texte('Construction de trois villas jumelles comprenant chacune deux logements') is null, 'logements : chacune';
  assert public.logements_du_texte('Transformation intérieure d''un immeuble de trois logements en six logements à Roche') = 6, 'logements : après « en »';
  assert public.logements_du_texte('Division d''un appartement en deux logements') = 2, 'logements : division';
  assert public.logements_du_texte('Installation de deux pergolas sur les terrasses de deux logements à Cottens.') is null, 'logements : pas un chantier de logements';
  assert public.logements_du_texte('Construction d''un immeuble de 12 logements et d''une villa de deux logements') is null, 'logements : deux nombres, nul';
  assert public.logements_du_texte('Construction d''une villa') is null and public.logements_du_texte(null) is null, 'logements : rien';
  -- Jour limite d'une offre (point 5) : minuit pile tombe la veille.
  assert public.jour_limite(timestamptz '2026-12-16 00:00:00+01') = date '2026-12-15', 'jour limite : minuit, la veille';
  assert public.jour_limite(timestamptz '2026-12-16 00:00:01+01') = date '2026-12-16', 'jour limite : juste après minuit';
  assert public.jour_limite(timestamptz '2026-12-16 23:59:00+01') = date '2026-12-16', 'jour limite : en soirée';
  assert public.rail_fin_suivie('appel_offres', timestamptz '2026-12-16 00:00:00+01', null, null, now()) = date '2026-12-15',
    'fin suivie : même règle';
end;
$$;

-- =====================================================================================================================
-- 2. Cas factices

insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000000e1', '[Essai] Entreprise E', '{9951}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000000f1', '[Essai] Entreprise F', '{9952,271}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000000a7', '[Essai] Entreprise G', '{9951}', '{VD}', false);

-- Projets vaudois. trades : 9951 haute (E très pertinent), 9952 moyenne (F pertinent) ; taille et résumé pour le classement des
-- groupes. jours : délai d'offre ou fin d'enquête depuis aujourd'hui.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end, offer_deadline, created_at)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, x.kind, 'VD', 'Vevey', '[Essai] ' || x.ref, x.architecte,
  case when x.kind = 'enquete' then (select today from t_ctx) + x.jours end,
  case when x.kind = 'appel_offres' then ((select today from t_ctx) + x.jours)::timestamp at time zone 'Europe/Zurich' + interval '11 hours' end,
  now()
from (values
  ('00000000-0000-4000-8000-000000000101', 'A1 offre gardée demain', 'appel_offres', null, 1),
  ('00000000-0000-4000-8000-000000000102', 'A2 offre à décider demain', 'appel_offres', null, 1),
  ('00000000-0000-4000-8000-000000000103', 'A3 offre, questions avant', 'appel_offres', null, 10),
  ('00000000-0000-4000-8000-000000000104', 'C1 lettre incomplète', 'enquete', 'Bureau Essai SA', 10),
  ('00000000-0000-4000-8000-000000000105', 'C2 offre, fiche incomplète', 'appel_offres', null, 12),
  ('00000000-0000-4000-8000-000000000106', 'C3 message sans destinataire', 'enquete', 'Bureau Essai SA', 10),
  ('00000000-0000-4000-8000-000000000107', 'D1 devis à compléter', 'enquete', 'Bureau Essai SA', 10),
  ('00000000-0000-4000-8000-000000000108', 'D2 devis gagné à la main', 'enquete', 'Bureau Essai SA', 10),
  ('00000000-0000-4000-8000-000000000121', 'A4 offre due à minuit', 'appel_offres', null, 1),
  ('00000000-0000-4000-8000-000000000122', 'A5 offre envoyée', 'appel_offres', null, 10),
  ('00000000-0000-4000-8000-000000000123', 'A6 gardée, délai à minuit il y a 8 jours', 'appel_offres', null, -7),
  ('00000000-0000-4000-8000-000000000124', 'H1 lot 271, du métier de F seulement', 'appel_offres', null, 1),
  ('00000000-0000-4000-8000-000000000125', 'L1 E contactée, lettre de F en attente', 'enquete', 'Bureau Essai SA', 10),
  ('00000000-0000-4000-8000-000000000111', 'B1 groupe pertinent, grand, 53 logements', 'enquete', null, 3),
  ('00000000-0000-4000-8000-000000000112', 'B2 groupe très pertinent, petit', 'enquete', null, 3),
  ('00000000-0000-4000-8000-000000000113', 'B3 groupe très pertinent, grand', 'enquete', null, 3)
) as x(id, ref, kind, architecte, jours);

-- A4 et A6 : heure limite à minuit pile (Zurich) : A4 cette nuit (à rendre aujourd'hui), A6 il y a 7 jours (rendre la veille).
update public.projects set offer_deadline = ((select today from t_ctx) + 1)::timestamp at time zone 'Europe/Zurich'
where id = '00000000-0000-4000-8000-000000000121';
update public.projects set offer_deadline = ((select today from t_ctx) - 7)::timestamp at time zone 'Europe/Zurich'
where id = '00000000-0000-4000-8000-000000000123';
-- H1 : seul lot officiel 271 (plâtrerie), métier de F, pas de E.
update public.projects set raw = '{"detail": {"procurement": {"bkpCodes": [{"code": "271", "label": {"fr": "Plâtrerie"}}]}}}'::jsonb
where id = '00000000-0000-4000-8000-000000000124';
update public.projects
set raw = jsonb_build_object('detail', jsonb_build_object('dates', jsonb_build_object('qnas',
  jsonb_build_array(jsonb_build_object('date', ((select today from t_ctx) + 4)::text)))))
where id = '00000000-0000-4000-8000-000000000103';

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, x.resume, x.taille, x.trades::jsonb, '[Essai]'
from public.projects p
join (values
  ('00000000-0000-4000-8000-000000000101', '[Essai] Travaux de ventilation à Vevey, avec reprise des gaines.', 'moyen', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000102', '[Essai] Travaux de ventilation.', 'moyen', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000103', '[Essai] Travaux de chauffage.', 'moyen', '[{"cfc": "9951", "confidence": "haute"}, {"cfc": "9952", "confidence": "moyenne"}]'),
  ('00000000-0000-4000-8000-000000000104', '[Essai] Transformation.', 'petit', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000105', '[Essai] Offre.', 'petit', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000106', '[Essai] Message.', 'petit', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000107', '[Essai] Devis.', 'petit', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000108', '[Essai] Devis.', 'petit', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000121', '[Essai] Offre de nuit.', 'moyen', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000122', '[Essai] Offre partie.', 'moyen', '[{"cfc": "9951", "confidence": "haute"}, {"cfc": "9952", "confidence": "moyenne"}]'),
  ('00000000-0000-4000-8000-000000000123', '[Essai] Offre gardée.', 'moyen', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000124', '[Essai] Plâtrerie.', 'moyen', '[{"cfc": "9951", "confidence": "haute"}, {"cfc": "9952", "confidence": "moyenne"}]'),
  ('00000000-0000-4000-8000-000000000125', '[Essai] Lettres.', 'petit', '[{"cfc": "9951", "confidence": "haute"}, {"cfc": "9952", "confidence": "moyenne"}]'),
  ('00000000-0000-4000-8000-000000000111', 'Construction de deux immeubles totalisant 53 logements avec parking [Essai].', 'grand', '[{"cfc": "9952", "confidence": "moyenne"}]'),
  ('00000000-0000-4000-8000-000000000112', '[Essai] Pose d''un velux.', 'petit', '[{"cfc": "9951", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000113', 'Construction d''un immeuble de 10 logements [Essai].', 'grand', '[{"cfc": "9951", "confidence": "haute"}]')
) as x(id, resume, taille, trades) on x.id::uuid = p.id;

-- A1 gardée pour E ; D1 gardé pour E.
insert into public.project_triage (project_id, decision, company_ids) values
  ('00000000-0000-4000-8000-000000000101', 'garder', '{00000000-0000-4000-8000-0000000000e1}'),
  ('00000000-0000-4000-8000-000000000107', 'garder', '{00000000-0000-4000-8000-0000000000e1}'),
  ('00000000-0000-4000-8000-000000000108', 'garder', '{00000000-0000-4000-8000-0000000000e1}'),
  ('00000000-0000-4000-8000-000000000123', 'garder', '{00000000-0000-4000-8000-0000000000e1}');

-- Lot 13 : « Gardé » seulement par décision. E a gardé C1 et C2, F a gardé L1 (leur ligne à elles) : leurs lettres décrivent
-- la ligne.
insert into public.project_company_triage (project_id, company_id, decision, geste, origine, decided_by)
select x.p::uuid, x.c::uuid, 'garder', gen_random_uuid(), 'entreprise', null
from (values
  ('00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-000000000105', '00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-000000000125', '00000000-0000-4000-8000-0000000000f1')
) as x(p, c);

-- Lettres : C1 (E) sans destinataire, deux informations à compléter ; C2 offre de E (fiche de E vide : 11 renseignements) ;
-- G (inactive) a une lettre sur C1.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-0000000001d1', '00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] [à compléter] et [à compléter : téléphone]"}', null),
  ('00000000-0000-4000-8000-0000000001d2', '00000000-0000-4000-8000-000000000105', '00000000-0000-4000-8000-0000000000e1', 'offre', 'brouillon',
   '{"questions": ["[Essai] Question ?"], "cover_letter": "[Essai] Lettre complète."}', 'essai@example.invalid'),
  ('00000000-0000-4000-8000-0000000001d3', '00000000-0000-4000-8000-000000000104', '00000000-0000-4000-8000-0000000000a7', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet."}', 'essai@example.invalid');
-- A5 : offre de E déjà envoyée. L1 : E a envoyé (contactée), F a une lettre sans destinataire.
insert into public.offer_drafts (project_id, company_id, kind, status, content, sent_at, outcome, next_action_on, recipient_email) values
  ('00000000-0000-4000-8000-000000000122', '00000000-0000-4000-8000-0000000000e1', 'offre', 'envoye', '{}', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'en_attente',
   (select today from t_ctx) + 9, null),
  ('00000000-0000-4000-8000-000000000125', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'envoye', '{}', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 'en_attente',
   (select today from t_ctx) + 9, null);
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-0000000001d5', '00000000-0000-4000-8000-000000000125', '00000000-0000-4000-8000-0000000000f1', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet."}', null);
-- C3 : message commun prêt, aucun canal choisi (destinataire à trouver).
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, status, content) values
  ('00000000-0000-4000-8000-0000000001c3', '00000000-0000-4000-8000-000000000106', '00000000-0000-4000-8000-0000000000e1',
   '{00000000-0000-4000-8000-0000000000e1}', null, 'pret', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}');

-- Devis : D1 de E, pas envoyé, un prix manquant ; un devis sans projet de F, signé en ligne (montants enregistrés).
insert into public.quotes (id, company_id, project_id, title, client_name, description, status, positions, total) values
  ('00000000-0000-4000-8000-0000000001b1', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000107',
   '[Essai] Devis D1', '[Essai] Client', '[Essai]', 'done',
   '[{"designation": "[Essai] a", "quantity": 1, "unit_price": null}, {"designation": "[Essai] b", "quantity": 2, "unit_price": 50}]', 100);
insert into public.quotes (id, company_id, title, client_name, description, status, positions, total, version, sent_version, sent_at,
  sent_channel, outcome, accepted_at, accepted_version, accepted_net, accepted_gross, accepted_name) values
  ('00000000-0000-4000-8000-0000000001b2', '00000000-0000-4000-8000-0000000000f1', '[Essai] Devis signé', '[Essai] Client', '[Essai]', 'done',
   '[{"designation": "[Essai]", "quantity": 1, "unit_price": 200}]', 200, 1, 1, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 'main_propre', 'gagne',
   ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', 1, 190, 205.40, '[Essai] Client');
-- D2 : devis de 13 500, gagné à la main à 12 000 (pas signé en ligne) ; un devis de G (inactive), lu.
insert into public.quotes (id, company_id, project_id, title, client_name, description, status, positions, total, sent_at, sent_channel,
  outcome, outcome_amount) values
  ('00000000-0000-4000-8000-0000000001b3', '00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-000000000108', '[Essai] Devis D2',
   '[Essai] Client', '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 13500}]', 13500, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich',
   'main_propre', 'gagne', 12000),
  ('00000000-0000-4000-8000-0000000001b4', '00000000-0000-4000-8000-0000000000a7', null, '[Essai] Devis G', '[Essai] Client', '[Essai]', 'done',
   '[]', 10, null, null, null, null);
-- Messages de clients : deux sans réponse et un traité sur D1 ; un sans réponse sur le devis de G (inactive).
insert into public.quote_messages (quote_id, kind, body, quote_version, created_at, handled_at) values
  ('00000000-0000-4000-8000-0000000001b1', 'question', '[Essai] Question 1', 0, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', null),
  ('00000000-0000-4000-8000-0000000001b1', 'question', '[Essai] Question 2', 0, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', null),
  ('00000000-0000-4000-8000-0000000001b1', 'question', '[Essai] Question traitée', 0, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', now()),
  ('00000000-0000-4000-8000-0000000001b4', 'question', '[Essai] Question à G', 0, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', null);

do $$
declare
  t date := (select today from t_ctx);
  e constant uuid := '00000000-0000-4000-8000-0000000000e1';
  f constant uuid := '00000000-0000-4000-8000-0000000000f1';
  g constant uuid := '00000000-0000-4000-8000-0000000000a7';
  r record;
  c jsonb;
  ent jsonb;
  ordre text[];
begin
  create temp table t_essai on commit drop as
  -- Les seules lignes de l'essai (identifiants fixes), pas celles que d'autres essais posent au même moment.
  select * from public.chantiers_rail() x where x.cle ~ '^[pq]:00000000-0000-4000-8000-0000000001';

  -- 3. Offre à rendre : gardée ou à décider ; jour, heure et prochaine échéance.
  select * into r from t_essai where titre = '[Essai] A1 offre gardée demain';
  assert r.etape = 'garde' and r.a_rendre and r.offre_gardee and 'offres_gardees_a_rendre' = any (r.listes)
    and not ('offres_a_decider' = any (r.listes)), format('A1 : %s', row_to_json(r));
  assert r.delai_offre_jour = t + 1 and r.delai_offre_heure = '11:00' and r.prochain_delai = 'offre', format('A1 délai : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] A2 offre à décider demain';
  assert r.etape = 'nouveau' and r.a_rendre and not r.offre_gardee and 'offres_a_decider' = any (r.listes)
    and not ('offres_gardees_a_rendre' = any (r.listes)), format('A2 : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] A3 offre, questions avant';
  assert r.prochain_delai = 'questions' and r.questions_on = t + 4 and r.delai_offre_jour = t + 10 and r.delai_offre_heure = '11:00'
    and r.echeance_type = 'questions', format('A3 : %s', row_to_json(r));
  -- Une enquête n'a pas de délai d'offre.
  select * into r from t_essai where titre = '[Essai] C1 lettre incomplète';
  assert r.delai_offre_jour is null and r.delai_offre_heure is null and r.prochain_delai is null, 'enquête : pas de délai d''offre';

  -- 5. Offre due à minuit : à rendre aujourd'hui, jour d'avant, « 24:00 » ; gardée à minuit il y a 8 jours (rendre la veille,
  -- il y a 8 jours) : sortie du rail, délai passé.
  select * into r from t_essai where titre = '[Essai] A4 offre due à minuit';
  assert r.delai_offre_jour = t and r.delai_offre_heure = '24:00' and r.a_rendre and r.echeance_on = t and r.tri = 'offre_urgente',
    format('A4 : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] A6 gardée, délai à minuit il y a 8 jours';
  assert r.hors_rail = 'delai_passe', format('A6 : %s', row_to_json(r));
  -- 6. Offre déjà partie : plus de prochaine échéance d'offre.
  select * into r from t_essai where titre = '[Essai] A5 offre envoyée';
  assert r.etape = 'contacte' and r.prochain_delai is null and r.delai_offre_jour = t + 10, format('A5 : %s', row_to_json(r));
  -- 1. Devis gagné à la main : le montant du Suivi (wonNet : montant noté, pas le total).
  select * into r from t_essai where titre = '[Essai] D2 devis gagné à la main';
  assert r.etape = 'signe' and r.devis_ht = 12000 and r.devis_ttc is null, format('D2 : %s', row_to_json(r));
  -- 9. La lettre est celle de l'entreprise qui décrit la ligne : E (contactée) ; la lettre de F reste signalée (en attente).
  select * into r from t_essai where titre = '[Essai] L1 E contactée, lettre de F en attente';
  assert r.etape = 'contacte' and r.lettre_id is null and r.en_attente_infos and r.company_ids = array[e], format('L1 : %s', row_to_json(r));
  assert (select lettre_id from public.chantiers_rail(array[f]) x where x.titre = '[Essai] L1 E contactée, lettre de F en attente')
    = '00000000-0000-4000-8000-0000000001d5', 'L1 pour F : sa lettre';
  -- 10. Messages de clients sans réponse : D1 (deux, le plus ancien il y a 3 jours) ; le devis de G (inactive) ne compte pas.
  select * into r from t_essai where titre = '[Essai] D1 devis à compléter';
  assert r.message_client and r.messages_clients = 2 and r.message_client_devis = '00000000-0000-4000-8000-0000000001b1'
    and r.message_client_depuis = ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich' and 'messages_clients' = any (r.listes), format('D1 messages : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] Devis G';
  assert not r.message_client and r.messages_clients = 0 and r.message_client_devis is null, format('devis G : %s', row_to_json(r));
  c := public.chantiers_chiffres();
  assert (c ->> 'messages_clients')::int = (select count(*) from public.chantiers_rail() x where x.message_client), 'messages : sa liste';
  assert (c ->> 'messages_clients_depuis')::timestamptz <= ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', 'messages : le plus ancien';
  -- Même ensemble que l'ancien calcul (day_gestures « client »), entreprises actives.
  assert (select count(*) from public.day_gestures((select today from t_ctx)) g join public.quotes q on q.id = g.id
          join public.companies co on co.id = q.company_id and co.is_active where g.kind = 'client' and q.id::text like '00000000-0000-4000-8000-0000000001%') = 1,
    'messages : comme day_gestures';

  -- 4. Titre court et lots, sur les lignes de la page (calculés pour les seules lignes rendues).
  assert (select l ->> 'titre_court' from jsonb_array_elements(public.chantiers_page(null, 'garde', 500) -> 'lignes') l
          where l ->> 'titre' = '[Essai] A1 offre gardée demain') = '[Essai] Travaux de ventilation', 'A1 : titre court';
  assert (select l -> 'lots' from jsonb_array_elements(public.chantiers_page(null, 'garde', 500) -> 'lignes') l
          where l ->> 'titre' = '[Essai] A1 offre gardée demain') = 'null'::jsonb, 'A1 : sans lots officiels, nul';
  assert not exists (select 1 from jsonb_array_elements(public.chantiers_page() -> 'lignes') l
    where not (l ? 'titre_court' and l ? 'lots' and l ? 'logements')), 'page : titre court, lots et logements sur chaque ligne';

  -- 6. Lettre à ouvrir et ce qui lui manque ; une lettre d'une entreprise inactive n'est jamais celle-là.
  select * into r from t_essai where titre = '[Essai] C1 lettre incomplète';
  assert r.lettre_id = '00000000-0000-4000-8000-0000000001d1' and r.lettre_sorte = 'prise_de_contact' and r.manque_destinataire
    and r.manque_texte = 2 and r.manque_fiche = 0 and r.en_attente_infos, format('C1 : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] C2 offre, fiche incomplète';
  assert r.lettre_id = '00000000-0000-4000-8000-0000000001d2' and r.lettre_sorte = 'offre' and not r.manque_destinataire
    and r.manque_fiche = 11 and r.manque_texte = 0, format('C2 : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] C3 message sans destinataire';
  assert r.lettre_id = '00000000-0000-4000-8000-0000000001c3' and r.lettre_sorte = 'message_commun' and r.manque_destinataire,
    format('C3 : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] A1 offre gardée demain';
  assert r.lettre_id is null and not r.manque_destinataire and r.manque_fiche = 0 and r.manque_texte = 0, 'sans lettre : rien';

  -- 5. Devis : numéro, statut, montants, prix manquants.
  select * into r from t_essai where titre = '[Essai] D1 devis à compléter';
  assert r.quote_id = '00000000-0000-4000-8000-0000000001b1' and r.devis_numero ~ '^[0-9]{4}-[0-9]{3,}$' and r.devis_statut = 'a_completer'
    and r.devis_ht = 100 and r.devis_ttc is null and r.devis_prix_manquants = 1, format('D1 : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] Devis signé';
  assert r.etape = 'signe' and r.devis_statut = 'signe' and r.devis_ht = 190 and r.devis_ttc = 205.40 and r.devis_prix_manquants = 0,
    format('devis signé : %s', row_to_json(r));
  select * into r from t_essai where titre = '[Essai] C1 lettre incomplète';
  assert r.devis_numero is null and r.devis_statut is null and r.devis_ht is null, 'sans devis : rien';

  -- 3. Les deux nombres des offres à rendre, et leur somme, pour toutes les entreprises et pour E.
  c := public.chantiers_chiffres();
  assert (c ->> 'offres_a_decider')::int + (c ->> 'offres_gardees_a_rendre')::int = (c ->> 'offres_a_rendre')::int, 'somme des offres';
  assert (c ->> 'offres_gardees_a_rendre')::int = (select count(*) from public.chantiers_rail() x where 'offres_gardees_a_rendre' = any (x.listes)),
    'offres gardées : sa liste';
  -- E, sur ses lignes « [Essai] » (lot 13 : elle voit aussi tous les vrais avis ouverts) : A1 gardée ; A2, A4 et H1 à
  -- décider (H1, lot d'un autre métier, est Nouveau pour elle aussi : sa note le dit).
  assert (select count(*) filter (where 'offres_gardees_a_rendre' = any (x.listes)) = 1
            and count(*) filter (where 'offres_a_decider' = any (x.listes)) = 3
          from public.chantiers_rail(array[e]) x where x.cle ~ '^[pq]:00000000-0000-4000-8000-0000000001'), 'E : offres à rendre';

  -- 1. Toutes les entreprises du chantier, quel que soit le choix : avec E seule, la ligne de A3 porte E (très pertinent) et
  -- F (pertinent), toutes deux cochées, sans décision du Tri (lot 11) ; C1 porte aussi G (inactive, une lettre), jamais cochée.
  select l -> 'entreprises_chantier' into ent
  from jsonb_array_elements(public.chantiers_page(array[e], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000000103') -> 'lignes') l
  where l ->> 'titre' = '[Essai] A3 offre, questions avant';
  assert ent = jsonb_build_array(
    jsonb_build_object('id', e, 'score', 3, 'pertinence', 'tres_pertinent', 'active', true, 'cochee', true, 'non_cochee', null, 'objet', false,
      'decision', null, 'geste', null),
    jsonb_build_object('id', f, 'score', 2, 'pertinence', 'pertinent', 'active', true, 'cochee', true, 'non_cochee', null, 'objet', false,
      'decision', null, 'geste', null)), format('A3 : %s', ent);
  -- 2. Lot d'une autre entreprise : H1 (seul lot 271) n'est coché que pour F ; E : « hors_metier ».
  select l -> 'entreprises_chantier' into ent
  from jsonb_array_elements(public.chantiers_page(null, null, 50, 0, null, 'p:00000000-0000-4000-8000-000000000124') -> 'lignes') l
  where l ->> 'titre' = '[Essai] H1 lot 271, du métier de F seulement';
  assert ent @> jsonb_build_array(jsonb_build_object('id', e, 'cochee', false, 'non_cochee', 'hors_metier'))
    and ent @> jsonb_build_array(jsonb_build_object('id', f, 'cochee', true, 'non_cochee', null)), format('H1 : %s', ent);
  -- 2. Envoi déjà parti : A5, E a envoyé : pas cochée, « deja_envoye » ; F cochée.
  select l -> 'entreprises_chantier' into ent
  from jsonb_array_elements(public.chantiers_page(null, 'contacte', 500) -> 'lignes') l
  where l ->> 'titre' = '[Essai] A5 offre envoyée';
  assert ent @> jsonb_build_array(jsonb_build_object('id', e, 'cochee', false, 'non_cochee', 'deja_envoye', 'objet', true))
    and ent @> jsonb_build_array(jsonb_build_object('id', f, 'cochee', true)), format('A5 : %s', ent);
  select l -> 'entreprises_chantier' into ent
  from jsonb_array_elements(public.chantiers_page(null, 'garde', 500) -> 'lignes') l
  where l ->> 'titre' = '[Essai] C1 lettre incomplète';
  assert ent @> jsonb_build_array(jsonb_build_object('id', g, 'active', false, 'cochee', false, 'non_cochee', 'inactive', 'objet', true, 'score', null))
    and ent @> jsonb_build_array(jsonb_build_object('id', e, 'cochee', true, 'objet', true)), format('C1 : %s', ent);
  -- Le devis sans projet porte l'entreprise du devis.
  select l -> 'entreprises_chantier' into ent
  from jsonb_array_elements(public.chantiers_page(null, 'signe', 500) -> 'lignes') l where l ->> 'titre' = '[Essai] Devis signé';
  assert ent = jsonb_build_array(jsonb_build_object('id', f, 'score', null, 'pertinence', null, 'active', true, 'cochee', false, 'non_cochee', 'peu_pertinente', 'objet', true,
    'decision', null, 'geste', null)), format('devis signé : %s', ent);
  -- Le lot 13 montre aussi les nouveaux avis sans aucune entreprise concernée. La liste existe alors et vaut [].
  -- Tous les autres chantiers de cette page, dont ceux de l'essai, portent au moins une entreprise.
  assert not exists (select 1 from jsonb_array_elements(public.chantiers_page() -> 'lignes') l
    where jsonb_typeof(l -> 'entreprises_chantier') is distinct from 'array'
       or (jsonb_array_length(l -> 'entreprises_chantier') = 0
           and (l ->> 'etape' is distinct from 'nouveau' or l ->> 'pertinence_max' is not null
                or exists (select 1 from t_essai x where x.cle = l ->> 'cle')))),
    'page : entreprises sur chaque ligne';

  -- 7. Lot 13 : plus de groupe à mettre de côté. Les anciens chantiers du groupe sont Nouveau, rangés par note du tri (B2 et
  -- B3, notés 5 pour E, avant B1, noté 4 pour F ; à note et échéance égales, la clé), avec taille et logements.
  select array_agg(x.titre order by x.ord) into ordre
  from (select l ->> 'titre' as titre, o as ord
        from jsonb_array_elements(public.chantiers_page(array[e, f], 'nouveau', 500) -> 'lignes') with ordinality as x(l, o)) x
  where x.titre like '[Essai] B%';
  assert ordre = array['[Essai] B2 groupe très pertinent, petit', '[Essai] B3 groupe très pertinent, grand', '[Essai] B1 groupe pertinent, grand, 53 logements'],
    format('ordre par note : %s', ordre);
  select * into r from t_essai where titre = '[Essai] B1 groupe pertinent, grand, 53 logements';
  assert r.etape = 'nouveau' and r.hors_rail is null and r.taille = 'grand' and r.note_tri = 4, format('B1 : %s', row_to_json(r));
  assert (select (l ->> 'logements')::int from jsonb_array_elements(public.chantiers_page(null, null, 50, 0, null, 'p:00000000-0000-4000-8000-000000000111') -> 'lignes') l)
    = 53, 'B1 : 53 logements';
  assert (select (l ->> 'pertinence_max')::int from jsonb_array_elements(public.chantiers_page(null, null, 50, 0, null, 'p:00000000-0000-4000-8000-000000000113') -> 'lignes') l)
    = 3, 'pertinence la plus haute';
end;
$$;

-- =====================================================================================================================
-- 3. La promesse centrale : chaque nombre est le nombre de lignes de sa liste (toutes les entreprises et chacune)

do $$
declare
  sel uuid[];
  c jsonb;
  k text;
begin
  for sel in select null::uuid[] union all select array[id] from public.companies where is_active loop
    c := public.chantiers_page(sel, null, 0) -> 'chiffres';
    foreach k in array array['offres_a_rendre', 'offres_a_decider', 'offres_gardees_a_rendre', 'messages_clients', 'a_trier', 'a_relire', 'questions_a_envoyer',
      'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances', 'en_bloc'] loop
      assert (c ->> k)::int = (select count(*) from public.chantiers_rail(sel) x where k = any (x.listes)), format('%s : %s', sel, k);
      assert (c ->> k)::int = (public.chantiers_page(sel, k, 0) ->> 'total')::int, format('%s : total de la liste %s', sel, k);
    end loop;
    assert (c ->> 'offres_a_decider')::int + (c ->> 'offres_gardees_a_rendre')::int = (c ->> 'offres_a_rendre')::int, format('%s : somme', sel);
  end loop;
end;
$$;

rollback;

\echo 'lignes_du_rail : tous les essais passent'
