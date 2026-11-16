-- Essais de la migration 20261116180000 (une lettre par téléphone ne retient pas l'appel ; « basée à » en tête de phrase)
-- sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte, chantiers et lettres « [Essai] »
-- (code 9993).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/appel_et_basee_a.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a80000-0000-4000-8000-00000000f801', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-appel@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a80000-0000-4000-8000-00000000f801';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000099a0', '[Essai] Appel', '[Essai] A', '{9993}', '{VD}', true);

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';
-- T1 : par téléphone, un passage dans le texte ; T2 : par téléphone, sans texte ; T3 : par téléphone, sans numéro ; M : par e-mail.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-00000000990' || x.n)::uuid, 'vd_camac', '[Essai] appel ' || x.n, 'enquete', 'VD', 'Aigle', '[Essai] appel ' || x.n,
  (now() at time zone 'Europe/Zurich')::date + 20
from generate_series(1, 4) as x(n);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-0000000099a0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.source_ref like '[Essai] appel %';
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, recipient_phone, recipient_email, content) values
  ('00000000-0000-4000-8000-00000009f901', '00000000-0000-4000-8000-000000009901', '00000000-0000-4000-8000-0000000099a0', 'prise_de_contact', 'brouillon',
   'telephone', '000 000 00 00', null, '{"email_subject": "", "email_body": "Bonjour, nous sommes à [à compléter : localité].", "aide_memoire": {"points": ["[Essai]"], "question": "[Essai] ?"}}'),
  ('00000000-0000-4000-8000-00000009f902', '00000000-0000-4000-8000-000000009902', '00000000-0000-4000-8000-0000000099a0', 'prise_de_contact', 'brouillon',
   'telephone', '000 000 00 00', null, '{"email_subject": "", "email_body": ""}'),
  ('00000000-0000-4000-8000-00000009f903', '00000000-0000-4000-8000-000000009903', '00000000-0000-4000-8000-0000000099a0', 'prise_de_contact', 'brouillon',
   'telephone', null, null, '{"email_subject": "", "email_body": "Bonjour."}'),
  ('00000000-0000-4000-8000-00000009f904', '00000000-0000-4000-8000-000000009904', '00000000-0000-4000-8000-0000000099a0', 'prise_de_contact', 'brouillon',
   'email', null, 'essai@example.invalid', '{"email_subject": "[Essai] Objet", "email_body": "Texte [à compléter : x]."}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a80000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null

do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000099a0';
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
  r record;
  v jsonb;
begin
  -- 1. Par téléphone : le passage reste listé (il aide l'appel), rien ne retient l'appel.
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-00000009f901');
  assert r.holes = 1 and r.holes_depart = 0 and r.placeholders = 0 and r.letter_ready and r.sendable, format('T1 : %s', row_to_json(r));
  assert (select array_agg(h.bloque) from public.draft_holes('00000000-0000-4000-8000-00000009f901') h) = array['appel'], 'T1 : appel';
  -- Sans texte : prêt aussi ; sans numéro : pas prêt (le destinataire manque).
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-00000009f902');
  assert r.letter_ready and r.empty_text, format('T2 : %s', row_to_json(r));
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-00000009f903');
  assert not r.letter_ready and r.missing_recipient, format('T3 : %s', row_to_json(r));
  -- Par e-mail, toujours retenue par son passage.
  select * into r from public.draft_readiness(aujourdhui, '00000000-0000-4000-8000-00000009f904');
  assert not r.letter_ready and r.holes_depart = 1, format('M : %s', row_to_json(r));

  -- La carte de l'accueil : « Appel à préparer » pour les lettres par téléphone, sans « à compléter » ni « texte ».
  select jsonb_object_agg(right(x.draft_id::text, 1), jsonb_build_array(x.relire_sorte, x.trous, x.manque, x.prete)) into v
  from public.lettres_et_offres(array[c]) x where x.famille = 'lettres_a_relire';
  assert v = '{"1": ["appel", 0, [], true], "2": ["appel", 0, [], true], "3": ["appel", 0, ["destinataire"], false],
               "4": ["lettre", 1, ["trous"], false]}'::jsonb, format('carte : %s', v);
  assert not exists (select 1 from public.lettres_et_offres(array[c]) x where x.famille <> 'lettres_a_relire' and x.relire_sorte is not null),
    'relire_sorte : seulement pour les lettres à relire';

  -- 2. « basée à » ne parle de l'entreprise qu'en tête de phrase ou après « nous sommes » (20261116190000, règle fermée :
  -- « Basée à … » seul n'en est plus une).
  select jsonb_agg(jsonb_build_array(x.n, h.champ_fiche) order by x.n) into v
  from (values
    (1, 'Entreprise de carrelage basée à [à compléter : localité], nous intervenons.'),
    (2, 'L''entreprise générale basée à [à compléter : localité] coordonne.'),
    (3, 'Votre entreprise basée à [à compléter : localité] est connue.'),
    (4, 'Une entreprise concurrente basée à [à compléter : localité] a répondu.'),
    (5, 'Nous sommes basés à [à compléter : localité].'),
    (6, 'Basée à [à compléter : localité], notre équipe intervient.'),
    (7, 'Notre entreprise, basée à [à compléter : localité], intervient.'),
    (8, 'Nous sommes une entreprise familiale établie à [à compléter : localité].'),
    (9, 'MS Exemple, basée à [à compléter], intervient.')
  ) x(n, t)
  -- 20261116200000 : « Entreprise de <métier> basée à » seulement avec le métier de l'entreprise de la lettre (ici, aucun).
  cross join lateral public.content_holes(jsonb_build_object('email_subject', 'x', 'email_body', E'Madame, Monsieur,\n\n' || x.t), 'prise_de_contact') h;
  assert v = '[[1, null], [2, null], [3, null], [4, null], [5, "localite"], [6, null], [7, "localite"], [8, "localite"], [9, null]]'::jsonb,
    format('basée à : %s', v);
  -- Avec le métier de l'entreprise (« carrelage ») : relié.
  assert (select h.champ_fiche from public.content_holes(jsonb_build_object('email_subject', 'x',
    'email_body', E'Madame, Monsieur,\n\nEntreprise de carrelage basée à [à compléter : localité], nous intervenons.'),
    'prise_de_contact', 'email', null, 'FS Carrelage Pose de carrelage sols et murs') h) = 'localite', 'métier de l''entreprise';
end;
$$;

rollback;

\echo 'appel_et_basee_a : tous les essais passent'
