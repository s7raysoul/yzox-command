-- Essais de la migration 20261116200000 (troisième relecture, confirmation du bordereau, « jamais touchée ») sur la base
-- locale, sans rien y laisser : transaction annulée. Rejoue les essais du relecteur (t1, t4, t5, t7, t9) et chacun de ses
-- points. Entreprises, comptes, chantiers, lettres, offres, devis, relances et chiffrages « [Essai] » (code 9997).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/relecture_trois.sql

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
  ('e5aa0000-0000-4000-8000-00000000fa01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relecture-trois@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5aa0000-0000-4000-8000-00000000fa02', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relecture-trois-2@exemple.local', '{"full_name":"[Essai] Déposant"}');
update public.profiles set role = 'membre' where id in ('e5aa0000-0000-4000-8000-00000000fa01', 'e5aa0000-0000-4000-8000-00000000fa02');
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000b1a0', '[Essai] Relecture trois A', '[Essai] A3', '{9997}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000b1b0', '[Essai] Relecture trois B', '[Essai] B3', '{9997}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000b1c0', '[Essai] Relecture trois C', '[Essai] C3', '{9997}', '{VD}', true);
-- P1, P2 : t1 (offre déposée) ; P5 : lettre partie, relance réservée ; P6 : un écart à défaire ; P7 : bordereau.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select x.id::uuid, case when x.kind = 'enquete' then 'vd_camac' else 'simap' end, '[Essai] relecture trois ' || x.n, x.kind, 'VD', 'Nyon',
  '[Essai] relecture trois ' || x.n,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 20 end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich' end
from (values ('00000000-0000-4000-8000-00000000b101', '1', 'appel_offres'), ('00000000-0000-4000-8000-00000000b102', '2', 'appel_offres'),
             ('00000000-0000-4000-8000-00000000b105', '5', 'enquete'), ('00000000-0000-4000-8000-00000000b106', '6', 'enquete'),
             ('00000000-0000-4000-8000-00000000b107', '7', 'appel_offres')) as x(id, n, kind);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine) values
  ('00000000-0000-4000-8000-00000000b105', '00000000-0000-4000-8000-00000000b1a0', 'garder', gen_random_uuid(), 'entreprise');
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, recipient_email, content, sent_at, sent_via, outcome,
  next_action_on, created_at) values
  ('00000000-0000-4000-8000-0000000bf101', '00000000-0000-4000-8000-00000000b101', '00000000-0000-4000-8000-00000000b1a0', 'offre', 'brouillon', null, null,
   '{"cover_letter": "[Essai]"}', null, null, null, null, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000bf102', '00000000-0000-4000-8000-00000000b101', '00000000-0000-4000-8000-00000000b1b0', 'offre', 'brouillon', null, null,
   '{"cover_letter": "[Essai] B"}', null, null, null, null, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000bf105', '00000000-0000-4000-8000-00000000b105', '00000000-0000-4000-8000-00000000b1a0', 'prise_de_contact', 'envoye', 'email',
   'essai@example.invalid', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '9 days') at time zone 'Europe/Zurich', 'app', 'en_attente',
   (now() at time zone 'Europe/Zurich')::date, ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000bf107', '00000000-0000-4000-8000-00000000b107', '00000000-0000-4000-8000-00000000b1a0', 'offre', 'brouillon', null, null,
   '{"cover_letter": "[Essai]"}', null, null, null, null, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich');
-- P6 : une lettre jamais touchée (enregistrée hier, pas retouchée), et une seconde, pour une autre entreprise.
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, recipient_email, content, created_at, updated_at) values
  ('00000000-0000-4000-8000-0000000bf106', '00000000-0000-4000-8000-00000000b106', '00000000-0000-4000-8000-00000000b1a0', 'prise_de_contact', 'brouillon', 'email',
   'essai@example.invalid', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000bf116', '00000000-0000-4000-8000-00000000b106', '00000000-0000-4000-8000-00000000b1b0', 'prise_de_contact', 'brouillon', 'email',
   'essai@example.invalid', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich');
-- Un devis envoyé, à relancer aujourd'hui, dont la relance est réservée.
insert into public.quotes (id, company_id, title, description, status, number, sent_at, next_action_on, project_id) values
  ('00000000-0000-4000-8000-0000000bd001', '00000000-0000-4000-8000-00000000b1a0', '[Essai] Devis', '[Essai]', 'done', '[Essai] D-1', ((now() at time zone 'Europe/Zurich') - interval '9 days') at time zone 'Europe/Zurich',
   (now() at time zone 'Europe/Zurich')::date, null);
insert into public.follow_ups (draft_id, quote_id, reason, status, subject, body, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000bf105', null, 'sans_reponse', 'envoye', '[Essai]', '[Essai]', now(), 'Envoi en cours'),
  (null, '00000000-0000-4000-8000-0000000bd001', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', now(), 'Envoi en cours');
-- P7 : un chiffrage prêt, sa lecture a deux feuilles.
insert into public.estimates (id, project_id, company_id, status, file_name, positions, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-0000000be107', '00000000-0000-4000-8000-00000000b107', '00000000-0000-4000-8000-00000000b1a0', 'done', '[Essai].xlsx',
   '[{"designation": "[Essai] poste", "unit_price": 10}]', repeat('a', 64),
   '{"version": 1, "lue_le": "2026-11-16T08:00:00Z", "feuilles": [{"rang": 1, "nom": "Série", "lue": true, "raison": null}, {"rang": 2, "nom": "Récapitulation", "lue": false, "raison": "récapitulation"}]}', 'depot');
update public.estimates set updated_at = now() - interval '2 hours' where id = '00000000-0000-4000-8000-0000000be107';

-- =====================================================================================================================
-- t4, point 1 : la localité de l'entreprise, seulement quand la phrase parle d'elle.
do $$
declare
  v jsonb;
begin
  select jsonb_agg(jsonb_build_array(x.n, h.champ_fiche) order by x.n, h.rang) into v
  from (values
    (1, 'Nous ne sommes pas basés à [à compléter : localité].'), (2, 'Nous serons basés à [à compléter : localité] dès mars.'),
    (3, 'Êtes-vous basés à [à compléter : localité] ?'), (4, 'Vous nous dites être basés à [à compléter : localité].'),
    (5, 'Nous sommes une entreprise qui n''est pas basée à [à compléter : localité].'),
    (6, 'Nous sommes des clients de l''entreprise générale basée à [à compléter : localité].'),
    (7, 'Nous sommes une équipe mandatée par une société établie à [à compléter : localité].'),
    (8, 'Nous sommes une entreprise de charpente qui collabore avec des architectes installés à [à compléter : localité].'),
    (9, 'Le client nous a écrit : « nous sommes basés à [à compléter : localité] ».'),
    (10, 'Nous sommes basés à : [à compléter : localité].'), (11, 'Nous sommes basés à – [à compléter : localité].'),
    (12, E'Nous sommes basés à\n[à compléter : localité].'),
    (13, 'Nous sommes basés à ' || chr(160) || '[à compléter : localité].'), (14, 'Nous' || chr(160) || 'sommes basés' || chr(160) || 'à [à compléter : localité].'),
    (15, 'NOUS SOMMES BASÉS À [à compléter : localité].'), (16, 'Nous sommes basé à [à compléter : localité].'),
    (17, 'Nous sommes là. Basés à [à compléter : localité], nous intervenons.'),
    (18, 'Nous sommes basés à [à compléter : localité] [à compléter : NPA].'),
    (19, 'FS Carrelage, basée à [à compléter : localité], intervient.'), (20, 'MS Charpente, basée à [à compléter : localité], intervient.'),
    (21, 'A+B Sàrl, basée à [à compléter : localité], intervient.'), (22, 'M. & Fils (Vaud), basée à [à compléter : localité], intervient.'),
    (23, 'Entreprise de carrelage FS Carrelage, basée à [à compléter : localité], elle aussi.'),
    (24, 'Société de gérance du bâtiment, établie à [à compléter : localité], elle gère l''immeuble.'),
    (25, 'Nous sommes « basés à » [à compléter : localité].'),
    (26, 'Pour nous joindre au plus vite, appelez notre architecte au [à compléter : téléphone].'),
    (27, 'Votre architecte peut nous joindre au [à compléter : téléphone].'), (28, 'Notre entreprise, basée à [à compléter : localité], répond.'),
    (29, 'NOTRE ENTREPRISE EST ÉTABLIE À [à compléter : localité].'),
    (30, 'Nous sommes des voisins de la parcelle, basés à [à compléter : localité].'),
    (31, 'Nous sommes des sous-traitants de l''entreprise générale établie à [à compléter : localité].'),
    (32, 'Les plans sont à envoyer à notre adresse : [à compléter : adresse].'),
    (33, 'Nous sommes, comme votre architecte, basés à [à compléter : localité].'),
    (34, 'Entreprise de charpente basée à [à compléter : localité], nous intervenons.'),
    (35, 'Entreprise de carrelage basée à [à compléter : localité], nous intervenons.'),
    (36, 'Nous sommes une entreprise familiale établie à [à compléter : localité].'),
    (37, 'Nous sommes une entreprise Dupont SA basée à [à compléter : localité].'),
    -- Acceptés par l'orchestrateur : « nous joindre au », « nous appeler au » désignent le numéro de l'entreprise, quel que
    -- soit le sujet.
    (38, 'Votre voisin souhaite nous joindre au [à compléter : téléphone].'), (39, 'Votre locataire peut nous appeler au [à compléter : téléphone].')
  ) x(n, t)
  cross join lateral public.content_holes(jsonb_build_object('email_subject', 'Objet', 'email_body', E'Madame, Monsieur,\n\n' || x.t || E'\n\nMeilleures salutations'),
    'prise_de_contact', 'email', array['MS Charpente Sàrl', 'MS Charpente', 'A+B Sàrl', 'M. & Fils (Vaud)'],
    'MS Charpente et Couverture Charpente et couverture : construction et rénovation de toitures') h
  where h.champ = 'email_body';
  assert v = '[[1, null], [2, null], [3, null], [4, null], [5, null], [6, null], [7, null], [8, null], [9, null], [10, null], [11, null],
    [12, null], [13, "localite"], [14, "localite"], [15, "localite"], [16, "localite"], [17, null], [18, "localite"], [18, null], [19, null],
    [20, "localite"], [21, "localite"], [22, "localite"], [23, null], [24, null], [25, null], [26, null], [27, "telephone"], [28, "localite"],
    [29, "localite"], [30, null], [31, null], [32, "adresse"], [33, null], [34, "localite"], [35, null], [36, "localite"], [37, null], [38, "telephone"], [39, "telephone"]]'::jsonb,
    format('t4 : %s', v);
end;
$$;

-- =====================================================================================================================
-- t7, points 4 et 9 : les crochets ; « [à compléter : …](…) » n'est jamais un lien ; 200 passages rendus au plus.
do $$
declare
  v jsonb;
begin
  select jsonb_object_agg(x.n, (select count(*) from public.content_holes(jsonb_build_object('email_subject', 'x', 'email_body', E'Bonjour,\n\n' || x.t),
    'prise_de_contact', 'email') h)) into v
  from (values ('01', 'Voir [1.]'), ('02', 'Voir [12]'), ('03', 'Surface [12 m²]'), ('05', '[essai]'), ('07', '[a][b]'),
    ('09', '[' || repeat('x', 201) || ']'), ('10', 'Formule x = [a + b'), ('12', 'Voir [ … ]'), ('13', 'Voir [sic!]'),
    ('14', 'Lien [ici] (https://x.ch)'), ('15', 'Fin ] seule'), ('16', '[[à compléter : téléphone]]'), ('19', '[1, 2, 3, 4]'),
    ('24', '[…] et [à compléter]'), ('25', '[' || chr(160) || ']'), ('28', '[. . .]'), ('30', '[1)](x)'),
    ('40', 'Appelez [à compléter : téléphone](bureau)'), ('41', 'Voir [ici](https://x.ch)')) x(n, t);
  assert v = '{"01": 1, "02": 0, "03": 1, "05": 0, "07": 2, "09": 1, "10": 1, "12": 0, "13": 0, "14": 1, "15": 0, "16": 1, "19": 0,
               "24": 1, "25": 0, "28": 1, "30": 0, "40": 1, "41": 0}'::jsonb, format('t7 : %s', v);
  -- 3 000 crochets : 200 passages rendus ; un crochet tout au bout d'un long texte est vu.
  assert (select count(*) from public.content_holes(jsonb_build_object('email_subject', 'x', 'email_body', repeat('mot [à compléter : tél] ', 3000)),
    'prise_de_contact', 'email')) = 200, '200 au plus';
  assert (select count(*) from public.content_holes(jsonb_build_object('email_subject', 'x', 'email_body', repeat('abcdefghij ', 20000) || '[x]'),
    'prise_de_contact', 'email')) = 1, 'le bout du texte';
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5aa0000-0000-4000-8000-00000000fa01","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- t1, point 3 : une offre déposée ne change ni de chantier, ni d'entreprise, ni de sorte ; ce qui reste permis.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000b1a0';
  o constant uuid := '00000000-0000-4000-8000-0000000bf101';
begin
  perform public.offre_deposer(o, 'simap');
  begin update public.offer_drafts set company_id = '00000000-0000-4000-8000-00000000b1c0' where id = o; assert false, 'changer d''entreprise';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
  begin update public.offer_drafts set project_id = '00000000-0000-4000-8000-00000000b102' where id = o; assert false, 'changer de chantier';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
  begin update public.offer_drafts set kind = 'prise_de_contact' where id = o; assert false, 'changer de sorte';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
  begin update public.offer_drafts set depose_le = ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', next_action_on = (now() at time zone 'Europe/Zurich')::date where id = o; assert false, 'dépôt direct';
  exception when insufficient_privilege then null; end;
  begin delete from public.offer_drafts where id = o; assert false, 'supprimer';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
  -- Les écritures ordinaires passent.
  update public.offer_drafts set next_action_on = (now() at time zone 'Europe/Zurich')::date + 5, outcome = 'reponse', content = '{"cover_letter": "[Essai] corrigé"}' where id = o;
  -- L'offre de B, pas déposée, se supprime.
  delete from public.offer_drafts where id = '00000000-0000-4000-8000-0000000bf102';
  begin
    perform public.tri_decider('00000000-0000-4000-8000-00000000b101', array[a], 'ecarter', 'trop_loin');
    assert false, 'écarter';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  -- truncate : refusé aux membres sur les tables du lot.
  begin truncate public.offer_drafts cascade; assert false, 'truncate';
  exception when insufficient_privilege then null; end;
end;
$$;
reset role;
do $$
begin
  assert not has_table_privilege('authenticated', 'public.offer_drafts', 'truncate') and not has_table_privilege('anon', 'public.offer_drafts', 'truncate')
    and not has_table_privilege('authenticated', 'public.estimates', 'truncate') and not has_table_privilege('authenticated', 'public.follow_ups', 'truncate')
    and not has_table_privilege('authenticated', 'public.company_references', 'truncate') and not has_table_privilege('authenticated', 'public.dossier_series', 'truncate'),
    'truncate retiré';
  -- Le compte du déposant supprimé : depose_by passe à vide, le dépôt reste.
  update public.offer_drafts set depose_by = 'e5aa0000-0000-4000-8000-00000000fa02' where id = '00000000-0000-4000-8000-0000000bf101';
  delete from auth.users where id = 'e5aa0000-0000-4000-8000-00000000fa02';
  assert (select depose_by is null and depose_le is not null from public.offer_drafts where id = '00000000-0000-4000-8000-0000000bf101'), 'déposant supprimé';
end;
$$;

-- =====================================================================================================================
-- t5, point 2 : une relance réservée n'est pas « à relancer » ; le rail et l'accueil disent la même chose ; les devis aussi.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5aa0000-0000-4000-8000-00000000fa01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000b1a0';
  r record;
begin
  select x.listes, x.relance_a_faire into r from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-00000000b105';
  assert not (r.listes @> array['relances']) and not r.relance_a_faire, format('rail, lettre réservée : %s', r.listes);
  assert (select array_agg(x.famille || '/' || coalesce(x.partie_sorte, '-')) from public.lettres_et_offres(array[a]) x
          where x.project_id = '00000000-0000-4000-8000-00000000b105') = array['est_elle_partie/relance'], 'accueil, lettre réservée';
  -- Rail = accueil, la réservation posée : aucune relance due de lettre des deux côtés.
  assert (select coalesce(array_agg(x.project_id order by x.project_id), '{}') from public.chantiers_rail(array[a]) x
          where x.listes @> array['relances'] and x.project_id in (select project_id from public.offer_drafts where company_id = a and kind = 'prise_de_contact'))
    = (select coalesce(array_agg(x.project_id order by x.project_id), '{}') from public.lettres_et_offres(array[a]) x where x.famille = 'a_relancer' and x.kind = 'prise_de_contact'),
    'rail = accueil';
  -- Le devis réservé : jamais à relancer dans le rail ; « Relance du devis : est-elle partie ? » sur l'accueil.
  assert not exists (select 1 from public.chantiers_rail(array[a]) x where x.quote_id = '00000000-0000-4000-8000-0000000bd001' and x.relance_a_faire),
    'rail, devis réservé';
  assert (select x.famille || '/' || x.partie_sorte || '/' || x.kind from public.lettres_et_offres(array[a]) x
          where x.quote_id = '00000000-0000-4000-8000-0000000bd001') = 'est_elle_partie/relance_devis/devis', 'accueil, devis réservé';
  -- Point 8 : les appels d'offres à décider, par note : la somme égale le nombre, pour chaque entreprise et pour toutes.
  assert not exists (
    select 1 from (select null::uuid[] as cs union all select array[c.id] from public.companies c where c.is_active) s
    cross join lateral (select public.chantiers_chiffres(s.cs, null, null) as c) ch
    where (ch.c ->> 'offres_a_decider')::int
      <> (select coalesce(sum(v::int), 0) from jsonb_each_text(ch.c -> 'offres_a_decider_par_note') e(k, v)) + (ch.c ->> 'offres_a_decider_sans_note')::int),
    'offres à décider : par note = nombre';
end;
$$;

-- =====================================================================================================================
-- Ajout 2 : défaire un écart ne rend « jamais touchée » qu'une lettre qui n'a pas changé depuis.
do $$
declare
  p6 constant uuid := '00000000-0000-4000-8000-00000000b106';
  g jsonb;
begin
  g := public.tri_decider(p6, array['00000000-0000-4000-8000-00000000b1a0'::uuid, '00000000-0000-4000-8000-00000000b1b0'::uuid], 'ecarter', 'trop_loin');
  assert (select count(*) from public.offer_drafts where project_id = p6 and status = 'ignore') = 2, 'écartées';
  -- L'écart garde la date d'avant et celle qu'il pose.
  assert (select bool_and(b ? 'ecart_le' and b ? 'updated_at') from public.project_company_triage l, jsonb_array_elements(l.brouillons) b
          where l.geste = (g ->> 'geste')::uuid), 'ecart_le gardé';
  -- La lettre de A est retouchée pendant l'écart (plus tard que l'écart).
  reset role;
  perform set_config('erigo.tri_rendre', 'on', true);
  update public.offer_drafts set content = '{"email_subject": "[Essai] retouchée", "email_body": "[Essai]"}', updated_at = now() + interval '1 minute'
  where id = '00000000-0000-4000-8000-0000000bf106';
  perform set_config('erigo.tri_rendre', 'off', true);
  perform set_config('role', 'authenticated', true);
  perform public.tri_annuler_geste((g ->> 'geste')::uuid);
  -- A : retouchée, sa date reste (jamais « jamais touchée ») ; B : pas retouchée, elle retrouve sa date d'avant l'écart.
  assert (select status = 'brouillon' and updated_at = now() + interval '1 minute' and updated_at <> created_at
          from public.offer_drafts where id = '00000000-0000-4000-8000-0000000bf106'), 'A : retouchée, date gardée';
  assert (select status = 'brouillon' and updated_at = created_at from public.offer_drafts where id = '00000000-0000-4000-8000-0000000bf116'),
    'B : jamais touchée, date rendue';
end;
$$;

-- =====================================================================================================================
-- Ajout 1 : la confirmation du bordereau, sous la forme du code (ConfirmationApercu).
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-0000000be107';
  avant timestamptz := (select updated_at from public.estimates where id = '00000000-0000-4000-8000-0000000be107');
  j jsonb;
begin
  j := public.bordereau_confirmer(e, 1, 'oui', repeat('c', 64), avant);
  assert (j -> 'confirmation') - 'feuilles' = jsonb_build_object('version', 1, 'empreinte', repeat('c', 64), 'lecture_lue_le', '2026-11-16T08:00:00Z')
    and jsonb_array_length(j -> 'confirmation' -> 'feuilles') = 1
    and (j -> 'confirmation' -> 'feuilles' -> 0) - 'le' = '{"rang": 1, "nom": "Série", "reponse": "oui", "par": "e5aa0000-0000-4000-8000-00000000fa01"}'
    and (j -> 'confirmation' -> 'feuilles' -> 0 ->> 'le') is not null, format('oui : %s', j);
  assert (select updated_at from public.estimates where id = e) = avant, 'une réponse ne change pas la date du chiffrage';
  -- Une réponse par feuille, la dernière remplace ; une autre feuille s'ajoute ; triées par rang.
  j := public.bordereau_confirmer(e, 2, 'oui', repeat('c', 64), avant);
  j := public.bordereau_confirmer(e, 1, 'non', repeat('c', 64), avant);
  assert (select jsonb_agg(f ->> 'reponse' order by (f ->> 'rang')::int) from jsonb_array_elements(j -> 'confirmation' -> 'feuilles') f) = '["non", "oui"]'
    and (select jsonb_agg((f ->> 'rang')::int) from jsonb_array_elements(j -> 'confirmation' -> 'feuilles') f) = '[1, 2]', format('remplace : %s', j);
  -- Un autre aperçu : on repart de zéro.
  j := public.bordereau_confirmer(e, 2, 'non', repeat('d', 64));
  assert jsonb_array_length(j -> 'confirmation' -> 'feuilles') = 1 and j -> 'confirmation' ->> 'empreinte' = repeat('d', 64), 'autre aperçu';
  -- Le chiffrage a changé depuis la lecture de l'écran.
  begin perform public.bordereau_confirmer(e, 1, 'oui', repeat('d', 64), avant - interval '1 hour'); assert false, 'chiffrage changé';
  exception when sqlstate 'YZ003' then null; end;
  begin perform public.bordereau_confirmer(e, 3, 'oui', repeat('e', 64)); assert false, 'feuille inconnue';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null; end;
  begin perform public.bordereau_confirmer(e, 1, 'peut-être', repeat('e', 64)); assert false, 'réponse';
  exception when invalid_parameter_value then null; end;
  -- Aucune écriture directe par un membre (vider reste permis).
  begin update public.estimates set confirmation = '{"version": 1, "empreinte": "x", "feuilles": []}' where id = e; assert false, 'écriture directe';
  exception when insufficient_privilege then null; end;
  -- Un changement de prix la garde ; une nouvelle lecture l'efface ; un nouveau chiffrage aussi.
  update public.estimates set positions = '[{"designation": "[Essai] poste", "unit_price": 12}]' where id = e;
  assert (select confirmation is not null from public.estimates where id = e), 'prix : gardée';
  update public.estimates set lecture = lecture || '{"lue_le": "2026-11-16T09:00:00Z"}' where id = e;
  assert (select confirmation is null from public.estimates where id = e), 'nouvelle lecture : effacée';
  perform public.bordereau_confirmer(e, 1, 'oui', repeat('c', 64));
  -- 20261116220000 : le départ d'un nouveau chiffrage la garde (s'il échoue, l'ancien reste valable) ; c'est la nouvelle
  -- lecture, en finissant, qui l'efface.
  update public.estimates set status = 'processing' where id = e;
  assert (select confirmation is not null from public.estimates where id = e), 'départ d''un chiffrage : gardée';
  update public.estimates set status = 'done' where id = e;
  -- Offre déposée : refusé.
  perform public.offre_deposer('00000000-0000-4000-8000-0000000bf107', 'simap');
  begin perform public.bordereau_confirmer(e, 1, 'oui', repeat('c', 64)); assert false, 'offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
end;
$$;

-- =====================================================================================================================
-- Ajout 3 : un export en Word compte comme une retouche (exportee_le), sans changer la date d'enregistrement.
do $$
declare
  l constant uuid := '00000000-0000-4000-8000-0000000bf116';
  avant timestamptz := (select updated_at from public.offer_drafts where id = '00000000-0000-4000-8000-0000000bf116');
  j jsonb;
begin
  j := public.lettre_exportee(l);
  assert not (j ->> 'deja')::boolean and (select exportee_le is not null and updated_at = avant from public.offer_drafts where id = l), format('export : %s', j);
  j := public.lettre_exportee(l);
  assert (j ->> 'deja')::boolean, 'second export : déjà noté';
  begin update public.offer_drafts set exportee_le = null where id = l; assert false, 'écriture directe';
  exception when insufficient_privilege then null; end;
end;
$$;

-- =====================================================================================================================
-- t9 : par téléphone, rien ne retient l'appel ; par e-mail, le texte retient le départ.
reset role;
do $$
declare
  r record;
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
begin
  insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, recipient_phone, recipient_email, content)
  values ('00000000-0000-4000-8000-0000000bf109', '00000000-0000-4000-8000-00000000b105', '00000000-0000-4000-8000-00000000b1c0', 'prise_de_contact', 'pret',
    'telephone', '000 000 00 00', 'essai@example.invalid', '{"email_subject": "Objet", "email_body": "Bonjour [à compléter : prénom]", "cover_letter": ""}');
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-0000000bf109');
  assert r.holes = 1 and r.holes_depart = 0 and r.letter_ready, format('téléphone : %s', row_to_json(r));
  update public.offer_drafts set channel = 'email' where id = '00000000-0000-4000-8000-0000000bf109';
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-0000000bf109');
  assert r.holes = 1 and r.holes_depart = 1 and not r.letter_ready, format('e-mail : %s', row_to_json(r));
end;
$$;

rollback;

\echo 'relecture_trois : tous les essais passent'
