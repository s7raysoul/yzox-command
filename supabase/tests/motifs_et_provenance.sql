-- Essais de la migration 20261211100000 (« les motifs d'une recherche et la provenance du site ») sur la base locale, sans
-- rien y laisser : transaction annulée ; comptes, fiches, recherches « [Essai] ». Les vraies recherches (essai payant du
-- 4.12.2026) et les vraies fiches sont relevées au début et comparées à la fin ; elles sont reculées de deux mois dans cette
-- transaction annulée pour que le plafond se compte à partir de zéro.
--   1. La forme : colonnes, contrôles, déclencheur, droits ; l'ancienne signature de coordonnees_solder est partie, la
--      nouvelle (p_motifs en fin de liste) pour la clé de service seulement.
--   2. Les motifs acceptés et refusés (nombre, longueur, « @ », sept chiffres, contrôle) ; jamais une liste figée.
--   3. coordonnees_solder avec p_motifs (nettoyés : espaces, vides, doublons), refusés sans rien solder ; l'appel d'avant
--      (sans p_motifs) marche toujours.
--   4. La provenance du site : membre (« manuel », jamais « verifie »), clé de service (« verifie » s'il le dit, vide s'il ne
--      dit rien), site effacé (vide), architecte_ajouter (« manuel »), architectes_chercher la rend.
--   5. L'existant : « verifie » exactement pour les fiches que le registre prouve.
--   6. Les vraies recherches et les vraies fiches n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/motifs_et_provenance.sql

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

create temp table t_avant on commit drop as
  select (select count(*) from public.architects) as n,
         (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a) as fiches,
         (select count(*) from public.architectes_recherches) as n_recherches,
         (select md5(coalesce(string_agg(r::text, '|' order by r.id), '')) from public.architectes_recherches r) as recherches;
create temp table t_ids (cle text primary key, id uuid) on commit drop;
grant select on t_avant to authenticated, service_role;
grant select, insert on t_ids to authenticated, service_role;

-- Ce mois-ci compté à partir de zéro dans cette transaction annulée (voir l'en-tête).
update public.architectes_recherches set cherche_le = cherche_le - interval '62 days';

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c00000-0000-4000-8000-00000000e001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-provenance-membre@exemple.local', '{"full_name":"[Essai] Membre"}');

create function pg_temp.membre() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5c00000-0000-4000-8000-00000000e001","role":"authenticated"}', true) $f$;
create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.fiche(k text) returns public.architects language sql as $f$
  select * from public.architects where name_key = k $f$;
create function pg_temp.id(k text) returns uuid language sql as $f$
  select id from public.architects where name_key = k $f$;
grant execute on function pg_temp.erreur(text), pg_temp.membre(), pg_temp.serveur(), pg_temp.fiche(text), pg_temp.id(text)
  to authenticated, service_role;

-- =====================================================================================================================
-- 1. La forme.
do $$
begin
  assert exists (select 1 from information_schema.columns where table_name = 'architectes_recherches' and column_name = 'motifs' and data_type = 'ARRAY'),
    'registre : motifs';
  assert exists (select 1 from pg_constraint where conname = 'architectes_recherches_motifs'), 'registre : contrôle des motifs';
  assert exists (select 1 from information_schema.columns where table_name = 'architects' and column_name = 'website_provenance'), 'fiches : provenance du site';
  assert exists (select 1 from pg_constraint where conname = 'architects_website_provenance')
     and exists (select 1 from pg_constraint where conname = 'architects_website_provenance_site'), 'fiches : contrôles de la provenance';
  assert exists (select 1 from pg_trigger where tgname = 'architects_site_provenance' and tgrelid = 'public.architects'::regclass), 'déclencheur';
  assert not has_function_privilege('authenticated', 'public.architects_site_provenance()', 'execute'), 'déclencheur seulement';
  assert to_regprocedure('public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean)') is null,
    'l''ancienne signature de coordonnees_solder est partie';
  assert has_function_privilege('service_role', 'public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])', 'execute')
     and not has_function_privilege('authenticated', 'public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])', 'execute')
     and not has_function_privilege('anon', 'public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])', 'execute'),
    'coordonnees_solder : clé de service seulement';
  assert (select count(*) from pg_proc where proname = 'coordonnees_solder' and pronamespace = 'public'::regnamespace) = 1, 'une seule version';
  assert not has_function_privilege('anon', 'public.motifs_valides(text[])', 'execute'), 'motifs_valides : rien pour anon';
  assert to_regprocedure('public.architecte_ajouter(text,text,text,text,text,text,text,text,text,uuid)') is not null
     and to_regprocedure('public.architectes_chercher(text,text,text,text,integer,integer,text,boolean)') is not null, 'autres signatures inchangées';
end;
$$;

-- =====================================================================================================================
-- 2. Les motifs.
do $$
begin
  assert public.motifs_valides(null) and public.motifs_valides('{}'), 'vide : accepté';
  assert public.motifs_valides(array['modele_rien_rendu', 'page_illisible', 'coupure_entre_nom_et_coordonnee', 'un code que personne n''a prévu'])
    , 'des codes libres (pas de liste figée)';
  assert public.motifs_valides(array['essai_123456']), 'six chiffres : accepté';
  assert public.motifs_valides(array_fill('x'::text, array[20])), '20 codes : accepté';
  assert not public.motifs_valides(array_fill('x'::text, array[21])), '21 codes : refusé';
  assert public.motifs_valides(array[repeat('a', 60)]) and not public.motifs_valides(array[repeat('a', 61)]), '60 caractères au plus';
  assert not public.motifs_valides(array['contact@bureau.example']), '« @ » : refusé';
  assert not public.motifs_valides(array['026 000 00 00']), 'un téléphone avec espaces : refusé';
  assert not public.motifs_valides(array['+41 (26) 000-00-00']), 'un téléphone avec signes : refusé';
  assert not public.motifs_valides(array['1234567']), 'sept chiffres : refusé';
  assert not public.motifs_valides(array['']) and not public.motifs_valides(array[null::text]), 'vide ou nul dans la liste : refusé';
  assert not public.motifs_valides(array['a' || chr(10) || 'b']), 'caractère de contrôle : refusé';
  -- Même en direct (propriétaire), le contrôle de la table tient.
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat, motifs) values ('{email}', 'rien', '{a@b.c}')$q$)
    like '23514 %architectes_recherches_motifs%', 'contrôle de la table';
end;
$$;

-- =====================================================================================================================
-- 3. coordonnees_solder avec p_motifs.
insert into public.architects (name, name_key) values
  ('[Essai] Motifs Un SA', 'essai motifs un'), ('[Essai] Motifs Deux SA', 'essai motifs deux'), ('[Essai] Motifs Trois SA', 'essai motifs trois');
update public.app_settings set coordonnees_budget_usd = 10 where id;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
  k text;
begin
  foreach k in array array['un', 'deux', 'trois'] loop
    j := public.coordonnees_reserver(pg_temp.id('essai motifs ' || k), 1, 'essai', '[Essai] modèle');
    assert (j ->> 'accorde')::boolean, 'réservé : ' || k;
    insert into t_ids values (k, (j ->> 'recherche_id')::uuid);
  end loop;
  -- Nettoyés : espaces autour, vides et doublons retirés, ordre gardé.
  j := public.coordonnees_solder((select id from t_ids where cle = 'un'), 'rien', 0.05,
         p_motifs => array[' page_illisible ', '', 'confiance_faible', 'page_illisible']);
  assert j -> 'recherche' -> 'motifs' = '["page_illisible", "confiance_faible"]'::jsonb, 'motifs nettoyés : ' || (j -> 'recherche' -> 'motifs')::text;
  -- Refusés : rien n'est soldé, la ligne reste en cours.
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.05, p_motifs => %L)', (select id from t_ids where cle = 'deux'), 'rien', '{"rendu 026 000 00 00"}'))
    like '22023 Motifs refusés%', 'motif qui ressemble à un téléphone : refusé';
  assert (select etat from public.architectes_recherches where id = (select id from t_ids where cle = 'deux')) = 'en_cours', 'refus : rien de soldé';
  -- L'appel d'avant, sans p_motifs : soldé, motifs vides.
  j := public.coordonnees_solder((select id from t_ids where cle = 'deux'), 'trouve', 0.1, 1000, 100, 1, null, null, true, false, false);
  assert j -> 'recherche' ->> 'etat' = 'solde' and j -> 'recherche' -> 'motifs' = 'null'::jsonb, 'appel d''avant : soldé, sans motifs';
  -- Un échec avec ses motifs.
  j := public.coordonnees_solder((select id from t_ids where cle = 'trois'), 'echec', 0.02, p_erreur => 'Réponse coupée.', p_motifs => array['modele_rien_rendu']);
  assert j -> 'recherche' -> 'motifs' = '["modele_rien_rendu"]'::jsonb, 'échec avec motifs';
end;
$$;
reset role;
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
begin
  assert (select motifs from public.architectes_recherches where id = (select id from t_ids where cle = 'un')) = array['page_illisible', 'confiance_faible'],
    'membre : lit les motifs';
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. La provenance du site.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  j jsonb;
  a public.architects;
begin
  -- Ajout à la main avec un site : « manuel ».
  j := public.architecte_ajouter('[Essai] Site Manuel', 'essai site manuel', p_site => 'www.essai-site.example');
  assert (pg_temp.fiche('essai site manuel')).website_provenance = 'manuel', 'architecte_ajouter : manuel';
  j := public.architecte_ajouter('[Essai] Sans Site', 'essai sans site');
  assert (pg_temp.fiche('essai sans site')).website_provenance is null, 'sans site : vide';
  -- Création directe par un membre, même en prétendant « verifie » : « manuel ».
  insert into public.architects (name, name_key, website, website_provenance) values ('[Essai] Direct Site', 'essai direct site', 'https://direct.example', 'verifie');
  assert (pg_temp.fiche('essai direct site')).website_provenance = 'manuel', 'membre en direct : manuel, jamais verifie';
  -- Un membre ne change pas la provenance seule.
  update public.architects set website_provenance = 'verifie' where name_key = 'essai direct site';
  assert (pg_temp.fiche('essai direct site')).website_provenance = 'manuel', 'membre : provenance seule inchangée';
  -- Un membre efface le site : vide.
  update public.architects set website = null where name_key = 'essai direct site';
  a := pg_temp.fiche('essai direct site');
  assert a.website is null and a.website_provenance is null, 'site effacé : vide';
  -- D'autres champs ne touchent pas la provenance.
  update public.architects set notes = '[Essai] note' where name_key = 'essai site manuel';
  assert (pg_temp.fiche('essai site manuel')).website_provenance = 'manuel', 'autres champs : inchangée';
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
begin
  -- La recherche écrit un site vérifié et le dit : « verifie ».
  update public.architects set website = 'https://trouve.example', website_provenance = 'verifie' where name_key = 'essai sans site';
  assert (pg_temp.fiche('essai sans site')).website_provenance = 'verifie', 'serveur : verifie';
  -- Le serveur change un site sans dire d'où il vient : vide.
  update public.architects set website = 'https://autre.example' where name_key = 'essai sans site';
  assert (pg_temp.fiche('essai sans site')).website_provenance is null, 'serveur sans provenance : vide';
  -- Le serveur marque vérifié un site existant (sans le changer) : « verifie ».
  update public.architects set website_provenance = 'verifie' where name_key = 'essai sans site';
  assert (pg_temp.fiche('essai sans site')).website_provenance = 'verifie', 'serveur : vérifie un site en place';
  -- Une provenance sans site est vidée (pas d'erreur).
  update public.architects set website_provenance = 'verifie' where name_key = 'essai direct site';
  assert (pg_temp.fiche('essai direct site')).website_provenance is null, 'sans site : toujours vide';
  -- architecte_ajouter par la clé de service : un site saisi reste « manuel ».
  j := public.architecte_ajouter('[Essai] Site Serveur', 'essai site serveur', p_site => 'https://serveur.example');
  assert (pg_temp.fiche('essai site serveur')).website_provenance = 'manuel', 'architecte_ajouter par le serveur : manuel';
end;
$$;
reset role;
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  j jsonb;
  b jsonb;
begin
  -- Un membre change un site vérifié : « manuel ».
  update public.architects set website = 'https://corrige.example' where name_key = 'essai sans site';
  assert (pg_temp.fiche('essai sans site')).website_provenance = 'manuel', 'membre change un site vérifié : manuel';
  -- architectes_chercher rend la provenance.
  j := public.architectes_chercher(p_cle => 'essai site', p_tri => 'nom');
  select x into b from jsonb_array_elements(j -> 'bureaux') x where x ->> 'name' = '[Essai] Site Manuel';
  assert b ->> 'website_provenance' = 'manuel', 'architectes_chercher : ' || b::text;
  assert (select bool_and(x ? 'website_provenance') from jsonb_array_elements(j -> 'bureaux') x), 'le champ, pour chaque fiche';
end;
$$;
reset role;

-- =====================================================================================================================
-- 5. L'existant : « verifie » exactement là où le registre le prouve.
do $$
begin
  assert not exists (
    select 1 from public.architects a
    where a.name not like '[Essai]%' and a.website_provenance = 'verifie'
      and not exists (select 1 from public.architectes_recherches r where r.architect_id = a.id and r.site_trouve and r.etat = 'solde' and a.updated_at <= r.solde_le)),
    'aucun site « verifie » sans preuve au registre';
  assert not exists (
    select 1 from public.architects a
    where a.name not like '[Essai]%' and a.website is not null and a.website_provenance is null
      and exists (select 1 from public.architectes_recherches r where r.architect_id = a.id and r.site_trouve and r.etat = 'solde' and a.updated_at <= r.solde_le)),
    'tout site prouvé est « verifie »';
  assert not exists (select 1 from public.architects where name not like '[Essai]%' and website_provenance = 'manuel'), 'rien de « manuel » d''office';
end;
$$;

-- =====================================================================================================================
-- 6. Les vraies recherches (une fois remises à leur date) et les vraies fiches n'ont pas bougé.
update public.architectes_recherches set cherche_le = cherche_le + interval '62 days' where modele is distinct from '[Essai] modèle';
do $$
begin
  assert (select count(*) from public.architects where name not like '[Essai]%') = (select n from t_avant)
     and (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a where name not like '[Essai]%') = (select fiches from t_avant),
    'les vraies fiches';
  assert (select md5(coalesce(string_agg(r::text, '|' order by r.id), '')) from public.architectes_recherches r where modele is distinct from '[Essai] modèle')
       = (select recherches from t_avant), 'les vraies recherches';
end;
$$;

rollback;

\echo 'motifs_et_provenance : tous les essais passent'
