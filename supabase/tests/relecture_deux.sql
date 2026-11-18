-- Essais de la migration 20261116190000 (corrections de la seconde relecture) sur la base locale, sans rien y laisser :
-- transaction annulée. Rejoue les essais du relecteur (e1, e3, e5, e7) et chacun de ses points. Entreprises, compte,
-- chantiers, offres, lettres, relances, séries (chemins « [Essai] ») et chiffrages « [Essai] » (code 9994).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/relecture_deux.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a90000-0000-4000-8000-00000000f901', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relecture-deux@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a90000-0000-4000-8000-00000000f901';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000a1a0', '[Essai] Relecture deux A', '[Essai] A', '{9994}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000a1b0', '[Essai] Relecture deux B', '[Essai] B', '{9994}', '{VD}', true);

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';
-- e1 : P1, P2 (offres) ; e5 : P11 à P16 ; e7 : P31 (séries) ; P32 sans délai ; P33 série choisie sans chiffrage.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select x.id::uuid, case when x.kind = 'enquete' then 'vd_camac' else 'simap' end, '[Essai] relecture deux ' || x.n, x.kind, 'VD', 'Nyon',
  '[Essai] relecture deux ' || x.n,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 20 end,
  case when x.kind = 'appel_offres' and x.n <> '32' then ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich' end
from (values ('00000000-0000-4000-8000-00000000a101', '1', 'appel_offres'), ('00000000-0000-4000-8000-00000000a102', '2', 'appel_offres'),
             ('00000000-0000-4000-8000-00000000a111', '11', 'enquete'), ('00000000-0000-4000-8000-00000000a113', '13', 'enquete'),
             ('00000000-0000-4000-8000-00000000a114', '14', 'enquete'), ('00000000-0000-4000-8000-00000000a116', '16', 'enquete'),
             ('00000000-0000-4000-8000-00000000a131', '31', 'appel_offres'), ('00000000-0000-4000-8000-00000000a132', '32', 'appel_offres'),
             ('00000000-0000-4000-8000-00000000a133', '33', 'appel_offres')) as x(id, n, kind);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p::uuid, '00000000-0000-4000-8000-00000000a1a0', 'garder', gen_random_uuid(), 'entreprise'
from unnest(array['00000000-0000-4000-8000-00000000a111', '00000000-0000-4000-8000-00000000a113', '00000000-0000-4000-8000-00000000a114',
                  '00000000-0000-4000-8000-00000000a116', '00000000-0000-4000-8000-00000000a133']) as p;
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, recipient_email, recipient_phone, content, sent_at, sent_via,
  outcome, next_action_on, created_at) values
  ('00000000-0000-4000-8000-0000000af101', '00000000-0000-4000-8000-00000000a101', '00000000-0000-4000-8000-00000000a1a0', 'offre', 'brouillon', null, null, null,
   '{"cover_letter": "[Essai]"}', null, null, null, null, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000af102', '00000000-0000-4000-8000-00000000a102', '00000000-0000-4000-8000-00000000a1a0', 'offre', 'brouillon', null, null, null,
   '{"cover_letter": "[Essai]"}', null, null, null, null, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  -- P13 : « Personne n'a répondu », rappel aujourd'hui ; P14 : partie, relance aujourd'hui ; P16 : e-mail complet, Word à trous.
  ('00000000-0000-4000-8000-0000000af113', '00000000-0000-4000-8000-00000000a113', '00000000-0000-4000-8000-00000000a1a0', 'prise_de_contact', 'pret', 'telephone', null, '000 000 00 00',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', null, null, 'pas_joint', (now() at time zone 'Europe/Zurich')::date, now()),
  ('00000000-0000-4000-8000-0000000af114', '00000000-0000-4000-8000-00000000a114', '00000000-0000-4000-8000-00000000a1a0', 'prise_de_contact', 'envoye', 'email', 'essai@example.invalid', null,
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '9 days') at time zone 'Europe/Zurich', 'app', 'en_attente', (now() at time zone 'Europe/Zurich')::date, ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000af116', '00000000-0000-4000-8000-00000000a116', '00000000-0000-4000-8000-00000000a1a0', 'prise_de_contact', 'pret', 'email', 'essai@example.invalid', null,
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet.", "cover_letter": "Lettre [à compléter : téléphone]"}', null, null, null, null, now()),
  ('00000000-0000-4000-8000-0000000af131', '00000000-0000-4000-8000-00000000a131', '00000000-0000-4000-8000-00000000a1a0', 'offre', 'brouillon', null, null, null,
   '{"cover_letter": "[Essai]"}', null, null, null, null, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000af133', '00000000-0000-4000-8000-00000000a133', '00000000-0000-4000-8000-00000000a1a0', 'offre', 'brouillon', null, null, null,
   '{"cover_letter": "[Essai]"}', null, null, null, null, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich');
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000ad131', '00000000-0000-4000-8000-00000000a131', 'dossier-series/00000000-0000-4000-8000-00000000a131/x/[Essai].xlsx',
   '[Essai].xlsx', repeat('b', 64), 1, 'xlsx', true, true, now()),
  ('00000000-0000-4000-8000-0000000ad132', '00000000-0000-4000-8000-00000000a131', 'dossier-series/00000000-0000-4000-8000-00000000a131/y/[Essai] 2.xlsx',
   '[Essai] 2.xlsx', repeat('c', 64), 1, 'xlsx', true, true, now()),
  ('00000000-0000-4000-8000-0000000ad232', '00000000-0000-4000-8000-00000000a132', 'dossier-series/00000000-0000-4000-8000-00000000a132/x/[Essai].xlsx',
   '[Essai].xlsx', repeat('d', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '200 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000ad233', '00000000-0000-4000-8000-00000000a133', 'dossier-series/00000000-0000-4000-8000-00000000a133/x/[Essai].xlsx',
   '[Essai].xlsx', repeat('e', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '200 days') at time zone 'Europe/Zurich');
insert into public.dossier_series_choix (project_id, company_id, serie_id) values
  ('00000000-0000-4000-8000-00000000a131', '00000000-0000-4000-8000-00000000a1a0', '00000000-0000-4000-8000-0000000ad131'),
  ('00000000-0000-4000-8000-00000000a133', '00000000-0000-4000-8000-00000000a1a0', '00000000-0000-4000-8000-0000000ad233');
insert into public.estimates (id, project_id, company_id, status, file_name, positions, serie_id, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-0000000ae131', '00000000-0000-4000-8000-00000000a131', '00000000-0000-4000-8000-00000000a1a0', 'done', '[Essai].xlsx', '[]',
   '00000000-0000-4000-8000-0000000ad131', repeat('b', 64), '{"version": 1}', 'dossier');
-- Deux attestations déposées au même instant : la datée l'emporte sur la non datée.
insert into public.company_documents (company_id, doc_type, label, storage_path, file_name, expires_on, created_at) values
  ('00000000-0000-4000-8000-00000000a1b0', 'avs', null, '[Essai]/avs-a.pdf', 'avs-a.pdf', null, '2026-11-16 10:00:00+01'),
  ('00000000-0000-4000-8000-00000000a1b0', 'avs', null, '[Essai]/avs-b.pdf', 'avs-b.pdf', (now() at time zone 'Europe/Zurich')::date + 90, '2026-11-16 10:00:00+01');

do $$
begin
  -- e7 : un chemin avec « .. » est refusé.
  begin
    insert into public.dossier_series (project_id, path, name, empreinte, taille, format, lisible, remplissable)
    values ('00000000-0000-4000-8000-00000000a131', 'dossier-series/00000000-0000-4000-8000-00000000a131/../../plans/[Essai].xlsx', '[Essai] 3.xlsx', repeat('f', 64), 1, 'xlsx', true, true);
    assert false, 'chemin avec ..';
  exception when check_violation then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a90000-0000-4000-8000-00000000f901","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- e1 et points 1, 6 : une offre déposée ne perd ni sa décision ni sa ligne.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000a1a0';
  p1 constant uuid := '00000000-0000-4000-8000-00000000a101';
  p2 constant uuid := '00000000-0000-4000-8000-00000000a102';
  g1 jsonb;
  g2 jsonb;
begin
  -- Plus tard, Garder, dépôt, puis Annuler le Garder : refusé (l'entreprise repasserait en « plus tard »).
  g1 := public.tri_decider(p1, array[a], 'plus_tard', null, null, (now() at time zone 'Europe/Zurich')::date + 30);
  g2 := public.tri_decider(p1, array[a], 'garder');
  perform public.offre_deposer('00000000-0000-4000-8000-0000000af101', 'simap');
  begin
    perform public.tri_annuler_geste((g2 ->> 'geste')::uuid);
    assert false, 'annuler un Garder plus ancien que le dépôt';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    -- 20261116200000 : le refus nomme l'entreprise et le chantier.
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'L''offre de [Essai] A est déposée sur le chantier de Nyon : retirez d''abord le dépôt.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  assert (select decision from public.tri_decision_de(p1, a)) = 'garder', 'P1 : toujours Garder';
  -- Garder, dépôt : « Remettre à trier » refusé tant que l'offre est déposée ; permis une fois le dépôt retiré.
  g2 := public.tri_decider(p2, array[a], 'garder');
  perform public.offre_deposer('00000000-0000-4000-8000-0000000af102', 'simap');
  begin
    perform public.tri_retirer_decision(p2, a);
    assert false, 'remettre à trier une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  begin
    perform public.tri_retirer_decision(p2);
    assert false, 'remettre tout le chantier à trier';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    perform public.tri_annuler_geste((g2 ->> 'geste')::uuid);
    assert false, 'annuler le Garder d''une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  perform public.offre_retirer_depot('00000000-0000-4000-8000-0000000af102');
  perform public.tri_retirer_decision(p2, a);
  assert public.tri_a_trier(p2, a), 'P2 : dépôt retiré, remis à trier';

  -- Écritures directes d'un membre : le dépôt ne se vide pas, l'offre déposée ne se supprime pas ni ne s'écarte.
  begin
    update public.offer_drafts set depose_le = null, depose_par = null, depose_manques = null, depose_by = null
    where id = '00000000-0000-4000-8000-0000000af101';
    assert false, 'vider un dépôt par écriture directe';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.offer_drafts set depose_le = ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich' where id = '00000000-0000-4000-8000-0000000af131';
    assert false, 'poser un dépôt par écriture directe';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.offer_drafts where id = '00000000-0000-4000-8000-0000000af101';
    assert false, 'supprimer une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    update public.offer_drafts set status = 'ignore' where id = '00000000-0000-4000-8000-0000000af101';
    assert false, 'écarter une offre déposée';
  exception when check_violation then null;
  end;
  -- Un dépôt daté plus tard aujourd'hui est refusé.
  begin
    perform public.offre_deposer('00000000-0000-4000-8000-0000000af131', 'simap', now() + interval '2 hours');
    assert false, 'dépôt plus tard aujourd''hui';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- =====================================================================================================================
-- e3 et points 3, 7 : le lien à la carte, règle fermée ; les crochets.
do $$
declare
  v jsonb;
begin
  select jsonb_agg(jsonb_build_array(x.n, h.champ_fiche) order by x.n, h.ordre) into v
  from (values
    (1, 'Notre client, basé à [à compléter : localité], souhaite rénover.'),
    (2, 'Votre gérant, M. Favre, est basé à [à compléter : localité].'),
    (3, 'Jusqu''en 2020, nous étions basés à [à compléter : localité].'),
    (4, 'Vous pouvez nous joindre sur le chantier au [à compléter : téléphone].'),
    (5, 'Pourriez-vous nous communiquer votre e-mail : [à compléter]'),
    (6, 'Le maître d''ouvrage est établi à [à compléter : localité].'),
    (7, 'Notre entreprise interviendra à [à compléter : localité] dès mars.'),
    (8, 'Merci de nous contacter pour nous indiquer l''adresse du chantier : [à compléter : adresse]'),
    (9, 'Nous restons à votre disposition pour visiter la parcelle au [à compléter : adresse].'),
    (10, 'Votre architecte, installé à [à compléter : ville], nous a transmis les plans.'),
    (11, 'Le directeur de l''entreprise générale, à [à compléter : localité], nous a écrit.'),
    (12, 'Nous pouvons être contactés par votre bureau, dont le numéro est le [à compléter : téléphone].'),
    (13, 'Contactez-nous au [à compléter : téléphone].'),
    (14, 'Notre entreprise, basée à [à compléter : localité], intervient.'),
    (15, 'Nous sommes heureux de votre projet ; votre villa située à [à compléter : localité] nous plaît, contactez-nous.'),
    (16, 'Nous restons à votre disposition. Le chantier est au [à compléter : adresse].'),
    (21, 'Entreprise de carrelage basée à [à compléter : localité], nous intervenons.'),
    (22, 'L''entreprise générale basée à [à compléter : localité] coordonne.'),
    (23, 'Votre entreprise basée à [à compléter : localité] est connue.'),
    (24, 'Une entreprise concurrente basée à [à compléter : localité] a répondu.'),
    (25, 'Nous sommes basés à [à compléter : localité].'),
    (26, 'Nous sommes une entreprise familiale établie à [à compléter : localité].'),
    (27, 'MS Exemple et Fils, basée à [à compléter], intervient.'),
    (28, 'Vous pouvez nous joindre au [à compléter : téléphone].'),
    (29, 'Notre société est établie à [à compléter : localité].'),
    (30, 'Nous écrire à [à compléter : e-mail] ; notre téléphone : [à compléter : téléphone] ; notre adresse : [à compléter : adresse].'),
    (31, 'Objet du chantier à [à compléter : localité], votre villa.')
  ) x(n, t)
  cross join lateral public.content_holes(jsonb_build_object('email_subject', 'Notre entreprise basée à [à compléter : localité]',
    'email_body', E'Madame, Monsieur,\n\n' || x.t), 'prise_de_contact', 'email', array['MS Exemple et Fils'],
    -- 20261116200000 : le métier de l'entreprise de la lettre (« Entreprise de carrelage basée à »).
    'Pose de carrelage sols et murs') h
  where h.champ = 'email_body';
  assert v = '[[1, null], [2, null], [3, null], [4, null], [5, null], [6, null], [7, null], [8, null], [9, null], [10, null], [11, null],
    [12, null], [13, null], [14, "localite"], [15, null], [16, null], [21, "localite"], [22, null], [23, null], [24, null],
    [25, "localite"], [26, "localite"], [27, "localite"], [28, "telephone"], [29, "localite"], [30, "email"], [30, "telephone"],
    [30, "adresse"], [31, null]]'::jsonb, format('lien : %s', v);
  -- Jamais dans l'objet, même avec la tournure.
  assert (select h.champ_fiche is null and h.zone = 'objet' from public.content_holes(
    '{"email_subject": "Notre entreprise basée à [à compléter : localité]", "email_body": "x"}', 'prise_de_contact', 'email') h), 'objet';

  -- Les crochets : comptés ou non.
  select jsonb_object_agg(x.n, (select count(*) from public.content_holes(jsonb_build_object('email_subject', 'x', 'email_body', E'Bonjour,\n\n' || x.t),
    'prise_de_contact', 'email') h)) into v
  from (values ('01', '[Essai] Titre'), ('02', 'Il écrit [sic] ceci'), ('03', 'Voir [1] et [2, 3]'), ('04', 'Soumission [Lot 3] CFC 211'),
    ('05', '[[Téléphone]]'), ('06', '[non fermé ici'), ('07', E'[sur deux\nlignes]'), ('08', '[ ] vide'), ('09', '[Nom, fonction, téléphone – à compléter]'),
    ('10', '« les travaux […] sont »'), ('11', '[ESSAI 2]'), ('12', 'Voir [art. 22 LMP]'), ('13', '[à compléter'), ('14', 'Lien [ici](https://x.ch)'),
    ('15', '[Signature]'), ('16', '[...] et [ … ]')) x(n, t);
  assert v = '{"01": 0, "02": 0, "03": 0, "04": 1, "05": 1, "06": 1, "07": 1, "08": 0, "09": 1, "10": 0, "11": 1, "12": 1, "13": 1, "14": 0,
               "15": 1, "16": 0}'::jsonb, format('crochets : %s', v);
  -- « [Signature] » : un passage relié à rien.
  assert (select h.champ_fiche is null from public.content_holes(E'{"email_subject": "x", "email_body": "Texte.\\n\\nCordialement,\\n[Signature]"}',
    'prise_de_contact', 'email') h), '[Signature] : relié à rien';
  -- draft_readiness compte comme content_holes.
  assert not exists (select 1 from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r
    where r.holes <> (select count(*) from public.draft_holes(r.draft_id))), 'draft_readiness = draft_holes';
end;
$$;

-- =====================================================================================================================
-- e5 et points 4, 5 : prête et à trous ; « Personne n'a répondu » dans le rail comme sur l'accueil.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000a1a0';
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
  r record;
  c jsonb;
begin
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-0000000af116');
  assert r.holes = 1 and r.holes_depart = 0 and r.sendable, format('P16 : %s', row_to_json(r));
  -- Une lettre n'est jamais à la fois prête et à trous ; day_counts compte les prêtes comme draft_readiness (20261117556000 :
  -- plus de drafts_holes).
  c := public.day_counts(aujourdhui, a);
  assert (c ->> 'drafts_letters_ready')::int = (select count(*) from public.draft_readiness(aujourdhui) x where x.company_id = a and x.letter_ready)
    and not exists (select 1 from public.draft_readiness(aujourdhui) x where x.company_id = a and x.letter_ready and x.holes_depart > 0)
    and not c ? 'drafts_holes',
    format('day_counts : %s', c);
  -- P13 « Personne n'a répondu » : rappel à faire (liste relances, à sa date), pas à relire ; l'accueil dit pareil.
  select x.sous_etat, x.listes, x.relance_on into r from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-00000000a113';
  assert r.sous_etat = 'a_rappeler' and r.listes @> array['relances'] and not (r.listes @> array['a_relire']) and r.relance_on = aujourdhui,
    format('rail P13 : %s %s %s', r.sous_etat, r.listes, r.relance_on);
  assert (select array_agg(x.famille || '/' || coalesce(x.relance_sorte, '-')) from public.lettres_et_offres(array[a]) x
          where x.project_id = '00000000-0000-4000-8000-00000000a113') = array['a_relancer/rappel'], 'accueil P13 : à rappeler';
  -- Même liste d'un écran à l'autre : les relances dues des lettres, dans le rail et sur l'accueil.
  assert (select array_agg(x.project_id order by x.project_id) from public.chantiers_rail(array[a]) x
          where x.listes @> array['relances'] and x.project_id in (select project_id from public.offer_drafts where company_id = a and kind = 'prise_de_contact'))
    = (select array_agg(x.project_id order by x.project_id) from public.lettres_et_offres(array[a]) x where x.famille = 'a_relancer' and x.kind = 'prise_de_contact'),
    'rail = accueil pour les relances';
end;
$$;

-- =====================================================================================================================
-- e7 et point 6 : le chiffrage et les séries d'une offre déposée.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000a1a0';
begin
  perform public.offre_deposer('00000000-0000-4000-8000-0000000af131', 'simap');
  begin
    update public.estimates set serie_id = '00000000-0000-4000-8000-0000000ad132' where id = '00000000-0000-4000-8000-0000000ae131';
    assert false, 'repointer la série d''une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    delete from public.estimates where id = '00000000-0000-4000-8000-0000000ae131';
    assert false, 'supprimer le chiffrage d''une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    delete from public.offer_drafts where id = '00000000-0000-4000-8000-0000000af131';
    assert false, 'supprimer l''offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    insert into public.dossier_series (project_id, path, name, empreinte, taille, format, lisible, raison)
    values ('00000000-0000-4000-8000-00000000a131', 'dossier-series/00000000-0000-4000-8000-00000000a131/z/[Essai] z.pdf', '[Essai] z.pdf', repeat('9', 64), 1, 'pdf', false, 'x');
    assert false, 'membre : écrire une série';
  exception when insufficient_privilege then null;
  end;
  -- Deux attestations au même instant : la plus longtemps valable l'emporte.
  assert (select x.fichier from public.attestations_de('00000000-0000-4000-8000-00000000a1b0') x where x.sorte = 'avs') = 'avs-b.pdf', 'attestations : départage';
end;
$$;

reset role;
do $$
begin
  -- Un ancien chiffrage repris sans série : « Relancez le chiffrage de ce bordereau. »
  insert into public.estimates (project_id, company_id, status, file_name, positions, source_empreinte, lecture)
  values ('00000000-0000-4000-8000-00000000a133', '00000000-0000-4000-8000-00000000a1a0', 'done', '[Essai].xlsx', '[{"unit_price": 1}]', repeat('7', 64), '{"version": 1}');
  -- Le nettoyage du matin : ni la série choisie de P33 (offre en préparation), ni celle de P32 (sans délai connu).
  set local role service_role;
  assert not exists (select 1 from public.dossier_series_a_nettoyer() n
                     where n.id in ('00000000-0000-4000-8000-0000000ad232', '00000000-0000-4000-8000-0000000ad233')), 'nettoyage : épargnées';
  reset role;
  -- Une série supprimée en cascade (par le serveur) : serie_id d'une offre déposée passe à vide ; le chantier supprimé emporte
  -- offre et chiffrage.
  delete from public.dossier_series where id = '00000000-0000-4000-8000-0000000ad131';
  assert (select serie_id is null from public.estimates where id = '00000000-0000-4000-8000-0000000ae131'), 'cascade de la série';
  delete from public.projects where id = '00000000-0000-4000-8000-00000000a131';
  assert not exists (select 1 from public.offer_drafts where id = '00000000-0000-4000-8000-0000000af131'), 'cascade du chantier';
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a90000-0000-4000-8000-00000000f901","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000a1a0';
begin
  assert (select x.bordereau || ' / ' || x.bordereau_raison from public.lettres_et_offres(array[a]) x
          where x.project_id = '00000000-0000-4000-8000-00000000a133') = 'a_relancer / Relancez le chiffrage de ce bordereau.', 'reprise sans série';
end;
$$;

-- =====================================================================================================================
-- Point 8 : une relance réservée (« Envoi en cours ») n'est pas partie.
reset role;
insert into public.follow_ups (id, draft_id, reason, status, subject, body, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000a0f14', '00000000-0000-4000-8000-0000000af114', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', now(), 'Envoi en cours');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a90000-0000-4000-8000-00000000f901","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000a1a0';
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
begin
  assert (select array_agg(x.famille || '/' || coalesce(x.partie_sorte, '-')) from public.lettres_et_offres(array[a]) x
          where x.project_id = '00000000-0000-4000-8000-00000000a114') = array['est_elle_partie/relance'], 'relance réservée : est-elle partie ?';
  -- 20261117556000 : day_counts ne compte plus les relances parties (done_followups_sent) ; lettres_et_offres le dit.
  assert not (public.day_counts(aujourdhui, a) ? 'done_followups_sent'), 'day_counts : plus de done_followups_sent';
end;
$$;
reset role;
do $$
begin
  -- La tâche du matin ne la recrée pas (une relance par lettre et par motif, quel que soit son état).
  begin
    insert into public.follow_ups (draft_id, reason, status, subject, body) values ('00000000-0000-4000-8000-0000000af114', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]');
    assert false, 'relance recréée';
  exception when unique_violation then null;
  end;
  -- Confirmée : partie aujourd'hui, plus dans « Est-elle partie ? ».
  update public.follow_ups set send_error = null where id = '00000000-0000-4000-8000-0000000a0f14';
  assert (select f.sent_at is not null and f.send_error is null from public.follow_ups f where f.id = '00000000-0000-4000-8000-0000000a0f14'), 'confirmée : partie';
  assert not exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000a1a0'::uuid]) x
                     where x.project_id = '00000000-0000-4000-8000-00000000a114' and x.famille = 'est_elle_partie'), 'confirmée : plus à confirmer';
end;
$$;

rollback;

\echo 'relecture_deux : tous les essais passent'
