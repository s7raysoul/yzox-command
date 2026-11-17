-- Essais de la migration 20261116160000 (tout crochet compte ; ce qui bloque selon le canal ; passages de la lettre d'une
-- offre) sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte, chantiers, lettres et offre
-- « [Essai] » (code 9990).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/tout_crochet_compte.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a60000-0000-4000-8000-00000000f601', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-crochets@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a60000-0000-4000-8000-00000000f601';
-- Une entreprise dont la carte est remplie (l'offre n'attend rien de la carte).
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active, uid_number, address, phone, email, website, contact_name,
  signatory_name, employees_count, founded_year, insurance_rc, certifications) values
  ('00000000-0000-4000-8000-0000000096a0', '[Essai] Crochets', '[Essai] C', '{9990}', '{VD}', true, 'CHE-000.000.000', '[Essai] Rue 1, 1000 Lausanne',
   '000 000 00 00', 'essai@example.invalid', 'example.invalid', '[Essai] Contact', '[Essai] Signataire', 5, 2000, '[Essai] RC', '[Essai] aucune');

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';
-- E1, E2, E3 : trois enquêtes ; O : un appel d'offres.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select x.id::uuid, 'vd_camac', '[Essai] crochets ' || x.n, x.kind, 'VD', 'Morges', '[Essai] crochets ' || x.n,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 20 end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich' end
from (values ('00000000-0000-4000-8000-000000009601', 'E1', 'enquete'), ('00000000-0000-4000-8000-000000009602', 'E2', 'enquete'),
             ('00000000-0000-4000-8000-000000009603', 'E3', 'enquete'), ('00000000-0000-4000-8000-000000009604', 'O', 'appel_offres')) as x(id, n, kind);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-0000000096a0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.source_ref like '[Essai] crochets %';
-- L1 : par e-mail, l'e-mail complet, un passage dans la lettre Word. L2 : la même par la poste. L3 : par e-mail, des
-- crochets de l'IA dans le texte de l'e-mail. O : une offre, un passage dans la lettre d'accompagnement.
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, recipient_email, recipient_name, recipient_address, content) values
  ('00000000-0000-4000-8000-00000009f601', '00000000-0000-4000-8000-000000009601', '00000000-0000-4000-8000-0000000096a0', 'prise_de_contact', 'brouillon',
   'email', 'essai@example.invalid', null, null,
   '{"email_subject": "[Essai] Objet", "email_body": "Madame, Monsieur,\n\nTexte complet.", "cover_letter": "Madame, Monsieur,\n\nNous sommes basés à [Localité]."}'),
  ('00000000-0000-4000-8000-00000009f602', '00000000-0000-4000-8000-000000009602', '00000000-0000-4000-8000-0000000096a0', 'prise_de_contact', 'brouillon',
   'courrier', null, '[Essai] Destinataire', '[Essai] Rue 2, 1110 Morges',
   '{"email_subject": "[Essai] Objet", "email_body": "Madame, Monsieur,\n\nTexte complet.", "cover_letter": "Madame, Monsieur,\n\nNous sommes basés à [Localité]."}'),
  ('00000000-0000-4000-8000-00000009f603', '00000000-0000-4000-8000-000000009603', '00000000-0000-4000-8000-0000000096a0', 'prise_de_contact', 'brouillon',
   'email', 'essai@example.invalid', null, null,
   '{"email_subject": "[Essai] Objet", "email_body": "Madame, Monsieur,\n\nVoir [1] et [sic].\n\nCordialement,\n[Nom du signataire], [Fonction], [Téléphone]\n[Nom, fonction, téléphone – à compléter]", "cover_letter": ""}'),
  ('00000000-0000-4000-8000-00000009f604', '00000000-0000-4000-8000-000000009604', '00000000-0000-4000-8000-0000000096a0', 'offre', 'brouillon',
   null, null, null, null,
   '{"cover_letter": "Madame, Monsieur,\n\nNous engageons [à compléter : nombre de poseurs disponibles] poseurs.", "approach": "Méthode [Effectif]."}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a60000-0000-4000-8000-00000000f601","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- 1. Tout crochet compte ; le libellé ; le lien à la carte avec la même prudence.
do $$
declare
  v jsonb;
begin
  select jsonb_agg(jsonb_build_array(x.n, h.jeton, coalesce(h.libelle, '∅'), h.zone, h.champ_fiche) order by x.n, h.ordre) into v
  from (values
    -- Pas des passages : « [Essai] », « [sic] », une référence chiffrée.
    (1, '{"email_subject": "[Essai] Objet", "email_body": "Voir [1], [2, 3] et [4–6] ; il écrit [sic] et [ SIC ]."}'),
    -- L'IA : signature libre ; un crochet qui demande plusieurs choses reste un passage sans lien.
    (2, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nTexte.\n\nCordialement,\n[Nom du signataire], [Fonction], [Téléphone]\n[E-mail]\n[Adresse]\n[Localité]\n[Raison sociale]\n[Nom, fonction, téléphone – à compléter]"}'),
    -- Dans le corps : « E-mail » et « Téléphone » sans tournure collée, rien (20261116190000 : « à votre disposition au » et
    -- « à l'adresse » n'en sont pas) ; la raison sociale, partout.
    (3, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nLe [E-mail] du maître d''ouvrage. Nous restons volontiers à votre disposition au [Téléphone] ou à l''adresse [e-mail à compléter]. [Raison sociale] vous salue."}'),
    -- Jamais de lien dans l'objet ; « Notre téléphone : [téléphone à compléter] » relié ; « [] » et « […] » ne comptent pas
    -- (20261116190000) ; un crochet sans fin compte.
    (4, '{"email_subject": "Chantier à [Localité]", "email_body": "Madame, Monsieur,\n\nNotre téléphone : [téléphone à compléter]. [] et […]. Fin [à compléter : sans fin"}')
  ) x(n, c)
  cross join lateral public.content_holes(x.c::jsonb, 'prise_de_contact') h;
  assert v = '[
    [2, "[Nom du signataire]", "Nom du signataire", "signature", "signataire"], [2, "[Fonction]", "Fonction", "signature", "fonction"],
    [2, "[Téléphone]", "Téléphone", "signature", "telephone"], [2, "[E-mail]", "E-mail", "signature", "email"],
    [2, "[Adresse]", "Adresse", "signature", "adresse"], [2, "[Localité]", "Localité", "signature", "localite"],
    [2, "[Raison sociale]", "Raison sociale", "signature", "raison_sociale"],
    [2, "[Nom, fonction, téléphone – à compléter]", "Nom, fonction, téléphone", "signature", null],
    [3, "[E-mail]", "E-mail", "corps", null], [3, "[Téléphone]", "Téléphone", "corps", null],
    [3, "[e-mail à compléter]", "e-mail", "corps", null], [3, "[Raison sociale]", "Raison sociale", "corps", "raison_sociale"],
    [4, "[Localité]", "Localité", "objet", null], [4, "[téléphone à compléter]", "téléphone", "corps", "telephone"],
    [4, "[à compléter : sans fin", "sans fin", "corps", null]]'::jsonb,
    format('crochets : %s', v);
end;
$$;

-- =====================================================================================================================
-- 2. Selon le canal : ce qui bloque le départ.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000096a0';
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
  r record;
begin
  -- L1 par e-mail : l'e-mail est complet, le passage de la lettre Word ne bloque que son impression : elle peut partir.
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-00000009f601');
  assert r.holes = 1 and r.holes_depart = 0 and r.holes_lettre = 1 and r.placeholders = 0 and r.letter_ready and r.sendable,
    format('L1 : %s', row_to_json(r));
  assert (select array_agg(h.bloque) from public.draft_holes('00000000-0000-4000-8000-00000009f601') h) = array['impression'], 'L1 : impression';
  -- L2 par la poste : la lettre est ce qui part : bloquée.
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-00000009f602');
  assert r.holes = 1 and r.holes_depart = 1 and r.placeholders = 1 and not r.sendable, format('L2 : %s', row_to_json(r));
  assert (select array_agg(h.bloque) from public.draft_holes('00000000-0000-4000-8000-00000009f602') h) = array['depart'], 'L2 : départ';
  -- L3 : les crochets de l'IA dans l'e-mail le bloquent (« [1] » et « [sic] » non).
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-00000009f603');
  assert r.holes = 4 and r.holes_depart = 4 and r.placeholders = 4 and not r.sendable, format('L3 : %s', row_to_json(r));
  -- Chaque compte égale sa liste : holes = tous les passages, holes_depart = ceux qui bloquent le départ.
  assert not exists (
    select 1 from public.draft_readiness(aujourdhui) x
    where x.holes <> (select count(*) from public.draft_holes(x.draft_id))
       or x.holes_depart <> (select count(*) from public.draft_holes(x.draft_id) h where h.bloque in ('depart', 'questions', 'dossier'))
       or x.holes_lettre <> (select count(*) from public.draft_holes(x.draft_id) h where h.champ = 'cover_letter')
       or (x.kind = 'prise_de_contact' and x.placeholders <> x.holes_depart)), 'comptes = listes';

  -- Le rail : L1 est prête (pas « infos manquantes ») ; L2 et L3 en manquent, autant que de passages qui bloquent.
  assert (select x.blocage is null and x.trous = 0 from public.chantiers_rail(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000009601'), 'rail : L1 prête';
  assert (select x.blocage = 'infos_manquantes' and x.trous = 1 from public.chantiers_rail(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000009602'), 'rail : L2';
  assert (select x.blocage = 'infos_manquantes' and x.trous = 4 from public.chantiers_rail(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000009603'), 'rail : L3';

  -- La carte de l'accueil : L1 n'a plus de « trous » à relire ; L3 en a 4.
  select * into r from public.lettres_et_offres(array[c]) x where x.draft_id = '00000000-0000-4000-8000-00000009f601';
  assert r.trous = 0 and not ('trous' = any (r.manque)) and r.passages_lettre = 1 and r.prete, format('carte L1 : %s', row_to_json(r));
  select * into r from public.lettres_et_offres(array[c]) x where x.draft_id = '00000000-0000-4000-8000-00000009f603';
  assert r.trous = 4 and 'trous' = any (r.manque), format('carte L3 : %s', row_to_json(r));

  -- 3. L'offre : « 1 passage dans la lettre » (et 2 passages en tout, avec la méthode).
  select * into r from public.lettres_et_offres(array[c]) x where x.draft_id = '00000000-0000-4000-8000-00000009f604';
  assert r.famille = 'offres_a_preparer' and r.passages_lettre = 1 and r.trous = 2, format('offre : %s', row_to_json(r));
  assert (select array_agg(h.bloque order by h.ordre) from public.draft_holes('00000000-0000-4000-8000-00000009f604') h) = array['dossier', 'dossier'], 'offre : dossier';
end;
$$;

rollback;

\echo 'tout_crochet_compte : tous les essais passent'
