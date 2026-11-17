-- Essais de la migration 20261116150000 (les corrections de la relecture du lot 4) sur la base locale, sans rien y
-- laisser : transaction annulée. Chaque scénario du relecteur est rejoué. Entreprises, compte, chantiers, offres,
-- lettres et attestations « [Essai] » (code 9989, chemins de fichiers « [Essai] »).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/corrections_de_la_relecture.sql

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
  ('e5a50000-0000-4000-8000-00000000f501', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relecture@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a50000-0000-4000-8000-00000000f501';
-- A et B : l'offre déposée ; C : les attestations ; D : « Est-elle partie ? ».
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000095a0', '[Essai] Relecture A', '[Essai] A', '{9989}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000095b0', '[Essai] Relecture B', '[Essai] B', '{9989}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000095c0', '[Essai] Relecture C', '[Essai] C', '{9989}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000095d0', '[Essai] Relecture D', '[Essai] D', '{9989}', '{VD}', true);
-- P1 : un appel d'offres que personne n'a trié ; P2 et P3 : deux remises pour C (dans 21 et 91 jours) ; P4 et P5 : deux enquêtes.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, inquiry_end)
select x.id::uuid, 'simap', '[Essai] relecture ' || x.n, x.kind, 'VD', 'Nyon', '[Essai] relecture ' || x.n,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich')::date + x.jours + time '12:00') at time zone 'Europe/Zurich' end,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + x.jours end
from (values
  ('00000000-0000-4000-8000-000000009501', '1', 'appel_offres', 20),
  ('00000000-0000-4000-8000-000000009502', '2', 'appel_offres', 21),
  ('00000000-0000-4000-8000-000000009503', '3', 'appel_offres', 91),
  ('00000000-0000-4000-8000-000000009504', '4', 'enquete', 20),
  ('00000000-0000-4000-8000-000000009505', '5', 'enquete', 20)) as x(id, n, kind, jours);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select x.p::uuid, x.c::uuid, 'garder', gen_random_uuid(), 'entreprise'
from (values ('00000000-0000-4000-8000-000000009502', '00000000-0000-4000-8000-0000000095c0'),
             ('00000000-0000-4000-8000-000000009503', '00000000-0000-4000-8000-0000000095c0'),
             ('00000000-0000-4000-8000-000000009504', '00000000-0000-4000-8000-0000000095d0'),
             ('00000000-0000-4000-8000-000000009505', '00000000-0000-4000-8000-0000000095d0')) as x(p, c);
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_email, created_at) values
  ('00000000-0000-4000-8000-00000009e501', '00000000-0000-4000-8000-000000009501', '00000000-0000-4000-8000-0000000095a0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai] Offre A"}', null, null, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-00000009e502', '00000000-0000-4000-8000-000000009501', '00000000-0000-4000-8000-0000000095b0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai] Offre B"}', null, null, now()),
  ('00000000-0000-4000-8000-00000009e503', '00000000-0000-4000-8000-000000009502', '00000000-0000-4000-8000-0000000095c0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai] Offre C 2"}', null, null, now()),
  ('00000000-0000-4000-8000-00000009e504', '00000000-0000-4000-8000-000000009503', '00000000-0000-4000-8000-0000000095c0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai] Offre C 3"}', null, null, now()),
  ('00000000-0000-4000-8000-00000009e505', '00000000-0000-4000-8000-000000009504', '00000000-0000-4000-8000-0000000095d0', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'email', 'essai@example.invalid', now());
-- Une lettre par la poste qui porte une marque « ouverte dans ma messagerie » d'avant (écrite directement).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_name, recipient_address, ouverte_messagerie_le) values
  ('00000000-0000-4000-8000-00000009e506', '00000000-0000-4000-8000-000000009505', '00000000-0000-4000-8000-0000000095d0', 'prise_de_contact', 'pret',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte.", "cover_letter": "[Essai] Lettre."}', 'courrier', '[Essai] Destinataire',
   '[Essai] Rue 1, 1260 Nyon', now() - interval '1 hour');
-- C : impôts valables 55 jours ; AVS : une ancienne sans date (déposée il y a 400 jours), une nouvelle datée (100 jours) ;
-- RC : une ancienne datée (10 jours, déposée il y a 300 jours), une nouvelle sans date.
insert into public.company_documents (company_id, doc_type, label, storage_path, file_name, expires_on, created_at) values
  ('00000000-0000-4000-8000-0000000095c0', 'impots', null, '[Essai]/impots.pdf', 'impots.pdf', (now() at time zone 'Europe/Zurich')::date + 55, ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000095c0', 'avs', null, '[Essai]/avs-ancienne.pdf', 'avs-ancienne.pdf', null, ((now() at time zone 'Europe/Zurich') - interval '400 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000095c0', 'avs', null, '[Essai]/avs.pdf', 'avs.pdf', (now() at time zone 'Europe/Zurich')::date + 100, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000095c0', 'rc', null, '[Essai]/rc-ancienne.pdf', 'rc-ancienne.pdf', (now() at time zone 'Europe/Zurich')::date + 10, ((now() at time zone 'Europe/Zurich') - interval '300 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000095c0', 'rc', null, '[Essai]/rc.pdf', 'rc.pdf', null, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a50000-0000-4000-8000-00000000f501","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- 1. Une offre déposée : « Garder » (origine depot), hors de Nouveau, jamais écartée.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  b constant uuid := '00000000-0000-4000-8000-0000000095b0';
  p1 constant uuid := '00000000-0000-4000-8000-000000009501';
  oa constant uuid := '00000000-0000-4000-8000-00000009e501';
  ob constant uuid := '00000000-0000-4000-8000-00000009e502';
  j jsonb;
  g uuid;
begin
  assert public.tri_a_trier(p1, a) and public.tri_a_trier(p1, b), 'avant : P1 à trier pour A et B';

  -- Déposée sans décision : « Garder » est écrit pour A seule, par le chemin du Tri (résumé du chantier compris).
  j := public.offre_deposer(oa, 'simap', null, '{"prix": 2}');
  assert (j ->> 'garde_ecrite')::boolean and not (j ->> 'deja')::boolean, format('dépôt : %s', j);
  select l.geste into g from public.project_company_triage l
  where l.project_id = p1 and l.company_id = a and l.decision = 'garder' and l.origine = 'depot' and l.decided_by = 'e5a50000-0000-4000-8000-00000000f501';
  assert g is not null, 'dépôt : « Garder » pour A, origine depot';
  assert (select t.decision = 'garder' and t.company_ids = array[a] from public.project_triage t where t.project_id = p1), 'dépôt : résumé du chantier';
  assert not public.tri_a_trier(p1, a) and public.tri_a_trier(p1, b), 'dépôt : P1 hors de Nouveau pour A seule';
  assert not exists (select 1 from public.nouveaux_par_entreprise n where n.project_id = p1 and n.company_id = a), 'dépôt : vue Nouveau';

  -- Écarter ou reporter A : refusé, rien n'est écrit.
  begin
    perform public.tri_decider(p1, array[a], 'ecarter', 'trop_loin');
    assert false, 'écarter une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  begin
    perform public.tri_decider(p1, array[a, b], 'plus_tard', null, null, (now() at time zone 'Europe/Zurich')::date + 10);
    assert false, 'reporter une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  assert (select status from public.offer_drafts where id = ob) = 'brouillon', 'refus : rien d''écrit pour B non plus';
  -- « Pour celles qui n'ont pas décidé » : A est laissée, son offre reste ; B est écartée, une offre annoncée, une touchée.
  j := public.tri_decider(p1, array[a, b], 'ecarter', 'trop_loin', null, null, false, true);
  assert j -> 'ecrites' = to_jsonb(array[b]) and j -> 'laissees' = to_jsonb(array[a]), format('sans écraser : %s', j);
  assert (j -> 'lignes' -> 0 ->> 'brouillons_ecartes')::int = 1
    and (select count(*) from public.offer_drafts where project_id = p1 and status = 'ignore') = 1, 'nombre annoncé = lignes touchées';
  assert (select status from public.offer_drafts where id = oa) = 'brouillon'
    and (select decision from public.project_company_triage where project_id = p1 and company_id = a) = 'garder', 'A : intacte';
  -- Écarter sous une note : ses cibles sont lues dans nouveaux_par_entreprise (vérifié plus haut) ; P1 n'en est pas pour A.
  -- Le « Garder » du dépôt ne s'annule pas comme un geste.
  begin
    perform public.tri_annuler_geste(g);
    assert false, 'annuler le geste du dépôt';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;

  -- Mineurs : redéposer sans p_manques garde ce qui manquait (et n'écrit pas « Garder » une seconde fois) ; la date va du
  -- jour de création de l'offre (il y a 5 jours) à aujourd'hui.
  j := public.offre_deposer(oa, 'poste', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich');
  assert (j ->> 'deja')::boolean and not (j ->> 'garde_ecrite')::boolean and j -> 'depose_manques' = '{"prix": 2}'
    and (select depose_manques from public.offer_drafts where id = oa) = '{"prix": 2}', format('redépôt : %s', j);
  assert (select geste from public.project_company_triage where project_id = p1 and company_id = a) = g, 'redépôt : même décision';
  begin
    perform public.offre_deposer(oa, 'poste', ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich');
    assert false, 'dépôt avant la création';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.offre_deposer(oa, 'poste', ((now() at time zone 'Europe/Zurich') + interval '1 day') at time zone 'Europe/Zurich');
    assert false, 'dépôt demain';
  exception when invalid_parameter_value then null;
  end;
  -- Aucune date de relance posée par le dépôt.
  assert (select next_action_on is null from public.offer_drafts where id = oa), 'pas de date de relance';

  -- Retirer le dépôt : refusé quand un résultat est noté ; permis sinon, et la décision « Garder » reste.
  update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now() where id = oa;
  begin
    perform public.offre_retirer_depot(oa);
    assert false, 'retirer avec un résultat';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'Un résultat est noté pour cette offre : retirez-le d''abord.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  update public.offer_drafts set outcome = 'en_attente' where id = oa;
  perform public.offre_retirer_depot(oa);
  assert (select depose_le is null from public.offer_drafts where id = oa)
    and (select geste from public.project_company_triage where project_id = p1 and company_id = a) = g
    and not public.tri_a_trier(p1, a), 'retiré : « Garder » reste';
  -- « Remettre à trier » défait la décision : P1 revient dans Nouveau pour A.
  perform public.tri_retirer_decision(p1, a);
  assert public.tri_a_trier(p1, a), 'remis à trier';
  -- Déposée quand A a déjà « Garder » : rien n'est réécrit.
  perform public.tri_decider(p1, array[a], 'garder');
  j := public.offre_deposer(oa, 'simap');
  assert not (j ->> 'garde_ecrite')::boolean
    and (select origine from public.project_company_triage where project_id = p1 and company_id = a) = 'entreprise', 'déjà gardé';
end;
$$;

-- =====================================================================================================================
-- 2 et 3. Les attestations de C : la dernière déposée est en vigueur ; la première offre touchée.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000095c0';
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
  v jsonb;
begin
  select jsonb_object_agg(x.sorte, jsonb_build_array(x.etat, x.jours, x.fichier)) into v from public.attestations_de(c) x where x.ordre <= 4;
  assert v = jsonb_build_object('avs', jsonb_build_array('prete', 100, 'avs.pdf'), 'impots', jsonb_build_array('prete', 55, 'impots.pdf'),
    'rc', jsonb_build_array('prete_sans_date', null, 'rc.pdf'), 'registre_commerce', jsonb_build_array('manque', null, null)),
    format('en vigueur : %s', v);
  -- À la remise de P3 (dans 91 jours) : impôts à renouveler, AVS à renouveler aussi pas (100 jours).
  assert (select x.etat from public.attestations_de(c, aujourdhui + 91) x where x.sorte = 'impots') = 'a_renouveler'
    and (select x.etat from public.attestations_de(c, aujourdhui + 91) x where x.sorte = 'avs') = 'prete', 'à la remise de P3';

  -- Les impôts (valables 55 jours) : la première offre dont la remise tombe après, P3 (pas P2, dans 21 jours) ; rien d'autre.
  select jsonb_agg(jsonb_build_array(x.sorte, x.raison, x.jours, x.offre_project_id) order by x.sorte) into v
  from public.attestations_a_renouveler(array[c]) x;
  assert v = jsonb_build_array(jsonb_build_array('impots', 'avant_une_offre', 55, '00000000-0000-4000-8000-000000009503')),
    format('à renouveler : %s', v);

  -- Les pièces de chaque offre : celles qui manquent ou seront à renouveler à la remise (une RC sans date n'en est pas).
  select jsonb_object_agg(x.project_id, x.pieces) into v from public.lettres_et_offres(array[c]) x where x.famille = 'offres_a_preparer';
  assert v = jsonb_build_object('00000000-0000-4000-8000-000000009502', jsonb_build_array('registre_commerce'),
    '00000000-0000-4000-8000-000000009503', jsonb_build_array('impots', 'registre_commerce')), format('pièces : %s', v);
end;
$$;

-- =====================================================================================================================
-- 4. Les trous : zones et lien à la carte.
do $$
declare
  v jsonb;
begin
  select jsonb_agg(jsonb_build_array(x.n, h.zone, coalesce(h.libelle, '∅'), h.champ_fiche) order by x.n, h.ordre) into v
  from (values
    -- Jamais de lien dans l'objet.
    (1, '{"cover_letter": "Objet : Mise à l''enquête n° 45 à [à compléter : localité]\n\nMadame, Monsieur,\n\nTexte."}'),
    -- Le chantier, pas l'entreprise : pas de lien.
    (2, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nNous avons vu votre villa à [à compléter : localité]."}'),
    (3, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nLes travaux à [à compléter : localité] commencent."}'),
    (4, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nRendez-vous sur place à [à compléter : localité]."}'),
    (5, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nLe chantier de votre maison, rue du Lac 12, à [à compléter : localité]."}'),
    (6, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nNous pouvons joindre le maître d''ouvrage, M. Dupont, au [à compléter : téléphone]."}'),
    -- L'entreprise : lien.
    (7, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nNotre entreprise, basée à [à compléter : localité], intervient."}'),
    (8, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nVous pouvez nous joindre au [à compléter : téléphone]."}'),
    -- La formule d'appel « Monsieur le Syndic, » ferme l'objet ; la signature est libre.
    (9, '{"cover_letter": "Objet : chantier\n\nMonsieur le Syndic,\n\nVotre immeuble [à compléter : adresse] est noté.\n\nCordialement,\n[à compléter : adresse]"}'),
    -- « Bonjour Monsieur Martin, » sur la ligne d'objet ; « situé à l'adresse » n'est pas un e-mail.
    (10, '{"cover_letter": "Objet : x Bonjour Monsieur Martin, votre projet situé à l''adresse [à compléter] nous intéresse."}'),
    -- Un « P.-S. » après la signature est du corps.
    (11, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nTexte.\n\nMeilleures salutations.\n[à compléter : signataire]\n\nP.-S. : le chantier est à [à compléter : adresse]."}'),
    -- La signature commence après la dernière formule de politesse.
    (12, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nAvec nos cordiales salutations pour ce beau projet [à compléter : adresse], nous revenons vers vous.\n\nCordialement,\n[à compléter : ville]"}'),
    -- La raison sociale est reliée partout hors de l'objet ; le libellé d'un trou voisin n'est pas un signe.
    (13, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nLe chantier : [à compléter : localité].\n\n[à compléter : raison sociale]"}'),
    (14, '{"email_subject": "x", "email_body": "Madame, Monsieur,\n\nLe [à compléter : téléphone de l''entreprise] et la commune de [à compléter : localité]."}')
  ) x(n, c)
  cross join lateral public.content_holes(x.c::jsonb, 'prise_de_contact') h;
  assert v = '[[1, "objet", "localité", null], [2, "corps", "localité", null], [3, "corps", "localité", null],
    [4, "corps", "localité", null], [5, "corps", "localité", null], [6, "corps", "téléphone", null],
    [7, "corps", "localité", "localite"], [8, "corps", "téléphone", "telephone"],
    [9, "corps", "adresse", null], [9, "signature", "adresse", "adresse"], [10, "corps", "∅", null],
    [11, "signature", "signataire", "signataire"], [11, "corps", "adresse", null],
    [12, "corps", "adresse", null], [12, "signature", "ville", "localite"],
    [13, "corps", "localité", null], [13, "corps", "raison sociale", "raison_sociale"],
    [14, "corps", "téléphone de l''entreprise", "telephone"], [14, "corps", "localité", null]]'::jsonb, format('trous : %s', v);
end;
$$;

-- =====================================================================================================================
-- 5. « Est-elle partie ? » : seulement une lettre encore par e-mail.
do $$
declare
  d constant uuid := '00000000-0000-4000-8000-0000000095d0';
  l1 constant uuid := '00000000-0000-4000-8000-00000009e505';
  l2 constant uuid := '00000000-0000-4000-8000-00000009e506';
begin
  -- La lettre par la poste à la marque d'avant : ignorée (pas dans « Est-elle partie ? », à imprimer, sans « ouverte »).
  assert not exists (select 1 from public.lettres_et_offres(array[d]) x where x.draft_id = l2 and x.famille = 'est_elle_partie'),
    'par la poste : pas « Est-elle partie ? »';
  assert (select array_agg(x.famille) from public.lettres_et_offres(array[d]) x where x.draft_id = l2) = array['lettres_a_imprimer']
    and (select bool_and(x.ouverte_le is null) from public.lettres_et_offres(array[d]) x where x.draft_id = l2), 'par la poste : à imprimer';
  begin
    perform public.lettre_ouverte_messagerie(l2);
    assert false, 'ouvrir dans la messagerie une lettre par la poste';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'Cette lettre ne part pas par e-mail.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  -- Par e-mail : ouverte, elle est dans « Est-elle partie ? » ; passée à la poste, la marque s'efface.
  perform public.lettre_ouverte_messagerie(l1);
  assert exists (select 1 from public.lettres_et_offres(array[d]) x where x.draft_id = l1 and x.famille = 'est_elle_partie' and x.ouverte_le is not null),
    'par e-mail : « Est-elle partie ? »';
  update public.offer_drafts set channel = 'courrier' where id = l1;
  assert (select ouverte_messagerie_le is null from public.offer_drafts where id = l1)
    and not exists (select 1 from public.lettres_et_offres(array[d]) x where x.draft_id = l1 and x.famille = 'est_elle_partie'),
    'passée à la poste : marque effacée';
  -- Retirer la marque reste permis.
  perform public.lettre_ouverte_messagerie(l2, false);
  assert (select ouverte_messagerie_le is null from public.offer_drafts where id = l2), 'marque retirée';
end;
$$;

-- =====================================================================================================================
-- 5 (suite). La trace des reports de la carte a une taille limite ; l'origine depot ne va qu'avec une entreprise.
reset role;
do $$
begin
  begin
    update public.offer_drafts set repris_de_la_carte = (select jsonb_agg(jsonb_build_object('champ', 'telephone')) from generate_series(1, 201))
    where id = '00000000-0000-4000-8000-00000009e505';
    assert false, 'trace : 201 éléments';
  exception when check_violation then null;
  end;
  begin
    update public.offer_drafts set repris_de_la_carte = jsonb_build_array(jsonb_build_object('valeur', repeat('x', 70000)))
    where id = '00000000-0000-4000-8000-00000009e505';
    assert false, 'trace : trop longue';
  exception when check_violation then null;
  end;
  update public.offer_drafts set repris_de_la_carte = (select jsonb_agg(jsonb_build_object('champ', 'telephone')) from generate_series(1, 200))
  where id = '00000000-0000-4000-8000-00000009e505';
  -- L'offre de A est déposée : aucun chemin ne l'écarte (« Écarter ce brouillon » écrit directement status = ignore).
  assert (select depose_le is not null from public.offer_drafts where id = '00000000-0000-4000-8000-00000009e501'), 'A : déposée';
  begin
    update public.offer_drafts set status = 'ignore' where id = '00000000-0000-4000-8000-00000009e501';
    assert false, 'écarter directement une offre déposée';
  exception when check_violation then null;
  end;
  begin
    insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
    values ('00000000-0000-4000-8000-000000009504', null, 'garder', gen_random_uuid(), 'depot');
    assert false, 'depot sans entreprise';
  exception when check_violation then null;
  end;
end;
$$;

rollback;

\echo 'corrections_de_la_relecture : tous les essais passent'
