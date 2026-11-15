-- Essais de la migration 20261115180000 (note de 0 à 5 par avis et par entreprise) sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprises et chantiers « [Essai] » ; codes 299 et 9963.4 qu'aucune vraie fiche n'a (299 commence
-- par 2 pour essayer les lots officiels du bâtiment) ; 281.6 seulement pour la règle du carrelage. Les contrôles ne portent
-- que sur les chantiers d'essai.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/note_par_entreprise.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- Structure et droits.
do $$
begin
  assert (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.notes_par_entreprise'::regclass), 'security_invoker';
  assert (select string_agg(attname, ',' order by attnum) from pg_attribute
          where attrelid = 'public.notes_par_entreprise'::regclass and attnum > 0 and not attisdropped)
    = 'project_id,company_id,note,motif,raison,code,confiance,hors_zone,hors_zone_raison', 'colonnes';
  assert has_table_privilege('authenticated', 'public.notes_par_entreprise', 'select')
    and not has_table_privilege('authenticated', 'public.notes_par_entreprise', 'insert')
    and not has_table_privilege('anon', 'public.notes_par_entreprise', 'select'), 'l''équipe lit, les visiteurs rien';
  -- Chaque avis réel a une note (ou sa raison s'il n'est pas analysé) pour chaque entreprise active, et rien d'autre.
  assert (select count(*) from public.notes_par_entreprise)
    = (select count(*) from public.projects) * (select count(*) from public.companies where is_active), 'une ligne par avis et par entreprise active';
  assert not exists (select 1 from public.notes_par_entreprise where raison is null or motif is null
                     or (note is not null and note not between 0 and 5)), 'note de 0 à 5, toujours une raison';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000e101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-note-1@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a40000-0000-4000-8000-00000000e102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-note-2@exemple.local', '{"full_name":"[Essai] Non membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000e101';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000e102';

insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000071a0', '[Essai] Note N1', '{299}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000071b0', '[Essai] Note N2', '{9963.4}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000071c0', '[Essai] Note N3 carrelage', '{281.6}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000071d0', '[Essai] Note N4 inactive', '{299}', '{VD}', false);

insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline, raw)
select ('00000000-0000-4000-8000-0000000072' || x.n)::uuid, 'vd_camac', '[Essai] note ' || x.n, x.kind, x.canton, 'Vevey', '[Essai] note ' || x.n,
  case when x.kind = 'enquete' then current_date + 20 end, case when x.kind = 'appel_offres' then now() + interval '20 days' end,
  case when x.lots is not null then jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes',
    (select jsonb_agg(jsonb_build_object('code', l)) from unnest(x.lots) l)))) end
from (values
  ('01', 'enquete', 'VD', null::text[]), ('02', 'enquete', 'VD', null), ('03', 'enquete', 'VD', null), ('04', 'enquete', 'VD', null),
  ('05', 'enquete', 'VD', null), ('06', 'enquete', 'VD', null), ('07', 'appel_offres', 'VD', array['299.1']),
  ('08', 'appel_offres', 'VD', array['29']), ('09', 'appel_offres', 'VD', array['298']), ('10', 'enquete', 'VD', null),
  ('11', 'enquete', 'VD', null), ('12', 'enquete', 'VD', null), ('13', 'enquete', 'VD', null), ('14', 'enquete', 'GE', null),
  ('15', 'enquete', 'VD', null)
) as x(n, kind, canton, lots);

insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model, error)
select ('00000000-0000-4000-8000-0000000072' || x.n)::uuid, '[Essai]', 'petit', x.wt, x.pertinent, x.trades::jsonb, '[Essai]', x.err
from (values
  ('01', 'transformation', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr"}]', null::text),
  ('02', 'transformation', true, '[{"cfc": "299", "confidence": "moyenne", "reason": "[Essai] probable"}]', null),
  ('03', 'transformation', true, '[{"cfc": "299", "confidence": "faible", "reason": "[Essai] possible"}]', null),
  ('04', 'autre', true, '[{"cfc": "299.1", "confidence": "haute", "reason": "[Essai] plus précis"}]', null),
  ('05', 'autre', true, '[{"cfc": "9963", "confidence": "haute", "reason": "[Essai] plus large"}]', null),
  ('06', 'autre', true, '[{"cfc": "9963", "confidence": "moyenne", "reason": "[Essai] plus large"}]', null),
  ('07', 'autre', true, '[]', null),
  ('08', 'autre', true, '[]', null),
  ('09', 'autre', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr, mais pas un lot"}]', null),
  ('10', 'transformation', true, '[]', null),
  ('11', 'autre', false, '[]', null),
  ('13', 'transformation', true, '[]', '[Essai] erreur'),
  ('14', 'transformation', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr"}]', null),
  ('15', 'amenagement_exterieur', true, '[]', null)
) as x(n, wt, pertinent, trades, err);

create function pg_temp.n(p text, c uuid) returns text language sql as $f$
  select coalesce(n.note::text, '-') || ' ' || n.motif from public.notes_par_entreprise n
  where n.project_id = ('00000000-0000-4000-8000-0000000072' || p)::uuid and n.company_id = c
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000e101","role":"authenticated"}', true) \g /dev/null
do $$
declare
  n1 constant uuid := '00000000-0000-4000-8000-0000000071a0';
  n2 constant uuid := '00000000-0000-4000-8000-0000000071b0';
  n3 constant uuid := '00000000-0000-4000-8000-0000000071c0';
  n4 constant uuid := '00000000-0000-4000-8000-0000000071d0';
  r record;
begin
  assert pg_temp.n('01', n1) = '5 metier_exact', 'code exact, sûr : 5';
  assert pg_temp.n('02', n1) = '4 metier_exact', 'code exact, probable : 4';
  assert pg_temp.n('03', n1) = '3 metier_exact', 'code exact, possible : 3';
  assert pg_temp.n('04', n1) = '5 metier_exact', 'code plus précis que la fiche, sûr : 5';
  assert pg_temp.n('05', n2) = '2 metier_voisin', 'code plus large que la fiche, sûr : 2';
  assert pg_temp.n('06', n2) = '1 metier_voisin', 'code plus large que la fiche, probable : 1';
  assert pg_temp.n('07', n1) = '5 lot_metier', 'lot officiel du métier : 5';
  assert pg_temp.n('08', n1) = '3 lot_large', 'lot officiel plus large : 3';
  assert pg_temp.n('09', n1) = '1 lot_autre_metier', 'aucun lot du métier : plafonné à 1, même si l''IA est sûre';
  assert pg_temp.n('10', n1) = '1 batiment', 'chantier de bâtiment sans le métier : 1';
  assert pg_temp.n('10', n3) = '2 interieur', 'carrelage, travaux d''intérieur : 2';
  assert pg_temp.n('11', n1) = '0 hors_batiment' and pg_temp.n('11', n3) = '0 hors_batiment', 'hors du bâtiment : 0';
  assert pg_temp.n('12', n1) = '- non_analyse', 'sans analyse : pas de note';
  assert pg_temp.n('13', n1) = '- analyse_en_erreur', 'analyse en erreur : pas de note';
  assert pg_temp.n('15', n1) = '0 aucun' and pg_temp.n('15', n3) = '0 aucun', 'aménagement extérieur sans le métier : 0';
  -- Hors des cantons de la fiche : mentionné, la note ne change pas.
  select * into r from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000007214' and company_id = n1;
  assert r.note = 5 and r.hors_zone and r.hors_zone_raison = 'hors de vos cantons', 'hors zone : mention seule';
  assert not (select hors_zone from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000007201' and company_id = n1),
    'dans la zone : pas de mention';
  -- La raison, le code et la confiance.
  select * into r from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000007201' and company_id = n1;
  assert r.raison = 'Votre métier 299, sûr selon l''IA : [Essai] sûr' and r.code = '299' and r.confiance = 'haute', 'raison d''un code';
  assert (select raison from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000007209' and company_id = n1)
    = 'Appel d''offres sans lot de votre métier (lots 298).', 'raison du plafond';
  -- Une entreprise inactive n'a pas de note ; chaque avis d'essai en a une pour chaque entreprise active.
  assert not exists (select 1 from public.notes_par_entreprise where company_id = n4), 'inactive : rien';
  assert (select count(*) from public.notes_par_entreprise where project_id::text like '00000000-0000-4000-8000-0000000072%')
    = 15 * (select count(*) from public.companies where is_active), 'chaque avis, chaque entreprise active';
  -- La note ne change rien d'autre : project_matches et le rail restent ceux d'avant (aucun objet ne lit la vue).
  assert not exists (select 1 from pg_depend d join pg_rewrite w on w.oid = d.objid
                     where d.refobjid = 'public.notes_par_entreprise'::regclass and w.ev_class <> 'public.notes_par_entreprise'::regclass),
    'aucune vue ne lit encore la note';
end;
$$;

-- Un non-membre ne lit rien (règles des projets, des analyses et des fiches).
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000e102","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.notes_par_entreprise), 'non-membre : rien';
end;
$$;
reset role;

rollback;

\echo 'note_par_entreprise : tous les essais passent'
