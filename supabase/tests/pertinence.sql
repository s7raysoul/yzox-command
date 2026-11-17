-- Essais de la migration 20261115120000 (pertinence au code exact) sur la base locale, sans rien y laisser : transaction
-- annulée, une seule photo de la base. Cas factices « [Essai] » portés par E et F, aux codes 9931, 9931.x et 9932.5 qu'aucune
-- vraie entreprise ni l'IA n'utilisent.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/pertinence.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- La vue garde ses colonnes, son ordre et ses droits ; plus aucun rapprochement « fiche plus précise que l'IA ».
do $$
begin
  assert (select string_agg(attname, ',' order by attnum) from pg_attribute
          where attrelid = 'public.project_matches'::regclass and attnum > 0 and not attisdropped)
    = 'project_id,company_id,score,reason,matched_cfc,published_on,canton,kind,priority', 'colonnes de project_matches';
  assert (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.project_matches'::regclass), 'security_invoker';
  assert has_table_privilege('authenticated', 'public.project_matches', 'select'), 'lue par l''équipe';
  assert pg_get_viewdef('public.project_matches'::regclass) not like '%code.code ~~ ((t.value ->> ''cfc''::text) || ''.%''::text)%',
    'plus de rapprochement fiche plus précise';
end;
$$;

insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000000e1', '[Essai] Entreprise E', '{9931}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000000f1', '[Essai] Entreprise F', '{9932.5,9931}', '{VD}', true);

insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end, offer_deadline, raw)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, x.kind, 'VD', 'Vevey', '[Essai] ' || x.ref, 'Bureau Essai SA',
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 3 end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + interval '3 days') at time zone 'Europe/Zurich' end,
  case when x.lots is not null then jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes',
    (select jsonb_agg(jsonb_build_object('code', l)) from unnest(x.lots) l)))) end
from (values
  ('00000000-0000-4000-8000-000000000201', 'X1 exact', 'enquete', null::text[]),
  ('00000000-0000-4000-8000-000000000202', 'X2 IA plus précise', 'enquete', null),
  ('00000000-0000-4000-8000-000000000203', 'X3 fiche plus précise', 'enquete', null),
  ('00000000-0000-4000-8000-000000000213', 'L3 appel d''offres sans lot connu', 'appel_offres', null),
  ('00000000-0000-4000-8000-000000000221', 'K1 plus pertinent, brouillon de F', 'enquete', null)
) as x(id, ref, kind, lots);

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', x.trades::jsonb, '[Essai]'
from public.projects p
join (values
  ('00000000-0000-4000-8000-000000000201', '[{"cfc": "9931", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000202', '[{"cfc": "9931.1", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000203', '[{"cfc": "9932", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000213', '[{"cfc": "9931", "confidence": "haute"}]'),
  ('00000000-0000-4000-8000-000000000221', '[{"cfc": "9932", "confidence": "haute"}]')
) as x(id, trades) on x.id::uuid = p.id;

insert into public.offer_drafts (project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-000000000221', '00000000-0000-4000-8000-0000000000f1', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet."}', 'essai@example.invalid');

do $$
declare
  e constant uuid := '00000000-0000-4000-8000-0000000000e1';
  f constant uuid := '00000000-0000-4000-8000-0000000000f1';
begin
  -- Les trois sens du rapprochement.
  assert (select score from public.project_matches where project_id = '00000000-0000-4000-8000-000000000201' and company_id = e) = 3,
    'exact : très pertinent';
  assert (select score from public.project_matches where project_id = '00000000-0000-4000-8000-000000000202' and company_id = e) = 2,
    'IA plus précise que la fiche (99.1 pour 99) : pertinent, un niveau de moins';
  assert not exists (select 1 from public.project_matches where project_id = '00000000-0000-4000-8000-000000000203' and company_id = f),
    'fiche plus précise que l''IA (97.5 pour 97) : plus rapproché';

  -- Les deux entreprises qui ont le code exact sont pertinentes, enquête ou appel d'offres.
  assert (select count(*) from public.project_matches where project_id = '00000000-0000-4000-8000-000000000201' and company_id in (e, f)) = 2,
    'exact : E et F';
  assert (select count(*) from public.project_matches where project_id = '00000000-0000-4000-8000-000000000213' and company_id in (e, f)) = 2,
    'appel d''offres : E et F';

  -- Un chantier qui n'est plus pertinent reste sur le rail. Lot 13 : son brouillon préparé d'office ne le garde pas (Gardé
  -- seulement par décision) : il est Nouveau pour F et pour toutes, quelle que soit la pertinence.
  assert not exists (select 1 from public.project_matches where project_id = '00000000-0000-4000-8000-000000000221'), 'K1 : plus pertinent';
  assert (select etape from public.chantiers_rail(array[f]) r where r.project_id = '00000000-0000-4000-8000-000000000221') = 'nouveau',
    'K1 : Nouveau pour F, son brouillon ne le garde pas';
  assert (select etape from public.chantiers_rail() r where r.project_id = '00000000-0000-4000-8000-000000000221') = 'nouveau',
    'K1 : Nouveau pour toutes les entreprises';
  -- Le Tri suit : X2 est dans la file pour E et F (9931.1 est un sous-code de 9931, que les deux déclarent).
  assert (select company_ids @> array[e, f] from public.triage_candidates where project_id = '00000000-0000-4000-8000-000000000202'),
    'Tri : X2 pour E et F (99.1 est un sous-code de 99)';
  assert not exists (select 1 from public.triage_candidates where project_id = '00000000-0000-4000-8000-000000000203'),
    'Tri : X3 n''est pertinent pour personne';
end;
$$;

-- La promesse centrale : chaque nombre est le nombre de lignes de sa liste, pour toutes les entreprises et chacune.
do $$
declare
  sel uuid[];
  c jsonb;
  k text;
begin
  for sel in select null::uuid[] union all select array[id] from public.companies where is_active loop
    c := public.chantiers_page(sel, null, 0) -> 'chiffres';
    foreach k in array array['offres_a_rendre', 'offres_a_decider', 'offres_gardees_a_rendre', 'a_trier', 'a_relire', 'questions_a_envoyer',
      'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances', 'messages_clients', 'en_bloc'] loop
      assert (c ->> k)::int = (select count(*) from public.chantiers_rail(sel) x where k = any (x.listes)), format('%s : %s', sel, k);
    end loop;
  end loop;
end;
$$;

rollback;

\echo 'pertinence : tous les essais passent'
