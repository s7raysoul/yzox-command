-- Essais de la migration 20261117300000 (Chercher, la liste d'une commune et la Carte, par entreprise) sur la base locale,
-- sans rien y laisser : transaction annulée. Deux entreprises « [Essai] » (P et C), quatre chantiers « [Essai] »
-- (Cressier NE, Cressier FR, Carouge (GE), Carouge GE), 26 devis, deux lettres et un message commun, tous trouvés par le
-- mot « quetzalessai » (aucune vraie ligne ne le porte).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/recherche_par_entreprise.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000f301', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-recherche@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000f301';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f3a0', '[Essai] Recherche P', '[Essai] P', '{9991}', '{VD,FR,GE,NE}', true),
  ('00000000-0000-4000-8000-00000000f3b0', '[Essai] Recherche C', '[Essai] C', '{9992}', '{VD,FR,GE,NE}', true);
-- Positions en coordonnées suisses (lat et lon en sont calculées).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, lv95_east, lv95_north, published_on, inquiry_end) values
  ('00000000-0000-4000-8000-00000000f311', 'ne_sitn', '[Essai] QZ-998877', 'enquete', 'NE', 'Cressier', '[Essai] Quetzalessai Cressier NE',
   2568000, 1209000, (now() at time zone 'Europe/Zurich')::date - 2, (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-00000000f312', 'fr_fo', '[Essai] QZ-998878', 'enquete', 'FR', 'Cressier', '[Essai] Quetzalessai Cressier FR',
   2577000, 1188000, (now() at time zone 'Europe/Zurich')::date - 2, (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-00000000f313', 'ge_sitg', '[Essai] QZ-998879', 'enquete', 'GE', 'Carouge (GE)', '[Essai] Quetzalessai Carouge un',
   2500000, 1115000, (now() at time zone 'Europe/Zurich')::date - 2, (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-00000000f314', 'ge_sitg', '[Essai] QZ-998880', 'enquete', 'GE', '  Carouge ', '[Essai] Quetzalessai Carouge deux',
   2500000, 1115000, (now() at time zone 'Europe/Zurich')::date - 3, (now() at time zone 'Europe/Zurich')::date + 20);
-- 25 devis récents de C, un plus ancien de P, au même client (même nom, même e-mail : un seul client).
insert into public.quotes (company_id, project_id, title, client_name, client_email, description, created_at)
select '00000000-0000-4000-8000-00000000f3b0', null, '[Essai] Quetzalessai devis C ' || i, '[Essai] Quetzalessai Client',
  'quetzal@exemple.invalid', '[Essai]', now() - make_interval(mins => i)
from generate_series(1, 25) i;
insert into public.quotes (id, company_id, project_id, title, client_name, client_email, description, created_at) values
  ('00000000-0000-4000-8000-00000000f3d1', '00000000-0000-4000-8000-00000000f3a0', null,
   '[Essai] Quetzalessai devis P', '[Essai] Quetzalessai Client', 'quetzal@exemple.invalid', '[Essai]', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich');
insert into public.offer_drafts (id, project_id, company_id, kind, status, content) values
  ('00000000-0000-4000-8000-00000000f3e1', '00000000-0000-4000-8000-00000000f311', '00000000-0000-4000-8000-00000000f3a0', 'prise_de_contact',
   'brouillon', '{"email_subject": "[Essai] Lettre de P"}'),
  ('00000000-0000-4000-8000-00000000f3e2', '00000000-0000-4000-8000-00000000f312', '00000000-0000-4000-8000-00000000f3b0', 'prise_de_contact',
   'brouillon', '{"email_subject": "[Essai] Lettre de C"}');
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, status, content) values
  ('00000000-0000-4000-8000-00000000f3c1', '00000000-0000-4000-8000-00000000f313', '00000000-0000-4000-8000-00000000f3b0',
   '{00000000-0000-4000-8000-00000000f3b0}', 'preparation', '{"email_subject": "[Essai] Message de C"}');

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return sqlstate;
end;
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f301","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- recherche_generale : le filtre par entreprise passe avant le classement ; commune, canton, total.
do $$
declare
  p constant uuid := '00000000-0000-4000-8000-00000000f3a0';
  c constant uuid := '00000000-0000-4000-8000-00000000f3b0';
  r record;
begin
  -- Toutes les entreprises.
  assert (select count(*) from public.recherche_generale('quetzalessai', 20) where famille = 'devis') = 20, 'toutes : 20 devis';
  assert (select min(total) = 26 and max(total) = 26 from public.recherche_generale('quetzalessai', 20) where famille = 'devis'), 'toutes : 26 au total';
  select * into r from public.recherche_generale('quetzalessai', 20) where famille = 'client';
  assert r.detail like '%26 devis' and r.total = 1 and r.company_ids @> array[p, c], format('toutes : un client, 26 devis (%s)', r);
  assert (select count(*) from public.recherche_generale('quetzalessai', 20) where famille = 'lettre') = 3, 'toutes : 3 lettres';
  -- Plâtrerie seule (P) : son devis, bien que 25 devis de C soient plus récents ; le client ne compte que son devis.
  assert (select array_agg(id) from public.recherche_generale('quetzalessai', 20, array[p]) where famille = 'devis')
         = array['00000000-0000-4000-8000-00000000f3d1'::uuid], 'P : son devis';
  assert (select total from public.recherche_generale('quetzalessai', 20, array[p]) where famille = 'devis') = 1, 'P : total 1';
  select * into r from public.recherche_generale('quetzalessai', 20, array[p]) where famille = 'client';
  assert r.id = '00000000-0000-4000-8000-00000000f3d1' and r.detail like '%1 devis' and r.company_ids = array[p] and r.quand = (now() at time zone 'Europe/Zurich')::date - 1,
    format('P : le client ouvre le devis de P (%s)', r);
  assert (select array_agg(id) from public.recherche_generale('quetzalessai', 20, array[p]) where famille = 'lettre')
         = array['00000000-0000-4000-8000-00000000f3e1'::uuid], 'P : sa lettre seule (ni celle ni le message de C)';
  -- C seule : 20 devis sur 25, sa lettre et son message commun.
  assert (select count(*) = 20 and min(total) = 25 from public.recherche_generale('quetzalessai', 20, array[c]) where famille = 'devis'), 'C : 20 sur 25';
  assert (select count(*) = 2 and min(total) = 2 from public.recherche_generale('quetzalessai', 20, array[c]) where famille = 'lettre'), 'C : 2 lettres';
  assert (select detail like '%25 devis' from public.recherche_generale('quetzalessai', 20, array[c]) where famille = 'client'), 'C : 25 devis';
  -- Aucune entreprise : ni client, ni lettre, ni devis ; les chantiers restent.
  assert not exists (select 1 from public.recherche_generale('quetzalessai', 20, '{}') where famille in ('client', 'lettre', 'devis')), 'aucune';
  -- Les chantiers ne se filtrent pas par entreprise ; commune et canton à part ; le total avant la limite.
  assert (select count(*) from public.recherche_generale('quetzalessai', 20, array[p]) where famille = 'chantier') = 4, 'chantiers : 4';
  assert (select count(*) = 2 and min(total) = 4 from public.recherche_generale('quetzalessai', 2) where famille = 'chantier'), 'chantiers : 2 sur 4';
  select * into r from public.recherche_generale('quetzalessai cressier ne', 5) where famille = 'chantier';
  assert r.id = '00000000-0000-4000-8000-00000000f311' and r.commune = 'Cressier' and r.canton = 'NE', format('commune et canton : %s', r);
  assert (select commune from public.recherche_generale('quetzalessai deux', 5) where famille = 'chantier') = 'Carouge', 'commune sans espaces';
  assert (select bool_and(commune is not null and canton is not null) from public.recherche_generale('quetzalessai', 20) where famille = 'lettre'),
    'lettres : commune et canton du chantier';
  assert (select bool_and(commune is null) from public.recherche_generale('quetzalessai', 20) where famille in ('client', 'devis')), 'client, devis : sans commune';
  -- Le n° de dossier, l'échappement, la coupe, les appels d'avant.
  assert (select count(*) from public.recherche_generale('998877', 5) where famille = 'chantier') = 1, 'n° de dossier';
  assert (select count(*) from public.recherche_generale('qz 998879', 5) where famille = 'chantier') = 1, 'n° de dossier, avec le tiret';
  assert not exists (select 1 from public.recherche_generale('quetzal_ssai', 20)), '_ pris tel quel';
  assert not exists (select 1 from public.recherche_generale('quetzalessai%', 20)), '% pris tel quel';
  assert not exists (select 1 from public.recherche_generale('q', 20)), 'un caractère : rien';
  -- Les 100 premiers caractères seulement : le mot qui suit 98 caractères n'est pas lu.
  assert (select count(*) from public.recherche_generale('quetzalessai ' || repeat('a', 85) || ' qz', 20) where famille = 'devis') = 0,
    'un mot sans résultat dans les 100 caractères';
  assert (select count(*) from public.recherche_generale('quetzalessai ' || repeat(' ', 90) || 'zzzzzzzz', 20) where famille = 'devis') = 20,
    'le mot après le 100e caractère n''est pas lu';
  assert (select count(*) from public.recherche_generale(p_q => 'quetzalessai', p_limite => 5) where famille = 'devis') = 5, 'appel d''avant (nommé)';
  assert (select count(*) from public.recherche_generale('quetzalessai') where famille = 'devis') = 5, 'appel d''avant (défaut 5)';
end;
$$;

-- =====================================================================================================================
-- commune_cle.
do $$
begin
  assert public.commune_cle('Carouge (GE)') = 'carouge' and public.commune_cle('  Carouge ') = 'carouge', 'Carouge';
  assert public.commune_cle('Renens (vd)') = 'renens', 'suffixe en minuscules';
  assert public.commune_cle('Forel (Lavaux)') = 'forel (lavaux)', 'Lavaux gardé';
  assert public.commune_cle('Genève (Ville)') = 'geneve (ville)', 'Ville gardée';
  assert public.commune_cle('Marin - Epagnier') = public.commune_cle('Marin-Epagnier'), 'tirets';
  assert public.commune_cle('Villars-sur-Glâne') = 'villars sur glane', 'accents';
  assert public.commune_cle(null) is null and public.commune_cle('  ') is null, 'vide';
end;
$$;

-- =====================================================================================================================
-- chantiers_page : plusieurs chantiers d'un coup (p_cles).
do $$
declare
  p constant uuid := '00000000-0000-4000-8000-00000000f3a0';
  cles constant text[] := array['p:00000000-0000-4000-8000-00000000f311', 'p:00000000-0000-4000-8000-00000000f312',
                                'p:00000000-0000-4000-8000-00000000f313', 'p:00000000-0000-4000-8000-00000000f314',
                                'p:00000000-0000-4000-8000-00000000f3ff'];
  j jsonb;
  l jsonb;
begin
  j := public.chantiers_page(p_companies => array[p], p_cles => cles, p_chiffres => false);
  assert j -> 'chiffres' = 'null'::jsonb and (j ->> 'total')::int = 4 and jsonb_array_length(j -> 'lignes') = 4, format('4 lignes : %s', j ->> 'total');
  assert j -> 'cles' = to_jsonb(cles), 'les clés demandées';
  assert not exists (select 1 from jsonb_array_elements(j -> 'lignes') x where x ->> 'cle' = 'p:00000000-0000-4000-8000-00000000f3ff'), 'inconnue absente';
  -- Chaque ligne : la même que lue seule (p_cle).
  for l in select x from jsonb_array_elements(j -> 'lignes') x loop
    assert l = (public.chantiers_page(p_companies => array[p], p_cle => l ->> 'cle', p_chiffres => false) -> 'lignes' -> 0),
      format('même ligne que seule : %s', l ->> 'cle');
  end loop;
  -- Même avec p_chiffres vrai : pas de nombres.
  assert public.chantiers_page(p_cles => cles) -> 'chiffres' = 'null'::jsonb, 'pas de nombres';
end;
$$;
do $$
declare
  k text := '''p:00000000-0000-4000-8000-00000000f311''';
begin
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array[' || k || '], p_liste => ''nouveau'')') = '22023', 'avec une liste';
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array[' || k || '], p_cle => ' || k || ')') = '22023', 'avec p_cle';
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array[' || k || '], p_commune => ''Cressier'', p_canton => ''NE'')') = '22023', 'avec commune';
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array[]::text[])') = '22023', 'vide';
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array[''q:00000000-0000-4000-8000-00000000f311''])') = '22023', 'q:';
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array[''p:x''])') = '22023', 'mal formée';
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array(select ' || k || ' from generate_series(1, 101)))') = '22023', '101';
  assert pg_temp.erreur('select public.chantiers_page(p_cles => array(select ' || k || ' from generate_series(1, 100)))') = '', '100 : permis';
end;
$$;

-- =====================================================================================================================
-- chantiers_page : la liste d'une commune (p_commune, p_canton).
do $$
declare
  j jsonb;
  k text;
begin
  -- Cressier NE : le chantier de NE, jamais celui de FR ; chaque ligne est du canton et de la commune.
  j := public.chantiers_page(p_commune => 'Cressier', p_canton => 'NE', p_limite => 500);
  assert exists (select 1 from jsonb_array_elements(j -> 'lignes') x where x ->> 'cle' = 'p:00000000-0000-4000-8000-00000000f311'), 'Cressier NE';
  assert not exists (select 1 from jsonb_array_elements(j -> 'lignes') x where x ->> 'cle' = 'p:00000000-0000-4000-8000-00000000f312'), 'pas Cressier FR';
  assert (select bool_and(x ->> 'canton' = 'NE' and public.commune_cle(x ->> 'commune') = 'cressier') from jsonb_array_elements(j -> 'lignes') x),
    'toutes de Cressier NE';
  -- 20261117320000 : la réponse dit aussi combien sont « termine » (comptés à part).
  assert (j -> 'commune') - 'termines' = jsonb_build_object('commune', 'Cressier', 'canton', 'NE', 'chantiers',
    (select count(*) from public.projects p where p.canton = 'NE' and public.commune_cle(p.commune) = 'cressier')), format('commune : %s', j -> 'commune');
  assert (j ->> 'total')::int = jsonb_array_length(j -> 'lignes'), 'total';
  assert j -> 'chiffres' -> 'etapes' is not null, 'les nombres de la commune';
  -- Carouge et Carouge (GE) : la même commune de GE, quel que soit le nom demandé.
  j := public.chantiers_page(p_commune => 'Carouge (GE)', p_canton => 'GE', p_limite => 500, p_chiffres => false);
  assert (select count(*) from jsonb_array_elements(j -> 'lignes') x
          where x ->> 'cle' in ('p:00000000-0000-4000-8000-00000000f313', 'p:00000000-0000-4000-8000-00000000f314')) = 2, 'les deux Carouge';
  assert (j - 'commune') = (public.chantiers_page(p_commune => 'carouge', p_canton => 'GE', p_limite => 500, p_chiffres => false) - 'commune'),
    'Carouge (GE) = carouge';
  -- Sans liste : sur le rail ou hors du rail ; avec une liste : seulement elle.
  assert (select bool_and(x ->> 'etape' is not null or x ->> 'hors_rail' is not null) from jsonb_array_elements(j -> 'lignes') x), 'sur le rail ou hors';
  j := public.chantiers_page(p_commune => 'Cressier', p_canton => 'NE', p_liste => 'nouveau', p_limite => 500, p_chiffres => false);
  assert (select bool_and('nouveau' = any (array(select jsonb_array_elements_text(x -> 'listes')))) from jsonb_array_elements(j -> 'lignes') x),
    'liste nouveau';
  -- Une page de 1, puis la suite par sa clé ; la clé d'une commune ne vaut pas pour la liste sans commune.
  j := public.chantiers_page(p_commune => 'Carouge', p_canton => 'GE', p_limite => 1, p_chiffres => false);
  k := j ->> 'suite_cle';
  assert (j ->> 'suite')::boolean and k is not null, 'une suite';
  assert jsonb_array_length(public.chantiers_page(p_commune => 'Carouge', p_canton => 'GE', p_limite => 1, p_chiffres => false, p_apres_cle => k) -> 'lignes') = 1, 'la suite';
  assert pg_temp.erreur(format('select public.chantiers_page(p_limite => 1, p_chiffres => false, p_apres_cle => %L)', k)) = '22023', 'clé d''une autre liste';
  -- Une commune sans chantier : vide.
  j := public.chantiers_page(p_commune => 'Quetzalessai-les-Bains', p_canton => 'VD');
  assert (j ->> 'total')::int = 0 and (j -> 'commune' ->> 'chantiers')::int = 0, 'commune vide';
  assert pg_temp.erreur('select public.chantiers_page(p_commune => ''Cressier'')') = '22023', 'sans canton';
  assert pg_temp.erreur('select public.chantiers_page(p_canton => ''NE'')') = '22023', 'sans commune';
  assert pg_temp.erreur('select public.chantiers_page(p_commune => '' '', p_canton => ''NE'')') = '22023', 'commune vide';
  assert pg_temp.erreur('select public.chantiers_page(p_commune => ''Cressier'', p_canton => ''NE'', p_cle => ''p:00000000-0000-4000-8000-00000000f311'')') = '22023',
    'avec p_cle';
end;
$$;

-- =====================================================================================================================
-- map_points : la note et l'étape pour les entreprises choisies ; l'ancienne reste.
reset role;
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
values ('00000000-0000-4000-8000-00000000f311', '00000000-0000-4000-8000-00000000f3a0', 'garder', gen_random_uuid(), 'entreprise');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f301","role":"authenticated"}', true) \g /dev/null
do $$
declare
  p constant uuid := '00000000-0000-4000-8000-00000000f3a0';
  c constant uuid := '00000000-0000-4000-8000-00000000f3b0';
  n1 constant uuid := '00000000-0000-4000-8000-00000000f311';
  r record;
begin
  select * into r from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, array[p], 'NE') where id = n1;
  assert r.etape = 'garde' and r.hors_rail is null and r.commune = 'Cressier' and r.canton = 'NE' and r.kind = 'enquete'
    and r.lat = public.lv95_to_lat(2568000, 1209000) and r.lon = public.lv95_to_lon(2568000, 1209000) and r.fin = (now() at time zone 'Europe/Zurich')::date + 20, format('P : gardé (%s)', r);
  assert (select etape from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, array[c], 'NE') where id = n1) = 'nouveau', 'C : nouveau';
  assert (select etape from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, null::uuid[], 'NE') where id = n1) = 'garde', 'toutes : l''étape la plus avancée';
  assert exists (select 1 from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, array[p], null, null, null, 'garde') where id = n1), 'liste garde (P)';
  assert not exists (select 1 from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, array[c], null, null, null, 'garde') where id = n1), 'pas pour C';
  assert not exists (select 1 from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, array[p], 'FR') where id = n1), 'canton';
  assert not exists (select 1 from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, array[p], null, 'appel_offres') where id = n1), 'sorte';
  assert not exists (select 1 from public.map_points((now() at time zone 'Europe/Zurich')::date - 1, array[p]) where id = n1), 'depuis';
  -- La note : la meilleure des entreprises choisies (notes_par_entreprise) ; sans note, le chantier reste sous une note minimale.
  assert (select note from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, array[p]) where id = n1)
         is not distinct from (select max(note) from public.notes_par_entreprise where project_id = n1 and company_id = p), 'note de P';
  assert (select note from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, null::uuid[]) where id = n1)
         is not distinct from (select max(note) from public.notes_par_entreprise where project_id = n1), 'note de toutes';
  -- 20261117320000 : la note minimale ne cache que les chantiers Nouveau (ou sans étape).
  assert (select bool_and(note is null or note >= 4 or coalesce(etape, 'nouveau') <> 'nouveau') from public.map_points((now() at time zone 'Europe/Zurich')::date - 30, null::uuid[], null, null, 4)), 'note minimale';
  -- Les mêmes chantiers que l'ancienne (position connue, depuis, canton, sorte), rangés du plus récent au plus ancien.
  assert (select array_agg(id order by id) from public.map_points((now() at time zone 'Europe/Zurich')::date - 30, null::uuid[]))
         = (select array_agg(id order by id) from public.map_points((now() at time zone 'Europe/Zurich')::date - 30)), 'mêmes chantiers que l''ancienne';
  -- L'ancienne, appelée comme le code d'avant (sans p_companies), et la nouvelle (avec), sans hésitation.
  assert (select count(*) from public.map_points(p_since => (now() at time zone 'Europe/Zurich')::date - 5, p_min_score => 1, p_canton => 'NE', p_limit => 3000)) >= 0, 'ancienne';
  assert (select score from public.map_points(p_since => (now() at time zone 'Europe/Zurich')::date - 5) where id = n1) is null, 'ancienne : score';
  assert (select etape from public.map_points(p_since => (now() at time zone 'Europe/Zurich')::date - 5, p_companies => null) where id = n1) = 'garde', 'nouvelle, nommée';
  assert pg_temp.erreur('select * from public.map_points((now() at time zone ''Europe/Zurich'')::date, null::uuid[], null, null, 6)') = '22023', 'note 6';
  assert pg_temp.erreur('select * from public.map_points((now() at time zone ''Europe/Zurich'')::date, null::uuid[], null, null, null, ''nimporte'')') = '22023', 'liste inconnue';
  assert pg_temp.erreur('select * from public.map_points(null::date, null::uuid[])') = '22023', 'sans date';
end;
$$;

-- =====================================================================================================================
-- Droits : l'équipe seulement.
reset role;
do $$
begin
  assert not has_function_privilege('anon', 'public.recherche_generale(text, integer, uuid[])', 'execute'), 'anon : recherche';
  assert not has_function_privilege('anon', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)', 'execute'), 'anon : page';
  assert not has_function_privilege('anon', 'public.map_points(date, uuid[], text, text, integer, text)', 'execute'), 'anon : carte';
  assert not has_function_privilege('anon', 'public.commune_cle(text)', 'execute'), 'anon : commune_cle';
  assert has_function_privilege('authenticated', 'public.map_points(date, uuid[], text, text, integer, text)', 'execute'), 'équipe : carte';
  assert not exists (select 1 from pg_proc where proname = 'recherche_generale' and pronargs = 2), 'l''ancienne recherche est partie';
  assert (select count(*) from pg_proc where proname = 'chantiers_page') = 1, 'une seule chantiers_page';
  assert (select count(*) from pg_proc where proname = 'map_points') = 2, 'deux map_points';
end;
$$;
-- Hors équipe : rien.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000f30ff","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.recherche_generale('quetzalessai', 20)), 'hors équipe : rien';
  assert not exists (select 1 from public.map_points((now() at time zone 'Europe/Zurich')::date - 5, null::uuid[])), 'hors équipe : pas de carte';
end;
$$;
reset role;

select 'recherche par entreprise : tous les essais passent' as resultat;
rollback;
