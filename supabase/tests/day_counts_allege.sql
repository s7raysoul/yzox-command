-- Essais de la migration 20261117556000 (« day_counts ne calcule plus que ce qui est lu ») sur la base locale, sans rien y
-- laisser : tout tourne dans une transaction annulée, sans ligne factice. On compare des lectures entre elles :
--   1. la fonction garde sa signature, ses droits et ses réglages ;
--   2. elle rend exactement les 17 clés que la v4 lit (18 avec une entreprise : « toutes »), et aucune des 27 retirées ;
--   3. chaque clé est égale à sa définition recalculée de zéro, pour toutes les entreprises et pour chacune, par l'équipe et
--      par la clé de service.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/day_counts_allege.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 1. Signature, droits, réglages.
do $$
declare
  f regprocedure := to_regprocedure('public.day_counts(date, uuid)');
begin
  assert f is not null, 'day_counts existe';
  assert pg_get_function_result(f) = 'jsonb', 'day_counts rend du jsonb';
  assert not has_function_privilege('anon', f, 'execute'), 'anon n''exécute pas day_counts';
  assert has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute'),
    'l''équipe et la clé de service exécutent day_counts';
  assert (select not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = f),
    'day_counts : stable, security invoker, search_path vide';
end;
$$;

-- Une offre « [Essai] » à la fois prête (sa lettre) et à questions prêtes : elle compte dans drafts_letters_ready, jamais
-- dans drafts_questions_ready (« questions prêtes » ne compte que les offres dont la lettre n'est pas prête). Sa fiche
-- d'entreprise est complète (rien que le Word écrirait « [à compléter] ») ; l'appel d'offres est ouvert.
insert into public.companies (id, name, short_name, legal_name, cfc_codes, cantons, is_active, uid_number, address, phone, email,
  website, contact_name, signatory_name, signatory_role, employees_count, founded_year, insurance_rc, certifications, base_locality)
values ('e5b30000-0000-4000-8000-0000000000e1', '[Essai] Offre prête', '[Essai] OP', '[Essai] Offre prête SA', '{9941}', '{VD}', true,
  'CHE-000.000.000', 'Rue d''essai 1, 1000 Lausanne', '021 000 00 00', 'essai@exemple.local', 'https://exemple.local', '[Essai] Contact',
  '[Essai] Signataire', 'Directeur', 10, 2000, '[Essai] RC', '[Essai] ISO', 'Lausanne');
insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, offer_deadline)
values ('e5b30000-0000-4000-8000-000000000001', 'simap', '[Essai] offre prête', 'appel_offres', 'VD', 'Essaiville', '[Essai] offre prête',
  (now() at time zone 'Europe/Zurich')::date, now() + interval '20 days');
insert into public.offer_drafts (id, project_id, company_id, kind, status, recipient_email, content)
values ('e5b30000-0000-4000-8000-0000000000d1', 'e5b30000-0000-4000-8000-000000000001', 'e5b30000-0000-4000-8000-0000000000e1', 'offre', 'brouillon',
  'client@exemple.local', '{"cover_letter": "[Essai] Madame, Monsieur, voici notre offre.", "questions": ["[Essai] Le délai est-il ferme ?"]}');
do $$
begin
  assert (select letter_ready and questions_ready from public.draft_readiness((now() at time zone 'Europe/Zurich')::date, 'e5b30000-0000-4000-8000-0000000000d1')),
    'l''offre d''essai est à la fois prête et à questions prêtes';
end;
$$;

-- Des messages communs « [Essai] » sur deux entreprises (E, l'entreprise de l'offre, et F) : un « pret » avec un passage à
-- compléter, un « a_imprimer » sans trou, un « preparation » (ni prêt, ni à imprimer). Attendu pour chacune :
-- ready_contacts 2, letters_to_post 1, contacts_ready_clean 1.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active)
values ('e5b30000-0000-4000-8000-0000000000f1', '[Essai] Messages communs', '[Essai] MC', '{9941}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, inquiry_end)
select ('e5b30000-0000-4000-8000-00000000001' || n)::uuid, 'vd_camac', '[Essai] message commun ' || n, 'enquete', 'VD', 'Essaiville',
  '[Essai] message commun ' || n, (now() at time zone 'Europe/Zurich')::date, (now() at time zone 'Europe/Zurich')::date + 20
from generate_series(1, 3) n;
insert into public.project_contacts (project_id, lead_company_id, company_ids, channel, recipient_name, recipient_email, recipient_address, content, status)
values
  ('e5b30000-0000-4000-8000-000000000011', 'e5b30000-0000-4000-8000-0000000000e1', '{e5b30000-0000-4000-8000-0000000000e1,e5b30000-0000-4000-8000-0000000000f1}',
   'email', '[Essai] Client', 'client@exemple.local', null,
   '{"email_subject": "[Essai] Votre projet", "email_body": "[Essai] Bonjour [à compléter : nom du maître d''ouvrage], nous avons vu votre projet."}', 'pret'),
  ('e5b30000-0000-4000-8000-000000000012', 'e5b30000-0000-4000-8000-0000000000e1', '{e5b30000-0000-4000-8000-0000000000e1,e5b30000-0000-4000-8000-0000000000f1}',
   'courrier', '[Essai] Client', null, 'Rue d''essai 2, 1000 Lausanne', '{"cover_letter": "[Essai] Madame, Monsieur, nous avons vu votre projet."}', 'a_imprimer'),
  ('e5b30000-0000-4000-8000-000000000013', 'e5b30000-0000-4000-8000-0000000000e1', '{e5b30000-0000-4000-8000-0000000000e1,e5b30000-0000-4000-8000-0000000000f1}',
   'email', '[Essai] Client', 'client@exemple.local', null, '{"email_subject": "[Essai] Votre projet", "email_body": "[Essai] En rédaction."}', 'preparation');

-- Les attestations de E : une AVS qui expire dans 10 jours, remplacée par une plus récente (dans un an) : ne compte pas ; une
-- « autre » qui expire dans 10 jours, avec une « autre » plus récente : compte quand même (une « autre » n'en remplace
-- jamais une autre). Attendu pour E : documents_expiring 1 ; pour F : 0.
insert into public.company_documents (company_id, doc_type, storage_path, file_name, expires_on)
values
  ('e5b30000-0000-4000-8000-0000000000e1', 'avs', '[Essai]/avs-ancienne.pdf', '[Essai] avs ancienne.pdf', (now() at time zone 'Europe/Zurich')::date + 10),
  ('e5b30000-0000-4000-8000-0000000000e1', 'avs', '[Essai]/avs-recente.pdf', '[Essai] avs récente.pdf', (now() at time zone 'Europe/Zurich')::date + 365),
  ('e5b30000-0000-4000-8000-0000000000e1', 'autre', '[Essai]/autre-ancienne.pdf', '[Essai] autre ancienne.pdf', (now() at time zone 'Europe/Zurich')::date + 10),
  ('e5b30000-0000-4000-8000-0000000000e1', 'autre', '[Essai]/autre-recente.pdf', '[Essai] autre récente.pdf', (now() at time zone 'Europe/Zurich')::date + 365);

-- Les valeurs attendues de ces lignes d'essai, pour E et F (chaque clé y est non nulle quelque part et distingue les cas).
create temp table t_attendu on commit drop as
  select * from (values
    ('e5b30000-0000-4000-8000-0000000000e1'::uuid, 'drafts_letters_ready', 1), ('e5b30000-0000-4000-8000-0000000000e1'::uuid, 'drafts_questions_ready', 0),
    ('e5b30000-0000-4000-8000-0000000000e1'::uuid, 'ready_contacts', 2), ('e5b30000-0000-4000-8000-0000000000e1'::uuid, 'letters_to_post', 1),
    ('e5b30000-0000-4000-8000-0000000000e1'::uuid, 'contacts_ready_clean', 1), ('e5b30000-0000-4000-8000-0000000000e1'::uuid, 'documents_expiring', 1),
    ('e5b30000-0000-4000-8000-0000000000f1'::uuid, 'drafts_letters_ready', 0), ('e5b30000-0000-4000-8000-0000000000f1'::uuid, 'drafts_questions_ready', 0),
    ('e5b30000-0000-4000-8000-0000000000f1'::uuid, 'ready_contacts', 2), ('e5b30000-0000-4000-8000-0000000000f1'::uuid, 'letters_to_post', 1),
    ('e5b30000-0000-4000-8000-0000000000f1'::uuid, 'contacts_ready_clean', 1), ('e5b30000-0000-4000-8000-0000000000f1'::uuid, 'documents_expiring', 0)
  ) v (entreprise, cle, valeur);
grant select on t_attendu to authenticated, service_role;

create temp table t_cles on commit drop as select unnest(array[
  'g_client', 'g_signe', 'g_relu', 'g_suivi', 'g_sans_suite', 'g_part_non_envoyee', 'g_devis_pret', 'g_offre_gardee',
  'g_rappel_devis', 'lettres_a_relancer', 'drafts_letters_ready', 'drafts_questions_ready', 'documents_expiring',
  'contacts_ready_clean', 'companies_sheet_incomplete', 'ready_contacts', 'letters_to_post']) as cle;
create temp table t_retirees on commit drop as select unnest(array[
  'triage_due', 'triage_en_liasse', 'triage_liasses', 'triage_decided_cards_today', 'triage_closing_today', 'triage_reserve',
  'triage_closing_2d', 'triage_missed_yesterday', 'triage_reachable', 'triage_decided_today', 'triage_liasse_autre_metier',
  'triage_liasse_installateur', 'triage_liasse_sans_contact', 'drafts_sendable', 'drafts_blocked', 'drafts_holes',
  'drafts_with_holes', 'contacts_holes', 'companies_active', 'companies_incomplete', 'done_contacts_sent', 'done_quotes_sent',
  'done_followups_sent', 'contacts_with_holes', 'profile_holes', 'profile_holes_drafts', 'followups_to_validate']) as cle;
grant select on t_cles, t_retirees to authenticated, service_role;

-- 2 et 3, pour une portée (x nul : toutes les entreprises) : la définition de chaque clé, calculée de zéro.
create function pg_temp.attendu(p_today date, x uuid) returns jsonb language sql stable as $f$
  select jsonb_build_object(
    'g_client', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'client'),
    'g_signe', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'signe'),
    'g_relu', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'relu'),
    'g_suivi', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'suivi'),
    'g_sans_suite', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'sans_suite'),
    'g_part_non_envoyee', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'part_non_envoyee'),
    'g_devis_pret', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'devis_pret'),
    'g_offre_gardee', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'offre_gardee'),
    'g_rappel_devis', (select count(*) from public.day_gestures(p_today, x) g where g.kind = 'rappel_devis'),
    'lettres_a_relancer', case when x is null then public.lettres_a_relancer_du_jour(null) -> 'toutes'
                               else public.lettres_a_relancer_du_jour(x) -> 'entreprise' end,
    'drafts_letters_ready', (select count(*) from public.draft_readiness(p_today) r where r.letter_ready and (x is null or r.company_id = x)),
    'drafts_questions_ready', (select count(*) from public.draft_readiness(p_today) r
                               where r.questions_ready and not r.letter_ready and (x is null or r.company_id = x)),
    'documents_expiring', (select count(*) from public.company_documents d where (x is null or d.company_id = x) and d.expires_on <= p_today + 30
      and (d.doc_type = 'autre' or not exists (select 1 from public.company_documents n
        where n.company_id = d.company_id and n.doc_type = d.doc_type and n.expires_on > d.expires_on))),
    'ready_contacts', (select count(*) from public.project_contacts pc where pc.status in ('pret', 'a_imprimer') and (x is null or x = any (pc.company_ids))),
    'letters_to_post', (select count(*) from public.project_contacts pc where pc.status = 'a_imprimer' and (x is null or x = any (pc.company_ids))),
    -- Prêt sans trou : aucun passage à compléter dans les textes que son canal envoie (relance_postale_trous a la même règle).
    'contacts_ready_clean', (select count(*) from public.project_contacts pc
      where pc.status in ('pret', 'a_imprimer') and (x is null or x = any (pc.company_ids))
        and not exists (
          select 1 from (
            select pc.content ->> 'cover_letter' as t where pc.channel = 'courrier'
            union all select pc.content ->> 'call_script' where pc.channel = 'telephone'
            union all select pc.content ->> 'email_subject' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
            union all select pc.content ->> 'email_body' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
          ) tx cross join lateral regexp_matches(tx.t, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as y(m)
          cross join lateral (select case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end as d) dd
          where tx.t is not null
            and not (dd.d ~ '^\s*$' or (right(y.m[1], 1) = ']' and (dd.d ~ '^\s*(…|\.\.\.)\s*$' or dd.d ~* '^\s*sic\s*!?\s*$'
              or dd.d ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or dd.d ~* '^\s*essai\s*$'
              or (y.m[2] = '(' and dd.d !~* '^\s*[àaÀA]\s+compl[éeÉE]ter')))))),
    'companies_sheet_incomplete', (select count(*) from public.companies co where co.is_active and (x is null or co.id = x)
      and (coalesce(trim(co.signatory_name), '') = '' or coalesce(trim(co.phone), '') = '' or coalesce(trim(co.email), '') = ''
        or coalesce(trim(co.base_locality), '') = '')));
$f$;
grant execute on function pg_temp.attendu(date, uuid) to authenticated, service_role;

create function pg_temp.verifier(p_qui text) returns integer language plpgsql as $f$
declare
  j date := (now() at time zone 'Europe/Zurich')::date;
  t jsonb := public.day_counts(j);
  c jsonb;
  x record;
  n integer := 0;
begin
  assert (select array_agg(k order by k) from jsonb_object_keys(t) k) = (select array_agg(cle order by cle) from t_cles),
    format('%s : les 17 clés, et elles seules (%s)', p_qui, (select array_agg(k order by k) from jsonb_object_keys(t) k));
  assert not exists (select 1 from t_retirees r where t ? r.cle), p_qui || ' : aucune clé retirée';
  assert t = pg_temp.attendu(j, null), format('%s, toutes : %s au lieu de %s', p_qui, t, pg_temp.attendu(j, null));
  for x in select id, name from public.companies union all select '00000000-0000-4000-8000-000000000000'::uuid, 'inconnue' loop
    c := public.day_counts(j, x.id);
    assert (select count(*) from jsonb_object_keys(c)) = 18 and c -> 'toutes' = t, format('%s, %s : 18 clés, toutes', p_qui, x.name);
    assert c - 'toutes' = pg_temp.attendu(j, x.id), format('%s, %s : %s au lieu de %s', p_qui, x.name, c - 'toutes', pg_temp.attendu(j, x.id));
    n := n + 1;
  end loop;
  -- Les lignes d'essai : chaque clé à sa valeur attendue, pour E et F.
  for x in select a.entreprise, a.cle, a.valeur, (public.day_counts(j, a.entreprise) ->> a.cle)::int as rendu from t_attendu a loop
    assert x.rendu = x.valeur, format('%s, essai %s : %s = %s au lieu de %s', p_qui, x.entreprise, x.cle, x.rendu, x.valeur);
  end loop;
  return n;
end;
$f$;
grant execute on function pg_temp.verifier(text) to authenticated, service_role;

-- Par l'équipe (un membre de la base réelle) et par la clé de service.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
select pg_temp.verifier('clé de service') \g /dev/null
reset role;
do $$
declare
  membre uuid := (select p.id from public.profiles p where p.role in ('membre', 'admin') order by p.id limit 1);
begin
  assert membre is not null, 'un membre de l''équipe dans la base';
  perform set_config('request.jwt.claims', json_build_object('sub', membre, 'role', 'authenticated')::text, true);
end;
$$;
set local role authenticated;
select pg_temp.verifier('équipe') \g /dev/null
reset role;

select 'day_counts_allege : tous les essais passent';
rollback;
