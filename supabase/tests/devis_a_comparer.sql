-- Essais de la migration 20261214100000 (« devis à comparer ») sur la base locale, sans rien y laisser : tout tourne dans
-- une transaction annulée ; trois comptes « [Essai] » (un administrateur, un membre, un hors équipe), un devis « [Essai] » de
-- l'entreprise qui a des prix posés, des devis reçus « [Essai] » aux empreintes factices. price_items est seulement lue
-- (un article de l'entreprise sert de poste) ; elle est comparée avant et après (nombre et empreinte).
--   1. La forme : tables (RLS, lecture seule, rien pour anon), fonctions (droits, search_path), seau et ses règles, type de
--      tâche, plafond à 5 dollars.
--   2. Enregistrer (clé de service au nom de l'administrateur) : écrit ; même fichier : « double » ; les refus (clé inconnue
--      dont nom_fichier, rangs, nature hors liste, e-mail dans une désignation, somme fausse, facteur avec un écart, chemin
--      qui n'est pas l'empreinte) ; le membre et l'administrateur connecté ne peuvent pas l'appeler.
--   3. Les comparaisons : une par entreprise et par cible ; la même rendue « existe » ; un devis d'une autre entreprise refusé.
--   4. Rapprocher et gestes : postes de l'entreprise seulement (rapprochement et geste), l'instantané d'un poste de devis
--      (gardé, et refus quand le devis a changé), l'unité choisie, saisie remplacée, confirmation à part, effacer, leurs mots
--      permis jusqu'à quatre mots et refusés au-delà ; aucun geste n'écrit dans price_items.
--   4c. Le résumé d'une comparaison : posé, forme contrôlée (aucune clé de plus, aucun texte), effacé ; permis sur une
--      comparaison au devis effacé. 4d. L'architecte qui a remis le devis : relier, délier, sans toucher au chantier ;
--      refus ; architecte effacé : le lien tombe, le devis reste.
--   4e. Une confirmation ne vaut que pour le choix en place : retirée quand la saisie change (poste, prix, « aucun »),
--      quand elle est effacée, quand un rapprochement sans saisie change ou disparaît ; gardée pour le même choix renvoyé.
--   4b. Son devis effacé : la comparaison reste, marquée, en lecture seule, avec ses prix saisis ; il peut l'effacer ; deux
--      comparaisons à des devis effacés ne se gênent pas, et une nouvelle au même devis reçu reste possible.
--   5. Les droits sous les rôles de l'API : le membre ne lit rien et n'écrit rien ; anon rien ; écritures directes refusées ;
--      le seau.
--   6. Les prix des autres (lecture lourde, file commune) : par article, par désignation, le facteur d'un chapitre, la
--      dernière comparaison (ordre de création) qui l'emporte.
--   7. Le plafond : réservation accordée, refusée quand il ne reste pas assez, soldée une fois, reliée au devis lu après
--      coup ; réglage par un administrateur seulement.
--   8. Effacer : tout part en cascade, le chemin est rendu ; la dépense reste ; le fichier sans lecture est retrouvé.
--   9. Une tâche par fichier ; price_items n'a pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_a_comparer.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end;
$f$;
grant execute on function pg_temp.erreur(text) to authenticated, service_role, anon;

-- La bibliothèque de prix, avant : elle ne doit pas bouger.
create temp table t_prix on commit drop as
  select count(*) as n, md5(coalesce(string_agg(p::text, '|' order by p.id), '')) as empreinte from public.price_items p;

create temp table t_ids (cle text primary key, id uuid) on commit drop;
grant select, insert, update on t_ids to authenticated, service_role, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5d00000-0000-4000-8000-00000000d101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-devis-recus-admin@exemple.local', '{"full_name":"[Essai] Administrateur"}'),
  ('e5d00000-0000-4000-8000-00000000d102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-devis-recus-membre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5d00000-0000-4000-8000-00000000d103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-devis-recus-dehors@exemple.local', '{"full_name":"[Essai] Hors équipe"}');
update public.profiles set role = 'admin' where id = 'e5d00000-0000-4000-8000-00000000d101';
update public.profiles set role = 'membre' where id = 'e5d00000-0000-4000-8000-00000000d102';
delete from public.profiles where id = 'e5d00000-0000-4000-8000-00000000d103';

create function pg_temp.qui(u text) returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $f$;
create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.personne() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"anon"}', true) $f$;
grant execute on function pg_temp.qui(text), pg_temp.serveur(), pg_temp.personne() to authenticated, service_role, anon;

-- L'entreprise qui a des prix posés, un de ses articles (lu seulement), une autre entreprise, un devis « [Essai] ».
insert into t_ids
  select 'entreprise', p.company_id from public.price_items p group by p.company_id order by count(*) desc, p.company_id limit 1;
insert into t_ids
  select 'article', p.id from public.price_items p where p.company_id = (select id from t_ids where cle = 'entreprise') order by p.id limit 1;
insert into t_ids
  select 'autre', c.id from public.companies c where c.id <> (select id from t_ids where cle = 'entreprise') order by c.id limit 1;
insert into public.quotes (company_id, title, description, positions)
  values ((select id from t_ids where cle = 'entreprise'), '[Essai] devis à comparer', '[Essai]',
          '[{"designation":"[Essai] Pose de porte","unit":"pce","quantity":3,"unit_price":150},
            {"designation":"[Essai] Poste sans prix","unit":"pce","quantity":1,"unit_price":null}]');
insert into t_ids select 'quote', q.id from public.quotes q where q.title = '[Essai] devis à comparer';
insert into public.quotes (company_id, title, description)
  values ((select id from t_ids where cle = 'autre'), '[Essai] devis d''une autre entreprise', '[Essai]');
insert into t_ids select 'quote_autre', q.id from public.quotes q where q.title = '[Essai] devis d''une autre entreprise';

-- Un second devis « [Essai] » de l'entreprise, qui sera effacé lui aussi (4b).
insert into public.quotes (company_id, title, description)
  values ((select id from t_ids where cle = 'entreprise'), '[Essai] second devis à comparer', '[Essai]');
insert into t_ids select 'quote2', q.id from public.quotes q where q.title = '[Essai] second devis à comparer';

do $$ begin
  assert (select count(*) from t_ids) = 6, 'mise en place : il faut une entreprise avec des prix posés, et une autre';
end $$;

-- Un devis lu (la forme de lecture-devis.ts) : deux chapitres, trois éléments ; somme nette 1 900, brute 2 000.
create function pg_temp.document(md5 text, extra jsonb default '{}') returns jsonb language sql as $f$
  select jsonb_build_object(
    'entreprise', '[Essai] Menuiserie Exemple SA', 'localite', 'Lausanne', 'numero', 'D-2026/12', 'date', '2026-12-01',
    'nature', jsonb_build_array('menuiserie', 'portes intérieures'), 'commune', 'Morges', 'monnaie', 'CHF',
    'total_lignes', 1900, 'rabais_pct', null, 'rabais_montant', null, 'arrondi', null, 'total_ht', 1900,
    'escompte_pct', null, 'tva_pct', 8.1, 'tva_montant', 153.9, 'total_ttc', 2053.9,
    'somme_lignes', 1900, 'somme_brute', 2000, 'lignes_ttc', false, 'facteur_net', 0.95, 'verdict', 'juste',
    'controles', jsonb_build_array(jsonb_build_object('nom', 'lignes', 'etat', 'juste', 'detail', 'somme des lignes 1900')),
    'informations', '[]'::jsonb, 'notes', '[]'::jsonb,
    'empreinte_fichier', md5, 'chemin_fichier', md5 || '.pdf', 'modele', 'claude-haiku-5-5', 'cout_usd', 0.005) || extra $f$;
create function pg_temp.chapitres() returns jsonb language sql as $f$
  select jsonb_build_array(
    jsonb_build_object('rang', 0, 'numero', '1', 'titre', 'Portes', 'montant', 1500, 'hors_total', false, 'forfait', false, 'controle', 'juste'),
    jsonb_build_object('rang', 1, 'numero', '2', 'titre', 'Pose', 'montant', 500, 'hors_total', false, 'forfait', true, 'controle', null)) $f$;
create function pg_temp.lignes(designation0 text default 'Porte intérieure en chêne massif 80x200') returns jsonb language sql as $f$
  select jsonb_build_array(
    jsonb_build_object('rang', 0, 'niveau', 'ligne', 'chapitre', 0, 'numero', '1.1', 'designation', designation0,
      'complement', null, 'travaux', '[]'::jsonb, 'cotes', jsonb_build_object('largeur_mm', 800, 'hauteur_mm', 2000, 'surface_m2', 1.6),
      'quantite', 3, 'unite', 'pce', 'prix_unitaire', 500, 'montant', 1500, 'sorte', 'poste', 'hors_total', false,
      'controle', 'juste', 'explication', null),
    jsonb_build_object('rang', 1, 'niveau', 'chapitre', 'chapitre', 1, 'numero', '2', 'designation', 'Pose',
      'complement', null, 'travaux', jsonb_build_array('Pose des portes'), 'cotes', null,
      'quantite', 1, 'unite', 'fft', 'prix_unitaire', 500, 'montant', 500, 'sorte', 'forfait', 'hors_total', false,
      'controle', 'juste', 'explication', null),
    jsonb_build_object('rang', 2, 'niveau', 'ligne', 'chapitre', 0, 'numero', '1.2', 'designation', 'Rabais sur portes',
      'complement', null, 'travaux', '[]'::jsonb, 'cotes', null,
      'quantite', 1, 'unite', null, 'prix_unitaire', -100, 'montant', -100, 'sorte', 'deduction', 'hors_total', false,
      'controle', 'juste', 'explication', null)) $f$;
grant execute on function pg_temp.document(text, jsonb), pg_temp.chapitres(), pg_temp.lignes(text) to authenticated, service_role, anon;

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  t text;
  f record;
begin
  foreach t in array array['public.devis_recus', 'public.devis_recus_chapitres', 'public.devis_recus_lignes',
    'public.devis_recus_comparaisons', 'public.devis_recus_rapprochements', 'public.devis_recus_gestes', 'public.devis_recus_depenses'] loop
    assert (select relrowsecurity from pg_class where oid = t::regclass), t || ' : RLS';
    assert has_table_privilege('authenticated', t, 'select') and has_table_privilege('service_role', t, 'select'), t || ' : lecture';
    assert not has_table_privilege('anon', t, 'select'), t || ' : anon ne lit pas';
    assert not (has_table_privilege('anon', t, 'insert') or has_table_privilege('anon', t, 'update') or has_table_privilege('anon', t, 'delete')),
      t || ' : anon n''écrit pas';
    assert not (has_table_privilege('authenticated', t, 'insert') or has_table_privilege('authenticated', t, 'update')
             or has_table_privilege('authenticated', t, 'delete') or has_table_privilege('authenticated', t, 'truncate')),
      t || ' : aucune écriture directe';
    assert not (has_table_privilege('service_role', t, 'insert') or has_table_privilege('service_role', t, 'update')
             or has_table_privilege('service_role', t, 'delete') or has_table_privilege('service_role', t, 'truncate')),
      t || ' : le serveur n''écrit pas directement';
    assert (select count(*) from pg_policy where polrelid = t::regclass) = 1
       and (select polcmd from pg_policy where polrelid = t::regclass) = 'r'
       and (select pg_get_expr(polqual, polrelid) from pg_policy where polrelid = t::regclass) like '%is_admin()%',
      t || ' : une seule règle, de lecture, par is_admin()';
  end loop;
  -- Aucune clé étrangère vers price_items (elle y poserait des déclencheurs).
  assert not exists (select 1 from pg_constraint where confrelid = 'public.price_items'::regclass
                     and conrelid::regclass::text like '%devis_recus%'), 'aucune clé étrangère vers price_items';
  for f in select p.oid::regprocedure as sig, p.prosecdef, p.proconfig from pg_proc p
           where p.pronamespace = 'public'::regnamespace and (p.proname like 'devis_recu%') loop
    assert not has_function_privilege('anon', f.sig, 'execute'), f.sig || ' : rien pour anon';
    assert 'search_path=""' = any (f.proconfig), f.sig || ' : search_path vide';
  end loop;
  -- Les droits voulus.
  assert has_function_privilege('service_role', 'public.devis_recu_enregistrer(jsonb,jsonb,jsonb,uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.devis_recu_enregistrer(jsonb,jsonb,jsonb,uuid)', 'execute'), 'enregistrer : serveur seulement';
  assert not has_function_privilege('authenticated', 'public.devis_recus_reserver(text,numeric,text)', 'execute')
     and not has_function_privilege('authenticated', 'public.devis_recus_solder(uuid,text,numeric,integer,integer,text,uuid)', 'execute')
     and not has_function_privilege('authenticated', 'public.devis_recus_fichiers_orphelins(interval)', 'execute'), 'plafond et ménage : serveur seulement';
  foreach t in array array['public.devis_recu_comparaison(uuid,uuid,text,uuid,uuid)', 'public.devis_recu_rapprocher(uuid,jsonb,uuid)',
    'public.devis_recu_geste(uuid,integer,jsonb,uuid)', 'public.devis_recu_retirer(uuid,uuid)', 'public.devis_recu_relier(uuid,uuid,uuid,uuid,text)', 'public.devis_recu_resume_poser(uuid,jsonb,uuid)',
    'public.devis_recu_comparaison_retirer(uuid,uuid)', 'public.devis_recus_budget()', 'public.devis_recus_regler_budget(numeric,uuid)',
    'public.devis_recus_prix_par_travail(uuid,text,integer,integer)'] loop
    assert has_function_privilege('authenticated', t, 'execute') and has_function_privilege('service_role', t, 'execute'), t || ' : connectés et serveur';
  end loop;
  foreach t in array array['public.devis_recus_auteur(uuid)', 'public.devis_recus_poste_controle(uuid,text,uuid,text,numeric)',
    'public.devis_recus_composition(uuid,jsonb)', 'public.devis_recus_texte_sur(text,integer)', 'public.devis_recus_natures()',
    'public.devis_recus_serveur_seulement()', 'public.devis_recus_nombre_de_mots(text)', 'public.devis_recus_comparaison_devis_efface()',
    'public.devis_recus_resume_valide(jsonb)'] loop
    assert not has_function_privilege('authenticated', t, 'execute') and not has_function_privilege('service_role', t, 'execute'), t || ' : aide privée';
    assert not (select prosecdef from pg_proc where oid = t::regprocedure), t || ' : une aide n''est pas security definer';
  end loop;
  -- Chaque fonction security definer : search_path vide, et le contrôle (administrateur ou serveur) avant tout le reste.
  for f in select p.oid::regprocedure as sig, p.prosrc from pg_proc p
           where p.pronamespace = 'public'::regnamespace and p.proname like 'devis_recu%' and p.prosecdef loop
    assert substring(f.prosrc from '\mbegin\M(.*)$') ~ '^\s*(perform public\.devis_recus_serveur_seulement\(\)|(v_auteur := |perform )public\.devis_recus_auteur\(p_auteur\)|if not \(coalesce\(\(select public\.is_admin\(\)\), false\) or \(select auth\.role\(\)\) = ''service_role''\))',
      f.sig || ' : le contrôle en première ligne';
  end loop;
  assert not has_function_privilege('authenticated', 'public.devis_recus_depenses_relier(uuid[],uuid)', 'execute')
     and has_function_privilege('service_role', 'public.devis_recus_depenses_relier(uuid[],uuid)', 'execute'), 'relier une dépense : serveur seulement';
  -- Rien vers price_items : ni clé étrangère (plus haut), ni déclencheur.
  assert not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                     where t.tgrelid = 'public.price_items'::regclass and p.proname like 'devis_recu%'), 'aucun déclencheur sur price_items';
  assert not (select prosecdef from pg_proc where oid = 'public.devis_recus_prix_par_travail(uuid,text,integer,integer)'::regprocedure),
    'la lecture lourde est security invoker';
  -- Le seau.
  assert (select not public and file_size_limit = 20971520 and allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
          from storage.buckets where id = 'devis-recus'), 'seau privé « devis-recus »';
  assert (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass and coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), '') like '%devis-recus%') = 3,
    'trois règles sur le seau';
  assert (select count(*) from pg_policy where polrelid = 'storage.objects'::regclass
          and coalesce(pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)) like '%devis-recus%'
          and coalesce(pg_get_expr(polqual, polrelid), pg_get_expr(polwithcheck, polrelid)) like '%is_admin()%') = 3,
    'les trois règles du seau : is_admin()';
  assert not exists (select 1 from pg_policy where polrelid = 'storage.objects'::regclass and polcmd = 'w'
                     and coalesce(pg_get_expr(polqual, polrelid), '') like '%devis-recus%'), 'jamais de remplacement';
  -- La tâche, les autres types gardés.
  assert pg_get_constraintdef((select oid from pg_constraint where conname = 'jobs_type_check')) like '%''achats''::text, ''devis_recu''::text%',
    'le type devis_recu, après achats';
  assert (select devis_recus_budget_usd from public.app_settings where id) = 5, 'plafond de départ : 5 dollars';
  -- La file commune n'a pas changé de liste.
  assert pg_get_functiondef('public.file_commune()'::regprocedure) not like '%devis_recus%', 'file_commune inchangée';
end $$;

-- =====================================================================================================================
-- 2. Enregistrer.
select pg_temp.serveur();
set local role service_role;

do $$
declare
  r jsonb;
  a uuid := 'e5d00000-0000-4000-8000-00000000d101';
  m uuid := 'e5d00000-0000-4000-8000-00000000d102';
  md5a text := repeat('a', 32);
  e text;
begin
  -- Le membre (pas administrateur) au nom duquel le serveur agirait : refusé ; sans auteur : refusé.
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(md5a), pg_temp.chapitres(), pg_temp.lignes(), m));
  assert e like '42501%', 'membre refusé : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L)', pg_temp.document(md5a), pg_temp.chapitres(), pg_temp.lignes()));
  assert e like '22023%', 'auteur obligatoire : ' || e;

  r := public.devis_recu_enregistrer(pg_temp.document(md5a), pg_temp.chapitres(), pg_temp.lignes(), a);
  assert r ->> 'action' = 'cree' and (r ->> 'elements')::int = 3 and (r ->> 'chapitres')::int = 2, 'créé : ' || r::text;
  insert into t_ids values ('devis', (r ->> 'id')::uuid);
  assert (select depose_par from public.devis_recus where id = (r ->> 'id')::uuid) = a, 'déposé par l''administrateur';

  -- Le même fichier : « double », rien d'écrit.
  r := public.devis_recu_enregistrer(pg_temp.document(md5a, '{"entreprise":"[Essai] Autre"}'), pg_temp.chapitres(), pg_temp.lignes(), a);
  assert r ->> 'action' = 'double' and (r ->> 'id')::uuid = (select id from t_ids where cle = 'devis'), 'double : ' || r::text;
  assert (select count(*) from public.devis_recus where empreinte_fichier = md5a) = 1, 'une lecture par fichier';
  assert (select entreprise from public.devis_recus where empreinte_fichier = md5a) = '[Essai] Menuiserie Exemple SA', 'pas remplacée';

  -- Les refus : rien n'est écrit.
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32), '{"nom_fichier":"Chantier Dupont.pdf"}'), pg_temp.chapitres(), pg_temp.lignes(), a));
  assert e like '22023%nom_fichier%', 'le nom d''origine ne se garde pas : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32), '{"nature":["jardinage"]}'), pg_temp.chapitres(), pg_temp.lignes(), a));
  assert e like '23514%', 'nature hors liste : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32)), pg_temp.chapitres(), pg_temp.lignes('Porte, contact jean.dupont@exemple.ch'), a));
  assert e like '23514%', 'un e-mail dans une désignation : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32), '{"somme_lignes":2000}'), pg_temp.chapitres(), pg_temp.lignes(), a));
  assert e like '22023%somme%', 'somme fausse : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32), '{"verdict":"écart"}'), pg_temp.chapitres(), pg_temp.lignes(), a));
  assert e like '23514%', 'un facteur avec un écart : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32), format('{"chemin_fichier":"%s.pdf"}', repeat('c', 32))::jsonb), pg_temp.chapitres(), pg_temp.lignes(), a));
  assert e like '23514%', 'un chemin qui n''est pas l''empreinte : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document('Devis Dupont'), pg_temp.chapitres(), pg_temp.lignes(), a));
  assert e like '23514%', 'une empreinte qui n''en est pas une : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32)), pg_temp.chapitres(),
    jsonb_set(pg_temp.lignes(), '{0,rang}', '5'), a));
  assert e like '22023%rangs%', 'rangs : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L, %L)', pg_temp.document(repeat('b', 32)), pg_temp.chapitres(),
    jsonb_set(pg_temp.lignes(), '{0,niveau}', '"chapitre"'), a));
  assert e like '22023%chapitre%', 'un élément « chapitre » sur un chapitre à lignes : ' || e;
  assert not exists (select 1 from public.devis_recus where empreinte_fichier = repeat('b', 32)), 'rien d''écrit';

  -- Un second devis, pour une seconde ligne de prix.
  -- (Sa porte en « Pce(s) », celle du troisième en « pièce » : la même unité que « pce ».)
  r := public.devis_recu_enregistrer(pg_temp.document(repeat('d', 32), '{"facteur_net":null,"verdict":"non lu","date":"2026-11-02"}'),
    pg_temp.chapitres(), jsonb_set(pg_temp.lignes(), '{0,unite}', '"Pce(s)"'), a);
  insert into t_ids values ('devis2', (r ->> 'id')::uuid);
  -- Un troisième, dont le chapitre 0 a sa propre déduction (sous-total 1400 = 1500 − 100) : facteur du chapitre 1400 / 1500.
  r := public.devis_recu_enregistrer(pg_temp.document(repeat('f', 32), '{"facteur_net":1,"date":"2026-10-05"}'),
    jsonb_set(pg_temp.chapitres(), '{0,montant}', '1400'), jsonb_set(pg_temp.lignes(), '{0,unite}', '"pièce"'), a);
  insert into t_ids values ('devis3', (r ->> 'id')::uuid);
end $$;

-- Un administrateur connecté ne lit pas un fichier lui-même : la tâche de fond le fait.
reset role;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');
set local role authenticated;
do $$ begin
  assert pg_temp.erreur(format('select public.devis_recu_enregistrer(%L, %L, %L)', pg_temp.document(repeat('e', 32)), pg_temp.chapitres(), pg_temp.lignes()))
    like '42501%', 'enregistrer : pas depuis le navigateur';
end $$;

-- =====================================================================================================================
-- 3. Les comparaisons (administrateur connecté).
do $$
declare
  r jsonb;
  v_devis uuid := (select id from t_ids where cle = 'devis');
  v_ent uuid := (select id from t_ids where cle = 'entreprise');
  v_autre uuid := (select id from t_ids where cle = 'autre');
  v_q uuid := (select id from t_ids where cle = 'quote');
  e text;
begin
  r := public.devis_recu_comparaison(v_devis, v_ent, 'prix_poses');
  assert r ->> 'action' = 'cree', 'comparaison créée';
  insert into t_ids values ('comp', (r ->> 'id')::uuid);
  r := public.devis_recu_comparaison(v_devis, v_ent, 'prix_poses');
  assert r ->> 'action' = 'existe' and (r ->> 'id')::uuid = (select id from t_ids where cle = 'comp'), 'la même : existe';
  r := public.devis_recu_comparaison(v_devis, v_ent, 'devis', v_q);
  assert r ->> 'action' = 'cree', 'à un de ses devis';
  insert into t_ids values ('comp_devis', (r ->> 'id')::uuid);
  r := public.devis_recu_comparaison(v_devis, v_autre, 'prix_poses');
  assert r ->> 'action' = 'cree', 'une autre entreprise du patron';
  insert into t_ids values ('comp_autre', (r ->> 'id')::uuid);
  assert (select count(*) from public.devis_recus_comparaisons where devis_id = v_devis) = 3, 'une lecture, trois comparaisons';
  assert (select count(*) from public.devis_recus where id = v_devis) = 1, 'la lecture n''est pas copiée';
  e := pg_temp.erreur(format('select public.devis_recu_comparaison(%L, %L, ''devis'', %L)', v_devis, v_ent, (select id from t_ids where cle = 'quote_autre')));
  assert e like 'P0002%', 'le devis d''une autre entreprise : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_comparaison(%L, %L, ''prix_poses'', %L)', v_devis, v_ent, v_q));
  assert e like '22023%', 'un devis nommé pour prix_poses : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_comparaison(%L, %L, ''prix_poses'', null, %L)', v_devis, v_ent, 'e5d00000-0000-4000-8000-00000000d102'));
  assert e like '42501%', 'un administrateur n''agit qu''en son nom : ' || e;
end $$;

-- =====================================================================================================================
-- 4. Rapprocher et gestes.
do $$
declare
  r jsonb;
  v_comp uuid := (select id from t_ids where cle = 'comp');
  v_art uuid := (select id from t_ids where cle = 'article');
  v_q uuid := (select id from t_ids where cle = 'quote');
  v_autre_art uuid;
  e text;
begin
  select p.id into v_autre_art from public.price_items p where p.company_id <> (select id from t_ids where cle = 'entreprise') limit 1;

  r := public.devis_recu_rapprocher(v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'haute', 'poste_id', v_art::text, 'article_id', v_art),
    jsonb_build_object('rang', 1, 'origine', 'devis', 'confiance', 'moyenne',
      'postes', jsonb_build_array(jsonb_build_object('poste_id', 'devis:' || v_q || ':0', 'quantite', 2)))));
  assert (r ->> 'rapprochements')::int = 2, 'deux rapprochements';
  assert (select postes from public.devis_recus_rapprochements where comparaison_id = v_comp and rang = 1)
       = jsonb_build_array(jsonb_build_object('poste_id', 'devis:' || v_q || ':0', 'quantite', 2,
           'poste_designation', '[Essai] Pose de porte', 'poste_prix', 150)), 'composition : identifiants, quantités, instantané du poste de devis';
  e := pg_temp.erreur(format('select public.devis_recu_rapprocher(%L, %L)', v_comp, jsonb_build_array(
    jsonb_build_object('rang', 1, 'origine', 'devis', 'confiance', 'moyenne',
      'postes', jsonb_build_array(jsonb_build_object('poste_id', 'devis:' || v_q || ':0', 'quantite', 2, 'designation', 'clé inconnue'))))));
  assert e = '', 'une clé de trop dans une composition est ignorée : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_rapprocher(%L, %L)', v_comp, jsonb_build_array(
    jsonb_build_object('rang', 1, 'origine', 'devis', 'confiance', 'moyenne', 'poste_id', 'devis:' || v_q || ':0',
      'poste_designation', '[Essai] Pose de porte', 'poste_prix', 140))));
  assert e like '22023%a changé%', 'un instantané qui n''est plus le devis : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_rapprocher(%L, %L)', v_comp, jsonb_build_array(
    jsonb_build_object('rang', 1, 'origine', 'devis', 'confiance', 'moyenne', 'poste_id', 'devis:' || v_q || ':1'))));
  assert e like '22023%plus dans votre devis%', 'un poste de devis sans prix : ' || e;
  -- Le remplacer : l'ancien part.
  r := public.devis_recu_rapprocher(v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'identique', 'poste_id', v_art::text, 'article_id', v_art)));
  assert (select count(*) from public.devis_recus_rapprochements where comparaison_id = v_comp) = 1, 'remplacés';
  if v_autre_art is not null then
    e := pg_temp.erreur(format('select public.devis_recu_rapprocher(%L, %L)', v_comp, jsonb_build_array(
      jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'haute', 'poste_id', v_autre_art::text))));
    assert e like '22023%absent des prix%', 'un article d''une autre entreprise : ' || e;
  end if;
  e := pg_temp.erreur(format('select public.devis_recu_rapprocher(%L, %L)', v_comp, jsonb_build_array(
    jsonb_build_object('rang', 9, 'origine', 'bibliotheque', 'confiance', 'haute', 'poste_id', v_art::text))));
  assert e like '22023%absent du devis%', 'un élément inexistant : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_rapprocher(%L, %L)', v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'haute', 'poste_id', 'devis:' || (select id from t_ids where cle = 'quote_autre') || ':0'))));
  assert e like '22023%', 'un devis d''une autre entreprise : ' || e;

  -- Les gestes.
  -- Un poste de devis : l'instantané gardé ; ce qu'il a vu doit être le devis d'aujourd'hui.
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', 'devis:' || v_q || ':0',
    'poste_designation', '[Essai] Pose de porte', 'poste_prix', 150));
  assert r -> 'geste' ->> 'poste_designation' = '[Essai] Pose de porte' and (r -> 'geste' ->> 'poste_prix')::numeric = 150, 'instantané gardé';
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', 'devis:' || v_q || ':0'));
  assert (r -> 'geste' ->> 'poste_prix')::numeric = 150, 'instantané rempli par la base';
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, jsonb_build_object('sorte', 'poste',
    'poste_id', 'devis:' || v_q || ':0', 'poste_designation', 'Autre chose', 'poste_prix', 150)));
  assert e like '22023%a changé%', 'désignation qui n''est plus la sienne : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, jsonb_build_object('sorte', 'poste',
    'poste_id', v_art::text, 'poste_designation', 'x', 'poste_prix', 1)));
  assert e like '22023%', 'instantané pour un article : refusé : ' || e;
  -- Le poste d'un geste appartient à l'entreprise de la comparaison.
  if v_autre_art is not null then
    e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, jsonb_build_object('sorte', 'poste', 'poste_id', v_autre_art::text)));
    assert e like '22023%absent des prix%', 'geste : article d''une autre entreprise : ' || e;
    e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, jsonb_build_object('sorte', 'poste', 'poste_id', v_art::text, 'article_id', v_autre_art)));
    assert e like '22023%absent des prix%', 'geste : article nommé d''une autre entreprise : ' || e;
  end if;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, jsonb_build_object('sorte', 'postes',
    'postes', jsonb_build_array(jsonb_build_object('poste_id', 'devis:' || (select id from t_ids where cle = 'quote_autre') || ':0', 'quantite', 1)))));
  assert e like '22023%', 'geste : poste du devis d''une autre entreprise : ' || e;
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"effacer"}');

  -- Son prix, ses mots, son unité.
  r := public.devis_recu_geste(v_comp, 2, jsonb_build_object('sorte', 'prix', 'prix', 12, 'designation', 'Ma remise', 'unite', 'm2'));
  assert r -> 'geste' ->> 'unite' = 'm2', 'l''unité choisie est gardée';
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 2, %L)', v_comp, '{"sorte":"prix","prix":12,"designation":"Ma remise","unite":"   "}'));
  assert e = '' and (select unite from public.devis_recus_gestes where comparaison_id = v_comp and rang = 2) is null, 'une unité vide : pas d''unité';
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 2, %L)', v_comp, '{"sorte":"prix","prix":12,"designation":"Ma remise","unite":"une unité bien trop longue"}'));
  assert e like '22023%', 'unité trop longue : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, jsonb_build_object('sorte', 'poste', 'poste_id', v_art::text, 'unite', 'pce')));
  assert e like '22023%unite%', 'une unité sur un geste « poste » : ' || e;
  -- Leurs mots : permis jusqu'à quatre mots (« Pose », « Rabais sur portes »), refusés au-delà.
  r := public.devis_recu_geste(v_comp, 1, '{"sorte":"prix","prix":500,"designation":"pose"}');
  assert r -> 'geste' ->> 'designation' = 'pose', 'un mot du métier, égal au leur';
  r := public.devis_recu_geste(v_comp, 2, '{"sorte":"prix","prix":1,"designation":"Rabais  sur  portes"}');
  assert r -> 'geste' ->> 'designation' = 'Rabais sur portes', 'trois mots égaux aux leurs';

  r := public.devis_recu_geste(v_comp, 1, jsonb_build_object('sorte', 'prix', 'prix', 450, 'designation', 'Pose de mes portes', 'price_item_id', v_art));
  assert r -> 'geste' ->> 'sorte' = 'prix' and (r -> 'geste' ->> 'prix_poses')::boolean, 'prix, « aussi dans mes prix posés » coché d''office';
  r := public.devis_recu_geste(v_comp, 1, jsonb_build_object('sorte', 'prix', 'prix', 480, 'designation', 'Pose de mes portes', 'prix_poses', false));
  assert (select count(*) from public.devis_recus_gestes where comparaison_id = v_comp and rang = 1) = 1
     and (select prix from public.devis_recus_gestes where comparaison_id = v_comp and rang = 1) = 480, 'une saisie remplace la précédente';
  r := public.devis_recu_geste(v_comp, 1, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 1, '{"sorte":"confirme"}');
  assert (select count(*) from public.devis_recus_gestes where comparaison_id = v_comp and rang = 1) = 2, 'confirmation à part, une seule';
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', v_art::text, 'article_id', v_art));
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"aucun"}');
  assert (select sorte from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0) = 'aucun', 'aucun remplace poste';
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"effacer"}');
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0), 'effacer';
  r := public.devis_recu_geste(v_comp, 1, '{"sorte":"deconfirmer"}');
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 1 and sorte = 'confirme'), 'déconfirmer';
  r := public.devis_recu_geste(v_comp, 1, jsonb_build_object('sorte', 'postes',
    'postes', jsonb_build_array(jsonb_build_object('poste_id', v_art::text, 'quantite', 3))));
  assert (select sorte from public.devis_recus_gestes where comparaison_id = v_comp and rang = 1) = 'postes', 'postes';

  -- Les refus.
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, '{"sorte":"prix","prix":10,"designation":"PORTE intérieure en  chêne massif 80x200"}'));
  assert e like '22023%autre entreprise%', 'leurs mots, plus de quatre : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, '{"sorte":"prix","prix":10,"designation":"  "}'));
  assert e like '22023%', 'mots vides : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, '{"sorte":"prix","prix":10000001,"designation":"Ma porte"}'));
  assert e like '22023%', 'prix trop grand : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, '{"sorte":"prix","prix":10,"designation":"Ma porte","quantite":3}'));
  assert e like '22023%quantite%', 'clé inconnue : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, '{"sorte":"poste","poste_id":"inventé"}'));
  assert e like '22023%', 'poste inventé : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 7, %L)', v_comp, '{"sorte":"aucun"}'));
  assert e like '22023%', 'élément absent : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, %L)', v_comp, '{"sorte":"supprimer_tout"}'));
  assert e like '22023%', 'geste inconnu : ' || e;
end $$;

-- =====================================================================================================================
-- 4e. La confirmation suit le choix qu'elle confirme.
do $$
declare
  r jsonb;
  v_comp uuid := (select id from t_ids where cle = 'comp');
  v_ent uuid := (select id from t_ids where cle = 'entreprise');
  v_art uuid := (select id from t_ids where cle = 'article');
  v_art2 uuid;
begin
  select p.id into v_art2 from public.price_items p where p.company_id = v_ent and p.id <> v_art order by p.id limit 1;
  assert v_art2 is not null, 'mise en place : deux articles de l''entreprise';
  -- L'enchaînement du vérificateur : un poste, sa confirmation, « effacer ce que j'ai donné », puis un autre poste.
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', v_art::text, 'article_id', v_art));
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"effacer"}');
  assert (r ->> 'confirmation_retiree')::boolean, 'effacer : confirmation retirée (rendu)';
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0), 'effacer : plus rien sur la ligne';
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', v_art2::text, 'article_id', v_art2));
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'),
    'l''autre poste n''hérite d''aucune confirmation';
  -- Sans effacer : un autre poste retire la confirmation du premier.
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', v_art::text, 'article_id', v_art));
  assert (r ->> 'confirmation_retiree')::boolean
     and not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'),
    'changer de poste retire la confirmation';
  -- Le même poste renvoyé à l'identique : la confirmation reste.
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', v_art::text, 'article_id', v_art));
  assert not (r ->> 'confirmation_retiree')::boolean
     and exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'),
    'le même choix garde sa confirmation';
  -- Un prix : d'autres mots, même prix et même unité, la garde ; un autre prix la retire ; re-confirmer reste possible.
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"prix","prix":300,"designation":"Ma porte","unite":"pce"}');
  assert (r ->> 'confirmation_retiree')::boolean, 'd''un poste à un prix : retirée';
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"prix","prix":300,"designation":"Ma porte en chêne","unite":"pce","prix_poses":false}');
  assert exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'), 'mêmes prix et unité : gardée';
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"prix","prix":300,"designation":"Ma porte en chêne","unite":"m2"}');
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'), 'autre unité : retirée';
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"prix","prix":310,"designation":"Ma porte en chêne","unite":"m2"}');
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'), 'autre prix : retirée';
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"aucun"}');
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'), '« aucun » : retirée';
  -- « deconfirmer » ne touche pas à la saisie.
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"deconfirmer"}');
  assert (select sorte from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0) = 'aucun', 'deconfirmer garde la saisie';
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"effacer"}');

  -- Le rapprochement relancé, sans saisie du patron sur la ligne.
  r := public.devis_recu_rapprocher(v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'haute', 'poste_id', v_art::text, 'article_id', v_art)));
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_rapprocher(v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'moyenne', 'poste_id', v_art::text, 'article_id', v_art)));
  assert (r ->> 'confirmations_retirees')::int = 0
     and exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'),
    'le même poste rapproché (autre confiance) : gardée';
  r := public.devis_recu_rapprocher(v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'haute', 'poste_id', v_art2::text, 'article_id', v_art2)));
  assert (r ->> 'confirmations_retirees')::int = 1
     and not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'),
    'un autre poste rapproché : retirée';
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_rapprocher(v_comp, '[]');
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'),
    'le rapprochement disparu : retirée';
  -- Avec une saisie du patron : sa confirmation est celle de sa saisie, un rapprochement relancé n'y touche pas.
  r := public.devis_recu_geste(v_comp, 0, jsonb_build_object('sorte', 'poste', 'poste_id', v_art::text, 'article_id', v_art));
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"confirme"}');
  r := public.devis_recu_rapprocher(v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'haute', 'poste_id', v_art2::text, 'article_id', v_art2)));
  assert exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0 and sorte = 'confirme'),
    'la saisie en place garde sa confirmation';

  -- Retour à l'état attendu plus loin : la ligne 0 rapprochée de l'article, sans saisie ni confirmation.
  r := public.devis_recu_geste(v_comp, 0, '{"sorte":"effacer"}');
  r := public.devis_recu_rapprocher(v_comp, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'bibliotheque', 'confiance', 'identique', 'poste_id', v_art::text, 'article_id', v_art)));
  assert not exists (select 1 from public.devis_recus_gestes where comparaison_id = v_comp and rang = 0), 'ligne 0 rendue au rapprochement';
end $$;

-- =====================================================================================================================
-- 4b. Son devis effacé.
do $$
declare
  r jsonb;
  v_cd uuid := (select id from t_ids where cle = 'comp_devis');
begin
  r := public.devis_recu_geste(v_cd, 0, '{"sorte":"prix","prix":510,"designation":"Ma porte en chêne"}');
  r := public.devis_recu_comparaison((select id from t_ids where cle = 'devis'), (select id from t_ids where cle = 'entreprise'),
    'devis', (select id from t_ids where cle = 'quote2'));
  insert into t_ids values ('comp_devis2', (r ->> 'id')::uuid);
end $$;

reset role;
delete from public.quotes where id in (select id from t_ids where cle in ('quote', 'quote2'));
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');
set local role authenticated;

do $$
declare
  r jsonb;
  v_cd uuid := (select id from t_ids where cle = 'comp_devis');
  e text;
begin
  assert (select quote_id is null and devis_efface_le is not null from public.devis_recus_comparaisons where id = v_cd),
    'la comparaison reste, marquée « votre devis a été effacé »';
  assert (select devis_efface_le is not null from public.devis_recus_comparaisons where id = (select id from t_ids where cle = 'comp_devis2')),
    'deux comparaisons à des devis effacés ne se gênent pas';
  assert (select prix from public.devis_recus_gestes where comparaison_id = v_cd and rang = 0) = 510, 'ses prix saisis restent lisibles';
  e := pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, ''{"sorte":"effacer"}'')', v_cd));
  assert e like '55000%effacé%', 'plus de geste : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_rapprocher(%L, ''[]'')', v_cd));
  assert e like '55000%', 'plus de rapprochement : ' || e;
  assert public.devis_recu_comparaison_retirer((select id from t_ids where cle = 'comp_devis2')), 'il peut l''effacer lui-même';
  assert not exists (select 1 from public.devis_recus_comparaisons where id = (select id from t_ids where cle = 'comp_devis2')), 'effacée';
end $$;

-- =====================================================================================================================
-- 4c. Le résumé d'une comparaison.
do $$
declare
  j jsonb;
  v_comp uuid := (select id from t_ids where cle = 'comp');
  bon jsonb := '{"net":true,"sens":"plus_cher","prudence":false,"pct":18,"ecart":270.5,"part":0.85,"sans_prix_lignes":1,"sans_prix_montant":500,"en_alerte_lignes":0}';
  sans jsonb := '{"net":false,"sens":null,"prudence":true,"pct":null,"ecart":null,"part":0.3,"sans_prix_lignes":2,"sans_prix_montant":600,"en_alerte_lignes":1}';
  e text;
begin
  j := public.devis_recu_resume_poser(v_comp, bon);
  assert (select resume = bon and resume_le is not null from public.devis_recus_comparaisons where id = v_comp), 'résumé posé, avec sa date';
  j := public.devis_recu_resume_poser(v_comp, sans);
  assert (select resume ->> 'net' from public.devis_recus_comparaisons where id = v_comp) = 'false', 'sans verdict net';
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', v_comp, bon || '{"phrase":"Leur devis est plus cher"}'));
  assert e like '22023%', 'aucune clé de plus (pas de phrase) : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', v_comp, bon || '{"interne":1}'));
  assert e like '22023%', 'aucun prix d''achat : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', v_comp, bon - 'part'));
  assert e like '22023%', 'une clé manquante : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', v_comp, bon || '{"sens":"Porte chêne"}'));
  assert e like '22023%', 'un sens hors liste : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', v_comp, bon || '{"pct":18.5}'));
  assert e like '22023%', 'un pour-cent entier : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', v_comp, sans || '{"sens":"plus_cher"}'));
  assert e like '22023%', 'pas de sens sans verdict net : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', v_comp, bon || '{"part":1.2}'));
  assert e like '22023%', 'part de 0 à 1 : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_resume_poser(%L, %L)', gen_random_uuid(), bon));
  assert e like 'P0002%', 'comparaison introuvable : ' || e;
  j := public.devis_recu_resume_poser(v_comp, null);
  assert (select resume is null and resume_le is null from public.devis_recus_comparaisons where id = v_comp), 'résumé effacé : à recalculer';
  j := public.devis_recu_resume_poser(v_comp, bon);
  -- Sur une comparaison dont le devis a été effacé : permis (ce n'est pas un geste).
  j := public.devis_recu_resume_poser((select id from t_ids where cle = 'comp_devis'), sans);
  assert (select resume is not null from public.devis_recus_comparaisons where id = (select id from t_ids where cle = 'comp_devis')), 'devis effacé : résumé permis';
end $$;

-- 4d. L'architecte qui a remis le devis (un architecte « [Essai] », effacé à la fin de l'essai).
reset role;
insert into public.architects (name, name_key) values ('[Essai] Atelier d''architecture', 'essai atelier d architecture devis recus');
insert into t_ids select 'architecte', a.id from public.architects a where a.name_key = 'essai atelier d architecture devis recus';
insert into t_ids select 'chantier', p.id from public.projects p order by p.id limit 1;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');
set local role authenticated;
do $$
declare
  j jsonb;
  v_devis uuid := (select id from t_ids where cle = 'devis');
  v_arch uuid := (select id from t_ids where cle = 'architecte');
  v_ch uuid := (select id from t_ids where cle = 'chantier');
  e text;
begin
  j := public.devis_recu_relier(v_devis, v_ch);
  assert (j ->> 'project_id')::uuid = v_ch and j ->> 'architect_id' is null, 'le chantier, comme avant';
  j := public.devis_recu_relier(v_devis, null, null, v_arch, 'architecte');
  assert (j ->> 'architect_id')::uuid = v_arch and (j ->> 'project_id')::uuid = v_ch, 'l''architecte, sans toucher au chantier';
  assert exists (select 1 from public.devis_recus where architect_id = v_arch and id = v_devis), 'la fiche de l''architecte retrouve son devis';
  j := public.devis_recu_relier(v_devis, null);
  assert j ->> 'project_id' is null and (j ->> 'architect_id')::uuid = v_arch, 'délier le chantier garde l''architecte';
  e := pg_temp.erreur(format('select public.devis_recu_relier(%L, %L, null, %L)', v_devis, v_ch, v_arch));
  assert e like '22023%', 'un lien à la fois : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_relier(%L, null, null, %L, ''architecte'')', v_devis, gen_random_uuid()));
  assert e like 'P0002%Architecte%', 'architecte introuvable : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_relier(%L, null, null, null, ''client'')', v_devis));
  assert e like '22023%', 'lien inconnu : ' || e;
  e := pg_temp.erreur(format('select public.devis_recu_relier(%L, null, null, %L, ''architecte'')', gen_random_uuid(), v_arch));
  assert e like 'P0002%Devis%', 'devis introuvable : ' || e;
  assert exists (select 1 from pg_indexes where indexname = 'devis_recus_architect_idx'), 'index de la fiche d''architecte';
end $$;
reset role;
delete from public.architects where id = (select id from t_ids where cle = 'architecte');
do $$ begin
  assert (select architect_id is null from public.devis_recus where id = (select id from t_ids where cle = 'devis')),
    'architecte effacé : le lien tombe, le devis reste';
end $$;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');
set local role authenticated;
do $$ begin
  -- Délier l'architecte.
  perform public.devis_recu_relier((select id from t_ids where cle = 'devis2'), null, null, null, 'architecte');
  assert (select architect_id is null from public.devis_recus where id = (select id from t_ids where cle = 'devis2')), 'délier l''architecte';
end $$;

-- =====================================================================================================================
-- 5. Les droits sous les rôles de l'API.
reset role;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d102');  -- le membre, pas administrateur
set local role authenticated;
do $$
declare
  t text;
  n integer;
  f text;
begin
  foreach t in array array['devis_recus', 'devis_recus_chapitres', 'devis_recus_lignes', 'devis_recus_comparaisons',
                           'devis_recus_rapprochements', 'devis_recus_gestes', 'devis_recus_depenses'] loop
    execute format('select count(*) from public.%I', t) into n;
    assert n = 0, t || ' : le membre ne voit rien';
  end loop;
  foreach f in array array[
    format('select public.devis_recu_comparaison(%L, %L, ''prix_poses'')', (select id from t_ids where cle = 'devis'), (select id from t_ids where cle = 'entreprise')),
    format('select public.devis_recu_rapprocher(%L, ''[]'')', (select id from t_ids where cle = 'comp')),
    format('select public.devis_recu_geste(%L, 0, ''{"sorte":"aucun"}'')', (select id from t_ids where cle = 'comp')),
    format('select public.devis_recu_retirer(%L)', (select id from t_ids where cle = 'devis')),
    format('select public.devis_recu_relier(%L, null)', (select id from t_ids where cle = 'devis')),
    format('select public.devis_recu_comparaison_retirer(%L)', (select id from t_ids where cle = 'comp')),
    format('select public.devis_recu_resume_poser(%L, null)', (select id from t_ids where cle = 'comp')),
    format('select public.devis_recu_relier(%L, null, null, null, ''architecte'')', (select id from t_ids where cle = 'devis')),
    'select public.devis_recus_budget()',
    'select * from public.devis_recus_entreprises_comparees()',
    'select public.devis_recus_regler_budget(100)',
    format('select * from public.devis_recus_prix_par_travail(%L)', (select id from t_ids where cle = 'entreprise'))] loop
    assert pg_temp.erreur(f) like '42501%', 'le membre est refusé : ' || f || ' → ' || pg_temp.erreur(f);
  end loop;
  assert pg_temp.erreur('select public.devis_recus_reserver(''lecture'', 0.05, ''m'')') like '42501%', 'réserver : pas le membre';
  assert pg_temp.erreur(format('select public.devis_recus_depenses_relier(array[gen_random_uuid()], %L)', (select id from t_ids where cle = 'devis'))) like '42501%',
    'relier une dépense : pas le membre';
  assert pg_temp.erreur('insert into public.devis_recus_comparaisons (devis_id, company_id, cible) values (gen_random_uuid(), gen_random_uuid(), ''prix_poses'')') like '42501%',
    'écriture directe refusée';
  -- Le seau : le membre n'y dépose rien et n'y lit rien.
  assert pg_temp.erreur(format('insert into storage.objects (bucket_id, name) values (''devis-recus'', %L)', repeat('f', 32) || '.pdf')) like '42501%',
    'le membre ne dépose pas';
end $$;

reset role;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d103');  -- hors équipe
set local role authenticated;
do $$ begin
  assert (select count(*) from public.devis_recus) = 0, 'hors équipe : rien';
  assert pg_temp.erreur(format('select public.devis_recu_geste(%L, 0, ''{"sorte":"aucun"}'')', (select id from t_ids where cle = 'comp'))) like '42501%', 'hors équipe : refusé';
end $$;

reset role;
select pg_temp.personne();
set local role anon;
do $$ begin
  assert pg_temp.erreur('select count(*) from public.devis_recus') like '42501%', 'anon ne lit pas';
  assert pg_temp.erreur('select public.devis_recus_budget()') like '42501%', 'anon n''appelle rien';
  assert pg_temp.erreur(format('select public.devis_recu_retirer(%L)', (select id from t_ids where cle = 'devis'))) like '42501%', 'anon n''efface rien';
end $$;

-- L'administrateur : dépôt et lecture dans le seau ; jamais un nom de fichier lisible.
reset role;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');
set local role authenticated;
do $$ begin
  assert pg_temp.erreur(format('insert into storage.objects (bucket_id, name, owner_id) values (''devis-recus'', %L, %L)',
    repeat('a', 32) || '.pdf', 'e5d00000-0000-4000-8000-00000000d101')) = '', 'l''administrateur dépose';
  assert pg_temp.erreur('insert into storage.objects (bucket_id, name) values (''devis-recus'', ''Devis Dupont.pdf'')') like '42501%',
    'un nom lisible est refusé';
  assert (select count(*) from storage.objects where bucket_id = 'devis-recus' and name = repeat('a', 32) || '.pdf') = 1, 'l''administrateur lit';
  assert (select count(*) from public.devis_recus) >= 2, 'l''administrateur voit les devis reçus';
end $$;

-- =====================================================================================================================
-- 6. Les prix des autres.
-- Un troisième devis « [Essai] » de l'entreprise, pour une comparaison créée après les autres.
reset role;
insert into public.quotes (company_id, title, description, positions)
  values ((select id from t_ids where cle = 'entreprise'), '[Essai] troisième devis à comparer', '[Essai]',
          '[{"designation":"[Essai] Porte","unit":"pce","quantity":3,"unit_price":480}]');
insert into t_ids select 'quote3', q.id from public.quotes q where q.title = '[Essai] troisième devis à comparer';
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');
set local role authenticated;

do $$
declare
  r record;
  j jsonb;
  v_ent uuid := (select id from t_ids where cle = 'entreprise');
  v_art uuid := (select id from t_ids where cle = 'article');
  v_c3 uuid;
  n integer;
begin
  -- Seulement les devis comparés à cette entreprise : le second et le troisième ne le sont pas encore.
  select p.devis into n from public.devis_recus_prix_par_travail(v_ent, 'porte chene') p where p.article_id is null;
  assert n = 1, 'seul le premier devis est comparé à l''entreprise : ' || coalesce(n::text, 'rien');
  assert (select array_agg(e.company_id order by e.company_id) from public.devis_recus_entreprises_comparees() e
          where e.company_id in (v_ent, (select id from t_ids where cle = 'autre')))
       = (select array_agg(x order by x) from unnest(array[v_ent, (select id from t_ids where cle = 'autre')]) x),
    'les deux entreprises comparées sont rendues';
  perform public.devis_recu_comparaison((select id from t_ids where cle = 'devis2'), v_ent, 'prix_poses');
  perform public.devis_recu_comparaison((select id from t_ids where cle = 'devis3'), v_ent, 'prix_poses');
  assert (select e.devis from public.devis_recus_entreprises_comparees() e where e.company_id = v_ent) >= 3, 'trois devis comparés';
  -- Une autre entreprise du patron : seulement le premier devis (le seul comparé à elle).
  assert (select p.devis from public.devis_recus_prix_par_travail((select id from t_ids where cle = 'autre'), 'porte chene') p where p.article_id is null) = 1,
    'l''autre entreprise : un seul devis';

  -- La ligne 0 (porte) du premier devis : rapprochée de l'article dans la comparaison aux prix posés (créée la première),
  -- mais la comparaison à son devis (créée ensuite, devis effacé depuis) y porte son prix : la dernière qui en dit quelque
  -- chose l'emporte, pas d'article. Les trois devis tombent donc sous la même désignation :
  --   premier : 500 × facteur du devis 0,95 = 475 ; second : facteur inconnu, 500 tel qu'imprimé ;
  --   troisième : 500 × facteur de son chapitre 1400 / 1500 × 1 = 466,67.
  select * into r from public.devis_recus_prix_par_travail(v_ent, 'porte chene') p where p.article_id is null;
  assert r.devis = 3 and r.lignes = 3 and r.prix_min = 466.67 and r.prix_median = 475 and r.prix_max = 500 and r.facteur_inconnu = 1
     and r.unite = 'pce',
    'par désignation, unité commune (« pce », « Pce(s) », « pièce »), facteur de chapitre, facteur inconnu → ' || coalesce(r::text, 'rien');
  -- L'unité commune, comme normalizeUnit.
  assert (select array_agg(coalesce(public.devis_recus_unite_commune(u), '-') order by o)
          from unnest(array['Pce(s)', 'pièce', 'M2', 'm²', 'm.l.', 'Jour(s)', 'Std.', 'ens.', 'Paquet(s)', ' ', null]) with ordinality x(u, o))
       = array['pce', 'pce', 'm2', 'm2', 'm', 'j', 'h', 'fft', 'paquet', '-', '-'], 'unité commune';
  assert not exists (select 1 from public.devis_recus_prix_par_travail(v_ent) p where p.article_id = v_art), 'pas encore d''article';

  -- Une comparaison créée après (même instant de transaction : c'est l'ordre de création qui départage) la rapproche de
  -- l'article : elle l'emporte.
  j := public.devis_recu_comparaison((select id from t_ids where cle = 'devis'), v_ent, 'devis', (select id from t_ids where cle = 'quote3'));
  v_c3 := (j ->> 'id')::uuid;
  j := public.devis_recu_rapprocher(v_c3, jsonb_build_array(
    jsonb_build_object('rang', 0, 'origine', 'devis', 'confiance', 'haute', 'poste_id', 'devis:' || (select id from t_ids where cle = 'quote3') || ':0',
      'article_id', v_art)));
  select * into r from public.devis_recus_prix_par_travail(v_ent) p where p.article_id = v_art;
  assert r.devis = 1 and r.prix_min = 475 and r.facteur_inconnu = 0, 'par article : 500 × 0,95 = 475 → ' || coalesce(r::text, 'rien');
  select * into r from public.devis_recus_prix_par_travail(v_ent, 'porte chene') p where p.article_id is null;
  assert r.devis = 2, 'les deux autres restent sous leur désignation → ' || coalesce(r::text, 'rien');
  -- Son geste « aucun » dans cette dernière comparaison retire l'article.
  j := public.devis_recu_geste(v_c3, 0, '{"sorte":"aucun"}');
  assert not exists (select 1 from public.devis_recus_prix_par_travail(v_ent) p where p.article_id = v_art), 'geste « aucun » : plus d''article';
  -- Une autre entreprise ne voit pas ses articles.
  assert not exists (select 1 from public.devis_recus_prix_par_travail((select id from t_ids where cle = 'autre')) p where p.article_id = v_art),
    'les articles d''une entreprise seulement';
  assert pg_temp.erreur(format('select * from public.devis_recus_prix_par_travail(%L, null, 0)', v_ent)) like '22023%', 'limite';
end $$;

-- =====================================================================================================================
-- 7. Le plafond.
do $$
declare
  r jsonb;
  e text;
begin
  assert pg_temp.erreur('select public.devis_recus_regler_budget(0.10)') = '', 'l''administrateur règle';
  assert (public.devis_recus_budget() ->> 'budget_usd')::numeric = 0.10, 'réglé à 0,10';
  e := pg_temp.erreur('select public.devis_recus_regler_budget(1.005)');
  assert e like '22023%', 'au centime : ' || e;
end $$;
reset role;
select pg_temp.serveur();
set local role service_role;
do $$
declare
  r jsonb;
  d uuid;
  avant numeric := (public.devis_recus_budget() ->> 'depense_usd')::numeric;
begin
  r := public.devis_recus_reserver('lecture', 0.06, 'claude-haiku-5-5');
  -- Le mois peut déjà porter de vraies dépenses : l'essai ne compte que si la place y est.
  if avant + 0.06 <= 0.10 then
    assert (r ->> 'accorde')::boolean, 'accordée : ' || r::text;
    d := (r ->> 'depense_id')::uuid;
    r := public.devis_recus_reserver('rapprochement', 0.06, 'claude-haiku-5-5');
    assert not (r ->> 'accorde')::boolean and r ->> 'raison' = 'plafond_atteint', 'refusée quand il ne reste pas assez : ' || r::text;
    -- Soldée avant l'enregistrement (sans devis), puis reliée au devis lu.
    r := public.devis_recus_solder(d, 'fait', 0.004, 2800, 900);
    assert (r -> 'depense' ->> 'cout_usd')::numeric = 0.004 and r -> 'depense' ->> 'devis_id' is null, 'coût réel, pas encore de devis';
    assert public.devis_recus_depenses_relier(array[d], (select id from t_ids where cle = 'devis')) = 1, 'reliée au devis lu';
    assert public.devis_recus_depenses_relier(array[d], (select id from t_ids where cle = 'devis')) = 0, 'reliée une fois';
    assert pg_temp.erreur(format('select public.devis_recus_depenses_relier(array[%L]::uuid[], %L)', d, (select id from t_ids where cle = 'devis2')))
      like '22023%autre devis%', 'jamais à un autre devis';
    assert pg_temp.erreur(format('select public.devis_recus_depenses_relier(array[gen_random_uuid()], %L)', (select id from t_ids where cle = 'devis2')))
      like 'P0002%', 'dépense inconnue';
    assert pg_temp.erreur(format('select public.devis_recus_solder(%L, ''fait'', 0.004)', d)) like '55000%', 'soldée une fois';
    r := public.devis_recus_reserver('rapprochement', 0.06, 'claude-haiku-5-5');
    assert (r ->> 'accorde')::boolean, 'après le solde, la place revient : ' || r::text;
    insert into t_ids values ('depense', d);
  else
    assert not (r ->> 'accorde')::boolean, 'refusée';
  end if;
  assert pg_temp.erreur('select public.devis_recus_regler_budget(0)') like '22023%', 'le serveur règle au nom d''un administrateur nommé';
  assert pg_temp.erreur('select public.devis_recus_regler_budget(0, ''e5d00000-0000-4000-8000-00000000d102'')') like '42501%', 'pas au nom du membre';
  r := public.devis_recus_regler_budget(0, 'e5d00000-0000-4000-8000-00000000d101');
  r := public.devis_recus_reserver('lecture', 0.01, 'claude-haiku-5-5');
  assert r ->> 'raison' = 'plafond_a_zero', 'à 0 : rien ne part';
  assert pg_temp.erreur('select public.devis_recus_reserver(''autre'', 0.01, ''m'')') like '22023%', 'sorte inconnue';
end $$;

-- =====================================================================================================================
-- 8. Effacer.
reset role;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');
set local role authenticated;
do $$
declare
  v_devis uuid := (select id from t_ids where cle = 'devis');
  c text;
begin
  c := public.devis_recu_retirer(v_devis);
  assert c = repeat('a', 32) || '.pdf', 'le chemin rendu';
  assert not exists (select 1 from public.devis_recus where id = v_devis)
     and not exists (select 1 from public.devis_recus_lignes where devis_id = v_devis)
     and not exists (select 1 from public.devis_recus_chapitres where devis_id = v_devis)
     and not exists (select 1 from public.devis_recus_comparaisons where devis_id = v_devis)
     and not exists (select 1 from public.devis_recus_rapprochements r where r.comparaison_id in (select id from t_ids where cle like 'comp%'))
     and not exists (select 1 from public.devis_recus_gestes g where g.comparaison_id in (select id from t_ids where cle like 'comp%')),
    'tout part en cascade';
  assert public.devis_recu_retirer(v_devis) is null, 'déjà effacé : null';
  if exists (select 1 from t_ids where cle = 'depense') then
    assert (select devis_id is null and cout_usd = 0.004 from public.devis_recus_depenses where id = (select id from t_ids where cle = 'depense')),
      'la dépense reste comptée';
  end if;
end $$;

reset role;
select pg_temp.serveur();
set local role service_role;
do $$ begin
  -- Le fichier reste dans le seau, sans lecture : le ménage le retrouve.
  assert exists (select 1 from public.devis_recus_fichiers_orphelins(interval '0') o where o = repeat('a', 32) || '.pdf'), 'orphelin retrouvé';
  assert not exists (select 1 from public.devis_recus_fichiers_orphelins() o where o = repeat('a', 32) || '.pdf'), 'pas avant un jour';
end $$;

-- =====================================================================================================================
-- 9. Une tâche par fichier ; price_items n'a pas bougé.
reset role;
do $$ begin
  insert into public.jobs (type, payload, status) values ('devis_recu', jsonb_build_object('md5', repeat('9', 32)), 'queued');
  assert pg_temp.erreur(format('insert into public.jobs (type, payload, status) values (''devis_recu'', %L, ''queued'')',
    jsonb_build_object('md5', repeat('9', 32)))) like '23505%', 'une tâche par fichier';
  assert not exists (select 1 from public.devis_recus_fichiers_orphelins(interval '0') o where o like repeat('9', 32) || '%'), 'tâche en file : pas orphelin';
  assert (select n from t_prix) = (select count(*) from public.price_items)
     and (select empreinte from t_prix) = (select md5(coalesce(string_agg(p::text, '|' order by p.id), '')) from public.price_items p),
    'price_items n''a pas bougé';
end $$;

-- =====================================================================================================================
-- 10. Les tâches « devis_recu » : réservées aux administrateurs ; les autres types, inchangés.
do $$
begin
  assert exists (select 1 from pg_policy where polrelid = 'public.jobs'::regclass and polname = 'Administrateurs : tâches des devis à comparer'
                 and not polpermissive and polcmd = 'r'), 'une règle restrictive, en lecture';
  assert not exists (select 1 from pg_policy where polrelid = 'public.jobs'::regclass and polcmd in ('a', 'w', 'd', '*')),
    'aucune règle d''écriture sur jobs : l''équipe n''y écrit rien';
  assert not exists (select 1 from pg_publication_tables where schemaname = 'public' and tablename = 'jobs'), 'pas de temps réel sur jobs';
end $$;
insert into public.jobs (type, payload, status) values
  ('devis_recu', jsonb_build_object('md5', repeat('8', 32), 'nom', '[Essai] Devis Menuiserie Exemple.pdf'), 'done'),
  ('estimate', jsonb_build_object('essai', '[Essai] tâche d''un autre type'), 'done');
insert into t_ids select 'tache_devis', j.id from public.jobs j where j.payload ->> 'md5' = repeat('8', 32);
insert into t_ids select 'tache_autre', j.id from public.jobs j where j.payload ->> 'essai' = '[Essai] tâche d''un autre type';
create temp table t_taches on commit drop as select count(*) filter (where type <> 'devis_recu') as autres, count(*) as toutes from public.jobs;
grant select on t_taches to authenticated, anon;

select pg_temp.qui('e5d00000-0000-4000-8000-00000000d102');  -- le membre, pas administrateur
set local role authenticated;
do $$ begin
  assert not exists (select 1 from public.jobs where type = 'devis_recu'), 'le membre ne voit aucune tâche devis_recu';
  assert not exists (select 1 from public.jobs where id = (select id from t_ids where cle = 'tache_devis')), 'pas même par son identifiant';
  assert exists (select 1 from public.jobs where id = (select id from t_ids where cle = 'tache_autre')), 'il voit les autres tâches';
  assert (select count(*) from public.jobs) = (select autres from t_taches), 'toutes les autres tâches, comme avant';
  assert pg_temp.erreur(format('insert into public.jobs (type, payload, status) values (''devis_recu'', %L, ''queued'')',
    jsonb_build_object('md5', repeat('7', 32)))) like '42501%', 'il ne crée pas de tâche';
  update public.jobs set status = 'queued' where id = (select id from t_ids where cle = 'tache_devis');
  delete from public.jobs where id = (select id from t_ids where cle = 'tache_devis');
end $$;
reset role;
do $$ begin
  assert (select status from public.jobs where id = (select id from t_ids where cle = 'tache_devis')) = 'done', 'ni relancée, ni effacée par le membre';
end $$;
select pg_temp.qui('e5d00000-0000-4000-8000-00000000d101');  -- l'administrateur
set local role authenticated;
do $$ begin
  assert exists (select 1 from public.jobs where id = (select id from t_ids where cle = 'tache_devis')), 'l''administrateur voit la tâche devis_recu';
  assert (select count(*) from public.jobs) = (select toutes from t_taches), 'et toutes les autres';
end $$;
reset role;
select pg_temp.personne();
set local role anon;
do $$ begin
  assert (select count(*) from public.jobs) = 0, 'anon ne voit rien';
end $$;
reset role;
do $$ begin
  assert not has_function_privilege('anon', 'public.devis_recus_unite_commune(text)', 'execute'), 'unité commune : rien pour anon';
  assert not has_function_privilege('anon', 'public.devis_recus_entreprises_comparees()', 'execute'), 'entreprises comparées : rien pour anon';
end $$;

select 'devis_a_comparer : tout passe' as resultat;
rollback;
