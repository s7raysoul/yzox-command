-- Essais de la migration 20261115100000 (« Rail des chantiers », v4.0 lot 1b) sur la base locale, sans rien y laisser : tout
-- tourne dans une transaction annulée. Les cas factices (libellés « [Essai] », identifiants fixes) sont portés par deux
-- entreprises factices, E et F, au métier CFC 99 qu'aucune vraie entreprise ni aucun vrai projet n'a : les vraies lignes
-- ne changent pas d'étape. Sur la base réelle, on compare deux lectures entre elles (un nombre et sa liste), jamais à une
-- valeur fixe.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rail_des_chantiers.sql
--
-- now() est figé pour toute la transaction : les fenêtres de 48 heures ne bougent pas pendant les essais.

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

create temp table t_ctx on commit drop as
select (now() at time zone 'Europe/Zurich')::date as today;

-- =====================================================================================================================
-- 1. Signatures, droits, colonnes

do $$
declare
  f text;
begin
  foreach f in array array['public.chantiers_rail(date, uuid[])', 'public.chantiers_chiffres(date, uuid[])',
    'public.recherche_generale(text, integer)', 'public.cle_texte(text)'] loop
    assert to_regprocedure(f) is not null, format('%s existe', f);
    assert not has_function_privilege('anon', f, 'execute'), format('anon ne doit pas exécuter %s', f);
    assert has_function_privilege('authenticated', f, 'execute'), format('authenticated exécute %s', f);
    assert has_function_privilege('service_role', f, 'execute'), format('service_role exécute %s', f);
    -- Une fonction security definer lirait les tables malgré les règles d'accès de l'appelant.
    assert (select not p.prosecdef and l.lanname = 'sql' and p.proconfig @> array['search_path=""']
            from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = to_regprocedure(f)),
      format('%s : sql, security invoker, search_path vide', f);
  end loop;
  assert (select provolatile from pg_proc where oid = 'public.cle_texte(text)'::regprocedure) = 'i', 'cle_texte immuable';
  assert (select bool_and(provolatile = 's') from pg_proc where oid in ('public.chantiers_rail(date, uuid[])'::regprocedure,
    'public.chantiers_chiffres(date, uuid[])'::regprocedure, 'public.recherche_generale(text, integer)'::regprocedure)), 'stables';
  -- Une seule signature par nom (appel nommé de PostgREST sans ambiguïté).
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
          and proname in ('chantiers_rail', 'chantiers_chiffres', 'recherche_generale', 'cle_texte')) = 4, 'une signature par fonction';
  assert pg_get_function_arguments('public.chantiers_rail(date, uuid[])'::regprocedure)
    = 'p_today date, p_companies uuid[] DEFAULT NULL::uuid[]', 'chantiers_rail : arguments';
  assert pg_get_function_arguments('public.chantiers_chiffres(date, uuid[])'::regprocedure)
    = 'p_today date, p_companies uuid[] DEFAULT NULL::uuid[]', 'chantiers_chiffres : arguments';
  assert pg_get_function_arguments('public.recherche_generale(text, integer)'::regprocedure)
    = 'p_q text, p_limite integer DEFAULT 5', 'recherche_generale : arguments';

  -- Colonnes : facultatives, et les calculées le sont vraiment (jamais écrites par l'application).
  assert (select is_nullable = 'YES' and data_type = 'text' from information_schema.columns
          where table_schema = 'public' and table_name = 'companies' and column_name = 'short_name'), 'companies.short_name';
  assert (select is_nullable = 'YES' from information_schema.columns
          where table_schema = 'public' and table_name = 'offer_drafts' and column_name = 'sent_via'), 'offer_drafts.sent_via';
  assert (select is_generated = 'ALWAYS' from information_schema.columns
          where table_schema = 'public' and table_name = 'projects' and column_name = 'cle_recherche'), 'projects.cle_recherche calculée';
  assert (select is_generated = 'ALWAYS' from information_schema.columns
          where table_schema = 'public' and table_name = 'project_analyses' and column_name = 'cle_resume'), 'project_analyses.cle_resume calculée';

  -- Noms courts décidés par le patron, pour les entreprises présentes sous ce nom exact.
  assert not exists (
    select 1 from public.companies c
    join (values ('FS Chauffage et Sanitaire', 'Chauffage'), ('FS Plâtrerie et Peinture', 'Plâtrerie'),
      ('MS Charpente et Couverture', 'Charpente'), ('Uniform', 'Menuiserie'), ('APS Concept Carrelage', 'Carrelage')) v(nom, court)
      on v.nom = c.name
    where c.short_name is distinct from v.court
  ), 'noms courts posés';

  -- Texte comparable.
  assert public.cle_texte('  Corcelles - CORMONDRÈCHE ') = 'corcelles cormondreche', 'cle_texte : accents, casse, tirets';
  assert public.cle_texte('Œuvre d’Étoy') = 'oeuvre d etoy', 'cle_texte : œ et apostrophe';
  assert public.cle_texte('2026-001') = '2026 001', 'cle_texte : numéro de devis';
  assert public.cle_texte('') is null and public.cle_texte(null) is null, 'cle_texte : vide';
end;
$$;

-- =====================================================================================================================
-- 2. Base réelle : chaque nombre est le nombre de lignes de sa liste

create or replace function pg_temp.verifier_coherence(p_today date, p_sel uuid[])
returns void
language plpgsql
as $$
declare
  c jsonb := public.chantiers_chiffres(p_today, p_sel);
  n integer;
begin
  create temp table if not exists t_rail on commit drop as select * from public.chantiers_rail(p_today, p_sel) limit 0;
  truncate t_rail;
  insert into t_rail select * from public.chantiers_rail(p_today, p_sel);

  -- Une ligne par chantier, une étape ou un état hors du rail, jamais les deux.
  assert (select count(*) = count(distinct cle) from t_rail), 'une ligne par chantier';
  assert not exists (select 1 from t_rail where (etape is null) = (hors_rail is null)), 'étape ou hors du rail, exactement un';
  assert not exists (select 1 from t_rail where (etape is not null) <> (rang between 1 and 5)), 'rang de l''étape';
  assert not exists (select 1 from t_rail where (tri is not null) <> (etape = 'nouveau')), 'tri pour un Nouveau seulement';
  assert not exists (select 1 from t_rail where a_rendre and not (sorte = 'appel_offres' and etape in ('nouveau', 'garde'))),
    'à rendre : appel d''offres Nouveau ou Gardé';
  assert not exists (select 1 from t_rail where tri = 'offre_urgente' and not a_rendre), 'une offre urgente est à rendre';
  assert not exists (select 1 from t_rail where devis_a_envoyer and quote_id is null), 'devis à envoyer : un devis';
  -- Le choix d'entreprises : chaque ligne nomme au moins une entreprise choisie, et aucune autre.
  if p_sel is not null then
    assert not exists (select 1 from t_rail where cardinality(company_ids) = 0 or not company_ids <@ p_sel),
      format('entreprises de la ligne dans le choix %s', p_sel);
  end if;

  -- Chaque nombre = les lignes de sa liste.
  assert (c ->> 'offres_a_rendre')::int = (select count(*) from t_rail where a_rendre), 'offres_a_rendre';
  assert (c ->> 'offres_a_decider')::int = (select count(*) from t_rail where tri = 'offre_urgente'), 'offres_a_decider';
  assert (c ->> 'a_trier')::int = (select count(*) from t_rail where tri = 'un_par_un'), 'a_trier';
  assert (c ->> 'en_bloc')::int = (select count(*) from t_rail where tri = 'en_bloc'), 'en_bloc';
  assert (c ->> 'groupes')::int = (select count(distinct liasse_regle) from t_rail where tri = 'en_bloc'), 'groupes';
  assert (c ->> 'en_bloc_autre_metier')::int + (c ->> 'en_bloc_sans_contact')::int = (c ->> 'en_bloc')::int, 'en_bloc par groupe';
  assert (c ->> 'a_relire')::int = (select count(*) from t_rail where a_relire), 'a_relire';
  assert (c ->> 'en_attente_infos')::int = (select count(*) from t_rail where en_attente_infos), 'en_attente_infos';
  assert (c ->> 'devis_a_envoyer')::int = (select count(*) from t_rail where devis_a_envoyer), 'devis_a_envoyer';
  assert (c ->> 'relances')::int = (select count(*) from t_rail where relance_a_faire), 'relances';
  for n in 1..5 loop
    assert (c -> 'etapes' ->> (array['nouveau', 'garde', 'contacte', 'devis', 'signe'])[n])::int
      = (select count(*) from t_rail where rang = n), format('étape %s', n);
  end loop;
  assert (select sum(v::int) from jsonb_each_text(c -> 'hors_rail') x(k, v)) = (select count(*) from t_rail where hors_rail is not null),
    'hors du rail : toutes les lignes';
  assert (select bool_and((c -> 'hors_rail' ->> h)::int = (select count(*) from t_rail where hors_rail = h))
          from unnest(array['perdu', 'mis_de_cote', 'ecarte', 'plus_tard', 'clos', 'reserve']) h), 'hors du rail : par état';
  -- Partition du Nouveau.
  assert (c -> 'etapes' ->> 'nouveau')::int
    = (c ->> 'offres_a_decider')::int + (c ->> 'a_trier')::int + (c ->> 'en_bloc')::int, 'Nouveau = offres + à trier + en bloc';
end;
$$;

do $$
declare
  t date := (select today from t_ctx);
  x record;
  sel uuid[];
begin
  perform pg_temp.verifier_coherence(t, null);
  for x in select id from public.companies where is_active order by name loop
    perform pg_temp.verifier_coherence(t, array[x.id]);
  end loop;
  select array_agg(id order by name) into sel from (select id, name from public.companies where is_active order by name limit 2) s;
  if sel is not null then
    perform pg_temp.verifier_coherence(t, sel);
  end if;

  -- La notation nommée de PostgREST donne la même chose.
  assert public.chantiers_chiffres(p_today => t) = public.chantiers_chiffres(t, null), 'notation nommée';

  -- Le rail reprend la file du Tri : chaque chantier de la file est Nouveau (du jour), en réserve, ou plus avancé (un
  -- brouillon, un devis), et chaque Nouveau ou réserve est dans la file.
  assert not exists (
    select 1 from public.triage_candidates c
    where not exists (select 1 from public.chantiers_rail(t) r where r.project_id = c.project_id
      and (r.rang >= 2 or (r.etape = 'nouveau' and c.due_today) or (r.hors_rail = 'reserve' and not c.due_today)))
  ), 'file du Tri dans le rail';
  assert not exists (
    select 1 from public.chantiers_rail(t) r
    where (r.etape = 'nouveau' or r.hors_rail = 'reserve')
      and not exists (select 1 from public.triage_candidates c where c.project_id = r.project_id)
  ), 'Nouveau et réserve : seulement la file';
  -- Les groupes sont des liasses de la file.
  assert not exists (
    select 1 from public.chantiers_rail(t) r
    where r.tri = 'en_bloc'
      and not exists (select 1 from public.triage_classee c where c.project_id = r.project_id and c.liasse_regle = r.liasse_regle)
  ), 'en bloc : liasse de triage_classee';
  -- Chaque devis sur plans a son chantier.
  assert not exists (select 1 from public.quotes q
    where not exists (select 1 from public.chantiers_rail(t) r
      where r.cle = case when q.project_id is not null then 'p:' || q.project_id else 'q:' || coalesce(q.group_id, q.id) end)),
    'chaque devis a son chantier';
end;
$$;

-- =====================================================================================================================
-- 3. Cas factices

insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000000e1', '[Essai] Entreprise E', null, '{99}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000000f1', '[Essai] Entreprise F', 'Essai F', '{99}', '{VD}', true);

-- Projets : enquêtes et appels d'offres vaudois, pertinents (CFC 99, confiance haute) pour E et F.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end, offer_deadline, created_at, raw)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, x.kind, 'VD', x.commune, '[Essai] ' || x.ref, x.architecte,
  case when x.kind = 'enquete' then (select today from t_ctx) + x.jours end,
  case when x.kind = 'appel_offres' then now() + make_interval(days => x.jours) end,
  now() - make_interval(days => x.age),
  case when x.qna then jsonb_build_object('detail', jsonb_build_object('dates', jsonb_build_object('qnas',
    jsonb_build_array(jsonb_build_object('date', ((select today from t_ctx) + 1)::text))))) end
from (values
  ('00000000-0000-4000-8000-000000000001', 'P1 nouveau', 'enquete', 'Cormondrèche', 'Bureau Essai SA', 3, 0, false),
  ('00000000-0000-4000-8000-000000000002', 'P2 offre urgente', 'appel_offres', 'Onex', null, 1, 0, true),
  ('00000000-0000-4000-8000-000000000003', 'P3 gardé', 'enquete', 'Pully', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000004', 'P4 lettre prête', 'enquete', 'Renens', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000005', 'P5 lettre incomplète', 'enquete', 'Renens', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000006', 'P6 contacté relance', 'enquete', 'Morges', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000007', 'P7 message commun et devis', 'enquete', 'Nyon', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000009', 'P9 écarté', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000010', 'P10 plus tard', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000011', 'P11 mis de côté', 'enquete', 'Vevey', null, 10, 0, false),
  ('00000000-0000-4000-8000-000000000012', 'P12 perdu', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000013', 'P13 clos', 'enquete', 'Vevey', 'Bureau Essai SA', -3, 20, false),
  ('00000000-0000-4000-8000-000000000014', 'P14 réserve', 'enquete', 'Vevey', 'Bureau Essai SA', 20, 10, false),
  ('00000000-0000-4000-8000-000000000015', 'P15 en bloc', 'enquete', 'Vevey', null, 3, 0, false),
  ('00000000-0000-4000-8000-000000000016', 'P16 gardé, délai passé', 'appel_offres', 'Vevey', null, -2, 30, false),
  ('00000000-0000-4000-8000-000000000017', 'P17 relance à valider', 'enquete', 'Vevey', 'Bureau Essai SA', 10, 0, false),
  ('00000000-0000-4000-8000-000000000018', 'P18 message prêt, enquête finie', 'enquete', 'Vevey', 'Bureau Essai SA', -2, 20, false)
) as x(id, ref, kind, commune, architecte, jours, age, qna);

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai] résumé ' || p.source_ref, 'petit', '[{"cfc": "99", "confidence": "haute", "reason": "[Essai]"}]'::jsonb, '[Essai]'
from public.projects p where p.source_ref like '[Essai] %';

-- Décisions du Tri.
insert into public.project_triage (project_id, decision, company_ids, reason, snooze_until, liasse, liasse_regle, decided_at) values
  ('00000000-0000-4000-8000-000000000003', 'garder', '{00000000-0000-4000-8000-0000000000e1}', null, null, null, null, now()),
  ('00000000-0000-4000-8000-000000000009', 'ecarter', '{}', 'autre', null, null, null, now()),
  ('00000000-0000-4000-8000-000000000010', 'plus_tard', '{}', null, (select today from t_ctx) + 5, null, null, now()),
  ('00000000-0000-4000-8000-000000000016', 'garder', '{00000000-0000-4000-8000-0000000000f1}', null, null, null, null, now());
insert into public.triage_visas (id, regle, n) values ('00000000-0000-4000-8000-0000000000a1', 'sans_contact', 1);
insert into public.project_triage (project_id, decision, company_ids, snooze_until, liasse, liasse_regle) values
  ('00000000-0000-4000-8000-000000000011', 'plus_tard', '{}', (select today from t_ctx) + 60, '00000000-0000-4000-8000-0000000000a1', 'sans_contact');

-- Brouillons : une lettre prête (F), une lettre incomplète sans destinataire (E).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-0000000000d4', '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-0000000000f1',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Madame, Monsieur, texte complet."}', 'essai@example.invalid'),
  ('00000000-0000-4000-8000-0000000000d5', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Joignable au [à compléter : téléphone]."}', null);

-- Envois : contacté avec relance passée (E), perdu (E), contacté avec relance préparée à valider (E).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, sent_via, outcome, next_action_on) values
  ('00000000-0000-4000-8000-0000000000d6', '00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'envoye', '{}', now() - interval '10 days', 'courrier', 'en_attente', (select today from t_ctx) - 1),
  ('00000000-0000-4000-8000-0000000000dc', '00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'envoye', '{}', now() - interval '20 days', null, 'perdu', null),
  ('00000000-0000-4000-8000-0000000000dd', '00000000-0000-4000-8000-000000000017', '00000000-0000-4000-8000-0000000000e1',
   'prise_de_contact', 'envoye', '{}', now() - interval '5 days', 'app', 'en_attente', (select today from t_ctx) + 9);
insert into public.follow_ups (draft_id, reason, status, subject, body) values
  ('00000000-0000-4000-8000-0000000000dd', 'sans_reponse', 'a_valider', '[Essai] Relance', '[Essai] Texte');

-- P7 : message commun parti (E signe, F membre), relance dans 5 jours ; F a aussi un devis pas envoyé, un prix manquant.
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, recipient_name, recipient_email, status, sent_at, sent_via) values
  ('00000000-0000-4000-8000-0000000000c7', '00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-0000000000e1',
   '{00000000-0000-4000-8000-0000000000e1,00000000-0000-4000-8000-0000000000f1}', 'email', '[Essai] Bureau', 'essai@example.invalid',
   'envoye', now() - interval '2 days', 'app');
-- P18 : message commun prêt (F), enquête finie : il peut encore partir, il n'est pas « délai passé ».
insert into public.project_contacts (project_id, lead_company_id, company_ids, channel, recipient_name, recipient_email, status, content) values
  ('00000000-0000-4000-8000-000000000018', '00000000-0000-4000-8000-0000000000f1', '{00000000-0000-4000-8000-0000000000f1}', 'email',
   '[Essai] Bureau Dix-huit', 'essai18@example.invalid', 'pret', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet."}');
insert into public.offer_drafts (project_id, company_id, kind, status, content, sent_at, outcome, next_action_on, contact_id, group_member) values
  ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-0000000000e1', 'prise_de_contact', 'envoye', '{}',
   now() - interval '2 days', 'en_attente', (select today from t_ctx) + 5, '00000000-0000-4000-8000-0000000000c7', false),
  ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-0000000000f1', 'prise_de_contact', 'envoye', '{}',
   now() - interval '2 days', 'en_attente', null, '00000000-0000-4000-8000-0000000000c7', true);

insert into public.quotes (id, company_id, project_id, group_id, title, client_name, description, status, positions, sent_at, sent_channel, outcome, accepted_at) values
  ('00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-000000000007', null,
   '[Essai] Devis P7', '[Essai] Client Sept', '[Essai]', 'done',
   '[{"designation": "[Essai] a", "quantity": 1, "unit_price": null}, {"designation": "[Essai] b", "quantity": 1, "unit_price": 10}, {"designation": "[Essai] option", "quantity": 1, "unit_price": 5, "option": true}]',
   null, null, null, null),
  -- Devis sans projet, signé.
  ('00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-0000000000e1', null, null,
   '[Essai] Devis signé', '[Essai] Cliente Huit', '[Essai]', 'done', '[]', now() - interval '3 days', 'main_propre', 'gagne', null),
  -- Deux devis sans projet établis ensemble (E et F) : un seul chantier.
  ('00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-0000000000e1', null, '00000000-0000-4000-8000-0000000000a9',
   '[Essai] Devis groupé E', '[Essai] Client Neuf', '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 3}]', null, null, null, null),
  ('00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000f1', null, '00000000-0000-4000-8000-0000000000a9',
   '[Essai] Devis groupé F', '[Essai] Client Neuf', '[Essai]', 'done', '[{"designation": "[Essai]", "quantity": 1, "unit_price": 4}]', null, null, null, null);

do $$
declare
  t date := (select today from t_ctx);
  e constant uuid := '00000000-0000-4000-8000-0000000000e1';
  f constant uuid := '00000000-0000-4000-8000-0000000000f1';
  r record;
  c jsonb;
begin
  create temp table t_essai on commit drop as
  select 'toutes'::text as portee, * from public.chantiers_rail(t) x where x.titre like '[Essai]%'
  union all select 'E', * from public.chantiers_rail(t, array[e]) x where x.titre like '[Essai]%'
  union all select 'F', * from public.chantiers_rail(t, array[f]) x where x.titre like '[Essai]%';

  -- Nouveau : un par un (architecte nommé), offre urgente (appel d'offres demain), en bloc (sans personne à joindre).
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P1 nouveau';
  assert r.etape = 'nouveau' and r.tri = 'un_par_un' and r.sous_etat = 'propose' and r.company_ids @> array[e, f]
    and r.echeance_type = 'fin_enquete' and r.echeance_on = t + 3, format('P1 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P2 offre urgente';
  assert r.etape = 'nouveau' and r.tri = 'offre_urgente' and r.a_rendre and r.sorte = 'appel_offres'
    and r.questions_on = t + 1 and r.echeance_type = 'questions', format('P2 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P15 en bloc';
  assert r.etape = 'nouveau' and r.tri = 'en_bloc' and r.liasse_regle = 'sans_contact', format('P15 : %s', row_to_json(r));

  -- Gardé sans lettre : pour E seulement (entreprises cochées).
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P3 gardé';
  assert r.etape = 'garde' and r.blocage = 'lettre_a_preparer' and r.company_ids = array[e] and not r.a_relire
    and not r.en_attente_infos, format('P3 : %s', row_to_json(r));
  assert not exists (select 1 from t_essai where portee = 'F' and titre = '[Essai] P3 gardé'), 'P3 : pas pour F';
  -- Gardé, appel d'offres dont le délai est passé : délai passé, pas à rendre.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P16 gardé, délai passé';
  assert r.etape = 'garde' and r.blocage = 'delai_passe' and not r.a_rendre, format('P16 : %s', row_to_json(r));

  -- Message commun prêt, enquête finie : Gardé, à relire, sans « délai passé » ; écrit par F seulement.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P18 message prêt, enquête finie';
  assert r.etape = 'garde' and r.a_relire and r.blocage is null and r.sous_etat = 'pret' and r.company_ids = array[f],
    format('P18 : %s', row_to_json(r));

  -- Lettre prête (F) : Gardé et à relire ; pour E, le chantier est encore Nouveau.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P4 lettre prête';
  assert r.etape = 'garde' and r.a_relire and not r.en_attente_infos and r.sous_etat = 'pret' and r.blocage is null
    and r.company_ids = array[f], format('P4 : %s', row_to_json(r));
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P4 lettre prête';
  assert r.etape = 'nouveau' and not r.a_relire, format('P4 pour E : %s', row_to_json(r));

  -- Lettre incomplète (E) : en attente d'un destinataire (avant les trous), pas prête.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P5 lettre incomplète';
  assert r.etape = 'garde' and r.en_attente_infos and not r.a_relire and r.blocage = 'sans_destinataire' and r.trous = 1,
    format('P5 : %s', row_to_json(r));

  -- Contacté, relance passée ; posté (moyen d'envoi lu sur le brouillon).
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P6 contacté relance';
  assert r.etape = 'contacte' and r.relance_a_faire and r.relance_on = t - 1 and r.blocage = 'relance_due'
    and r.sent_via = 'courrier' and r.echeance_type = 'relance', format('P6 : %s', row_to_json(r));
  -- Contacté, relance préparée à valider (prochaine action plus tard) : relance à faire.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P17 relance à valider';
  assert r.etape = 'contacte' and r.relance_a_faire and r.relance_on = t + 9, format('P17 : %s', row_to_json(r));

  -- P7 : Contacté pour E, Devis pour F et pour toutes ; la relance du message commun vaut pour F (pas encore due).
  select * into r from t_essai where portee = 'E' and titre = '[Essai] P7 message commun et devis';
  assert r.etape = 'contacte' and not r.relance_a_faire and r.relance_on = t + 5 and r.sent_via = 'app' and not r.devis_a_envoyer,
    format('P7 pour E : %s', row_to_json(r));
  select * into r from t_essai where portee = 'F' and titre = '[Essai] P7 message commun et devis';
  assert r.etape = 'devis' and r.devis_a_envoyer and r.prix_manquants = 1 and r.blocage = 'prix_manquant'
    and r.sous_etat = 'a_completer' and r.quote_id = '00000000-0000-4000-8000-0000000000b7' and r.client = '[Essai] Client Sept'
    and r.relance_on = t + 5, format('P7 pour F : %s', row_to_json(r));
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] P7 message commun et devis';
  assert r.etape = 'devis' and r.company_ids = array[f], format('P7 pour toutes : %s', row_to_json(r));

  -- Devis sans projet, signé : son propre chantier.
  select * into r from t_essai where portee = 'toutes' and titre = '[Essai] Devis signé';
  assert r.etape = 'signe' and r.sorte = 'devis_plans' and r.cle = 'q:00000000-0000-4000-8000-0000000000b8'
    and r.project_id is null and not r.devis_a_envoyer, format('devis signé : %s', row_to_json(r));
  -- Deux devis établis ensemble : un seul chantier (le groupe), deux entreprises, à envoyer.
  assert (select count(*) from t_essai where portee = 'toutes' and cle = 'q:00000000-0000-4000-8000-0000000000a9') = 1, 'groupe : une ligne';
  select * into r from t_essai where portee = 'toutes' and cle = 'q:00000000-0000-4000-8000-0000000000a9';
  assert r.etape = 'devis' and r.devis_a_envoyer and r.company_ids @> array[e, f] and cardinality(r.company_ids) = 2
    and r.sous_etat = 'pret' and r.blocage = 'devis_non_envoye', format('groupe : %s', row_to_json(r));
  assert (select count(*) from t_essai where portee = 'E' and cle = 'q:00000000-0000-4000-8000-0000000000a9') = 1, 'groupe pour E';

  -- Hors du rail.
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P9 écarté') = 'ecarte', 'P9 écarté';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P10 plus tard') = 'plus_tard', 'P10 plus tard';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P11 mis de côté') = 'mis_de_cote', 'P11 mis de côté';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P12 perdu') = 'perdu', 'P12 perdu';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P13 clos') = 'clos', 'P13 clos';
  assert (select hors_rail from t_essai where portee = 'toutes' and titre = '[Essai] P14 réserve') = 'reserve', 'P14 réserve';
  -- Un écarté sans entreprise cochée suit les entreprises pertinentes.
  assert (select company_ids @> array[e, f] from t_essai where portee = 'toutes' and titre = '[Essai] P9 écarté'), 'P9 : entreprises pertinentes';

  -- Le choix de deux entreprises : la réunion des deux, à l'étape la plus avancée.
  assert not exists (
    select x.cle from public.chantiers_rail(t, array[e]) x union select y.cle from public.chantiers_rail(t, array[f]) y
    except select z.cle from public.chantiers_rail(t, array[e, f]) z
  ) and not exists (
    select z.cle from public.chantiers_rail(t, array[e, f]) z
    except (select x.cle from public.chantiers_rail(t, array[e]) x union select y.cle from public.chantiers_rail(t, array[f]) y)
  ), 'E et F : réunion de E et de F';
  assert not exists (
    select 1 from public.chantiers_rail(t, array[e, f]) z
    left join public.chantiers_rail(t, array[e]) x on x.cle = z.cle
    left join public.chantiers_rail(t, array[f]) y on y.cle = z.cle
    where z.rang <> greatest(coalesce(x.rang, 0), coalesce(y.rang, 0))
  ), 'E et F : étape la plus avancée';

  -- Les nombres suivent les cas factices (chaque portée reste cohérente avec sa liste).
  perform pg_temp.verifier_coherence(t, null);
  perform pg_temp.verifier_coherence(t, array[e]);
  perform pg_temp.verifier_coherence(t, array[f]);
  perform pg_temp.verifier_coherence(t, array[e, f]);
  c := public.chantiers_chiffres(t, array[e]);
  -- E : P1, P2, P4 (la lettre prête est celle de F), P15 en Nouveau ; P3, P5 en Gardé ; P6, P7, P17 en Contacté ; le groupe
  -- en Devis ; le devis signé en Signé. P16 n'est gardé que pour F.
  assert (c -> 'etapes') = '{"nouveau": 4, "garde": 2, "contacte": 3, "devis": 1, "signe": 1}'::jsonb, format('étapes de E : %s', c -> 'etapes');
  assert (c ->> 'offres_a_rendre')::int = 1 and (c ->> 'offres_a_decider')::int = 1 and (c ->> 'a_trier')::int = 2
    and (c ->> 'en_bloc')::int = 1 and (c ->> 'groupes')::int = 1 and (c ->> 'a_relire')::int = 0
    and (c ->> 'en_attente_infos')::int = 1 and (c ->> 'devis_a_envoyer')::int = 1 and (c ->> 'relances')::int = 2,
    format('nombres de E : %s', c);
  assert (c -> 'hors_rail') = '{"perdu": 1, "mis_de_cote": 1, "ecarte": 1, "plus_tard": 1, "clos": 1, "reserve": 1}'::jsonb,
    format('hors du rail de E : %s', c -> 'hors_rail');
end;
$$;

-- =====================================================================================================================
-- 4. Recherche

do $$
declare
  n integer;
begin
  -- Sans accents ni majuscules, par famille, dans l'ordre des familles.
  assert exists (select 1 from public.recherche_generale('CORMONDRECHE') r where r.famille = 'chantier' and r.titre = '[Essai] P1 nouveau'),
    'chantier par commune sans accent';
  assert exists (select 1 from public.recherche_generale('p7 message') r where r.famille = 'chantier'), 'chantier par titre';
  assert exists (select 1 from public.recherche_generale('client neuf') r where r.famille = 'client' and r.detail like '%2 devis%'),
    'client : un résultat par client, ses devis comptés';
  assert exists (select 1 from public.recherche_generale('devis groupé') r where r.famille = 'devis'), 'devis par titre';
  assert exists (select 1 from public.recherche_generale((select number from public.quotes where id = '00000000-0000-4000-8000-0000000000b8')) r
                 where r.famille = 'devis' and r.id = '00000000-0000-4000-8000-0000000000b8'), 'devis par numéro';
  assert exists (select 1 from public.recherche_generale('[essai] bureau') r where r.famille = 'lettre' and r.sorte = 'message_commun'),
    'lettre : message commun par destinataire';
  assert exists (select 1 from public.recherche_generale('Renens') r where r.famille = 'lettre' and r.id = '00000000-0000-4000-8000-0000000000d4'),
    'lettre : brouillon par commune';
  -- Une ligne d'un message commun n'est pas une lettre de plus.
  assert not exists (select 1 from public.recherche_generale('p7 message') r where r.famille = 'lettre' and r.sorte = 'prise_de_contact'),
    'ligne de message commun absente';
  -- Limite par famille, et ordre des familles.
  select count(*) into n from public.recherche_generale('essai', 2) r where r.famille = 'chantier';
  assert n = 2, format('limite par famille : %s', n);
  assert (select count(*) from public.recherche_generale('essai', 500) r where r.famille = 'chantier') <= 20, 'limite plafonnée à 20';
  assert (select array_agg(distinct famille) from public.recherche_generale('essai', 3)) <@ array['chantier', 'architecte', 'client', 'lettre', 'devis'],
    'familles connues';
  -- Trop court, vide, jokers saisis.
  assert not exists (select 1 from public.recherche_generale('e')), 'un caractère : rien';
  assert not exists (select 1 from public.recherche_generale('   ')), 'vide : rien';
  assert not exists (select 1 from public.recherche_generale(null)), 'nul : rien';
  assert not exists (select 1 from public.recherche_generale('%%')), '« % » n''est pas un joker';
  assert not exists (select 1 from public.recherche_generale('__')), '« _ » n''est pas un joker';
  -- Architecte (vraie base) : trouvé sans accent ni majuscule quand le carnet n'est pas vide.
  if exists (select 1 from public.architects) then
    assert exists (select 1 from public.recherche_generale((select left(public.cle_texte(name), 6) from public.architects order by name limit 1)) r
                   where r.famille = 'architecte'), 'architecte trouvé';
  end if;
end;
$$;

-- =====================================================================================================================
-- 5. Accès : un membre voit ce que voit l'équipe ; un compte sans profil et le rôle anon ne voient rien.

do $$
declare
  t date := (select today from t_ctx);
  membre uuid := (select id from public.profiles order by created_at limit 1);
  attendu jsonb := public.chantiers_chiffres(t);
  vu jsonb;
  n integer;
begin
  if membre is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', membre, 'role', 'authenticated')::text, true);
    set local role authenticated;
    vu := public.chantiers_chiffres(t);
    reset role;
    assert vu = attendu, format('un membre voit les mêmes nombres : %s / %s', vu, attendu);
  else
    raise notice 'aucun profil local : essai du membre sauté';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.chantiers_rail(t);
  reset role;
  assert n = 0, format('compte sans profil : %s chantiers vus', n);

  set local role authenticated;
  select count(*) into n from public.recherche_generale('essai');
  reset role;
  assert n = 0, format('compte sans profil : %s résultats de recherche', n);
end;
$$;

rollback;

\echo 'rail_des_chantiers : tous les essais passent'
