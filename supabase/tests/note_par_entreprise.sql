-- Essais de la migration 20261115180000 (note de 0 à 5 par avis et par entreprise) sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprises et chantiers « [Essai] ». Codes d'essai 299, 29, 2771, 283.9 qu'aucune vraie fiche n'a
-- (commençant par 2 pour essayer les lots officiels du bâtiment) ; quelques vrais codes (224, 225.4, 281.6, 271) seulement
-- pour essayer les exclusions décidées par le patron. Les contrôles ne portent que sur les chantiers d'essai.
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
    = 'project_id,company_id,note,motif,raison,code,confiance,departage,hors_zone,hors_choix,mention', 'colonnes';
  assert has_table_privilege('authenticated', 'public.notes_par_entreprise', 'select')
    and not has_table_privilege('authenticated', 'public.notes_par_entreprise', 'insert')
    and not has_table_privilege('anon', 'public.notes_par_entreprise', 'select'), 'l''équipe lit, les visiteurs rien';
  assert not has_function_privilege('anon', 'public.note_exclusions()', 'execute')
    and has_function_privilege('authenticated', 'public.note_exclusions()', 'execute'), 'réglages : lus par l''équipe';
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

-- N1 299 ; N2 2771 et 225.4 (une plâtrerie d'essai) ; N3 281.6 et 282.4 (carrelage) ; N4 inactive ; N5 283.9 (faux-plafonds
-- d'essai) ; N6 224 (couverture) ; N7 299 dans un rayon de 1 km ; N8 299, petits chantiers seulement, sans appels
-- d'offres ; N9 29 (plus large que N1).
insert into public.companies (id, name, cfc_codes, cantons, is_active, radius_km, base_east, base_north, project_sizes, wants_public_tenders) values
  ('00000000-0000-4000-8000-0000000071a0', '[Essai] Note N1', '{299}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071b0', '[Essai] Note N2', '{2771,225.4}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071c0', '[Essai] Note N3 carrelage', '{281.6,282.4}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071d0', '[Essai] Note N4 inactive', '{299}', '{VD}', false, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071e0', '[Essai] Note N5', '{283.9}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071f0', '[Essai] Note N6 couverture', '{224}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071a7', '[Essai] Note N7 rayon', '{299}', '{VD}', true, 1, 2500000, 1150000, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071a8', '[Essai] Note N8 choix', '{299}', '{VD}', true, null, null, null, '{petit}', false),
  ('00000000-0000-4000-8000-0000000071a9', '[Essai] Note N9', '{29}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071aa', '[Essai] Note NC sanitaire', '{25}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071ab', '[Essai] Note NU cuisines', '{258}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071ac', '[Essai] Note NP plâtrerie', '{271}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071ad', '[Essai] Note NM menuiserie', '{273}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000071ae', '[Essai] Note NH chauffage', '{24}', '{VD}', true, null, null, null, '{petit,moyen,grand}', true);

-- Chantiers : n, sorte, canton, lots officiels, titre.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline, lv95_east, lv95_north, raw)
select ('00000000-0000-4000-8000-0000000072' || x.n)::uuid, 'vd_camac', '[Essai] note ' || x.n, x.kind, x.canton, 'Vevey', '[Essai] ' || x.titre,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 20 end, case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich' end,
  2510000, 1150000,
  case when x.lots is not null then jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes',
    (select jsonb_agg(jsonb_build_object('code', l)) from unnest(x.lots) l)))) end
from (values
  ('01', 'enquete', 'VD', null::text[], 'exact sûr'), ('02', 'enquete', 'VD', null, 'exact probable'),
  ('03', 'enquete', 'VD', null, 'exact possible'), ('04', 'enquete', 'VD', null, 'plus précis'),
  ('05', 'enquete', 'VD', null, 'voisin incertain sûr'), ('06', 'enquete', 'VD', null, 'voisin incertain possible'),
  ('07', 'appel_offres', 'VD', array['299.1'], 'lot du métier'), ('08', 'appel_offres', 'VD', array['283'], 'lot plus large incertain'),
  ('09', 'appel_offres', 'VD', array['298'], 'autre lot, IA sûre'), ('10', 'enquete', 'VD', null, 'bâtiment sans métier'),
  ('11', 'enquete', 'VD', null, 'hors bâtiment'), ('12', 'enquete', 'VD', null, 'sans analyse'),
  ('13', 'enquete', 'VD', null, 'analyse en erreur'), ('14', 'enquete', 'GE', null, 'hors canton'),
  ('15', 'enquete', 'VD', null, 'aménagement extérieur'), ('16', 'enquete', 'VD', null, 'intérieur noté'),
  ('17', 'enquete', 'VD', null, 'hors bâtiment avec un code'), ('18', 'appel_offres', 'VD', array['299'], 'lot du métier, IA possible'),
  ('19', 'appel_offres', 'VD', array['298'], 'autre lot, intérieur noté'), ('20', 'appel_offres', 'VD', array['222', '224', '225'], 'étanchéité (Düdingen)'),
  ('21', 'appel_offres', 'VD', array['299', '421'], 'lots mélangés'), ('22', 'appel_offres', 'VD', null, 'appel d''offres sans lot'),
  ('23', 'appel_offres', 'VD', array['224.1'], 'toiture plate seule'), ('24', 'enquete', 'VD', null, 'toit plat noté 224'),
  ('25', 'appel_offres', 'VD', array['225.4'], 'obturation coupe-feu des passages de câbles'),
  ('26', 'appel_offres', 'VD', array['225.4'], 'revêtements coupe-feu'), ('27', 'enquete', 'VD', null, 'chape seule'),
  ('28', 'enquete', 'VD', null, 'chape et carrelage'), ('29', 'enquete', 'VD', null, 'deux métiers'),
  ('30', 'appel_offres', 'VD', array['299'], 'lot du métier sans analyse'), ('31', 'enquete', 'VD', null, 'code noté deux fois'),
  ('32', 'enquete', 'VD', null, 'raison longue'), ('33', 'appel_offres', 'VD', array['291', '292', '293', '294', '295'], 'cinq lots')
) as x(n, kind, canton, lots, titre);

insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model, error)
select ('00000000-0000-4000-8000-0000000072' || x.n)::uuid, '[Essai]', x.taille, x.wt, x.pertinent, x.trades::jsonb, '[Essai]', x.err
from (values
  ('01', 'petit', 'transformation', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr"}]', null::text),
  ('02', 'petit', 'transformation', true, '[{"cfc": "299", "confidence": "moyenne", "reason": "[Essai] probable"}]', null),
  ('03', 'petit', 'transformation', true, '[{"cfc": "299", "confidence": "faible", "reason": "[Essai] possible"}]', null),
  ('04', 'petit', 'autre', true, '[{"cfc": "299.1", "confidence": "haute", "reason": "[Essai] plus précis"}]', null),
  ('05', 'petit', 'autre', true, '[{"cfc": "283", "confidence": "haute", "reason": "[Essai] faux-plafonds"}]', null),
  ('06', 'petit', 'autre', true, '[{"cfc": "283", "confidence": "faible", "reason": "[Essai] faux-plafonds"}]', null),
  ('07', 'petit', 'autre', true, '[]', null),
  ('08', 'petit', 'autre', true, '[]', null),
  ('09', 'petit', 'autre', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr, mais pas un lot"}]', null),
  ('10', 'petit', 'transformation', true, '[]', null),
  ('11', 'petit', 'autre', false, '[]', null),
  ('13', 'petit', 'transformation', true, '[]', '[Essai] erreur'),
  ('14', 'grand', 'transformation', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr"}]', null),
  ('15', 'petit', 'amenagement_exterieur', true, '[]', null),
  ('16', 'petit', 'transformation', true, '[{"cfc": "271", "confidence": "haute", "reason": "[Essai] plâtrerie intérieure"}]', null),
  ('17', 'petit', 'autre', false, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr"}]', null),
  ('18', 'petit', 'autre', true, '[{"cfc": "299", "confidence": "faible", "reason": "[Essai] possible"}]', null),
  ('19', 'petit', 'transformation', true, '[{"cfc": "271", "confidence": "haute", "reason": "[Essai] intérieur"}]', null),
  ('20', 'petit', 'construction_neuve', true, '[{"cfc": "2771", "confidence": "moyenne", "reason": "[Essai] probable"}]', null),
  ('21', 'petit', 'autre', true, '[{"cfc": "299", "confidence": "moyenne", "reason": "[Essai] probable"}]', null),
  ('22', 'petit', 'autre', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] sûr"}]', null),
  ('23', 'petit', 'renovation', true, '[{"cfc": "224", "confidence": "haute", "reason": "[Essai] toiture"}]', null),
  ('24', 'petit', 'renovation', true, '[{"cfc": "224", "confidence": "haute", "reason": "[Essai] étanchéité de la toiture plate"}]', null),
  ('25', 'petit', 'renovation', true, '[]', null),
  ('26', 'petit', 'renovation', true, '[]', null),
  ('27', 'petit', 'transformation', true, '[{"cfc": "281", "confidence": "haute", "reason": "[Essai] chape ciment"}]', null),
  ('28', 'petit', 'transformation', true, '[{"cfc": "281", "confidence": "haute", "reason": "[Essai] chape et carrelage"}]', null),
  ('29', 'petit', 'transformation', true, '[{"cfc": "2771", "confidence": "moyenne", "reason": "[Essai] a"}, {"cfc": "225.4", "confidence": "haute", "reason": "[Essai] b"}]', null),
  ('31', 'petit', 'transformation', true, '[{"cfc": "299", "confidence": "haute", "reason": "[Essai] b"}, {"cfc": "299", "confidence": "haute", "reason": "[Essai] a"}, {"cfc": "299", "confidence": "moyenne", "reason": "[Essai] 0"}]', null),
  ('32', 'petit', 'transformation', true, '[{"cfc": "299", "confidence": "haute", "reason": "' || repeat('[Essai] très long ', 20) || '"}]', null),
  ('33', 'petit', 'autre', true, '[]', null)
) as x(n, taille, wt, pertinent, trades, err);
update public.projects set title = '[Essai] Obturation coupe-feu des passages de câbles' where id = '00000000-0000-4000-8000-000000007225';

-- Lots avec leurs libellés officiels : généraux (281, 282), chape, toiture plate seule, couverture et étanchéité.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, raw)
select ('00000000-0000-4000-8000-0000000072' || x.n)::uuid, 'simap', '[Essai] note ' || x.n, 'appel_offres', 'VD', 'Vevey', '[Essai] ' || x.titre,
  ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich',
  jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', x.lots::jsonb)))
from (values
  ('34', 'revêtements de sol', '[{"code": "281", "label": {"fr": "Revêtements de sol"}}]'),
  ('35', 'chapes', '[{"code": "281", "label": {"fr": "Chapes"}}]'),
  ('36', 'chapes', '[{"code": "281.0", "label": {"fr": "Chapes"}}]'),
  ('37', 'parois', '[{"code": "282", "label": {"fr": "Revêtements de paroi"}}]'),
  ('38', 'toiture plate', '[{"code": "224.1", "label": {"fr": "Couches d''étanchéité toitures plates"}}]'),
  ('39', 'couverture et étanchéité', '[{"code": "222", "label": {"fr": "Ferblanterie"}}, {"code": "224", "label": {"fr": "Couverture"}}, {"code": "225", "label": {"fr": "Etanchéités et isolations spéciales"}}]'),
  ('40', 'déconstruction', '[{"code": "112", "label": {"fr": "Déconstruction"}}]'),
  ('41', 'couverture d''un bâtiment d''exploitation', '[{"code": "324", "label": {"fr": "Couverture"}}]'),
  ('42', 'cuisines', '[{"code": "258", "label": {"fr": "Equipements de cuisine"}}]'),
  ('43', 'Chapes ciment', '[{"code": "281", "label": {"fr": "Revêtements de sol"}}]'),
  ('44', 'Chape anhydrite sur dalle béton', '[{"code": "281", "label": {"fr": "Chapes"}}]'),
  ('45', 'revêtements coupe-feu, accès praticable', '[{"code": "225.4", "label": {"fr": "Revêtements coupe-feu"}}]')
) as x(n, titre, lots);

-- Tour 5 : lots équivalents et métier confirmé par l'IA, sous-codes 14x et 3xx, marché des groupes 2 et 3, chape et
-- carrelage, travaux hors du bâtiment avec des lots.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, raw)
select ('00000000-0000-4000-8000-0000000073' || x.n)::uuid, 'simap', '[Essai] note 3' || x.n, 'appel_offres', 'VD', 'Vevey', '[Essai] ' || x.titre,
  ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich',
  jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', x.lots::jsonb)))
from (values
  ('01', 'couverture d''exploitation, IA sûre', '[{"code": "324", "label": {"fr": "Couverture"}}]'),
  ('02', 'ferblanterie, couverture, étanchéité d''exploitation', '[{"code": "322", "label": {"fr": "Ferblanterie"}}, {"code": "324", "label": {"fr": "Couverture"}}, {"code": "325", "label": {"fr": "Etanchéités et isolations spéciales"}}]'),
  ('03', 'CVC d''un bâtiment existant', '[{"code": "144", "label": {"fr": "Installations CVC"}}]'),
  ('04', 'sanitaire d''un bâtiment existant', '[{"code": "145", "label": {"fr": "Installations sanitaires"}}]'),
  ('05', 'cuisine d''un bâtiment existant', '[{"code": "145.8", "label": {"fr": "Equipements de cuisine"}}]'),
  ('06', 'menuiserie d''exploitation', '[{"code": "373", "label": {"fr": "Menuiserie en bois"}}]'),
  ('07', 'cuisine d''exploitation', '[{"code": "358", "label": {"fr": "Equipements de cuisine"}}]'),
  ('08', 'chauffage, groupes 2 et 3', '[{"code": "24", "label": {"fr": "Chauffage"}}, {"code": "34", "label": {"fr": "Installations CVC"}}]'),
  ('09', 'Nouvelle école – CFC 281.0 / 281.6', '[{"code": "281.0", "label": {"fr": "Chapes"}}, {"code": "281.6", "label": {"fr": "Carrelages"}}]'),
  ('10', 'école neuve', '[{"code": "281", "label": {"fr": "Chapes et revêtements de sol"}}]'),
  ('11', 'ligne de contact', '[{"code": "331", "label": {"fr": "Appareils à courant fort"}}, {"code": "332", "label": {"fr": "Installations à courant fort"}}]')
) as x(n, titre, lots);
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model)
select ('00000000-0000-4000-8000-0000000073' || x.n)::uuid, '[Essai]', 'petit', x.wt, x.pertinent, x.trades::jsonb, '[Essai]'
from (values
  ('01', 'construction_neuve', true, '[{"cfc": "224", "confidence": "haute", "reason": "[Essai] couverture"}]'),
  ('02', 'construction_neuve', true, '[{"cfc": "224", "confidence": "haute", "reason": "[Essai] couverture"}]'),
  ('06', 'transformation', true, '[{"cfc": "273", "confidence": "moyenne", "reason": "[Essai] menuiserie"}]'),
  ('11', 'autre', false, '[]')
) as x(n, wt, pertinent, trades);

-- Enquêtes d'essai pour les règles lues dans la raison de l'IA.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-0000000072' || x.n)::uuid, 'vd_camac', '[Essai] note ' || x.n, 'enquete', 'VD', 'Vevey', '[Essai] note ' || x.n, (now() at time zone 'Europe/Zurich')::date + 20
from unnest(array['50', '51', '52', '53', '54', '55', '56', '57', '58', '59', '60', '61', '62', '63', '64', '65', '66']) as x(n);
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model)
select ('00000000-0000-4000-8000-0000000072' || x.n)::uuid, '[Essai]', 'petit', 'transformation', true, x.trades::jsonb, '[Essai]'
from (values
  ('50', '[{"cfc": "224", "confidence": "haute", "reason": "Toiture plate de l''annexe et couverture en tuiles du corps principal"}]'),
  ('51', '[{"cfc": "224.1", "confidence": "haute", "reason": "[Essai] étanchéité"}]'),
  ('52', '[{"cfc": "25", "confidence": "haute", "reason": "Reconstruction du drainage et du collecteur principal"}]'),
  ('53', '[{"cfc": "25", "confidence": "haute", "reason": "Nouveaux sanitaires de la salle de bains"}]'),
  ('54', '[{"cfc": "221", "confidence": "haute", "reason": "[Essai] fenêtres"}, {"cfc": "23", "confidence": "haute", "reason": "[Essai] électricité"}]'),
  ('55', '[{"cfc": "222", "confidence": "haute", "reason": "[Essai] ferblanterie"}]'),
  ('56', '[{"cfc": "281.6", "confidence": "haute", "reason": "Carrelage du balcon"}]'),
  ('57', '[{"cfc": "281.6", "confidence": "haute", "reason": "Carrelage de la salle de bains"}]'),
  ('58', '[{"cfc": "281", "confidence": "moyenne", "reason": "Chapes et revêtements de sol pour logements neufs (relecture du 15.11.2026)"}]'),
  ('59', '[{"cfc": "258", "confidence": "haute", "reason": "[Essai] cuisine"}]'),
  ('60', '[{"cfc": "281", "confidence": "haute", "reason": "Chape et dalles en grès cérame"}]'),
  ('61', '[{"cfc": "281", "confidence": "haute", "reason": "Chape pour les dalles de nouveaux niveaux"}]'),
  ('62', '[{"cfc": "282", "confidence": "moyenne", "reason": "Revêtements de paroi"}]'),
  ('63', '[{"cfc": "224", "confidence": "haute", "reason": "Étanchéité de la toiture plate à faible pente"}]'),
  ('64', '[{"cfc": "281.6", "confidence": "haute", "reason": "Chape et carrelage"}]'),
  ('65', '[{"cfc": "281.6", "confidence": "haute", "reason": "Carrelage du balcon et de la salle de bains"}]'),
  ('66', '[{"cfc": "281.6", "confidence": "haute", "reason": "Carrelage de la véranda"}]')
) as x(n, trades);

create function pg_temp.n(p text, c uuid) returns text language sql as $f$
  select coalesce(n.note::text, '-') || ' ' || n.motif from public.notes_par_entreprise n
  where n.project_id = ('00000000-0000-4000-8000-0000000072' || p)::uuid and n.company_id = c
$f$;
create function pg_temp.n3(p text, c uuid) returns text language sql as $f$
  select coalesce(n.note::text, '-') || ' ' || n.motif from public.notes_par_entreprise n
  where n.project_id = ('00000000-0000-4000-8000-0000000073' || p)::uuid and n.company_id = c
$f$;
create function pg_temp.r3(p text, c uuid) returns public.notes_par_entreprise language sql as $f$
  select n.* from public.notes_par_entreprise n
  where n.project_id = ('00000000-0000-4000-8000-0000000073' || p)::uuid and n.company_id = c
$f$;
create function pg_temp.r(p text, c uuid) returns public.notes_par_entreprise language sql as $f$
  select n.* from public.notes_par_entreprise n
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
  n5 constant uuid := '00000000-0000-4000-8000-0000000071e0';
  n6 constant uuid := '00000000-0000-4000-8000-0000000071f0';
  n7 constant uuid := '00000000-0000-4000-8000-0000000071a7';
  n8 constant uuid := '00000000-0000-4000-8000-0000000071a8';
  n9 constant uuid := '00000000-0000-4000-8000-0000000071a9';
  nc constant uuid := '00000000-0000-4000-8000-0000000071aa';
  nu constant uuid := '00000000-0000-4000-8000-0000000071ab';
  np constant uuid := '00000000-0000-4000-8000-0000000071ac';
  nm constant uuid := '00000000-0000-4000-8000-0000000071ad';
  nh constant uuid := '00000000-0000-4000-8000-0000000071ae';
  r record;
begin
  -- Codes notés par l'IA.
  assert pg_temp.n('01', n1) = '5 metier_exact', 'code exact, sûr : 5';
  assert pg_temp.n('02', n1) = '4 metier_exact', 'code exact, probable : 4';
  assert pg_temp.n('03', n1) = '3 metier_exact', 'code exact, possible : 3';
  assert pg_temp.n('04', n1) = '5 metier_exact', 'code plus précis que la fiche, sûr : 5';
  assert pg_temp.n('05', n5) = '2 metier_voisin', 'code large incertain (283), sûr : 2';
  assert pg_temp.n('06', n5) = '1 metier_voisin', 'code large incertain, possible : 1';
  assert pg_temp.n('10', n1) = '1 batiment', 'bâtiment sans métier ni travaux proches : 1';
  assert pg_temp.n('15', n1) = '0 aucun', 'aménagement extérieur sans métier : 0';
  assert pg_temp.n('16', n3) = '2 famille' and pg_temp.n('16', n1) = '1 batiment', 'intérieur noté : 2 pour le carrelage seulement';
  assert pg_temp.n('11', n1) = '0 hors_batiment', 'hors du bâtiment, sans code : 0';
  assert pg_temp.n('17', n1) = '2 hors_batiment_code', 'hors du bâtiment avec le code : la note du code, au plus 2';
  assert (pg_temp.r('17', n1)).raison = 'Pas un chantier de bâtiment, même si votre métier y est cité.', 'raison : hors bâtiment avec code';
  assert pg_temp.n('12', n1) = '- non_analyse' and pg_temp.n('13', n1) = '- analyse_en_erreur', 'sans analyse, en erreur : pas de note';

  -- Les lots officiels commandent.
  assert pg_temp.n('07', n1) = '5 lot_metier', 'lot du métier : 5';
  assert pg_temp.n('08', n5) = '3 lot_large', 'lot plus large incertain (283) : 3';
  assert pg_temp.n('09', n1) = '1 lot_autre_metier', 'autre lot, même si l''IA est sûre : 1';
  assert (pg_temp.r('09', n1)).raison = 'Appel d''offres pour un autre lot : 298.', 'raison du plafond';
  assert pg_temp.n('18', n1) = '5 lot_metier', 'lot du métier, l''IA « possible » ne baisse rien : 5';
  assert pg_temp.n('19', n3) = '1 lot_autre_metier', 'autre lot : le plafond l''emporte sur les travaux d''intérieur';
  assert pg_temp.n('20', n2) = '1 lot_autre_metier', 'étanchéité (Düdingen) : ni l''IA ni le lot 225 (pas plus large que 225.4) ne comptent';
  assert pg_temp.n('20', n6) = '5 lot_metier', 'couverture avec un lot 225 dans le même marché : 5, le lot 225 ne retire rien';
  assert pg_temp.n('21', n1) = '5 lot_metier', 'lots mélangés (avec un lot hors du bâtiment) : ils commandent quand même';
  assert pg_temp.n('22', n1) = '5 metier_exact', 'appel d''offres sans lot : l''IA décide';
  assert pg_temp.n('30', n1) = '5 lot_metier', 'lot du métier sans analyse : la note du lot';
  assert pg_temp.n('07', n9) = '1 lot_autre_metier' and pg_temp.n('18', n9) = '1 lot_autre_metier',
    'sous-lot qui est le code d''une autre entreprise : pas pour la fiche plus large';
  assert pg_temp.n('33', n9) = '5 lot_metier', 'sous-lot que personne n''a de plus précis : pour la fiche plus large';
  assert (pg_temp.r('33', n1)).raison = 'Appel d''offres pour d''autres lots : 291, 292, 293…', 'liste de lots coupée, au pluriel, sans « …. »';

  -- Lots généraux plus larges (281, 282) pour le carrelage, sauf la chape ; libellés en clair dans la raison.
  assert pg_temp.n('34', n3) = '3 lot_large', 'lot 281 général : 3 pour le carrelage';
  -- 20261115290000 : « pas forcément <son métier> ».
  assert (pg_temp.r('34', n3)).raison = 'Lot 281 Revêtements de sol, pas forcément du carrelage : à vérifier.',
    'raison du lot plus large, en clair';
  assert pg_temp.n('35', n3) = '1 lot_autre_metier', 'lot 281 qui n''est que de la chape : 1';
  assert pg_temp.n('36', n3) = '1 lot_autre_metier', 'lot 281.0 Chapes : 1';
  assert pg_temp.n('37', n3) = '3 lot_large', 'lot 282 général : 3 pour le carrelage';
  assert pg_temp.n('34', n1) = '1 lot_autre_metier', 'lot 281 général : rien pour une autre entreprise';
  assert pg_temp.n('38', n6) = '1 lot_autre_metier'
    and (pg_temp.r('38', n6)).raison = 'Appel d''offres pour un autre lot : 224.1 Couches d''étanchéité toitures plates.',
    'toiture plate seule : 1, raison en clair';
  assert pg_temp.n('39', n6) = '5 lot_metier' and (pg_temp.r('39', n6)).raison = 'Lot 224 Couverture : c''est votre métier.',
    'couverture et étanchéité : 5, raison en clair';
  assert (pg_temp.r('39', n2)).raison
    = 'Appel d''offres pour d''autres lots : 222 Ferblanterie, 224 Couverture, 225 Etanchéités…',
    'plafond : les lots en clair';

  -- Tour 4 : les lots commandent toujours ; équivalents 3xx ; exclusions sur des textes réels ; familles resserrées.
  assert pg_temp.n('40', n6) = '1 lot_autre_metier' and pg_temp.n('40', n1) = '1 lot_autre_metier', 'lot 112 seul : 1 pour tous';
  assert pg_temp.n('41', n6) = '3 lot_equivalent'
    and (pg_temp.r('41', n6)).raison = 'Lot 324 Couverture, pour un bâtiment existant ou des équipements : à vérifier.',
    'lot 324 Couverture : équivalent de 224, 3';
  assert pg_temp.n('42', nc) = '1 lot_autre_metier' and pg_temp.n('42', nu) = '5 lot_metier', 'cuisines : pas au sanitaire, à la cuisine';
  assert pg_temp.n('59', nc) = '1 batiment' and pg_temp.n('59', nu) = '5 metier_exact', 'code 258 de l''IA : ni métier ni famille du sanitaire';
  assert pg_temp.n('43', n3) = '1 lot_autre_metier', 'lot 281 « Revêtements de sol » pour des chapes ciment : 1';
  assert pg_temp.n('44', n3) = '1 lot_autre_metier', 'lot 281 « Chapes » sur dalle béton : 1';
  assert pg_temp.n('45', n2) = '5 lot_metier', 'coupe-feu, « praticable » n''est pas un câble : 5';
  assert pg_temp.n('50', n6) = '5 metier_exact', 'toiture plate et couverture en tuiles : la couverture compte';
  assert pg_temp.n('51', n6) = '1 batiment', 'code 224.1 de l''IA : pas la couverture';
  assert pg_temp.n('52', nc) = '1 batiment', 'drainage noté 25 : pas le sanitaire';
  assert pg_temp.n('53', nc) = '5 metier_exact', 'sanitaires de la salle de bains : le sanitaire';
  assert pg_temp.n('54', n6) = '1 batiment' and pg_temp.n('54', nc) = '1 batiment', 'fenêtres et électricité : plus des travaux proches';
  assert pg_temp.n('55', n6) = '2 famille', 'ferblanterie : travaux proches de la couverture';
  assert pg_temp.n('56', np) = '1 batiment' and pg_temp.n('56', nu) = '1 batiment', 'carrelage de balcon : pas un travail d''intérieur';
  assert pg_temp.n('57', np) = '2 famille', 'carrelage de salle de bains : travaux d''intérieur';
  assert pg_temp.n('58', n3) = '3 metier_general', 'code 281 de l''IA (chapes et revêtements) : 3 pour le carrelage';
  assert (pg_temp.r('58', n3)).raison not like '%relecture%', 'mention de la relecture retirée';
  assert pg_temp.n('18', n7) = '5 lot_metier' and pg_temp.n('18', n8) = '5 lot_metier', 'même code chez deux entreprises actives : 5 pour chacune';

  -- Tour 5.
  assert pg_temp.n3('01', n6) = '5 lot_equivalent'
    and (pg_temp.r3('01', n6)).raison = 'Lot 324 Couverture, pour un bâtiment existant ou des équipements : c''est votre métier.',
    'lot 324 et 224 sûr : 5, sans « à vérifier »';
  assert pg_temp.n3('02', n6) = '5 lot_equivalent', 'lots 322, 324, 325 et 224 sûr : 5 pour la couverture';
  assert pg_temp.n3('03', nh) = '3 lot_equivalent', 'lot 144 : 3 pour le chauffage';
  assert pg_temp.n3('04', nc) = '3 lot_equivalent', 'lot 145 : 3 pour le sanitaire';
  assert pg_temp.n3('05', nc) = '1 lot_autre_metier' and pg_temp.n3('05', nu) = '3 lot_equivalent', 'lot 145.8 : à la cuisine, jamais au sanitaire';
  assert pg_temp.n3('06', nm) = '4 lot_equivalent', 'lot 373 et 273 probable : 4';
  assert pg_temp.n3('07', nu) = '3 lot_equivalent' and pg_temp.n3('07', nc) = '1 lot_autre_metier', 'lot 358 : à la cuisine, jamais au sanitaire';
  assert pg_temp.n3('08', nh) = '5 lot_metier', 'lots 24 et 34 : le lot du groupe 2 l''emporte, 5';
  assert pg_temp.n3('09', n3) = '5 lot_metier', 'lot 281.6 avec un titre de chape : 5, jamais exclu par la chape';
  assert pg_temp.n3('10', n3) = '3 lot_large', 'lot 281 « Chapes et revêtements de sol » : 3';
  assert pg_temp.n3('11', n1) = '0 lot_autre_metier' and pg_temp.n3('11', nh) = '0 lot_autre_metier', 'hors du bâtiment avec des lots : 0';
  assert pg_temp.n('60', n3) = '3 metier_general', 'chape et dalles en grès : le métier reste';
  assert pg_temp.n('61', n3) = '1 batiment', 'chape pour des dalles de nouveaux niveaux : exclue';
  assert pg_temp.n('62', n3) = '3 metier_general', 'code 282 de l''IA : 3';
  assert pg_temp.n('63', n6) = '1 batiment', 'toiture plate à faible pente : exclue';
  assert pg_temp.n('64', n3) = '5 metier_exact', 'code 281.6 avec « chape » : jamais exclu';
  assert pg_temp.n('65', np) = '2 famille', 'balcon et salle de bains : travaux d''intérieur';
  assert pg_temp.n('66', np) = '2 famille', 'véranda : travaux d''intérieur';

  -- Exclusions décidées par le patron.
  assert pg_temp.n('23', n6) = '1 lot_autre_metier', 'lot 224.1 seul : pas la couverture';
  assert pg_temp.n('24', n6) = '1 batiment', 'code 224 « toiture plate » : ne compte pas';
  assert pg_temp.n('25', n2) = '1 lot_autre_metier', 'coupe-feu autour des câbles : pas la plâtrerie';
  assert pg_temp.n('26', n2) = '5 lot_metier', 'revêtements coupe-feu : la plâtrerie';
  assert pg_temp.n('27', n3) = '1 batiment', 'chape seule : pas le carrelage';
  assert pg_temp.n('28', n3) = '3 metier_general', 'code 281 de l''IA, chape et carrelage : comme un lot général, 3';

  -- Départage, raison stable, raison coupée.
  assert (pg_temp.r('29', n2)).departage = 23 and (pg_temp.r('01', n1)).departage = 13 and (pg_temp.r('02', n1)).departage = 12,
    'départage : nombre de métiers trouvés, puis la meilleure confiance';
  assert (pg_temp.r('07', n1)).departage = 13, 'départage d''un lot du métier';
  assert (pg_temp.r('31', n1)).raison = '[Essai] a.', 'code noté plusieurs fois : la même raison à chaque lecture';
  select * into r from pg_temp.r('32', n1);
  assert r.raison like '%…' and length(r.raison) <= 90 and r.raison !~ ' …$', 'raison longue coupée au dernier mot, 90 caractères au plus';
  -- 20261115210000 : la raison en mots simples, partout (essais et vrais avis).
  assert not exists (select 1 from public.notes_par_entreprise
                     where length(raison) > 90 or raison ~* '\mIA\M|\mcode\M|selon l''IA' or raison !~ '[.…]$'), 'raisons : courtes, sans IA ni code, finies';
  assert (pg_temp.r('10', n1)).raison = 'Bâtiment, sans travaux de votre métier dans l''avis.', 'raison : bâtiment';
  assert (pg_temp.r('15', n1)).raison = 'Rien pour votre métier dans cet avis.', 'raison : rien';
  assert (pg_temp.r('11', n1)).raison = 'Rien pour votre métier : ce n''est pas un chantier de bâtiment.', 'raison : hors bâtiment';
  -- 20261115290000 : le métier voisin en clair, « pas de <son métier> annoncé » ; « pas forcément <son métier> ».
  assert (pg_temp.r('16', n3)).raison like 'Métier voisin (%) : % ; pas de carrelage annoncé.', format('raison : métier voisin (%s)', (pg_temp.r('16', n3)).raison);
  assert (pg_temp.r('58', n3)).raison like '%, pas forcément du carrelage : à vérifier.', format('raison : plus large (%s)', (pg_temp.r('58', n3)).raison);
  assert public.note_raison('Probable', 'Plâtrerie intérieure') = 'Probable : plâtrerie intérieure.'
    and public.note_raison(null, 'piscine') = 'Piscine.' and public.note_raison('Voisins', 'piscine : carrelage') = 'Voisins : piscine, carrelage.',
    'phrase : préfixe, majuscule, un seul deux-points';
  assert public.note_raison_texte('Pose de carrelage (CFC 281.6) code 281.6.') = 'Pose de carrelage', 'texte : sans numéro ni code';

  -- Mentions : la note ne change pas.
  select * into r from pg_temp.r('14', n1);
  assert r.note = 5 and r.hors_zone and not r.hors_choix and r.mention = 'hors de vos cantons', 'hors canton : mention';
  select * into r from pg_temp.r('01', n7);
  assert r.note = 5 and r.hors_zone and r.mention = 'hors de votre rayon', 'hors du rayon : mention';
  select * into r from pg_temp.r('14', n8);
  assert r.note = 5 and r.hors_choix and r.mention like '%taille hors de vos choix%', 'taille : mention de choix';
  select * into r from pg_temp.r('22', n8);
  assert r.note = 5 and r.hors_choix and not r.hors_zone and r.mention = 'appel d''offres public', 'appels d''offres : choix, pas zone';
  assert not (pg_temp.r('01', n1)).hors_zone and (pg_temp.r('01', n1)).mention is null, 'dans la zone : rien';

  -- Entreprise inactive : rien ; chaque avis d'essai, chaque entreprise active.
  assert not exists (select 1 from public.notes_par_entreprise where company_id = n4), 'inactive : rien';
  assert (select count(*) from public.notes_par_entreprise where project_id::text like '00000000-0000-4000-8000-0000000072%')
    = 62 * (select count(*) from public.companies where is_active), 'chaque avis, chaque entreprise active';
  assert (select count(*) from public.notes_par_entreprise where project_id::text like '00000000-0000-4000-8000-0000000073%')
    = 11 * (select count(*) from public.companies where is_active), 'chaque avis du tour 5, chaque entreprise active';
  assert not exists (select 1 from pg_depend d join pg_rewrite w on w.oid = d.objid
                     where d.refobjid = 'public.notes_par_entreprise'::regclass and w.ev_class <> 'public.notes_par_entreprise'::regclass),
    'aucune vue ne lit encore la note';
end;
$$;

-- L'entreprise plus précise désactivée : son sous-lot revient à la fiche plus large (règle générale) ; les cuisines
-- restent hors du sanitaire (exclusion explicite).
reset role;
update public.companies set is_active = false where id in ('00000000-0000-4000-8000-0000000071a0', '00000000-0000-4000-8000-0000000071ab',
  '00000000-0000-4000-8000-0000000071a7', '00000000-0000-4000-8000-0000000071a8');
set local role authenticated;
do $$
begin
  assert pg_temp.n('18', '00000000-0000-4000-8000-0000000071a9') = '5 lot_metier', 'sous-lot 299 : à N9 quand N1 est désactivée';
  assert pg_temp.n('42', '00000000-0000-4000-8000-0000000071aa') = '1 lot_autre_metier', 'cuisines : jamais au sanitaire, même sans la cuisine';
end;
$$;

-- Un non-membre ne lit rien.
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000e102","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.notes_par_entreprise), 'non-membre : rien';
end;
$$;
reset role;

rollback;

\echo 'note_par_entreprise : tous les essais passent'
