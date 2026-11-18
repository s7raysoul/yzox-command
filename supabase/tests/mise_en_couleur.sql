-- Essais de la migration 20261105100000 (« Mise en couleur ») sur la base locale, sans rien y laisser : tout tourne dans une
-- transaction annulée, avec des données factices à identifiants fixes (titres « [Essai] »). La base contient des données
-- réelles : les comparaisons sur la base entière sont des égalités entre deux lectures, jamais des valeurs fixes.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/mise_en_couleur.sql
--
-- p_today est le jour suisse de l'essai ; les délais et fenêtres factices en dépendent. now() est figé pour toute la
-- transaction : les visas écrits ici ont tous la même heure de décision, un retri carte par carte prend clock_timestamp().

\set ON_ERROR_STOP on
begin;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

create temp table t_ctx on commit drop as
select
  (now() at time zone 'Europe/Zurich')::date as today,
  ((now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich') as midnight;

-- =====================================================================================================================
-- 14. Durées (informatif) : médiane de 5 appels sur la base réelle, avant les données factices.

do $$
declare
  today date := (select today from t_ctx);
  calls text[] := array[
    format('select public.day_counts(%L)', today),
    format('select public.project_overview(%L)', today),
    format('select public.project_overview(%L, p_registre => true)', today),
    format('select public.project_overview(%L, p_view => %L, p_q => %L, p_limit => 8)', today, 'tous', 'crissier')
  ];
  call text;
  t0 timestamptz;
  ms double precision[];
begin
  foreach call in array calls loop
    execute call;
    ms := '{}';
    for i in 1..5 loop
      t0 := clock_timestamp();
      execute call;
      ms := ms || extract(epoch from clock_timestamp() - t0) * 1000;
    end loop;
    raise notice 'Durée : % : médiane % ms', call, round((select percentile_cont(0.5) within group (order by x) from unnest(ms) x)::numeric, 1);
  end loop;
end;
$$;

-- Valeurs du jour (relevées dans le rapport du lot 3), avant les données factices.
do $$
declare
  today date := (select today from t_ctx);
  c jsonb := public.day_counts(today);
begin
  raise notice 'Base réelle : trous % (draft_holes), drafts_holes %, drafts_with_holes %, profile_holes %, profile_holes_drafts %, triage_due %, triage_en_liasse %, triage_liasses %, liasses autre_metier % installateur % sans_contact %, drafts_letters_ready %, drafts_questions_ready %',
    (select count(*) from public.draft_holes()), c -> 'drafts_holes', c -> 'drafts_with_holes', c -> 'profile_holes',
    c -> 'profile_holes_drafts', c -> 'triage_due', c -> 'triage_en_liasse', c -> 'triage_liasses', c -> 'triage_liasse_autre_metier',
    c -> 'triage_liasse_installateur', c -> 'triage_liasse_sans_contact', c -> 'drafts_letters_ready', c -> 'drafts_questions_ready';
end;
$$;

-- =====================================================================================================================
-- Données factices

-- Comptes : un membre de l'équipe (profil créé par le déclencheur, rôle posé ensuite) et un utilisateur authentifié sans
-- profil (non membre).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('e5a30000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-couleur@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a30000-0000-4000-8000-00000000a002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-couleur-dehors@exemple.local', '{"full_name":"[Essai] Non membre"}');
update public.profiles set role = 'membre' where id = 'e5a30000-0000-4000-8000-00000000a001';
delete from public.profiles where id = 'e5a30000-0000-4000-8000-00000000a002';

-- Entreprises : des CFC que rien de réel ne porte (999.9, 998.8), fiches vides. La première couvre aussi Neuchâtel (projet
-- …0106) ; les projets factices ne correspondent qu'à elle.
insert into public.companies (id, name, cfc_codes, cantons, is_active, wants_public_tenders)
values
  ('e5a30000-0000-4000-8000-000000000001', '[Essai] Mise en couleur SA', '{999.9}', '{VD,NE}', true, true),
  ('e5a30000-0000-4000-8000-000000000002', '[Essai] Seconde couleur Sàrl', '{998.8}', '{VD}', true, true);

insert into public.architects (id, name, name_key, email)
values ('e5a30000-0000-4000-8000-000000000201', '[Essai] Atelier couleur', 'essai atelier couleur e5a3', 'atelier@exemple.local');

-- Projets du classement (§ 3.13), puis projets des brouillons et du message commun (non pertinents : hors de la file).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end, offer_deadline, architect, architect_id, raw)
select v.id::uuid, v.source, '[Essai] couleur ' || v.n, v.kind, v.canton, 'Essaiville', '[Essai] ' || v.label, c.today - v.age, ((now() at time zone 'Europe/Zurich') - make_interval(days => v.age)) at time zone 'Europe/Zurich',
  case when v.kind = 'enquete' then c.today + v.days end,
  case when v.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + make_interval(days => v.days)) at time zone 'Europe/Zurich' end,
  v.architect, v.architect_id::uuid, v.raw::jsonb
from t_ctx c,
  (values
    ('0101', 'e5a30000-0000-4000-8000-000000000101', 'simap', 'appel_offres', 'VD', 'lot de son métier', 3, 5, null, null, '{"detail":{"procurement":{"bkpCodes":[{"code":"999.9"}]}}}'),
    ('0102', 'e5a30000-0000-4000-8000-000000000102', 'simap', 'appel_offres', 'VD', 'lot d''un autre métier', 3, 5, null, null, '{"detail":{"procurement":{"bkpCodes":[{"code":"211"},{"code":"2"}]}}}'),
    ('0103', 'e5a30000-0000-4000-8000-000000000103', 'simap', 'appel_offres', 'VD', 'second code du métier', 3, 5, null, null, '{"detail":{"procurement":{"bkpCodes":[{"code":"271/999.95"}]}}}'),
    ('0110', 'e5a30000-0000-4000-8000-000000000110', 'simap', 'appel_offres', 'VD', 'lot du groupe 3', 3, 5, null, null, '{"detail":{"procurement":{"bkpCodes":[{"code":"324"}]}}}'),
    ('0111', 'e5a30000-0000-4000-8000-000000000111', 'simap', 'appel_offres', 'VD', 'autre métier, brouillon ouvert', 3, 5, null, null, '{"detail":{"procurement":{"bkpCodes":[{"code":"211"},{"code":"2"}]}}}'),
    ('0104', 'e5a30000-0000-4000-8000-000000000104', 'vd_camac', 'enquete', 'VD', 'installateur nommé', 3, 5, 'Groupe E Connect SA', null, null),
    ('0105', 'e5a30000-0000-4000-8000-000000000105', 'vd_camac', 'enquete', 'VD', 'sans contact VD', 3, 5, null, null, null),
    ('0106', 'e5a30000-0000-4000-8000-000000000106', 'ne_sitn', 'enquete', 'NE', 'sans contact NE', 3, 5, null, null, null),
    ('0112', 'e5a30000-0000-4000-8000-000000000112', 'vd_camac', 'enquete', 'VD', 'sans contact, brouillon ouvert', 3, 5, null, null, null),
    ('0107', 'e5a30000-0000-4000-8000-000000000107', 'vd_camac', 'enquete', 'VD', 'architecte joignable', 3, 5, '[Essai] Atelier couleur', 'e5a30000-0000-4000-8000-000000000201', null),
    ('0108', 'e5a30000-0000-4000-8000-000000000108', 'vd_camac', 'enquete', 'VD', 'pas du jour', 30, 5, null, null, null),
    ('0109', 'e5a30000-0000-4000-8000-000000000109', 'vd_camac', 'enquete', 'VD', 'déjà écarté', 3, 5, null, null, null),
    ('0120', 'e5a30000-0000-4000-8000-000000000120', 'simap', 'appel_offres', 'VD', 'offre aux questions prêtes', 10, 5, null, null, null),
    ('0121', 'e5a30000-0000-4000-8000-000000000121', 'simap', 'appel_offres', 'VD', 'offre sans trou', 10, 5, null, null, null),
    ('0122', 'e5a30000-0000-4000-8000-000000000122', 'vd_camac', 'enquete', 'VD', 'prise de contact à la lettre trouée', 10, 5, null, null, null),
    ('0123', 'e5a30000-0000-4000-8000-000000000123', 'vd_camac', 'enquete', 'VD', 'message commun troué', 10, 5, null, null, null)
  ) as v (n, id, source, kind, canton, label, days, age, architect, architect_id, raw);

-- Enquête sans fin d'enquête publiée, arrivée il y a une heure (du jour par la règle des 48 heures) : son report « sans
-- contact » se replie sur le jour du visa + 60 (§ 7.3).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end)
select 'e5a30000-0000-4000-8000-000000000113', 'vd_camac', '[Essai] couleur 0113', 'enquete', 'VD', 'Essaiville',
  '[Essai] sans contact, sans fin d''enquête', c.today - 5, now() - interval '1 hour', null
from t_ctx c;

-- Pertinents pour la première entreprise (score 3), sauf les projets des brouillons et du message commun.
insert into public.project_analyses (project_id, trades, model)
select id, '[{"cfc":"999.9","confidence":"haute","reason":"Essai"}]'::jsonb, 'essai'
from public.projects
where id::text like 'e5a30000-0000-4000-8000-0000000001%' and id::text < 'e5a30000-0000-4000-8000-000000000120';

insert into public.project_triage (project_id, decision, reason, decided_at)
values ('e5a30000-0000-4000-8000-000000000109', 'ecarter', 'trop_petit', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich');

insert into public.offer_drafts (id, project_id, company_id, kind, status, recipient_email, content)
values
  ('e5a30000-0000-4000-8000-000000000311', 'e5a30000-0000-4000-8000-000000000111', 'e5a30000-0000-4000-8000-000000000001', 'offre', 'brouillon', null, '{}'),
  ('e5a30000-0000-4000-8000-000000000312', 'e5a30000-0000-4000-8000-000000000112', 'e5a30000-0000-4000-8000-000000000001', 'prise_de_contact', 'brouillon', null, '{}'),
  -- Offre aux questions complètes et à la lettre trouée.
  ('e5a30000-0000-4000-8000-000000000320', 'e5a30000-0000-4000-8000-000000000120', 'e5a30000-0000-4000-8000-000000000002', 'offre', 'brouillon', 'a@exemple.local',
    '{"cover_letter": "Lettre [à compléter]", "questions": ["Quel est le délai ?"]}'),
  -- Offre sans trou, fiche vide.
  ('e5a30000-0000-4000-8000-000000000321', 'e5a30000-0000-4000-8000-000000000121', 'e5a30000-0000-4000-8000-000000000001', 'offre', 'brouillon', 'a@exemple.local',
    '{"cover_letter": "Lettre complète", "approach": "Méthode", "questions": ["Quel est le délai ?"]}'),
  -- Prise de contact à l'e-mail complet et à la lettre courrier trouée.
  ('e5a30000-0000-4000-8000-000000000322', 'e5a30000-0000-4000-8000-000000000122', 'e5a30000-0000-4000-8000-000000000001', 'prise_de_contact', 'brouillon', 'a@exemple.local',
    '{"email_subject": "Objet", "email_body": "Texte complet", "cover_letter": "Lettre [à compléter : téléphone]"}');

-- =====================================================================================================================
-- 1. Structure

do $$
begin
  assert (select is_generated from information_schema.columns where table_schema = 'public' and table_name = 'projects' and column_name = 'lots_cfc') = 'ALWAYS',
    'projects.lots_cfc calculée';
  assert (select relrowsecurity from pg_class where oid = 'public.triage_visas'::regclass), 'triage_visas : RLS active';
  assert (select count(*) from pg_policy where polrelid = 'public.triage_visas'::regclass) = 3, 'triage_visas : 3 politiques';
  assert (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'public.project_triage'::regclass and attnum > 0 and not attisdropped)
    @> array['liasse', 'liasse_regle'], 'project_triage : liasse et liasse_regle';
  assert exists (select 1 from pg_constraint where conname = 'project_triage_liasse_complete' and conrelid = 'public.project_triage'::regclass),
    'contrainte project_triage_liasse_complete';
  assert exists (select 1 from pg_constraint where conrelid = 'public.project_triage'::regclass and contype = 'f'
    and confrelid = 'public.triage_visas'::regclass and condeferrable and condeferred), 'clé étrangère différée vers triage_visas';
  assert to_regclass('public.project_triage_decided_at_idx') is not null, 'index project_triage_decided_at_idx';
  assert (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'public.triage_candidates'::regclass and attnum > 0)
    = array['project_id', 'kind', 'source', 'canton', 'commune', 'published_on', 'created_at', 'inquiry_end', 'offer_deadline', 'window_end',
      'best_score', 'company_ids', 'companies_count', 'size', 'work_type', 'has_email', 'has_phone', 'has_architect_address', 'has_architect_name',
      'has_applicant_address', 'architect_relevant_90d', 'architect_replies', 'architect_last_sent_at', 'decision', 'snooze_until',
      'snooze_until_permit', 'due_today'], 'triage_candidates : les 27 colonnes de v3.3, dans le même ordre';
  assert (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'public.triage_classee'::regclass and attnum > 0)
    = (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'public.triage_candidates'::regclass and attnum > 0)
      || array['architect', 'lots_cfc', 'liasse_regle'], 'triage_classee : 30 colonnes';
  assert (select bool_and(reloptions @> array['security_invoker=true']) from pg_class
          where oid in ('public.triage_candidates'::regclass, 'public.triage_classee'::regclass)), 'vues security_invoker';
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
          and proname in ('lots_cfc_of', 'content_texts', 'draft_readiness', 'day_counts', 'decide_liasse', 'undo_liasse', 'project_overview')
          and proconfig @> array['search_path=""']) = 7, '7 fonctions à search_path vide';
  -- 20261116190000 : content_holes et draft_holes sans search_path (préparées une fois, pas à chaque appel) : jamais avec
  -- les droits du propriétaire.
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('content_holes', 'draft_holes')
          and proconfig is null and not prosecdef) = 2, 'content_holes et draft_holes : droits de l''appelant, sans search_path';
  -- Une fonction security definer lirait les brouillons et la file malgré la RLS de l'appelant.
  assert not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
          and proname in ('lots_cfc_of', 'content_texts', 'content_holes', 'draft_holes', 'draft_readiness', 'day_counts', 'decide_liasse', 'undo_liasse', 'project_overview')
          and prosecdef), '9 fonctions security invoker';
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('draft_readiness', 'project_overview')) = 2,
    'une seule draft_readiness et une seule project_overview';
  -- Déclencheur qui sort du visa une décision réécrite : sur l'heure de décision seulement (une date de report changée seule
  -- garde le visa, § 10).
  assert (select pg_get_triggerdef(t.oid) like 'CREATE TRIGGER project_triage_sort_du_visa BEFORE UPDATE OF decided_at ON public.project_triage FOR EACH ROW EXECUTE FUNCTION %'
          from pg_trigger t
          where t.tgrelid = 'public.project_triage'::regclass and t.tgname = 'project_triage_sort_du_visa' and t.tgenabled = 'O'
            and t.tgfoid = 'public.project_triage_sort_du_visa()'::regprocedure),
    'déclencheur project_triage_sort_du_visa';
  assert (select not prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.project_triage_sort_du_visa()'::regprocedure),
    'déclencheur : security invoker, search_path vide';
end;
$$;

-- =====================================================================================================================
-- 2. lots_cfc_of et la colonne calculée

do $$
begin
  assert public.lots_cfc_of('{"detail":{"procurement":{"bkpCodes":[{"code":"271/283.2"},{"code":"2"},{"code":".221.1."},{"code":24}]}}}')
    = '{271,283.2,221.1,24}'::text[], 'découpage, points de bord, code numérique, code d''un chiffre écarté';
  assert public.lots_cfc_of(null) = '{}'::text[], 'raw nul';
  assert public.lots_cfc_of('{}') = '{}'::text[], 'raw sans detail';
  assert public.lots_cfc_of('{"detail":{"procurement":{"bkpCodes":"271"}}}') = '{}'::text[], 'bkpCodes qui n''est pas une liste';
  assert (select lots_cfc from public.projects where id = 'e5a30000-0000-4000-8000-000000000102') = '{211}'::text[], '…0102 : {211}';
  assert (select lots_cfc from public.projects where id = 'e5a30000-0000-4000-8000-000000000103') = '{271,999.95}'::text[], '…0103 : {271,999.95}';
  assert (select lots_cfc from public.projects where id = 'e5a30000-0000-4000-8000-000000000105') = '{}'::text[], 'enquête : {}';
  update public.projects set raw = '{"detail":{"procurement":{"bkpCodes":[{"code":"281.6"}]}}}' where id = 'e5a30000-0000-4000-8000-000000000110';
  assert (select lots_cfc from public.projects where id = 'e5a30000-0000-4000-8000-000000000110') = '{281.6}'::text[], 'colonne recalculée';
  update public.projects set raw = '{"detail":{"procurement":{"bkpCodes":[{"code":"324"}]}}}' where id = 'e5a30000-0000-4000-8000-000000000110';
end;
$$;

-- =====================================================================================================================
-- 3. Classement des liasses

do $$
declare
  got jsonb;
begin
  select jsonb_object_agg(right(c.project_id::text, 4), coalesce(c.liasse_regle, 'pile')) into got
  from public.triage_classee c
  where c.project_id::text like 'e5a30000-%';
  assert got = '{"0101": "pile", "0102": "autre_metier", "0103": "pile", "0110": "pile", "0111": "pile", "0104": "installateur",
    "0105": "sans_contact", "0106": "sans_contact", "0112": "pile", "0107": "pile", "0108": "pile", "0113": "sans_contact"}'::jsonb,
    format('classement : %s', got);
  assert not (select due_today from public.triage_classee where project_id = 'e5a30000-0000-4000-8000-000000000108'), '…0108 : pas du jour';
  assert (select due_today and window_end is null from public.triage_classee where project_id = 'e5a30000-0000-4000-8000-000000000113'),
    '…0113 : du jour, sans fin d''enquête';
  assert (select lots_cfc from public.triage_classee where project_id = 'e5a30000-0000-4000-8000-000000000102') = '{211}'::text[], 'lots_cfc lu par la vue';
  assert (select architect from public.triage_classee where project_id = 'e5a30000-0000-4000-8000-000000000104') = 'Groupe E Connect SA', 'architect lu par la vue';
end;
$$;

-- =====================================================================================================================
-- 4. Sommes (base entière)

do $$
declare
  today date := (select today from t_ctx);
  c jsonb := public.day_counts(today);
begin
  assert (c ->> 'triage_en_liasse')::int
    = (select count(*) filter (where due_today and liasse_regle in ('autre_metier', 'sans_contact')) from public.triage_classee), 'triage_en_liasse';
  assert (c ->> 'triage_liasses')::int
    = (select count(distinct liasse_regle) filter (where liasse_regle in ('autre_metier', 'sans_contact')) from public.triage_classee), 'triage_liasses';
  assert (c ->> 'triage_liasse_installateur')::int
    = (select count(*) filter (where liasse_regle = 'installateur') from public.triage_classee), 'triage_liasse_installateur';
  assert (c ->> 'triage_liasse_autre_metier')::int + (c ->> 'triage_liasse_sans_contact')::int = (c ->> 'triage_en_liasse')::int, 'en_liasse = somme';
  assert (select count(*) from public.triage_classee) = (select count(*) from public.triage_candidates), 'même file';
  assert not exists (select 1 from public.triage_classee where liasse_regle is not null and not due_today), 'liasses du jour seulement';
end;
$$;

-- =====================================================================================================================
-- 5. content_holes : textes qui sortent, rang, ordre, libellé et champ de fiche

do $$
declare
  content jsonb := '{"email_subject":"Objet [à compléter]","email_body":"Vous pouvez nous joindre au [à compléter] ou par e-mail à [à compléter]. Nous sommes basés à [à compléter].\n\nAvec nos salutations distinguées,\n[à compléter : interlocuteur, téléphone, e-mail]","cover_letter":"[à compléter : effectif engagé] et [À COMPLÉTER : téléphone]","approach":"Méthode [à compléter]","internal_notes":["Vérifier [à compléter]"],"questions":["Délai ? [à compléter]"],"documents_checklist":[{"item":"Attestation [à compléter]","note":"[à compléter]"}]}';
  got jsonb;
begin
  -- 20261116190000 : « ou par e-mail à » n'est pas une tournure de la liste fermée ; un crochet qui demande plusieurs choses
  -- (« interlocuteur, téléphone, e-mail ») n'est relié à rien.
  select jsonb_agg(jsonb_build_array(h.ordre, h.champ, h.indice, h.rang, h.libelle, h.champ_fiche) order by h.ordre) into got
  from public.content_holes(content, 'prise_de_contact') h;
  assert got = '[
    [1, "email_subject", null, 1, null, null],
    [2, "email_body", null, 1, null, "telephone"],
    [3, "email_body", null, 2, null, null],
    [4, "email_body", null, 3, null, "localite"],
    [5, "email_body", null, 4, "interlocuteur, téléphone, e-mail", null],
    [6, "cover_letter", null, 1, "effectif engagé", null],
    [7, "cover_letter", null, 2, "téléphone", null]
  ]'::jsonb, format('prise de contact : %s', got);
  assert (select jeton from public.content_holes(content, 'prise_de_contact') where ordre = 7) = '[À COMPLÉTER : téléphone]', 'jeton tel quel';
  assert (select contexte from public.content_holes(content, 'prise_de_contact') where ordre = 2) = 'Vous pouvez nous joindre au ', 'contexte';

  select jsonb_agg(jsonb_build_array(h.ordre, h.champ, h.indice, h.rang) order by h.ordre) into got
  from public.content_holes(content, 'offre') h;
  assert got = '[[1, "cover_letter", null, 1], [2, "cover_letter", null, 2], [3, "approach", null, 1], [4, "documents_checklist", 0, 1], [5, "questions", 0, 1]]'::jsonb,
    format('offre : %s', got);
  assert not exists (select 1 from public.content_texts(content, 'offre') where champ in ('email_subject', 'email_body', 'internal_notes')), 'offre : ni objet, ni e-mail, ni notes';
  assert not exists (select 1 from public.content_holes('{}', 'offre')), 'contenu vide : aucun trou';
  assert not exists (select 1 from public.content_holes('{"questions": "pas une liste", "cover_letter": 3}', 'offre')), 'types inattendus ignorés';
end;
$$;

-- =====================================================================================================================
-- 6. Trous de la base entière : comparaisons

do $$
declare
  today date := (select today from t_ctx);
  c jsonb := public.day_counts(today);
begin
  assert (select count(*) from public.draft_holes()) = (select coalesce(sum(holes), 0) from public.draft_readiness(today)), 'draft_holes = sum(holes)';
  -- 20261116190000 : day_counts compte les passages qui empêchent le départ (holes_depart).
  assert (c ->> 'drafts_holes')::int
    = (select coalesce(sum(holes_depart), 0) from public.draft_readiness(today) where window_closed_on is null and not common_message), 'drafts_holes';
  assert (c ->> 'drafts_with_holes')::int
    = (select count(*) from public.draft_readiness(today) where holes_depart > 0 and window_closed_on is null and not common_message), 'drafts_with_holes';
  assert not exists (select 1 from public.draft_readiness(today) where letter_ready and holes_depart > 0), 'jamais prête et à trous';
  assert (c ->> 'profile_holes')::int = (
    select count(*)
    from public.draft_holes() h
    join public.draft_readiness(today) r on r.draft_id = h.draft_id
    join public.companies co on co.id = h.company_id
    where r.window_closed_on is null and not r.common_message
      and (
        (h.champ_fiche = 'telephone' and coalesce(btrim(co.phone), '') = '')
        or (h.champ_fiche = 'email' and coalesce(btrim(co.email), '') = '')
        or (h.champ_fiche = 'localite' and coalesce(btrim(co.base_locality), '') = '')
        or (h.champ_fiche = 'signataire' and coalesce(btrim(co.signatory_name), '') = '')
        or (h.champ_fiche = 'signature' and coalesce(btrim(co.signatory_name), '') = '' and coalesce(btrim(co.signature), '') = '')
      )
  ), 'profile_holes';
  assert (c ->> 'profile_holes_drafts')::int <= (c ->> 'drafts_with_holes')::int, 'profile_holes_drafts parmi les lettres trouées';
  assert not exists (select 1 from public.draft_holes() where champ in ('internal_notes', 'missing_info', 'follow_up')), 'aucun trou de note interne';
  assert not exists (
    select 1 from public.draft_holes() h join public.offer_drafts d on d.id = h.draft_id
    where d.kind = 'offre' and h.champ in ('email_subject', 'email_body')
  ), 'aucun trou d''objet ni d''e-mail pour une offre';
  assert not exists (
    select 1 from public.draft_holes() h join public.offer_drafts d on d.id = h.draft_id
    where d.kind = 'prise_de_contact' and h.champ not in ('email_subject', 'email_body', 'cover_letter')
  ), 'prise de contact : objet, e-mail et lettre seulement';
  assert (select count(*) from public.draft_holes('e5a30000-0000-4000-8000-000000000320')) = 1, 'draft_holes(p_draft)';
end;
$$;

-- Trous de fiche quand la feuille se remplit (…0322 : téléphone et localité, dans une phrase qui parle de l'entreprise,
-- 20261116150000). En partie remplie, la localité reste un trou ;
-- remplie (téléphone, e-mail, localité, signataire), day_counts ne relit plus les lettres de l'entreprise. profile_holes reste
-- égal à sa définition par draft_holes().
do $$
declare
  today date := (select today from t_ctx);
  avant int;
  apres int;
begin
  update public.offer_drafts
  set content = '{"email_subject": "Objet", "email_body": "Texte complet", "cover_letter": "Vous pouvez nous joindre au [à compléter : téléphone], nous sommes basés à [à compléter : localité]"}'
  where id = 'e5a30000-0000-4000-8000-000000000322';
  avant := (public.day_counts(today) ->> 'profile_holes')::int;
  update public.companies set phone = '021 000 00 00', email = 'essai@exemple.local', signatory_name = 'Essai Signataire'
  where id = 'e5a30000-0000-4000-8000-000000000001';
  apres := (public.day_counts(today) ->> 'profile_holes')::int;
  assert apres = avant - 1, format('feuille en partie remplie : %s trous de fiche au lieu de %s', apres, avant - 1);
  update public.companies set base_locality = 'Essaiville' where id = 'e5a30000-0000-4000-8000-000000000001';
  apres := (public.day_counts(today) ->> 'profile_holes')::int;
  assert apres = avant - 2, format('feuille remplie : %s trous de fiche au lieu de %s', apres, avant - 2);
  assert apres = (
    select count(*)
    from public.draft_holes() h
    join public.draft_readiness(today) r on r.draft_id = h.draft_id
    join public.companies co on co.id = h.company_id
    where r.window_closed_on is null and not r.common_message
      and (
        (h.champ_fiche = 'telephone' and coalesce(btrim(co.phone), '') = '')
        or (h.champ_fiche = 'email' and coalesce(btrim(co.email), '') = '')
        or (h.champ_fiche = 'localite' and coalesce(btrim(co.base_locality), '') = '')
        or (h.champ_fiche = 'signataire' and coalesce(btrim(co.signatory_name), '') = '')
        or (h.champ_fiche = 'signature' and coalesce(btrim(co.signatory_name), '') = '' and coalesce(btrim(co.signature), '') = '')
      )
  ), 'feuille remplie : profile_holes = définition par draft_holes()';
  update public.companies set phone = null, email = null, base_locality = null, signatory_name = null
  where id = 'e5a30000-0000-4000-8000-000000000001';
  update public.offer_drafts
  set content = '{"email_subject": "Objet", "email_body": "Texte complet", "cover_letter": "Lettre [à compléter : téléphone]"}'
  where id = 'e5a30000-0000-4000-8000-000000000322';
end;
$$;

-- =====================================================================================================================
-- 7. draft_readiness : questions prêtes, lettre prête, envoi

do $$
declare
  today date := (select today from t_ctx);
  r record;
begin
  assert not exists (
    select 1 from public.draft_readiness(today)
    where sendable is distinct from case when kind = 'offre' then questions_ready else letter_ready end
  ), 'sendable = questions (offre) ou lettre (prise de contact)';
  -- 20261116160000 : « 0 trou » se juge sur les passages qui empêchent le départ (la lettre Word d'une lettre par e-mail
  -- ne bloque que son impression).
  assert not exists (select 1 from public.draft_readiness(today) where letter_ready and (holes_depart > 0 or fiche_manques > 0)), 'lettre prête : 0 trou, 0 manque';
  -- Envoi d'une offre : la définition de v3.3, recalculée ici (même ensemble de brouillons qui peuvent partir).
  assert not exists (
    select 1 from public.draft_readiness(today)
    where kind = 'offre'
      and sendable is distinct from (not missing_recipient and placeholders = 0 and not empty_text and window_closed_on is null and not common_message)
  ), 'offres : sendable de v3.3';
  assert not exists (select 1 from public.draft_readiness(today) where kind = 'prise_de_contact' and fiche_manques <> 0), 'prise de contact : 0 manque de fiche';

  select * into r from public.draft_readiness(today, 'e5a30000-0000-4000-8000-000000000320');
  assert r.questions_ready and not r.letter_ready and r.sendable and r.holes = 1 and r.placeholders = 0, 'questions prêtes, lettre trouée';
  select * into r from public.draft_readiness(today, 'e5a30000-0000-4000-8000-000000000321');
  assert r.fiche_manques = 11 and r.holes = 0 and not r.letter_ready and r.questions_ready, format('fiche vide : %s manques', r.fiche_manques);
  select * into r from public.draft_readiness(today, 'e5a30000-0000-4000-8000-000000000322');
  -- 20261116160000 : par e-mail, la lettre Word trouée ne bloque que son impression ; 20261116220000 : la carte de
  -- l'entreprise (ici sans téléphone ni e-mail, ni signataire) retient la lettre, et elle le dit.
  assert not r.sendable and not r.letter_ready and r.placeholders = 0 and r.holes = 1 and r.holes_depart = 0 and r.holes_lettre = 1
    and cardinality(r.carte_manques) > 0, format('prise de contact : e-mail complet, lettre trouée, carte à compléter : %s', r.carte_manques);

  -- Les 11 renseignements remplis (signataire seul suffit pour la ligne du signataire), sans destinataire : lettre prête.
  update public.companies set uid_number = 'CHE-000.000.000', address = 'Rue de l''Essai 1', phone = '021 000 00 00',
    email = 'essai@exemple.local', website = 'exemple.local', contact_name = 'Essai', signatory_name = 'Essai Signataire',
    employees_count = 3, founded_year = 2000, insurance_rc = 'Essai RC', certifications = 'Aucune'
  where id = 'e5a30000-0000-4000-8000-000000000001';
  update public.offer_drafts set recipient_email = null where id = 'e5a30000-0000-4000-8000-000000000321';
  select * into r from public.draft_readiness(today, 'e5a30000-0000-4000-8000-000000000321');
  assert r.fiche_manques = 0 and r.letter_ready and not r.questions_ready and not r.sendable, 'fiche remplie, sans destinataire : lettre prête';
  update public.companies set uid_number = null, address = null, phone = null, email = null, website = null, contact_name = null,
    signatory_name = null, employees_count = null, founded_year = null, insurance_rc = null, certifications = null
  where id = 'e5a30000-0000-4000-8000-000000000001';
  update public.offer_drafts set recipient_email = 'a@exemple.local' where id = 'e5a30000-0000-4000-8000-000000000321';
end;
$$;

-- =====================================================================================================================
-- 8. day_counts : 42 clés, les 25 de v3.3 recalculées, message commun troué

create temp table t_counts on commit drop as select public.day_counts(c.today) as counts from t_ctx c;

do $$
declare
  today date := (select today from t_ctx);
  m timestamptz := (select midnight from t_ctx);
  c jsonb := (select counts from t_counts);
  expected jsonb;
  cle text;
begin
  assert (select array_agg(k order by k) from jsonb_object_keys(c) k) = array[
    'companies_active', 'companies_incomplete', 'companies_sheet_incomplete', 'contacts_holes', 'contacts_ready_clean', 'contacts_with_holes',
    'documents_expiring', 'done_contacts_sent', 'done_followups_sent', 'done_quotes_sent', 'drafts_blocked', 'drafts_holes',
    'drafts_letters_ready', 'drafts_questions_ready', 'drafts_sendable', 'drafts_with_holes', 'followups_to_validate', 'g_client',
    'g_devis_pret', 'g_offre_gardee', 'g_part_non_envoyee', 'g_rappel_devis', 'g_relu', 'g_sans_suite', 'g_signe', 'g_suivi', 'letters_to_post', 'lettres_a_relancer',
    'profile_holes', 'profile_holes_drafts', 'ready_contacts', 'triage_closing_2d', 'triage_closing_today', 'triage_decided_cards_today',
    'triage_decided_today', 'triage_due', 'triage_en_liasse', 'triage_liasse_autre_metier', 'triage_liasse_installateur',
    'triage_liasse_sans_contact', 'triage_liasses', 'triage_missed_yesterday', 'triage_reachable', 'triage_reserve'
  ], format('day_counts : clés %s', (select array_agg(k order by k) from jsonb_object_keys(c) k));

  -- Les 25 clés de v3.3, chacune selon sa définition de v3.3.
  expected := jsonb_build_object(
    'triage_due', (select count(*) filter (where t.due_today) from public.triage_candidates t),
    'triage_reserve', (select count(*) filter (where not t.due_today) from public.triage_candidates t),
    'triage_closing_2d', (select count(*) filter (where t.due_today and t.window_end between today and today + 2) from public.triage_candidates t),
    'triage_reachable', (select count(*) filter (where t.due_today and (t.has_email or t.has_phone or t.has_architect_address or t.has_applicant_address))
      from public.triage_candidates t),
    'triage_decided_today', (select count(*) from public.project_triage pt where pt.decided_at >= m),
    'triage_missed_yesterday', public.triage_missed(today - 1, today - 1),
    'ready_contacts', (select count(*) from public.project_contacts pc where pc.status in ('pret', 'a_imprimer')),
    'letters_to_post', (select count(*) from public.project_contacts pc where pc.status = 'a_imprimer'),
    'drafts_sendable', (select count(*) from public.draft_readiness(today) r where r.sendable),
    'drafts_blocked', (select count(*) from public.draft_readiness(today) r where not r.sendable),
    'followups_to_validate', (select count(*) from public.follow_ups f where f.status = 'a_valider'),
    'companies_active', (select count(*) from public.companies co where co.is_active),
    'companies_incomplete', (select count(*) from public.companies co where co.is_active
      and (coalesce(trim(co.signatory_name), '') = '' or coalesce(trim(co.phone), '') = '' or coalesce(trim(co.email), '') = '')),
    'documents_expiring', (select count(*) from public.company_documents d where d.expires_on <= today + 30
      and (d.doc_type = 'autre' or not exists (select 1 from public.company_documents n
        where n.company_id = d.company_id and n.doc_type = d.doc_type and n.expires_on > d.expires_on))),
    'g_client', (select count(*) from public.day_gestures(today) g where g.kind = 'client'),
    'g_signe', (select count(*) from public.day_gestures(today) g where g.kind = 'signe'),
    'g_relu', (select count(*) from public.day_gestures(today) g where g.kind = 'relu'),
    'g_suivi', (select count(*) from public.day_gestures(today) g where g.kind = 'suivi'),
    'g_sans_suite', (select count(*) from public.day_gestures(today) g where g.kind = 'sans_suite'),
    -- 20261117550000 : le rappel d'un mois.
    'g_rappel_devis', (select count(*) from public.day_gestures(today) g where g.kind = 'rappel_devis'),
    'g_part_non_envoyee', (select count(*) from public.day_gestures(today) g where g.kind = 'part_non_envoyee'),
    'g_devis_pret', (select count(*) from public.day_gestures(today) g where g.kind = 'devis_pret'),
    'g_offre_gardee', (select count(*) from public.day_gestures(today) g where g.kind = 'offre_gardee'),
    'done_contacts_sent', (select count(*) from public.project_contacts pc where pc.status = 'envoye' and pc.sent_at >= m),
    'done_quotes_sent', (select count(*) from public.quotes q where q.sent_at >= m),
    'done_followups_sent', (select count(*) from public.follow_ups f where f.sent_at >= m)
  );
  for cle in select jsonb_object_keys(expected) loop
    assert c -> cle = expected -> cle, format('day_counts.%s : %s au lieu de %s (définition de v3.3)', cle, c -> cle, expected -> cle);
  end loop;

  assert (c ->> 'drafts_letters_ready')::int + (c ->> 'drafts_questions_ready')::int
    = (select count(*) from public.draft_readiness(today) where letter_ready or questions_ready), 'lettres prêtes + questions prêtes';
  assert (c ->> 'triage_decided_cards_today')::int <= (c ->> 'triage_decided_today')::int, 'cartes du jour parmi les décisions du jour';
  assert (c ->> 'triage_closing_today')::int
    = (select count(*) from public.triage_candidates t where t.due_today and t.window_end = today), 'triage_closing_today';
  assert (c ->> 'companies_sheet_incomplete')::int = (select count(*) from public.companies co where co.is_active
    and (coalesce(trim(co.signatory_name), '') = '' or coalesce(trim(co.phone), '') = '' or coalesce(trim(co.email), '') = ''
      or coalesce(trim(co.base_locality), '') = '')), 'companies_sheet_incomplete';
  assert not exists (select 1 from jsonb_each(c) e where jsonb_typeof(e.value) <> 'number' or (e.value)::numeric <> trunc((e.value)::numeric)),
    'des entiers seulement';
end;
$$;

-- Message commun « prêt » par e-mail, objet troué : compté prêt (sens de v3.3), pas « prêt sans trou ».
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, status, content)
values ('e5a30000-0000-4000-8000-000000000401', 'e5a30000-0000-4000-8000-000000000123', 'e5a30000-0000-4000-8000-000000000001',
  '{e5a30000-0000-4000-8000-000000000001}', 'email', 'pret', '{"email_subject": "Objet [à compléter]", "email_body": "Texte"}');

do $$
declare
  before jsonb := (select counts from t_counts);
  after jsonb := public.day_counts((select today from t_ctx));
begin
  assert (after ->> 'ready_contacts')::int - (before ->> 'ready_contacts')::int = 1, 'ready_contacts +1';
  assert (after ->> 'contacts_ready_clean')::int - (before ->> 'contacts_ready_clean')::int = 0, 'contacts_ready_clean +0';
  assert (after ->> 'contacts_holes')::int - (before ->> 'contacts_holes')::int = 1, 'contacts_holes +1';
  assert (after ->> 'contacts_with_holes')::int - (before ->> 'contacts_with_holes')::int = 1, 'contacts_with_holes +1';
end;
$$;

-- =====================================================================================================================
-- 9. decide_liasse (rôle authenticated)

create temp table t_visas (nom text primary key, liasse uuid) on commit drop;
grant all on t_visas to authenticated;
grant select on t_ctx to authenticated;

-- Non membre : rien n'est écrit (la file ne lui est pas lisible).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a30000-0000-4000-8000-00000000a002","role":"authenticated"}', true);

do $$
declare
  got jsonb;
begin
  begin
    got := public.decide_liasse('autre_metier', array['e5a30000-0000-4000-8000-000000000102']::uuid[], (select today from t_ctx));
    assert (got ->> 'n')::int = 0 and got -> 'liasse' = 'null'::jsonb, format('non membre : %s', got);
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
begin
  assert not exists (select 1 from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000102'), 'non membre : aucune décision';
  assert not exists (select 1 from public.triage_visas where decided_by = 'e5a30000-0000-4000-8000-00000000a002'), 'non membre : aucun visa';
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a30000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  today date := (select today from t_ctx);
  got jsonb;
  r record;
begin
  got := public.decide_liasse('autre_metier', array['e5a30000-0000-4000-8000-000000000102', 'e5a30000-0000-4000-8000-000000000105']::uuid[], today);
  assert (got ->> 'n')::int = 1 and (got ->> 'ignores')::int = 1 and got ->> 'liasse' is not null, format('autre métier : %s', got);
  insert into t_visas values ('autre_metier', (got ->> 'liasse')::uuid);
  select * into r from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000102';
  assert r.decision = 'ecarter' and r.reason = 'pas_notre_metier' and r.liasse = (got ->> 'liasse')::uuid and r.liasse_regle = 'autre_metier'
    and r.company_ids = '{e5a30000-0000-4000-8000-000000000001}' and r.decided_by = 'e5a30000-0000-4000-8000-00000000a001',
    format('décision écrite : %s', to_jsonb(r));
  assert (r.undo ->> 'writtenAt')::timestamptz = r.decided_at and r.decided_at = (got ->> 'decided_at')::timestamptz, 'writtenAt = decided_at';
  assert r.undo -> 'drafts' = '[]'::jsonb and r.undo ->> 'projectId' = 'e5a30000-0000-4000-8000-000000000102', 'annulation carte par carte';
  select * into r from public.triage_visas where id = (got ->> 'liasse')::uuid;
  assert r.n = 1 and r.regle = 'autre_metier' and r.annule_at is null and r.decided_by = 'e5a30000-0000-4000-8000-00000000a001', 'visa écrit';

  got := public.decide_liasse('sans_contact', array['e5a30000-0000-4000-8000-000000000105', 'e5a30000-0000-4000-8000-000000000106']::uuid[], today);
  assert (got ->> 'n')::int = 2 and (got ->> 'ignores')::int = 0, format('sans contact : %s', got);
  insert into t_visas values ('sans_contact', (got ->> 'liasse')::uuid);
  assert (select snooze_until = today + 3 + 60 and snooze_until_permit and decision = 'plus_tard' and reason is null
          from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000105'), 'VD : fin d''enquête + 60, au permis';
  assert (select snooze_until = today + 3 + 60 and not snooze_until_permit
          from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000106'), 'NE : fin d''enquête + 60, sans permis';

  -- Double appui : rien de plus, aucun visa vide.
  got := public.decide_liasse('sans_contact', array['e5a30000-0000-4000-8000-000000000105', 'e5a30000-0000-4000-8000-000000000106']::uuid[], today);
  assert (got ->> 'n')::int = 0 and got -> 'liasse' = 'null'::jsonb and (got ->> 'ignores')::int = 2, format('second appel : %s', got);
  assert (select count(*) from public.triage_visas where regle = 'sans_contact' and decided_by = 'e5a30000-0000-4000-8000-00000000a001') = 1,
    'second appel : aucun visa écrit';

  -- Enquête sans fin d'enquête : repli sur le jour du visa + 60, au permis (Vaud).
  got := public.decide_liasse('sans_contact', array['e5a30000-0000-4000-8000-000000000113']::uuid[], today);
  assert (got ->> 'n')::int = 1 and (got ->> 'ignores')::int = 0, format('sans fin d''enquête : %s', got);
  assert (select snooze_until = today + 60 and snooze_until_permit and decision = 'plus_tard'
          from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000113'), 'fin d''enquête nulle : jour du visa + 60';

  begin
    perform public.decide_liasse('installateur', array['e5a30000-0000-4000-8000-000000000104']::uuid[], today);
    assert false, 'installateur : refus attendu';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.decide_liasse('autre_metier', '{}'::uuid[], today);
    assert false, 'tableau vide : refus attendu';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.decide_liasse(null, array['e5a30000-0000-4000-8000-000000000102']::uuid[], today);
    assert false, 'règle nulle : refus attendu';
  exception when sqlstate '22023' then null;
  end;

  -- Registre : le visa du jour, avec ses chantiers encore visés.
  assert public.project_overview(today, 'tous', p_registre => true) -> 'visas_du_jour' @> jsonb_build_array(jsonb_build_object(
    'liasse', (select liasse from t_visas where nom = 'autre_metier'), 'regle', 'autre_metier', 'n', 1, 'restants', 1)), 'visas_du_jour';
end;
$$;

reset role;

-- Clé étrangère différée vérifiée maintenant (elle le serait à la validation).
set constraints all immediate;
set constraints all deferred;

-- =====================================================================================================================
-- 10. Retour à la date de repli

do $$
declare
  today date := (select today from t_ctx);
begin
  -- Visé « sans contact », date de repli échue, enquête close il y a 61 jours, permis jamais relevé : il revient, dans la pile.
  update public.projects set inquiry_end = today - 61 where id = 'e5a30000-0000-4000-8000-000000000105';
  update public.project_triage set snooze_until = today - 1 where project_id = 'e5a30000-0000-4000-8000-000000000105';
  assert (select due_today from public.triage_candidates where project_id = 'e5a30000-0000-4000-8000-000000000105'), 'repli échu : de retour, du jour';
  assert (select liasse_regle from public.triage_classee where project_id = 'e5a30000-0000-4000-8000-000000000105') is null, 'repli échu : dans la pile';
  assert (select liasse is not null from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000105'), 'date de report changée seule : visa gardé';

  -- Bornes de la date de repli : de retour le jour même, pas la veille.
  update public.project_triage set snooze_until = today where project_id = 'e5a30000-0000-4000-8000-000000000105';
  assert exists (select 1 from public.triage_candidates where project_id = 'e5a30000-0000-4000-8000-000000000105' and due_today), 'repli le jour même : de retour';
  update public.project_triage set snooze_until = today + 1 where project_id = 'e5a30000-0000-4000-8000-000000000105';
  assert not exists (select 1 from public.triage_candidates where project_id = 'e5a30000-0000-4000-8000-000000000105'), 'repli demain : pas encore';
  update public.project_triage set snooze_until = today - 1 where project_id = 'e5a30000-0000-4000-8000-000000000105';

  -- Report carte par carte (sans visa), fenêtre close : il attend le permis.
  update public.projects set inquiry_end = today - 61 where id = 'e5a30000-0000-4000-8000-000000000108';
  insert into public.project_triage (project_id, decision, snooze_until, snooze_until_permit, decided_at)
  values ('e5a30000-0000-4000-8000-000000000108', 'plus_tard', today - 1, true, ((now() at time zone 'Europe/Zurich') - interval '61 days') at time zone 'Europe/Zurich');
  assert not exists (select 1 from public.triage_candidates where project_id = 'e5a30000-0000-4000-8000-000000000108'), 'report carte, fenêtre close : pas avant le permis';
  delete from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000108';
  update public.projects set inquiry_end = today + 30 where id = 'e5a30000-0000-4000-8000-000000000108';
end;
$$;

-- =====================================================================================================================
-- 11. undo_liasse

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a30000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  today date := (select today from t_ctx);
  v_autre uuid := (select liasse from t_visas where nom = 'autre_metier');
  v_sans uuid := (select liasse from t_visas where nom = 'sans_contact');
  v3 uuid;
  got jsonb;
  cards int;
  at timestamptz;
  r record;
begin
  got := public.undo_liasse(v_autre);
  assert got = '{"n": 1, "deja": 0}'::jsonb, format('annulation : %s', got);
  assert not exists (select 1 from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000102'), 'décision retirée';
  assert (select liasse_regle from public.triage_classee where project_id = 'e5a30000-0000-4000-8000-000000000102') = 'autre_metier', 'de retour dans la liasse';
  assert (select annule_at is not null from public.triage_visas where id = v_autre), 'visa marqué annulé';

  -- Visa de 2 chantiers, l'un retrié carte par carte : il n'est pas touché.
  update public.project_triage set decision = 'garder', snooze_until = null, snooze_until_permit = false, liasse = null, liasse_regle = null,
    decided_at = clock_timestamp()
  where project_id = 'e5a30000-0000-4000-8000-000000000106';
  got := public.undo_liasse(v_sans);
  assert got = '{"n": 1, "deja": 1}'::jsonb, format('annulation après un retri : %s', got);
  assert not exists (select 1 from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000105'), 'chantier encore visé : retiré';
  assert (select decision from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000106') = 'garder', 'retrié : intact';

  -- Visa, retri carte par carte, puis « Annuler » qui rend la décision d'avant avec son visa (restoreDecision).
  got := public.decide_liasse('autre_metier', array['e5a30000-0000-4000-8000-000000000102']::uuid[], today);
  v3 := (got ->> 'liasse')::uuid;
  at := (got ->> 'decided_at')::timestamptz;
  cards := (public.day_counts(today) ->> 'triage_decided_cards_today')::int;
  update public.project_triage set decision = 'garder', reason = null, liasse = null, liasse_regle = null, decided_at = clock_timestamp()
  where project_id = 'e5a30000-0000-4000-8000-000000000102';
  assert (public.day_counts(today) ->> 'triage_decided_cards_today')::int = cards + 1, 'retri : une carte de plus';
  update public.project_triage set decision = 'ecarter', reason = 'pas_notre_metier', liasse = v3, liasse_regle = 'autre_metier', decided_at = at
  where project_id = 'e5a30000-0000-4000-8000-000000000102';
  select * into r from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000102';
  assert r.liasse = v3 and r.decided_at = (select decided_at from public.triage_visas where id = v3), 'restauration : visa et heure du visa';
  assert (public.day_counts(today) ->> 'triage_decided_cards_today')::int = cards, 'restauration : cartes du jour inchangées';
  got := public.undo_liasse(v3);
  assert got = '{"n": 1, "deja": 0}'::jsonb, format('annulation après restauration : %s', got);

  begin
    perform public.undo_liasse('e5a30000-0000-4000-8000-00000000ffff');
    assert false, 'visa inconnu : refus attendu';
  exception when sqlstate 'P0002' or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
end;
$$;

reset role;

-- Visa, puis retri par un code qui ignore les colonnes du visa (writeDecision de v3.3, encore en ligne pendant la mise à
-- jour ou republié ensuite) : la nouvelle heure de décision sort le chantier de son visa (project_triage_sort_du_visa).
update public.projects set inquiry_end = (select today from t_ctx) + 3 where id = 'e5a30000-0000-4000-8000-000000000105';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a30000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  today date := (select today from t_ctx);
  got jsonb;
  cards int;
  at timestamptz := clock_timestamp();
  r record;
begin
  got := public.decide_liasse('sans_contact', array['e5a30000-0000-4000-8000-000000000105']::uuid[], today);
  assert (got ->> 'n')::int = 1, format('visa avant le retri : %s', got);
  cards := (public.day_counts(today) ->> 'triage_decided_cards_today')::int;

  insert into public.project_triage (project_id, decision, company_ids, reason, note, snooze_until, snooze_until_permit, decided_by, decided_at, undo)
  values ('e5a30000-0000-4000-8000-000000000105', 'plus_tard', '{e5a30000-0000-4000-8000-000000000001}', null, null, today + 37, true,
    'e5a30000-0000-4000-8000-00000000a001', at, jsonb_build_object('projectId', 'e5a30000-0000-4000-8000-000000000105', 'writtenAt', to_jsonb(at)))
  on conflict (project_id) do update set
    decision = excluded.decision, company_ids = excluded.company_ids, reason = excluded.reason, note = excluded.note,
    snooze_until = excluded.snooze_until, snooze_until_permit = excluded.snooze_until_permit, decided_by = excluded.decided_by,
    decided_at = excluded.decided_at, undo = excluded.undo;
  select * into r from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000105';
  assert r.liasse is null and r.liasse_regle is null and r.decision = 'plus_tard' and r.snooze_until = today + 37 and r.decided_at = at,
    format('retri sans les colonnes du visa : hors du visa (%s)', to_jsonb(r));
  assert (public.day_counts(today) ->> 'triage_decided_cards_today')::int = cards + 1, 'retri sans les colonnes du visa : une carte de plus';
  got := public.undo_liasse((got ->> 'liasse')::uuid);
  assert got = '{"n": 0, "deja": 1}'::jsonb, format('annulation de la liasse après ce retri : %s', got);
  assert (select decision from public.project_triage where project_id = 'e5a30000-0000-4000-8000-000000000105') = 'plus_tard', 'retrié : intact';
end;
$$;

reset role;

-- Ce report pris carte par carte attend le permis : fenêtre close et date de report échue, il ne revient pas.
do $$
declare
  today date := (select today from t_ctx);
begin
  update public.projects set inquiry_end = today - 61 where id = 'e5a30000-0000-4000-8000-000000000105';
  update public.project_triage set snooze_until = today - 1 where project_id = 'e5a30000-0000-4000-8000-000000000105';
  assert not exists (select 1 from public.triage_candidates where project_id = 'e5a30000-0000-4000-8000-000000000105'),
    'retri sans les colonnes du visa, fenêtre close : pas avant le permis';
end;
$$;

-- =====================================================================================================================
-- 12. project_overview : registre

do $$
declare
  today date := (select today from t_ctx);
  got jsonb;
  v4 uuid;
begin
  assert (public.project_overview(today, 'tous', p_registre => true) -> 'counts_etat' ->> 'a_trier')::int = (select count(*) from public.triage_candidates),
    'a_trier = file entière';
  assert (public.project_overview(today, p_registre => true) -> 'counts_etat' ->> 'fermes_sans_decision')::int = public.triage_missed(today - 7, today - 1),
    'fermés sans décision = triage_missed sur 7 jours';
  got := public.project_overview(today, 'tous', p_registre => true) -> 'counts_etat';
  assert (select sum(value::int) from jsonb_each_text(got)) <= (public.project_overview(today, 'tous') ->> 'total')::int, 'états disjoints';
  assert (got ->> 'gardes')::int = (select count(*) from public.project_triage t where t.decision = 'garder'
    and not exists (select 1 from public.triage_candidates c where c.project_id = t.project_id)), 'gardés';

  assert (public.project_overview(today, 'tous', p_etat => 'inconnu') ->> 'total')::int = 0, 'état inconnu : liste vide';
  got := public.project_overview(today);
  assert got -> 'counts_etat' = 'null'::jsonb and got -> 'visas_du_jour' = '[]'::jsonb, 'sans registre : ni états ni visas';
  assert (select bool_and(i ? 'liasse' and i ? 'decision' and i ? 'snooze_until_permit') from jsonb_array_elements(got -> 'items') i), 'lignes à 14 clés';
  assert public.project_overview(today, p_etat => 'a_trier') -> 'visas_du_jour' = '[]'::jsonb, 'visas du jour : registre seulement';

  -- Un visa du jour non annulé apparaît avec ses restants ; les visas annulés n'y sont plus.
  perform set_config('request.jwt.claims', '{"sub":"e5a30000-0000-4000-8000-00000000a001","role":"authenticated"}', true);
  v4 := (public.decide_liasse('autre_metier', array['e5a30000-0000-4000-8000-000000000102']::uuid[], today) ->> 'liasse')::uuid;
  got := public.project_overview(today, p_registre => true) -> 'visas_du_jour';
  assert got @> jsonb_build_array(jsonb_build_object('liasse', v4, 'regle', 'autre_metier', 'n', 1, 'restants', 1)), format('visa du jour : %s', got);
  assert not got @> jsonb_build_array(jsonb_build_object('liasse', (select liasse from t_visas where nom = 'autre_metier'))), 'visa annulé absent';

  -- Onglet « Écartés » : …0102, visé à l'instant, passe avant …0109, écarté hier (des écarts réels peuvent s'intercaler).
  got := public.project_overview(today, 'tous', p_etat => 'ecartes', p_limit => 300);
  assert not exists (select 1 from jsonb_array_elements(got -> 'items') i where i ->> 'decision' <> 'ecarter'), 'écartés seulement';
  assert jsonb_array_length(got -> 'items') >= 2, format('au moins deux écartés : %s', got -> 'items');
  assert not exists (
    select 1 from (select (i ->> 'decided_at')::timestamptz as at, lag((i ->> 'decided_at')::timestamptz) over (order by o) as prev
                   from jsonb_array_elements(got -> 'items') with ordinality as x(i, o)) s
    where s.at > s.prev
  ), 'écartés : du plus récent au plus ancien';
  assert (select x.o from jsonb_array_elements(got -> 'items') with ordinality as x(i, o) where x.i ->> 'id' = 'e5a30000-0000-4000-8000-000000000102')
       < (select x.o from jsonb_array_elements(got -> 'items') with ordinality as x(i, o) where x.i ->> 'id' = 'e5a30000-0000-4000-8000-000000000109'),
    'écartés : le visa du jour avant l''écart d''hier';
  assert (got ->> 'total')::int = (got -> 'counts_etat' ->> 'ecartes')::int, 'total = compte de l''onglet';
  assert (got -> 'items') @> jsonb_build_array(jsonb_build_object('id', 'e5a30000-0000-4000-8000-000000000102', 'liasse', v4, 'liasse_regle', 'autre_metier')),
    'ligne visée';
end;
$$;

-- =====================================================================================================================
-- 13. Droits

do $$
declare
  f text;
begin
  foreach f in array array['public.lots_cfc_of(jsonb)', 'public.content_texts(jsonb, text, text)', 'public.content_holes(jsonb, text, text, text[], text)',
    'public.draft_holes(uuid)', 'public.draft_readiness(date, uuid)', 'public.day_counts(date, uuid)', 'public.decide_liasse(text, uuid[], date)',
    'public.undo_liasse(uuid)', 'public.project_overview(date, text, uuid, text, text, text, text, integer, text, boolean)'] loop
    assert not has_function_privilege('anon', f, 'execute'), format('anon ne doit pas exécuter %s', f);
    assert has_function_privilege('authenticated', f, 'execute'), format('authenticated exécute %s', f);
    assert has_function_privilege('service_role', f, 'execute'), format('service_role exécute %s', f);
  end loop;
  assert not has_function_privilege('anon', 'public.project_triage_sort_du_visa()', 'execute')
     and not has_function_privilege('authenticated', 'public.project_triage_sort_du_visa()', 'execute'), 'fonction du déclencheur : personne ne l''appelle';
  assert not has_table_privilege('anon', 'public.triage_classee', 'select'), 'anon : triage_classee';
  assert not has_table_privilege('anon', 'public.triage_visas', 'select'), 'anon : triage_visas';
  assert has_table_privilege('authenticated', 'public.triage_classee', 'select'), 'authenticated : triage_classee';
  assert not has_table_privilege('authenticated', 'public.triage_classee', 'insert'), 'authenticated : triage_classee en lecture seule';
end;
$$;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

do $$
declare
  call text;
begin
  foreach call in array array[
    'select 1 from public.triage_classee limit 1',
    'select 1 from public.triage_visas limit 1',
    'select public.decide_liasse(''autre_metier'', array[''e5a30000-0000-4000-8000-000000000102'']::uuid[], (now() at time zone ''Europe/Zurich'')::date)',
    'select public.draft_holes()',
    'select public.day_counts((now() at time zone ''Europe/Zurich'')::date)'
  ] loop
    begin
      execute call;
      assert false, format('anon ne doit pas : %s', call);
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

reset role;

select 'mise_en_couleur.sql : tous les essais passent' as resultat;

rollback;
