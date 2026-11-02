-- Données factices des essais de bout en bout du Jeu de plans (cahier des charges, § 11.3), à identifiants fixes et titres
-- « [Essai] ». Elles restent en base pendant les essais dans le navigateur, puis fixtures_jeu_de_plans_nettoyage.sql les
-- retire. Aucun envoi réel : aucune entreprise n'a d'envoi réglé, les adresses sont en exemple.local.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -1 -v ON_ERROR_STOP=1 < supabase/tests/fixtures_jeu_de_plans.sql

\set ON_ERROR_STOP on

do $$
begin
  if exists (select 1 from public.quotes where id = 'e5a30000-0000-4000-8000-000000000101') then
    raise exception 'Données d''essai déjà en place : lancez d''abord fixtures_jeu_de_plans_nettoyage.sql.';
  end if;
  if not exists (select 1 from public.companies where id = 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631')
     or not exists (select 1 from public.companies where id = 'e6a3ea0c-4aeb-4835-b278-89026ceae0ee') then
    raise exception 'MS Charpente et FS Chauffage introuvables : ces données vont avec la base locale du 1er novembre 2026.';
  end if;
end;
$$;

create temp table t_ctx on commit drop as
select (now() at time zone 'Europe/Zurich')::date as today;

-- ---------------------------------------------------------------------------------------------------------------------
-- Devis de MS Charpente : « devis partagé » (prêt, version 0, pour l'envoi par un lien), « variante à écarter » (prêt,
-- jamais envoyé, pour « Ne pas l'envoyer ») et « devis signé en ligne » (envoyé par un lien, signé : HT accepté 1'000).
-- Numéros 2026-9xx, et compteur de MS remis à sa valeur : les numéros réels ne bougent pas.

insert into public.quotes (id, company_id, title, description, status, version, client_name, client_email, positions, total)
values
  ('e5a30000-0000-4000-8000-000000000101', 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631', '[Essai] devis partagé', '[Essai] Couverture d''un couvert', 'done', 0,
    '[Essai] Client partagé', 'essai-client@exemple.local',
    '[{"cfc": "224", "designation": "[Essai] Couverture en tuiles", "quantity": 10, "unit": "m2", "matched_item_id": null, "item_label": null, "unit_price": 100, "total": 1000, "confidence": null, "source": null, "note": null},
      {"cfc": "224", "designation": "[Essai] Lattage", "quantity": 10, "unit": "m2", "matched_item_id": null, "item_label": null, "unit_price": 50, "total": 500, "confidence": null, "source": null, "note": null}]',
    1500),
  ('e5a30000-0000-4000-8000-000000000102', 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631', '[Essai] variante à écarter', '[Essai] Variante (copie)', 'done', 0,
    '[Essai] Client variante', null,
    '[{"cfc": "214", "designation": "[Essai] Charpente", "quantity": 1, "unit": "fft", "matched_item_id": null, "item_label": null, "unit_price": 2500, "total": 2500, "confidence": null, "source": null, "note": null}]',
    2500),
  ('e5a30000-0000-4000-8000-000000000103', 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631', '[Essai] devis signé en ligne', '[Essai] Réfection d''un avant-toit', 'done', 0,
    '[Essai] Client signataire', 'essai-signataire@exemple.local',
    '[{"cfc": "214", "designation": "[Essai] Avant-toit", "quantity": 1, "unit": "fft", "matched_item_id": null, "item_label": null, "unit_price": 1000, "total": 1000, "confidence": null, "source": null, "note": null}]',
    1000);

update public.quotes set number = v.number
from (values
  ('e5a30000-0000-4000-8000-000000000101'::uuid, '2026-901'),
  ('e5a30000-0000-4000-8000-000000000102'::uuid, '2026-902'),
  ('e5a30000-0000-4000-8000-000000000103'::uuid, '2026-903')
) as v (id, number)
where quotes.id = v.id;
update public.quote_counters
set last_number = last_number - 3
where company_id = 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631' and year = extract(year from now() at time zone 'Europe/Zurich')::int;

-- Envoyé par un lien il y a deux jours, puis signé hier : le déclencheur fige le HT accepté à 1'000.
update public.quotes q
set sent_at = now() - interval '2 days', sent_version = 0, sent_channel = 'lien', sent_to = 'essai-signataire@exemple.local',
  accept_token_hash = encode(sha256('essai-jeu-de-plans-103'::bytea), 'hex'), accept_until = c.today + 28, outcome = 'devis',
  outcome_updated_at = now() - interval '2 days'
from t_ctx c
where q.id = 'e5a30000-0000-4000-8000-000000000103';
update public.quotes
set accepted_at = now() - interval '1 day', accepted_version = 0, accepted_name = '[Essai] Client signataire',
  accepted_title = '[Essai] devis signé en ligne', accepted_gross = 1081, outcome = 'gagne', outcome_amount = 1000,
  outcome_updated_at = now() - interval '1 day', replied_at = now() - interval '1 day', quoted_at = now() - interval '2 days'
where id = 'e5a30000-0000-4000-8000-000000000103';

-- Relance à valider sur le devis partagé ; aucune entreprise n'a d'envoi réglé : « Ouvrir dans ma messagerie ».
insert into public.follow_ups (id, quote_id, reason, status, subject, body, recipient_email)
values ('e5a30000-0000-4000-8000-000000000201', 'e5a30000-0000-4000-8000-000000000101', 'sans_reponse', 'a_valider',
  '[Essai] relance sans envoi réglé', E'Bonjour,\n\n[Essai] Avez-vous pu consulter notre devis ?\n\nMS Charpente et Couverture', 'essai@exemple.local');

-- ---------------------------------------------------------------------------------------------------------------------
-- Appel d'offres gardé au Tri pour MS et FS Chauffage (délai dans 10 jours, à 11 h), sans brouillon ni envoi : « Préparez
-- l'offre ». Ses lots CFC officiels servent à l'Agenda.

insert into public.projects (id, source, source_ref, kind, canton, commune, title, contracting_authority, published_on, offer_deadline, raw)
select 'e5a30000-0000-4000-8000-000000000301', 'simap', '[Essai] appel d''offres gardé', 'appel_offres', 'VD', 'Crissier',
  '[Essai] appel d''offres gardé', '[Essai] Commune de Crissier', c.today - 2,
  (c.today + 10)::timestamp at time zone 'Europe/Zurich' + interval '11 hours',
  '{"detail": {"procurement": {"bkpCodes": [{"code": "214", "label": {"fr": "Construction en bois"}}, {"code": "23", "label": {"fr": "Installations électriques"}}]}}}'
from t_ctx c;

insert into public.project_analyses (project_id, trades, summary, model)
values ('e5a30000-0000-4000-8000-000000000301',
  '[{"cfc": "214", "confidence": "haute", "reason": "[Essai] Charpente du préau"}, {"cfc": "24", "confidence": "moyenne", "reason": "[Essai] Chauffage du préau"}]',
  '[Essai] Construction d''un préau en bois', 'essai');

insert into public.project_triage (project_id, decision, company_ids, decided_at)
values ('e5a30000-0000-4000-8000-000000000301', 'garder', '{c51ac66c-0f8a-44ec-8bf7-7813f5e5d631,e6a3ea0c-4aeb-4835-b278-89026ceae0ee}', now() - interval '1 day');

-- ---------------------------------------------------------------------------------------------------------------------
-- Prise de contact prête (destinataire connu, texte complet, sans « [à compléter] ») : elle peut partir, par la messagerie.

insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, published_on, inquiry_start, inquiry_end)
select 'e5a30000-0000-4000-8000-000000000302', 'vd_camac', '[Essai] prise de contact prête', 'enquete', 'VD', 'Crissier',
  '[Essai] prise de contact prête', '[Essai] Bureau d''architecture', c.today - 3, c.today - 3, c.today + 27
from t_ctx c;

insert into public.offer_drafts (id, project_id, company_id, kind, status, recipient_email, content)
values ('e5a30000-0000-4000-8000-000000000401', 'e5a30000-0000-4000-8000-000000000302', 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631', 'prise_de_contact', 'pret',
  'essai-architecte@exemple.local',
  jsonb_build_object(
    'email_subject', '[Essai] Votre projet à Crissier',
    'email_body', E'Bonjour,\n\n[Essai] Nous avons vu votre projet à Crissier et serions heureux de vous proposer nos services.\n\nMS Charpente et Couverture'
  ));

-- ---------------------------------------------------------------------------------------------------------------------
-- Faits publics du lieu de Crissier (parcelle 952, bâtiment 780878 : réponses de geo.admin.ch du 1er novembre 2026, § 4).
-- Une ligne déjà écrite par une vraie lecture est gardée telle quelle.

insert into public.project_places (project_id, lv95_east, lv95_north, parcel, building, status, errors, fetched_at)
select p.id, p.lv95_east, p.lv95_north,
  '{"number": "952", "egrid": "CH207857113657", "canton": "VD", "point": "publie", "rings": [[[2534080.0, 1156431.0], [2534082.1, 1156439.2], [2534082.2, 1156448.5], [2534108.2, 1156434.6], [2534114.6, 1156444.1], [2534116.1, 1156442.9], [2534113.6, 1156439.0], [2534135.4, 1156419.9], [2534129.0, 1156417.0], [2534115.4, 1156411.5], [2534114.6, 1156411.4], [2534109.8, 1156414.1], [2534094.9, 1156422.4], [2534088.4, 1156426.3], [2534080.0, 1156431.0]]]}',
  '{"egid": "780878", "egrid": "CH207857113657", "lparz": "952", "gkat": 1030, "gbauj": 1871, "gbaup": 8011, "gastw": 2, "ganzwhg": 4, "gwaerzh1": 7432, "genh1": 7530, "gwaerdath1": "2025-05-15", "gwaerzw1": 7632, "genw1": 7530, "gwaerdatw1": "2025-05-15", "distance_m": 3.9}',
  'ok', '{}', now()
from public.projects p
where p.id = '652d474a-8fcb-4d47-ba48-d4ef72f960ee' and p.lv95_east is not null
on conflict (project_id) do nothing;

select 'fixtures_jeu_de_plans.sql : données d''essai en place' as resultat;
