-- Essais de la migration 20261116120000 (la carte « Vos lettres et offres ») sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprises, comptes, chantiers, lettres, offres, chiffrage et relance « [Essai] » (code 9986).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/lettres_et_offres.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

do $$
begin
  assert has_function_privilege('authenticated', 'public.lettres_et_offres(uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.lettres_et_offres(uuid[])', 'execute'), 'droits';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000f201', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-carte@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a40000-0000-4000-8000-00000000f202', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-carte-dehors@exemple.local', '{"full_name":"[Essai] Dehors"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000f201';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000f202';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000091a0', '[Essai] Carte A', '[Essai] A', '{9986}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000091b0', '[Essai] Carte B', '[Essai] B', '{9986}', '{VD}', true);

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';
-- Chantiers : n, sorte, fin (jours), commune.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select ('00000000-0000-4000-8000-0000000091' || x.n)::uuid, 'vd_camac', '[Essai] carte ' || x.n, x.sorte, 'VD', '[Essai] ' || x.commune, '[Essai] carte ' || x.n,
  case when x.sorte = 'enquete' then (now() at time zone 'Europe/Zurich')::date + x.fin end,
  case when x.sorte = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + make_interval(days => x.fin)) at time zone 'Europe/Zurich' end
from (values
  ('01', 'enquete', 5, 'Peseux'), ('02', 'enquete', 10, 'La Chaux-de-Fonds'), ('03', 'enquete', 3, 'Vevey'),
  ('04', 'enquete', 20, 'Bex'), ('05', 'enquete', -2, 'Close'), ('06', 'enquete', 20, 'Relance'),
  ('07', 'enquete', 20, 'Proposée'), ('08', 'enquete', 20, 'Gagnée'), ('09', 'enquete', 20, 'Groupe'),
  ('10', 'enquete', 20, 'Envoi en cours'), ('11', 'enquete', 20, 'Sans décision'),
  ('21', 'appel_offres', 7, 'Montreux'), ('22', 'appel_offres', 3, 'Déposée'), ('23', 'appel_offres', 30, 'Questions')
) as x(n, sorte, fin, commune);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-0000000091a0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.source_ref like '[Essai] carte %' and p.source_ref <> '[Essai] carte 11';
insert into public.project_company_triage (project_id, company_id, decision, geste, origine) values
  ('00000000-0000-4000-8000-000000009101', '00000000-0000-4000-8000-0000000091b0', 'garder', gen_random_uuid(), 'entreprise');
-- Lettres et offres de A (et une de B).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_email, recipient_name,
  recipient_address, sent_at, send_error, next_action_on, outcome, group_member, ouverte_messagerie_le)
select ('00000000-0000-4000-8000-00000009e1' || x.n)::uuid, ('00000000-0000-4000-8000-0000000091' || x.p)::uuid,
  ('00000000-0000-4000-8000-0000000091' || x.c || '0')::uuid, x.kind, x.status, x.contenu::jsonb, x.canal, x.email,
  case when x.canal = 'courrier' then '[Essai] Bureau' end, case when x.canal = 'courrier' then E'[Essai] Rue 1\n1800 Vevey' end,
  case when x.status = 'envoye' then ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich' end, x.erreur,
  (now() at time zone 'Europe/Zurich')::date + x.relance, x.outcome, x.groupe,
  case when x.ouverte then ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich' end
from (values
  -- n, chantier, entreprise, sorte, statut, contenu, canal, e-mail, erreur, relance (jours), résultat, groupe, ouverte
  ('01', '01', 'a', 'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] O", "email_body": "[Essai] T [à compléter : x]"}', 'email', null, null, null, null, false, false),
  ('02', '02', 'a', 'prise_de_contact', 'pret', '{"email_subject": "[Essai] O", "email_body": "[Essai] T."}', 'email', 'essai@example.invalid', null, null, null, false, false),
  ('03', '03', 'a', 'prise_de_contact', 'pret', '{"cover_letter": "[Essai] Lettre."}', 'courrier', null, null, null, null, false, false),
  ('04', '04', 'a', 'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] O", "email_body": "[Essai] T."}', 'email', 'essai@example.invalid', null, null, null, false, true),
  ('05', '05', 'a', 'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] O", "email_body": "[Essai] T."}', 'email', 'essai@example.invalid', null, null, null, false, false),
  ('06', '06', 'a', 'prise_de_contact', 'envoye', '{}', 'email', 'essai@example.invalid', null, -1, null, false, false),
  ('07', '07', 'a', 'prise_de_contact', 'envoye', '{}', 'email', 'essai@example.invalid', null, 5, null, false, false),
  ('08', '08', 'a', 'prise_de_contact', 'envoye', '{}', 'email', 'essai@example.invalid', null, -3, 'gagne', false, false),
  ('09', '09', 'a', 'prise_de_contact', 'envoye', '{}', 'email', 'essai@example.invalid', null, -3, null, true, false),
  ('10', '10', 'a', 'prise_de_contact', 'envoye', '{}', 'email', 'essai@example.invalid', 'Envoi en cours', null, null, false, false),
  ('11', '11', 'a', 'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] O", "email_body": "[Essai] T."}', 'email', 'essai@example.invalid', null, null, null, false, false),
  ('12', '01', 'b', 'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] O", "email_body": "[Essai] T."}', 'email', 'essai@example.invalid', null, null, null, false, false),
  ('21', '21', 'a', 'offre', 'brouillon', '{"cover_letter": "[Essai] Lettre"}', null, null, null, null, null, false, false),
  ('22', '22', 'a', 'offre', 'brouillon', '{"cover_letter": "[Essai] Lettre"}', null, null, null, 0, null, false, false),
  ('23', '23', 'a', 'offre', 'envoye', '{"cover_letter": "[Essai] Lettre", "questions": ["[Essai] ?"]}', null, 'essai@example.invalid', null, -1, null, false, false)
) as x(n, p, c, kind, status, contenu, canal, email, erreur, relance, outcome, groupe, ouverte);
update public.offer_drafts set depose_le = ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', depose_par = 'simap' where id = '00000000-0000-4000-8000-00000009e122';
insert into public.follow_ups (draft_id, reason, status, subject, body) values
  ('00000000-0000-4000-8000-00000009e107', 'sans_reponse', 'a_valider', '[Essai] Relance', '[Essai] Texte');
-- Le bordereau de Montreux : 3 postes, dont 1 sans prix ; l'attestation d'impôts de A expire avant la remise. Depuis
-- 20261116170000, un chiffrage « chiffré » a sa série gardée (remplissable) et sa lecture, de la même empreinte.
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, postes, lisible, remplissable) values
  ('00000000-0000-4000-8000-00000009a121', '00000000-0000-4000-8000-000000009121',
   'dossier-series/00000000-0000-4000-8000-000000009121/00000000-0000-4000-8000-00000009a121/[Essai] serie.xlsx', '[Essai] serie.xlsx',
   repeat('a', 64), 1000, 'xlsx', 3, true, true);
insert into public.estimates (project_id, company_id, status, positions, serie_id, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-000000009121', '00000000-0000-4000-8000-0000000091a0', 'done',
   '[{"unit_price": 12.5}, {"unit_price": null}, {"unit_price": 40}]', '00000000-0000-4000-8000-00000009a121', repeat('a', 64),
   '{"version": 1}', 'dossier');
insert into public.company_documents (company_id, doc_type, storage_path, file_name, expires_on) values
  ('00000000-0000-4000-8000-0000000091a0', 'impots', '[Essai]/carte-impots.pdf', 'impots.pdf', (now() at time zone 'Europe/Zurich')::date + 3),
  ('00000000-0000-4000-8000-0000000091a0', 'avs', '[Essai]/carte-avs.pdf', 'avs.pdf', (now() at time zone 'Europe/Zurich')::date + 300);

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f201","role":"authenticated"}', true) \g /dev/null

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000091a0';
  b constant uuid := '00000000-0000-4000-8000-0000000091b0';
  v jsonb;
  r record;
begin
  -- Chaque lettre ou offre de A dans sa famille, dans l'ordre d'urgence ; une seule famille par lettre.
  select jsonb_object_agg(famille, ids) into v from (
    select famille, jsonb_agg(right(draft_id::text, 2) order by rang) as ids from public.lettres_et_offres(array[a]) group by famille) x;
  -- 20261117460000 : l'offre 23 (questions parties, relance passée) reste à préparer tant qu'elle n'est pas déposée, et elle
  -- est aussi à relancer (avant : pas à relancer, la relance se perdait). Deux choses à faire, deux familles.
  assert v = '{"lettres_a_relire": ["01", "02"], "est_elle_partie": ["10", "04"], "offres_a_preparer": ["21", "23"],
               "lettres_a_imprimer": ["03"], "a_relancer": ["06", "23", "22", "07"]}'::jsonb, format('familles : %s', v);
  -- Une seule famille par lettre, sauf l'offre à préparer dont la relance est due ou proposée (« offres à préparer » et
  -- « à relancer »).
  assert not exists (select 1 from public.lettres_et_offres(array[a]) x group by x.draft_id
                     having count(*) > 1 and (count(*) > 2 or array_agg(x.famille order by x.famille) <> array['a_relancer', 'offres_a_preparer'])),
    'une seule famille par lettre, sauf une offre à préparer à relancer';
  assert not exists (select 1 from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) in ('05', '08', '09', '11')),
    'ni close, ni gagnée, ni ligne de message commun, ni sans décision';
  -- L'ordre des familles : à relire, est-elle partie, offres, à imprimer, à relancer.
  assert (select string_agg(distinct famille_ordre::text || famille, ',' order by famille_ordre::text || famille) from public.lettres_et_offres(array[a]))
    = '1lettres_a_relire,2est_elle_partie,3offres_a_preparer,4lettres_a_imprimer,5a_relancer', 'ordre des familles';

  -- Ce qui manque à une lettre ; ce qui reste à une offre.
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '01';
  assert r.manque @> array['destinataire', 'trous'] and r.trous = 1 and not r.prete and r.commune = '[Essai] Peseux' and r.nom_court = '[Essai] A',
    format('lettre 01 : %s %s', r.manque, r.trous);
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '02';
  assert r.prete and r.manque = '{}', 'lettre 02 prête';
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '04';
  assert r.ouverte_le is not null and not r.envoi_non_confirme, 'ouverte dans la messagerie';
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '10';
  assert r.envoi_non_confirme, 'envoi non confirmé';
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '21';
  assert r.famille = 'offres_a_preparer' and r.dossier = 'a_deposer' and r.bordereau = 'chiffre' and r.prix_postes = 3
    and r.prix_sans_valeur = 1 and r.pieces_manquantes = 3 and r.pieces = array['impots', 'rc', 'registre_commerce'] and not r.questions_parties
    and r.remise is not null, format('offre 21 : %s %s %s %s %s', r.dossier, r.bordereau, r.prix_sans_valeur, r.pieces_manquantes, r.pieces);
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '23' and famille = 'offres_a_preparer';
  assert r.questions_parties and r.bordereau = 'aucun', 'offre 23 : questions parties, encore à préparer';
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '07';
  assert r.relance_proposee and r.relance_le > (now() at time zone 'Europe/Zurich')::date, 'relance proposée à valider';
  select * into r from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '22';
  assert r.famille = 'a_relancer' and r.depose_le is not null, 'offre déposée, résultat à demander';

  -- Les entreprises choisies : B seule, toutes.
  assert (select string_agg(right(draft_id::text, 2), ',') from public.lettres_et_offres(array[b])) = '12', 'B seule';
  assert (select count(*) from public.lettres_et_offres() where company_id in (a, b)) = (select count(*) from public.lettres_et_offres(array[a, b])),
    'toutes = A et B (pour les essais)';

  -- Le geste change la famille : déposée, l'offre 21 quitte « à préparer » ; « Oui, elle est partie », la lettre 04 quitte
  -- « est-elle partie ? ».
  perform public.offre_deposer('00000000-0000-4000-8000-00000009e121', 'poste');
  assert not exists (select 1 from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '21'), 'offre déposée : plus à préparer';
  update public.offer_drafts set status = 'envoye', sent_at = now(), next_action_on = (now() at time zone 'Europe/Zurich')::date + 10
  where id = '00000000-0000-4000-8000-00000009e104';
  assert not exists (select 1 from public.lettres_et_offres(array[a]) where right(draft_id::text, 2) = '04'), 'partie : plus de question';
end;
$$;

-- Hors de l'équipe : rien.
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f202","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.lettres_et_offres()), 'hors de l''équipe : rien';
end;
$$;

rollback;

\echo 'lettres_et_offres : tous les essais passent'
