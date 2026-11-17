-- Essais de la migration 20261115290000 (le barème et les raisons) sur la base locale, sans rien y laisser : transaction
-- annulée. Entreprises et chantiers « [Essai] » (codes de vraies fiches : 24 et 25, 281.6 et 282.4, 214 et 224, 271).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/bareme_et_raisons.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into public.companies (id, name, cfc_codes, cantons, is_active, project_sizes, wants_public_tenders) values
  ('00000000-0000-4000-8000-0000000094a0', '[Essai] Chauffage', '{24,25}', '{VD}', true, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000094b0', '[Essai] Carrelage', '{281.6,282.4}', '{VD}', true, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000094c0', '[Essai] Charpente', '{214,224,283.4}', '{VD}', true, '{petit,moyen,grand}', true),
  ('00000000-0000-4000-8000-0000000094d0', '[Essai] Plâtrerie', '{271,285,227,283.1,283.2,283.3,283.5}', '{VD}', true, '{petit,moyen,grand}', true);

-- Appels d'offres : 248 seul, 348 (exploitation), 244 seul, 244 et 248, 281 général, 283 général.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, raw)
select ('00000000-0000-4000-8000-0000000094' || x.n)::uuid, 'simap', '[Essai] bareme ' || x.n, 'appel_offres', 'VD', 'Vevey', '[Essai] ' || x.titre,
  ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich',
  jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', x.lots::jsonb)))
from (values
  ('01', 'automatismes', '[{"code": "248", "label": {"fr": "Automatismes du bâtiment"}}]'),
  ('02', 'automatismes d''exploitation', '[{"code": "348", "label": {"fr": "Automatismes du bâtiment"}}]'),
  ('03', 'ventilation', '[{"code": "244", "label": {"fr": "Installations de ventilation"}}]'),
  ('04', 'ventilation et automatismes', '[{"code": "244", "label": {"fr": "Installations de ventilation"}}, {"code": "248", "label": {"fr": "Automatismes du bâtiment"}}]'),
  ('05', 'revêtements de sol', '[{"code": "281", "label": {"fr": "Revêtements de sol"}}]'),
  ('06', 'faux-plafonds', '[{"code": "283", "label": {"fr": "Faux-plafonds"}}]')
) as x(n, titre, lots);
-- Enquêtes lues par l'analyse : 248 noté sûr ; ventilation notée 24 (consigne de l'analyse) ; 271 (cloisons) ; 281 (sols) ; 226 (façade).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-0000000094' || n)::uuid, 'vd_camac', '[Essai] bareme ' || n, 'enquete', 'VD', 'Vevey', '[Essai] bareme ' || n,
  (now() at time zone 'Europe/Zurich')::date + 20
from unnest(array['11', '12', '13', '14', '15', '16']) n;
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model)
select ('00000000-0000-4000-8000-0000000094' || x.n)::uuid, '[Essai]', 'petit', 'transformation', true, x.trades::jsonb, '[Essai]'
from (values
  ('11', '[{"cfc": "248", "confidence": "haute", "reason": "Régulation et automatismes du bâtiment"}]'),
  ('12', '[{"cfc": "24", "confidence": "haute", "reason": "Ventilation double flux"}]'),
  ('13', '[{"cfc": "271", "confidence": "haute", "reason": "Cloisons"}]'),
  ('14', '[{"cfc": "281", "confidence": "haute", "reason": "Revêtements de sol à renouveler"}]'),
  ('15', '[{"cfc": "226", "confidence": "haute", "reason": "Façades de l''extension à isoler et crépir, ainsi que les embrasures"}]'),
  ('16', '[{"cfc": "271", "confidence": "haute", "reason": "Cloisonnements possibles pour créer les nouveaux locaux du rez-de-chaussée et de l''étage"}]')
) as x(n, trades);

create function pg_temp.r(p text, c text) returns public.notes_par_entreprise language sql as $f$
  select * from public.notes_par_entreprise
  where project_id = ('00000000-0000-4000-8000-0000000094' || p)::uuid and company_id = ('00000000-0000-4000-8000-0000000094' || c || '0')::uuid
$f$;

do $$
declare
  r public.notes_par_entreprise;
begin
  -- 1. Les automatismes du bâtiment ne sont pas le métier de la fiche 24 (décision du 16.11.2026) ; la ventilation l'est.
  r := pg_temp.r('01', 'a');
  assert r.note = 1 and r.motif = 'lot_autre_metier' and r.raison = 'Appel d''offres pour un autre lot : 248 Automatismes du bâtiment.',
    format('lot 248 : %s %s %s', r.note, r.motif, r.raison);
  r := pg_temp.r('02', 'a');
  assert r.note = 1 and r.motif = 'lot_autre_metier', format('lot 348 (exploitation) : %s %s', r.note, r.motif);
  r := pg_temp.r('03', 'a');
  assert r.note = 5 and r.motif = 'lot_metier', 'lot 244 : 5';
  r := pg_temp.r('04', 'a');
  assert r.note = 5 and r.code = '244' and r.raison like 'Lot 244 %: c''est votre métier.', format('lots 244 et 248 : la note du 244 (%s)', r.raison);
  r := pg_temp.r('11', 'a');
  assert r.note < 5 and r.motif <> 'metier_exact', format('248 noté par l''analyse : pas le métier (%s %s)', r.note, r.motif);
  r := pg_temp.r('12', 'a');
  assert r.note = 5 and r.motif = 'metier_exact', 'ventilation notée 24 par l''analyse : 5';
  assert exists (select 1 from public.note_exclusions() e where e.fiche = '24' and e.code = '^248' and e.sur = 'lot')
    and exists (select 1 from public.note_exclusions() e where e.fiche = '24' and e.code = '^248' and e.sur = 'ia')
    and not exists (select 1 from public.note_exclusions() e where e.code ~ '244'), 'exclusions : 248, pas 244';

  -- 2. Note 2 : le métier voisin en clair, ce que dit l'avis, « pas de <son métier> annoncé ».
  r := pg_temp.r('13', 'b');
  assert r.note = 2 and r.raison = 'Métier voisin (plâtrerie) : cloisons ; pas de carrelage annoncé.', format('carrelage, cloisons : %s', r.raison);
  r := pg_temp.r('15', 'd');
  assert r.note = 2 and r.raison = 'Métier voisin (façade) : façades de l''extension à isoler ; pas de peinture annoncée.',
    format('plâtrerie, façade : %s', r.raison);
  r := pg_temp.r('15', 'c');
  assert r.note = 2 and r.raison like 'Métier voisin (façade) : % ; pas de charpente annoncée.', format('charpente, façade : %s', r.raison);
  r := pg_temp.r('16', 'b');
  assert r.note = 2 and r.raison = 'Métier voisin (plâtrerie) : cloisonnements possibles ; pas de carrelage annoncé.',
    format('texte long : sa première proposition (%s)', r.raison);
  -- Plus large : le libellé, « pas forcément <son métier> : à vérifier ».
  r := pg_temp.r('14', 'b');
  assert r.note = 3 and r.raison = 'Chapes et revêtements de sol, pas forcément du carrelage : à vérifier.', format('code 281 : %s', r.raison);
  r := pg_temp.r('05', 'b');
  assert r.note = 3 and r.raison = 'Lot 281 Revêtements de sol, pas forcément du carrelage : à vérifier.', format('lot 281 : %s', r.raison);
  r := pg_temp.r('06', 'c');
  assert r.note = 3 and r.raison = 'Lot 283 Faux-plafonds, pas forcément en bois : à vérifier.', format('lot 283, charpente : %s', r.raison);
  r := pg_temp.r('06', 'd');
  assert r.note = 3 and r.raison = 'Lot 283 Faux-plafonds, pas forcément de la plâtrerie : à vérifier.', format('lot 283, plâtrerie : %s', r.raison);

  -- Les mots : accords et élisions.
  assert public.note_pas_de('automatismes', 'mp') = 'pas d''automatismes annoncés'
    and public.note_pas_de('plâtrerie', 'f') = 'pas de plâtrerie annoncée' and public.note_pas_de('carrelage', 'm') = 'pas de carrelage annoncé',
    'pas de … annoncé : accords';
  assert (select nom from public.note_metier('281.61')) = 'carrelage' and (select nom from public.note_metier('241')) = 'chauffage'
    and (select nom from public.note_metier('248')) = 'automatismes' and not exists (select 1 from public.note_metier('999')), 'métier d''un code';
  assert public.note_raison_voisin('271', '', array['281.6']) = 'Métier voisin (plâtrerie) : pas de carrelage annoncé.', 'sans texte';
  assert length(public.note_raison_voisin('271', repeat('mot ', 60), array['281.6'])) <= 90, 'jamais plus de 90 caractères';

  -- Partout (essais et vrais avis) : plus d'anciennes formes ; courtes et finies.
  assert not exists (select 1 from public.notes_par_entreprise where raison ~ 'Travaux voisins de votre métier|lus large que votre métier'),
    'plus d''anciennes formes';
  assert not exists (select 1 from public.notes_par_entreprise where length(raison) > 90 or raison !~ '[.…]$'), 'raisons : 90 au plus, finies';
end;
$$;

rollback;

\echo 'bareme_et_raisons : tous les essais passent'
