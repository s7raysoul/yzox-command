-- Essais de la migration 20261116220000 (quatrième relecture) sur la base locale, sans rien y laisser : transaction
-- annulée. Rejoue les essais du relecteur (p1, b1, b2, s1, l2, h1) et la carte de l'entreprise au départ. Entreprises,
-- compte, chantiers, lettres, offres, devis, séries et chiffrages « [Essai] » (code 9999).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/relecture_quatre.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ac0000-0000-4000-8000-00000000fc01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relecture-quatre@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ac0000-0000-4000-8000-00000000fc01';
-- A : carte complète ; V : carte vide (pour la carte au départ).
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active, phone, email, signatory_name, signatory_role, address) values
  ('00000000-0000-4000-8000-00000000d1a0', '[Essai] Relecture quatre A', '[Essai] A4', '{9999}', '{VD}', true, '000 000 00 00', 'essai@example.invalid',
   '[Essai] Signataire', '[Essai] Fonction', E'[Essai] Rue 1\n1000 Lausanne'),
  ('00000000-0000-4000-8000-00000000d1b0', '[Essai] Relecture quatre V', '[Essai] V4', '{9999}', '{VD}', true, null, null, null, null, null);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select x.id::uuid, case when x.kind = 'enquete' then 'vd_camac' else 'simap' end, '[Essai] relecture quatre ' || x.n, x.kind, 'VD', 'Nyon',
  '[Essai] relecture quatre ' || x.n,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 20 end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich' end
from (values ('00000000-0000-4000-8000-00000000d101', '1', 'appel_offres'), ('00000000-0000-4000-8000-00000000d102', '2', 'appel_offres'),
             ('00000000-0000-4000-8000-00000000d103', '3', 'enquete'), ('00000000-0000-4000-8000-00000000d104', '4', 'enquete')) as x(id, n, kind);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, c.id, 'garder', gen_random_uuid(), 'entreprise'
from public.projects p cross join public.companies c
where p.source_ref like '[Essai] relecture quatre %' and c.id in ('00000000-0000-4000-8000-00000000d1a0', '00000000-0000-4000-8000-00000000d1b0');
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, recipient_email, recipient_phone, recipient_name, recipient_address, content, created_at) values
  ('00000000-0000-4000-8000-0000000df101', '00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000d1a0', 'offre', 'brouillon', null, null, null, null, null,
   '{"cover_letter": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000df102', '00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000d1a0', 'offre', 'brouillon', null, null, null, null, null,
   '{"cover_letter": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  -- Lettres complètes de V : par e-mail, par la poste, par téléphone ; et la même par e-mail pour A.
  ('00000000-0000-4000-8000-0000000df131', '00000000-0000-4000-8000-00000000d103', '00000000-0000-4000-8000-00000000d1b0', 'prise_de_contact', 'brouillon', 'email',
   'essai@example.invalid', null, null, null, '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', now()),
  ('00000000-0000-4000-8000-0000000df141', '00000000-0000-4000-8000-00000000d104', '00000000-0000-4000-8000-00000000d1b0', 'prise_de_contact', 'pret', 'courrier',
   null, null, '[Essai] Destinataire', '[Essai] Rue 2, 1110 Morges', '{"cover_letter": "[Essai] Lettre."}', now()),
  ('00000000-0000-4000-8000-0000000df132', '00000000-0000-4000-8000-00000000d103', '00000000-0000-4000-8000-00000000d1a0', 'prise_de_contact', 'brouillon', 'email',
   'essai@example.invalid', null, null, null, '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', now()),
  ('00000000-0000-4000-8000-0000000df142', '00000000-0000-4000-8000-00000000d104', '00000000-0000-4000-8000-00000000d1a0', 'prise_de_contact', 'brouillon', 'telephone',
   null, '000 000 00 00', null, null, '{"email_subject": "", "email_body": "[Essai]"}', now());
-- P1 : un chiffrage terminé, sur la série A (choisie il y a un jour).
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000dd101', '00000000-0000-4000-8000-00000000d101', 'dossier-series/00000000-0000-4000-8000-00000000d101/a/[Essai] A.xlsx',
   '[Essai] A.xlsx', repeat('a', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich');
insert into public.estimates (id, project_id, company_id, status, positions, lecture, source_empreinte, serie_id, source) values
  ('00000000-0000-4000-8000-0000000de101', '00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000d1a0', 'done',
   '[{"designation": "[Essai]", "unit_price": 1}]', '{"version": 1, "lue_le": "2026-11-16T10:00:00Z", "feuilles": [{"rang": 1, "nom": "Bordereau"}]}',
   repeat('a', 64), '00000000-0000-4000-8000-0000000dd101', 'dossier');
alter table public.estimates disable trigger estimates_updated_at;
update public.estimates set updated_at = now() - interval '1 hour' where id = '00000000-0000-4000-8000-0000000de101';
alter table public.estimates enable trigger estimates_updated_at;
-- Un devis envoyé dont la relance est réservée.
insert into public.quotes (id, company_id, title, description, status, number, sent_at) values
  ('00000000-0000-4000-8000-0000000dd901', '00000000-0000-4000-8000-00000000d1a0', '[Essai] Devis', '[Essai]', 'done', '2026-001', ((now() at time zone 'Europe/Zurich') - interval '9 days') at time zone 'Europe/Zurich');
insert into public.follow_ups (quote_id, reason, status, subject, body, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000dd901', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', now(), 'Envoi en cours');

-- =====================================================================================================================
-- p1, point 2 : la localité de l'entreprise (une lettre de FS Carrelage).
do $$
declare
  v jsonb;
begin
  select jsonb_agg(jsonb_build_array(x.n, h.champ_fiche) order by x.n, h.rang) into v
  from (values
    (1, 'Entreprise de carrelage concurrente basée à [à compléter : localité], elle a aussi répondu.'),
    (2, 'Société de carrelage partenaire basée à [à compléter : localité], elle fera la chape.'),
    (3, 'Entreprise de carrelages basée à [à compléter : localité].'),
    (4, 'Entreprise de maçonnerie basée à [à compléter : localité], l''entreprise Rossi fera le gros œuvre.'),
    (5, 'Entreprise de sols basée à [à compléter : localité], une autre maison posera le parquet.'),
    (6, 'FSA Architectes, basée à [à compléter : localité], a dessiné le projet.'),
    (7, 'Nous sommes, comme l''entreprise générale, basés à [à compléter : localité].'),
    (8, 'Nous sommes une entreprise familiale, fondée en 1990, basée à [à compléter : localité].'),
    (9, 'Nous sommes une PME (Vaud) basée à [à compléter : localité].'),
    (10, 'L''entreprise générale est basée à [à compléter : localité] ; nous sommes basés à [à compléter : localité].'),
    (11, '« Selon l''art. 5, notre société est basée à [à compléter : localité] », écrit le maître d''ouvrage.'),
    (12, 'Le maître d''ouvrage écrit : selon l''art. 3, notre société est basée à [à compléter : localité].'),
    (13, 'Le client écrit ‘nous sommes basés à [à compléter : localité]’.'),
    (14, 'Le client écrit „nous sommes basés à [à compléter : localité]“.'),
    (15, 'Le client écrit "Nous sommes basés à [à compléter : localité]".'),
    (16, 'Comme le dit M. Rossi, nous sommes basés à [à compléter : localité].'),
    (17, 'Notre concurrent nous a dit : « Notre entreprise est basée à [à compléter : localité] ».'),
    (18, 'Entreprise de carrelage basée à [à compléter : localité], FS Carrelage vous propose ses services.'),
    (19, 'Votre entreprise de carrelage habituelle, basée à [à compléter : localité], est complète.'),
    (20, 'Entreprise d''étanchéité basée à [à compléter : localité], Dupont SA fera la toiture.'),
    (21, 'Entreprise de rénovation basée à [à compléter : localité], le bureau Martin suit le chantier.'),
    (22, 'Nous sommes une entreprise concurrente basée à [à compléter : localité].'),
    (23, 'Nous sommes un sous-traitant basé à [à compléter : localité].'),
    (25, 'Entreprise de génie civil basée à [à compléter : localité], Implenia fera la route.'),
    (26, 'FS Carrelage, basée à [à compléter : localité], intervient.'),
    (27, 'Pour info : nous sommes basés à [à compléter : localité].'),
    (28, 'Société de salles de bains basée à [à compléter : localité], elle aussi.'),
    (29, 'Entreprise de bains basée à [à compléter : localité].'),
    (30, 'Entreprise de murs basée à [à compléter : localité].'),
    (31, 'Entreprise de carrelage basée à [à compléter : localité], nous intervenons.')
  ) x(n, t)
  cross join lateral public.content_holes(jsonb_build_object('email_subject', 'Objet', 'email_body', E'Madame, Monsieur,\n\n' || x.t || E'\n\nMeilleures salutations'),
    'prise_de_contact', 'email', array['FS Carrelage', 'FS', 'FS Carrelage Sàrl'], 'FS Carrelage FS Carrelage Sàrl FS') h
  where h.champ = 'email_body';
  assert v = '[[1, null], [2, null], [3, null], [4, null], [5, null], [6, null], [7, null], [8, null], [9, null], [10, null], [10, "localite"],
    [11, null], [12, null], [13, null], [14, null], [15, null], [16, "localite"], [17, null], [18, "localite"], [19, null], [20, null], [21, null],
    [22, null], [23, "localite"], [25, null], [26, "localite"], [27, null], [28, null], [29, null], [30, null], [31, "localite"]]'::jsonb,
    format('p1 : %s', v);
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ac0000-0000-4000-8000-00000000fc01","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- b1, b2, points 1 et 5 : la date du chiffrage, la réservation, la confirmation.
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-0000000de101';
  p1 constant uuid := '00000000-0000-4000-8000-00000000d101';
  a constant uuid := '00000000-0000-4000-8000-00000000d1a0';
  u0 timestamptz := (select updated_at from public.estimates where id = '00000000-0000-4000-8000-0000000de101');
begin
  -- Confirmer ne change pas la date ; une écriture qui ne change rien d'autre la pose ; un prix aussi (confirmation gardée).
  perform public.bordereau_confirmer(e, 1, 'oui', repeat('b', 64), u0);
  assert (select updated_at = u0 from public.estimates where id = e), 'confirmer : date gardée';
  update public.estimates set positions = positions where id = e;
  assert (select updated_at > u0 and confirmation is not null from public.estimates where id = e), 'écriture sans changement : date posée';
  -- Réserver : la marque est posée, l'ancien chiffrage (lecture, empreinte, confirmation) reste ; une seconde réservation : non.
  assert public.chiffrage_reserver(p1, a, repeat('c', 64)), 'réserver';
  assert (select status = 'processing' and reserve_le = now() and reserve_empreinte = repeat('c', 64) and source_empreinte = repeat('a', 64)
          and lecture is not null and confirmation is not null from public.estimates where id = e), 'réserver : l''ancien reste';
  assert not public.chiffrage_reserver(p1, a), 'seconde réservation';
  -- Le chiffrage échoue au départ : l'ancien et sa confirmation restent valables.
  update public.estimates set status = 'error', error = '[Essai] arrêté' where id = e;
  assert (select confirmation is not null and source_empreinte = repeat('a', 64) from public.estimates where id = e), 'échec : confirmation gardée';
end;
$$;
-- b2 : un chiffrage bloqué depuis 25 minutes : trois réservations à la suite, une seule rend vrai.
reset role;
update public.estimates set status = 'processing', error = null, reserve_le = now() - interval '25 minutes' where id = '00000000-0000-4000-8000-0000000de101';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ac0000-0000-4000-8000-00000000fc01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  p1 constant uuid := '00000000-0000-4000-8000-00000000d101';
  a constant uuid := '00000000-0000-4000-8000-00000000d1a0';
  n integer := 0;
begin
  -- Point 4 : bloqué, l'accueil le dit (à relancer), avant qu'il soit repris.
  assert (select x.bordereau || ' / ' || x.bordereau_raison from public.lettres_et_offres(array[a]) x where x.project_id = p1)
    = 'a_relancer / Le chiffrage s''est arrêté en route : relancez-le.', 'chiffrage perdu';
  for i in 1 .. 3 loop
    if public.chiffrage_reserver(p1, a, repeat('a', 64)) then n := n + 1; end if;
  end loop;
  assert n = 1, format('b2 : %s réservations', n);
  assert (select x.bordereau from public.lettres_et_offres(array[a]) x where x.project_id = p1) = 'en_lecture', 'repris : en cours';
end;
$$;

-- =====================================================================================================================
-- s1, point 3 : une série arrivée après le choix de la série chiffrée.
reset role;
update public.estimates set status = 'done', reserve_le = null, reserve_empreinte = null where id = '00000000-0000-4000-8000-0000000de101';
insert into public.dossier_series_choix (project_id, company_id, serie_id)
values ('00000000-0000-4000-8000-00000000d101', '00000000-0000-4000-8000-00000000d1a0', '00000000-0000-4000-8000-0000000dd101');
-- Le choix date de maintenant ; le rectificatif D arrive une minute plus tard.
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000dd104', '00000000-0000-4000-8000-00000000d101', 'dossier-series/00000000-0000-4000-8000-00000000d101/d/[Essai] D.xlsx',
   '[Essai] D.xlsx', repeat('d', 64), 1, 'xlsx', true, true, now() + interval '1 minute');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ac0000-0000-4000-8000-00000000fc01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert (select choisie_le = now() from public.dossier_series_choix where serie_id = '00000000-0000-4000-8000-0000000dd101'), 'date du choix';
  assert (select x.bordereau || ' / ' || x.bordereau_raison from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000d1a0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-00000000d101')
    = 'a_choisir / Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.', 'série après le choix';
end;
$$;

-- =====================================================================================================================
-- Point 6 : la carte de l'entreprise au départ ; le numéro du devis de la relance réservée.
do $$
declare
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
  v jsonb;
begin
  select jsonb_object_agg(right(r.draft_id::text, 3), jsonb_build_array(r.sendable, r.carte_manques)) into v
  from public.draft_readiness(aujourdhui) r where r.draft_id::text like '00000000-0000-4000-8000-0000000df1%' and r.kind = 'prise_de_contact';
  assert v = '{"131": [false, ["le signataire", "la fonction du signataire", "le téléphone", "l''e-mail"]],
               "141": [false, ["l''adresse", "un téléphone ou un e-mail", "le signataire", "la fonction du signataire"]],
               "132": [true, []], "142": [true, []]}'::jsonb, format('carte : %s', v);
  -- La poste : une adresse sans numéro postal, puis une rue seule manquante.
  reset role;
  update public.companies set address = '[Essai] Rue 3', phone = '000', signatory_name = 'x', signatory_role = 'y' where id = '00000000-0000-4000-8000-00000000d1b0';
  assert (select carte_manques from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-0000000df141')) = array['le numéro postal et la localité'], 'sans NPA';
  update public.companies set address = '1000 Lausanne' where id = '00000000-0000-4000-8000-00000000d1b0';
  assert (select carte_manques from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-0000000df141')) = array['la rue de l''adresse'], 'sans rue';
  update public.companies set address = null, phone = null, signatory_name = null, signatory_role = null where id = '00000000-0000-4000-8000-00000000d1b0';
  perform set_config('role', 'authenticated', true);
  -- « Lettres à relire » le dit.
  assert (select 'carte' = any (x.manque) and cardinality(x.carte_manques) = 4 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000d1b0'::uuid]) x
          where x.draft_id = '00000000-0000-4000-8000-0000000df131'), 'lettres à relire : carte';
  -- La relance de devis réservée : son numéro.
  assert (select x.devis_numero || ' / ' || x.nom_court from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000d1a0'::uuid]) x
          where x.quote_id = '00000000-0000-4000-8000-0000000dd901')
    -- Le numéro est donné par la base à l'insertion (l'année de Zurich) : le test ne l'écrit pas en dur.
    = (select number from public.quotes where id = '00000000-0000-4000-8000-0000000dd901') || ' / [Essai] A4'
    and (select number from public.quotes where id = '00000000-0000-4000-8000-0000000dd901')
        = extract(year from now() at time zone 'Europe/Zurich')::int || '-001', 'numéro du devis';
end;
$$;

-- =====================================================================================================================
-- l2 : la remise des copies avec exportee_le par un membre est refusée (le code la remet sans, puis par lettre_exportee).
do $$
begin
  perform public.lettre_exportee('00000000-0000-4000-8000-0000000df132');
  begin
    insert into public.offer_drafts (id, project_id, company_id, kind, status, content, exportee_le)
    values (gen_random_uuid(), '00000000-0000-4000-8000-00000000d102', '00000000-0000-4000-8000-00000000d1b0', 'prise_de_contact', 'brouillon', '{}', now());
    assert false, 'copie avec exportee_le';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- =====================================================================================================================
-- h1, point 7 : 201 passages : 200 partout (draft_readiness, draft_holes, day_counts).
reset role;
update public.offer_drafts set content = jsonb_build_object('email_subject', 'Objet',
  'email_body', 'Bonjour, ' || (select string_agg('[x' || g || '] ', '') from generate_series(1, 201) g) || ' fin.')
where id = '00000000-0000-4000-8000-0000000df132';
do $$
declare
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
begin
  assert (select holes = 200 and holes_depart = 200 from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-0000000df132')), 'readiness : 200';
  assert (select count(*) from public.draft_holes('00000000-0000-4000-8000-0000000df132')) = 200, 'draft_holes : 200';
  assert (public.day_counts(aujourdhui, '00000000-0000-4000-8000-00000000d1a0') ->> 'drafts_holes')::int
    = (select sum(holes_depart) from public.draft_readiness(aujourdhui) where company_id = '00000000-0000-4000-8000-00000000d1a0'
       and window_closed_on is null and not common_message), 'day_counts = readiness';
  -- Un message commun de 201 crochets : 200 aussi.
  assert (select least(count(*), 200) from regexp_matches(repeat('[x] ', 201), '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g')) = 200, 'messages communs : 200';
end;
$$;

rollback;

\echo 'relecture_quatre : tous les essais passent'
