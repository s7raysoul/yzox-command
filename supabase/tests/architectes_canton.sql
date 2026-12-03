-- Essais de la migration 20261204100000 (« les architectes par canton ») sur la base locale, sans rien y laisser : tout tourne
-- dans une transaction annulée ; deux comptes, des localités et des bureaux « [Essai] ». L'essai passe sur une base vide comme
-- sur une base où les vrais bureaux sont chargés : chaque vérification ne regarde que les lignes d'essai ; les vrais bureaux
-- sont relevés au début et comparés à la fin.
--   1. La forme : colonnes, contrôles, index, déclencheurs ; npa_localites (seulement le répertoire officiel, mis de côté
--      pendant l'essai ; RLS, lecture équipe, écriture clé de
--      service) ; fonctions (invoker, search_path vide, rien pour anon, recalcul pour la clé de service seule, hors de la file
--      commune) ; les droits de l'équipe sur architects n'ont pas changé ; l'existant est « avis », sans canton.
--   2. Le canton d'une adresse : numéro postal d'un seul canton, de deux cantons (la localité tranche, ou non), inconnu,
--      adresse sans numéro postal, « CH-1700 ».
--   3. La collecte (clé de service) : origine « avis », canton déduit de l'adresse ; un bureau ajouté à la main n'est pas
--      écrasé par l'upsert de la collecte.
--   4. Ajouter à la main (membre) : créé, « main », auteur et date, canton « main », site complété, e-mail en minuscules ;
--      doublon rendu ; les refus (nom, clé, canton, e-mail, site, longueurs) sans rien écrire.
--   5. Le canton qui suit l'adresse, le canton donné à la main qui reste, l'effacer rend la main à l'adresse.
--   6. L'origine ne se change pas (membre), sauf par la clé de service.
--   7. Chercher : filtres canton, « inconnu », nom, origine ; pastilles par canton sans le filtre du canton ; tris ; pages ;
--      cantons des chantiers à part ; refus des paramètres.
--   8. Les droits sous les rôles de l'API : anon, hors équipe, recalcul.
--   9. Le recalcul après un remplissage des localités.
--  10. La charge : 3000 bureaux, la recherche en moins de 300 ms, après les appels de la partie 7 dans la même session (le
--      plan générique, gardé après quelques appels, coûtait 1,2 s : d'où plan_cache_mode).
--  11. Les vrais bureaux n'ont pas bougé (avant le recalcul : en tout ; après : hors canton).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/architectes_canton.sql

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

-- Avant tout : les vrais bureaux.
create temp table t_avant on commit drop as
  select (select count(*) from public.architects) as n,
         (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a) as empreinte,
         (select md5(coalesce(string_agg((to_jsonb(a) - 'canton' - 'canton_source' - 'updated_at')::text, '|' order by a.id), ''))
          from public.architects a) as empreinte_sans_canton,
         (select count(*) from public.npa_localites) as n_localites,
         (select count(*) from public.npa_localites where source not like 'swisstopo, Répertoire officiel des localités%') as n_localites_autres;
grant select on t_avant to authenticated, service_role, anon;

-- Le répertoire officiel (chargé par 20261205100000) est mis de côté le temps de l'essai, qui pose ses propres localités ;
-- l'annulation finale le rend tel quel.
delete from public.npa_localites;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c00000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-architectes-1@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5c00000-0000-4000-8000-00000000a002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-architectes-2@exemple.local', '{"full_name":"[Essai] Hors équipe"}');
-- Le second compte n'est pas de l'équipe.
delete from public.profiles where id = 'e5c00000-0000-4000-8000-00000000a002';
update public.profiles set full_name = '[Essai] Membre' where id = 'e5c00000-0000-4000-8000-00000000a001';

create function pg_temp.membre() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5c00000-0000-4000-8000-00000000a001","role":"authenticated"}', true) $f$;
create function pg_temp.hors_equipe() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5c00000-0000-4000-8000-00000000a002","role":"authenticated"}', true) $f$;
create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.personne() returns void language sql as $f$
  select set_config('request.jwt.claims', '', true) $f$;
create function pg_temp.bureau(k text) returns public.architects language sql as $f$
  select * from public.architects where name_key = k $f$;
-- La recherche limitée aux bureaux d'essai (« essai » dans le nom normalisé).
create function pg_temp.chercher(c text default null, o text default null, t text default 'activite', l integer default 50,
  a integer default 0, q text default 'essai') returns jsonb language sql as $f$
  select public.architectes_chercher(c, q, o, t, l, a) $f$;
create function pg_temp.noms(j jsonb) returns text[] language sql as $f$
  select coalesce(array_agg(b ->> 'name' order by n), '{}') from jsonb_array_elements(j -> 'bureaux') with ordinality x(b, n) $f$;
create function pg_temp.pastille(j jsonb, c text) returns integer language sql as $f$
  select (p ->> 'n')::integer from jsonb_array_elements(j -> 'par_canton') p where p ->> 'canton' is not distinct from c $f$;
grant execute on function pg_temp.erreur(text), pg_temp.membre(), pg_temp.hors_equipe(), pg_temp.serveur(), pg_temp.personne(),
  pg_temp.bureau(text), pg_temp.chercher(text, text, text, integer, integer, text), pg_temp.noms(jsonb),
  pg_temp.pastille(jsonb, text) to authenticated, service_role, anon;

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  f record;
  c text;
begin
  foreach c in array array['canton', 'canton_source', 'origine', 'ajoute_par', 'ajoute_le'] loop
    assert exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'architects' and column_name = c),
      'colonne ' || c;
  end loop;
  assert (select is_nullable = 'NO' and column_default = '''avis''::text' from information_schema.columns
          where table_schema = 'public' and table_name = 'architects' and column_name = 'origine'), 'origine : « avis » par défaut, obligatoire';
  assert cardinality(public.cantons_suisses()) = 26 and (select count(distinct x) from unnest(public.cantons_suisses()) x) = 26
     and public.cantons_suisses() @> array['VD','FR','GE','NE','BE','VS','JU'], '26 cantons';
  foreach c in array array['architects_canton_valeur', 'architects_canton_source_valeur', 'architects_origine_valeur',
                           'architects_canton_et_source', 'architects_ajout_main'] loop
    assert exists (select 1 from pg_constraint where conrelid = 'public.architects'::regclass and conname = c), 'contrôle ' || c;
  end loop;
  assert to_regclass('public.architects_canton_idx') is not null, 'index du canton';
  assert (select count(*) from pg_trigger where tgrelid = 'public.architects'::regclass and not tgisinternal
          and tgname in ('architects_canton', 'architects_origine', 'architects_updated_at')) = 3, 'déclencheurs';

  -- Les droits de l'équipe sur architects : les mêmes qu'avant (quatre règles, lecture et écritures).
  assert (select count(*) from pg_policy where polrelid = 'public.architects'::regclass) = 4, 'quatre règles sur architects';
  assert has_table_privilege('authenticated', 'public.architects', 'select') and has_table_privilege('authenticated', 'public.architects', 'insert')
     and has_table_privilege('authenticated', 'public.architects', 'update') and has_table_privilege('authenticated', 'public.architects', 'delete'),
    'l''équipe lit, crée, modifie, supprime';
  assert not exists (select 1 from pg_policy where polrelid = 'public.architects'::regclass and 'anon'::regrole = any (polroles)), 'aucune règle pour anon';

  -- Le répertoire des localités.
  assert (select relrowsecurity from pg_class where oid = 'public.npa_localites'::regclass), 'localités : RLS';
  assert has_table_privilege('authenticated', 'public.npa_localites', 'select') and has_table_privilege('service_role', 'public.npa_localites', 'select'), 'localités : lecture';
  assert not (has_table_privilege('authenticated', 'public.npa_localites', 'insert') or has_table_privilege('authenticated', 'public.npa_localites', 'update')
              or has_table_privilege('authenticated', 'public.npa_localites', 'delete')), 'localités : l''équipe n''écrit pas';
  assert has_table_privilege('service_role', 'public.npa_localites', 'insert') and has_table_privilege('service_role', 'public.npa_localites', 'delete'), 'localités : le serveur écrit';
  assert not (has_table_privilege('anon', 'public.npa_localites', 'select') or has_table_privilege('anon', 'public.npa_localites', 'insert')), 'localités : rien pour anon';
  assert (select n_localites_autres from t_avant) = 0, 'localités : seulement le répertoire officiel (aucune ligne écrite à la main)';

  -- Les fonctions.
  for f in select p.oid::regprocedure::text as nom, p.proname, p.prosecdef, p.proconfig, p.provolatile
           from pg_proc p where p.pronamespace = 'public'::regnamespace
             and p.proname in ('cantons_suisses', 'canton_de_adresse', 'canton_de_adresse_detail', 'architecte_ajouter', 'architectes_chercher',
                               'architectes_canton_recalculer', 'architects_canton', 'architects_origine') loop
    assert f.proconfig @> array['search_path=""'], f.nom || ' : search_path vide';
    if f.proname = 'architectes_chercher' then
      assert f.proconfig @> array['plan_cache_mode=force_custom_plan'], f.nom || ' : un plan par appel';
    end if;
    assert not f.prosecdef, f.nom || ' : security invoker';
    assert not has_function_privilege('anon', f.nom, 'execute') and not has_function_privilege('public', f.nom, 'execute'), f.nom || ' : anon refusé';
    assert position(f.proname in pg_get_functiondef('public.file_commune()'::regprocedure)) = 0, f.nom || ' : hors de la file commune';
    if f.proname in ('architectes_canton_recalculer') then
      assert not has_function_privilege('authenticated', f.nom, 'execute') and has_function_privilege('service_role', f.nom, 'execute'),
        f.nom || ' : clé de service seulement';
    elsif f.proname in ('architects_canton', 'architects_origine') then
      assert not has_function_privilege('authenticated', f.nom, 'execute'), f.nom || ' : déclencheur, pas appelable';
    else
      assert has_function_privilege('authenticated', f.nom, 'execute') and has_function_privilege('service_role', f.nom, 'execute'),
        f.nom || ' : équipe et serveur';
    end if;
  end loop;
  assert to_regprocedure('public.architecte_ajouter(text,text,text,text,text,text,text,text)') is not null
     and to_regprocedure('public.architectes_chercher(text,text,text,text,integer,integer)') is not null, 'signatures';

  -- L'existant : tout vient des avis ; aucun canton donné à la main.
  assert not exists (select 1 from public.architects where origine <> 'avis' or canton_source = 'main' or ajoute_le is not null),
    'l''existant : « avis », pas de canton « main »';
end;
$$;

-- =====================================================================================================================
-- 2. Le canton d'une adresse (localités d'essai : la source le dit).
insert into public.npa_localites (npa, localite, canton, source) values
  (1700, 'Fribourg', 'FR', '[Essai]'),
  (1000, 'Lausanne', 'VD', '[Essai]'),
  (2000, 'Neuchâtel', 'NE', '[Essai]'),
  (3280, 'Murten', 'FR', '[Essai]'),
  (3280, 'Meyriez', 'FR', '[Essai]'),
  (1595, 'Faoug', 'VD', '[Essai]'),
  (1595, 'Clavaleyres', 'BE', '[Essai]'),
  (1595, 'Ambigu', 'VD', '[Essai]'),
  (1595, 'Ambigu', 'BE', '[Essai]'),
  -- Deux localités qui, sans leur parenthèse, s'écrivent pareil : aucune ne l'emporte (20261206100000).
  (1595, 'Pont (Haut)', 'VD', '[Essai]'),
  (1595, 'Pont (Bas)', 'BE', '[Essai]'),
  (1595, 'Seul (Lac)', 'BE', '[Essai]');

do $$
begin
  assert public.canton_de_adresse('Rue de Romont 1, 1700 Fribourg') = 'FR', 'un seul canton';
  assert public.canton_de_adresse('Route X 2, CP 12, CH-1700 Fribourg') = 'FR', 'CH-';
  assert public.canton_de_adresse('Hauptgasse 3, 3280 Murten') = 'FR', '3280 : deux localités, un canton';
  assert public.canton_de_adresse('Grand-Rue 4, 1595 Faoug') = 'VD', '1595 : la localité tranche (VD)';
  assert public.canton_de_adresse('Dorf 5, 1595 Clavaleyres') = 'BE', '1595 : la localité tranche (BE)';
  assert public.canton_de_adresse('Dorf 5, 1595 Ambigu') is null, '1595 : la localité ne tranche pas';
  assert public.canton_de_adresse('Dorf 5, 1595 Ailleurs') is null, '1595 : localité inconnue';
  assert public.canton_de_adresse('Bahnhofstrasse 1, 8001 Zürich') is null, 'numéro postal inconnu';
  assert public.canton_de_adresse('Fribourg') is null and public.canton_de_adresse(null) is null and public.canton_de_adresse('') is null,
    'sans numéro postal';
  -- Depuis 20261206100000 : « 1000 Lausanne 12 » se lit (case postale ; ici le numéro n'est que dans VD).
  assert public.canton_de_adresse('Avenue 12, 1000 Lausanne 12') = 'VD', 'case postale : 1000 Lausanne 12';
  assert public.canton_de_adresse('Route 1, 1595 Seul') = 'BE', 'sans la parenthèse : une seule localité possible';
  assert public.canton_de_adresse('Route 1, 1595 Pont') is null
     and public.canton_de_adresse_detail('Route 1, 1595 Pont') ->> 'raison' = 'localite_inconnue', 'sans la parenthèse : deux localités, aucun canton';
  -- Ambigu : à cheval, sans part connue : aucun canton.
  assert public.canton_de_adresse_detail('Dorf 5, 1595 Ambigu') @> '{"raison": "localite_partagee", "a_cheval": true, "canton": null}', 'à cheval sans part';
end;
$$;

-- =====================================================================================================================
-- 3. La collecte, par la clé de service (comme src/architects/link.ts).
set local role service_role;
select pg_temp.serveur() \g /dev/null

insert into public.architects (name, name_key, address) values
  ('[Essai] Atelier du Lac SA', 'essai atelier du lac', 'Rue de Romont 1, 1700 Fribourg'),
  ('[Essai] Bureau Sans Lieu', 'essai bureau sans lieu', 'Bahnhofstrasse 1, 8001 Zürich'),
  ('[Essai] Bureau Sans Adresse', 'essai bureau sans adresse', null);

do $$
declare
  a public.architects;
begin
  a := pg_temp.bureau('essai atelier du lac');
  assert a.origine = 'avis' and a.canton = 'FR' and a.canton_source = 'adresse' and a.ajoute_par is null and a.ajoute_le is null,
    'collecte : avis, FR par l''adresse : ' || row_to_json(a)::text;
  a := pg_temp.bureau('essai bureau sans lieu');
  assert a.canton is null and a.canton_source is null, 'collecte : numéro postal inconnu, sans canton';
  a := pg_temp.bureau('essai bureau sans adresse');
  assert a.canton is null and a.canton_source is null, 'collecte : sans adresse, sans canton';
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. Ajouter à la main, en membre de l'équipe.
set local role authenticated;
select pg_temp.membre() \g /dev/null

do $$
declare
  j jsonb;
  a public.architects;
  n integer := (select count(*) from public.architects);
begin
  j := public.architecte_ajouter('  [Essai]   Ami   Architectes  Sàrl ', 'essai ami architectes', 'vd', 'Chemin 3, 1000 Lausanne',
                                 ' Contact@Ami-Essai.Example ', '021 000 00 00', 'www.ami-essai.example', 'Un ami du patron.');
  assert j ->> 'action' = 'cree' and j ->> 'message' = 'Bureau ajouté.', 'créé : ' || j::text;
  a := pg_temp.bureau('essai ami architectes');
  assert (j -> 'bureau' ->> 'id')::uuid = a.id, 'le bureau rendu';
  assert a.name = '[Essai] Ami Architectes Sàrl', 'nom aux espaces unifiés : ' || a.name;
  assert a.origine = 'main' and a.ajoute_par = 'e5c00000-0000-4000-8000-00000000a001' and a.ajoute_le is not null, 'main, qui, quand';
  assert a.canton = 'VD' and a.canton_source = 'main', 'canton donné : VD, main';
  assert a.email = 'contact@ami-essai.example' and a.email_confidence = 'manuel', 'e-mail en minuscules, « manuel »';
  assert a.website = 'https://www.ami-essai.example' and a.phone = '021 000 00 00' and a.notes = 'Un ami du patron.', 'site complété, téléphone, notes';

  -- Sans canton : déduit de l'adresse.
  j := public.architecte_ajouter('[Essai] Collègue Neuchâtelois', 'essai collegue neuchatelois', null, 'Rue 1, 2000 Neuchâtel');
  a := pg_temp.bureau('essai collegue neuchatelois');
  assert j ->> 'action' = 'cree' and a.canton = 'NE' and a.canton_source = 'adresse' and a.origine = 'main', 'canton par l''adresse : ' || j::text;
  assert a.email is null and a.email_confidence is null and a.website is null, 'champs vides : null';

  -- Doublon (même nom normalisé, ici un bureau venu des avis) : rien n'est écrit, le bureau existant est rendu.
  j := public.architecte_ajouter('[Essai] ATELIER DU LAC', 'essai atelier du lac', 'GE', null, 'autre@essai.example');
  a := pg_temp.bureau('essai atelier du lac');
  assert j ->> 'action' = 'existe' and j ->> 'message' = 'Ce bureau est déjà dans le carnet.' and (j -> 'bureau' ->> 'id')::uuid = a.id
     and j -> 'bureau' ->> 'origine' = 'avis', 'doublon : ' || j::text;
  assert a.canton = 'FR' and a.email is null and a.name = '[Essai] Atelier du Lac SA', 'doublon : rien d''écrasé';
  assert (select count(*) from public.architects) = n + 2, 'deux bureaux créés, pas trois';

  -- Les refus : un message lisible, rien n'est écrit.
  assert pg_temp.erreur($q$select public.architecte_ajouter('', 'essai x y z')$q$) = '22023 Le nom du bureau est obligatoire.', 'nom vide';
  assert pg_temp.erreur($q$select public.architecte_ajouter(null, null)$q$) = '22023 Le nom du bureau est obligatoire.', 'nom nul';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L)', repeat('a', 201), 'essai long')) like '22023 Le nom du bureau est trop long%', 'nom trop long';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L)', '[Essai] Nom' || chr(7), 'essai nom')) like '22023 Le nom du bureau contient%', 'nom illisible';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] SA', 'sa')$q$) like '22023 Ce nom ne désigne pas un bureau%', 'clé trop courte';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'Essai Bureau')$q$) like '22023 Ce nom ne désigne pas un bureau%', 'clé en majuscules';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'essai  bureau')$q$) like '22023 Ce nom ne désigne pas un bureau%', 'clé à double espace';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'essai bureau', 'XX')$q$) like '22023 Canton inconnu%', 'canton inconnu';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'essai bureau', 'Vaud')$q$) like '22023 Canton inconnu%', 'canton en toutes lettres';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'essai bureau', null, null, 'pas-un-email')$q$) = '22023 L''adresse e-mail n''est pas valide.', 'e-mail';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'essai bureau', null, null, null, null, 'pas un site')$q$) like '22023 Le site web%', 'site à espaces';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'essai bureau', null, null, null, null, 'localhost')$q$) like '22023 Le site web%', 'site sans domaine';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Bureau', 'essai bureau', null, null, null, null, 'https://u:p@essai.example')$q$) like '22023 Le site web%', 'site avec identifiants';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L, null, %L)', '[Essai] Bureau', 'essai bureau', repeat('a', 301))) like '22023 L''adresse est trop longue%', 'adresse';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L, null, null, null, %L)', '[Essai] Bureau', 'essai bureau', repeat('1', 41))) like '22023 Le numéro de téléphone%', 'téléphone';
  assert pg_temp.erreur(format('select public.architecte_ajouter(%L, %L, null, null, null, null, null, %L)', '[Essai] Bureau', 'essai bureau', repeat('a', 5001))) like '22023 Les notes sont trop longues%', 'notes';
  assert pg_temp.bureau('essai bureau') is null and (select count(*) from public.architects) = n + 2, 'refus : rien d''écrit';

  -- Les bornes passent.
  j := public.architecte_ajouter('[Essai] ' || repeat('b', 192), 'essai borne', 'ge', repeat('a', 300), null, repeat('1', 40), 'http://essai.example/page?x=1', repeat('n', 5000));
  assert j ->> 'action' = 'cree' and j -> 'bureau' ->> 'canton' = 'GE', 'bornes : ' || left(j::text, 200);
end;
$$;

-- Une création directe par un membre (sans la fonction) est aussi « main ».
insert into public.architects (name, name_key, origine) values ('[Essai] Direct', 'essai direct', 'avis');
do $$
begin
  assert (pg_temp.bureau('essai direct')).origine = 'main' and (pg_temp.bureau('essai direct')).ajoute_par = 'e5c00000-0000-4000-8000-00000000a001',
    'création directe par un membre : main';
end;
$$;
reset role;

-- La collecte passe ensuite (upsert ignoreDuplicates de link.ts) : le bureau ajouté à la main n'est pas écrasé.
set local role service_role;
select pg_temp.serveur() \g /dev/null
insert into public.architects (name, name_key, address) values ('[Essai] AMI ARCHITECTES', 'essai ami architectes', 'Autre 9, 1700 Fribourg')
  on conflict (name_key) do nothing;
do $$
declare
  a public.architects := pg_temp.bureau('essai ami architectes');
begin
  assert a.name = '[Essai] Ami Architectes Sàrl' and a.address = 'Chemin 3, 1000 Lausanne' and a.canton = 'VD' and a.origine = 'main',
    'collecte : bureau main intact';
end;
$$;
reset role;

-- =====================================================================================================================
-- 5. Le canton qui suit l'adresse, et celui donné à la main.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  a public.architects;
begin
  -- « adresse » : suit l'adresse.
  update public.architects set address = 'Rue 2, 1000 Lausanne' where name_key = 'essai atelier du lac';
  a := pg_temp.bureau('essai atelier du lac');
  assert a.canton = 'VD' and a.canton_source = 'adresse', 'adresse changée : VD';
  update public.architects set address = 'Rue 2, 9999 Nulle-Part' where name_key = 'essai atelier du lac';
  a := pg_temp.bureau('essai atelier du lac');
  assert a.canton is null and a.canton_source is null, 'adresse inconnue : canton vide';
  -- Un membre le donne : « main », il reste quand l'adresse change.
  update public.architects set canton = 'be' where name_key = 'essai atelier du lac';
  a := pg_temp.bureau('essai atelier du lac');
  assert a.canton = 'BE' and a.canton_source = 'main', 'canton donné : BE main';
  update public.architects set address = 'Rue de Romont 1, 1700 Fribourg' where name_key = 'essai atelier du lac';
  a := pg_temp.bureau('essai atelier du lac');
  assert a.canton = 'BE' and a.canton_source = 'main', 'adresse changée : le canton donné reste';
  -- L'effacer rend la main à l'adresse.
  update public.architects set canton = null where name_key = 'essai atelier du lac';
  a := pg_temp.bureau('essai atelier du lac');
  assert a.canton = 'FR' and a.canton_source = 'adresse', 'canton effacé : l''adresse reprend (FR)';
  -- Un canton faux est refusé par le contrôle.
  assert pg_temp.erreur($q$update public.architects set canton = 'XX' where name_key = 'essai atelier du lac'$q$) like '23514 %architects_canton_valeur%', 'contrôle du canton';
  -- L'e-mail, le téléphone, les notes (écritures de l'application d'avant) ne touchent pas au canton.
  update public.architects set email = 'bureau@essai.example', notes = 'n' where name_key = 'essai atelier du lac';
  a := pg_temp.bureau('essai atelier du lac');
  assert a.canton = 'FR' and a.canton_source = 'adresse' and a.email = 'bureau@essai.example', 'autres champs : canton inchangé';
end;
$$;

-- =====================================================================================================================
-- 6. L'origine ne se change pas, pour un membre.
do $$
begin
  assert pg_temp.erreur($q$update public.architects set origine = 'main' where name_key = 'essai atelier du lac'$q$) = '42501 L''origine d''un bureau ne se change pas.', 'origine : membre refusé';
  assert pg_temp.erreur($q$update public.architects set ajoute_le = now() - interval '1 day' where name_key = 'essai ami architectes'$q$) = '42501 L''origine d''un bureau ne se change pas.', 'date : membre refusé';
  assert (pg_temp.bureau('essai atelier du lac')).origine = 'avis', 'origine inchangée';
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
update public.architects set origine = 'main' where name_key = 'essai bureau sans adresse';
do $$
begin
  assert (pg_temp.bureau('essai bureau sans adresse')).origine = 'main' and (pg_temp.bureau('essai bureau sans adresse')).ajoute_le is not null,
    'origine : la clé de service peut, la date est posée';
end;
$$;
update public.architects set origine = 'avis', ajoute_le = null where name_key = 'essai bureau sans adresse';
reset role;

-- =====================================================================================================================
-- 7. Chercher, en membre. Les bureaux d'essai : atelier du lac (FR, avis, 2 chantiers dont 1 pertinent récent, chantiers FR
--    et NE), bureau sans lieu (sans canton, avis), bureau sans adresse (sans canton, avis), ami architectes (VD, main),
--    collègue neuchâtelois (NE, main), borne (GE, main), direct (sans canton, main).
insert into public.projects (id, source, source_ref, kind, canton, title, architect_id, published_on) values
  ('e5c00000-0000-4000-8000-0000000c0001', 'fr_fo', '[Essai] AC-1', 'enquete', 'FR', '[Essai] Chantier 1',
   (select id from public.architects where name_key = 'essai atelier du lac'), current_date - 5),
  ('e5c00000-0000-4000-8000-0000000c0002', 'ne_sitn', '[Essai] AC-2', 'enquete', 'NE', '[Essai] Chantier 2',
   (select id from public.architects where name_key = 'essai atelier du lac'), current_date - 400);

set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  j jsonb;
  b jsonb;
begin
  -- Tous les bureaux d'essai, tri « activite » : l'atelier (2 chantiers) d'abord, puis les autres par nom.
  j := pg_temp.chercher();
  assert (j ->> 'total')::integer = 7, 'total : ' || (j ->> 'total');
  assert (j ->> 'avec_email')::integer = 2, 'avec e-mail : ' || (j ->> 'avec_email');
  assert (pg_temp.noms(j))[1] = '[Essai] Atelier du Lac SA', 'activité d''abord : ' || pg_temp.noms(j)::text;
  b := j -> 'bureaux' -> 0;
  assert (b ->> 'projects_total')::integer = 2 and b -> 'cantons_chantiers' = '["FR", "NE"]'::jsonb and b ->> 'canton' = 'FR'
     and (b ->> 'last_project_on')::date = current_date - 5, 'chantiers, cantons des chantiers à part : ' || b::text;
  assert b ? 'relevant_90d' and b ? 'canton_source' and b ? 'origine' and b ? 'ajoute_le' and b ? 'ajoute_par_nom' and b ? 'address'
     and b ? 'email' and b ? 'phone' and b ? 'website' and b ? 'id', 'les champs de chaque bureau';
  -- Les pastilles : dans l'ordre officiel, « sans canton » à la fin.
  assert j -> 'par_canton' = '[{"n": 1, "canton": "FR"}, {"n": 1, "canton": "VD"}, {"n": 1, "canton": "NE"}, {"n": 1, "canton": "GE"}, {"n": 3, "canton": null}]'::jsonb,
    'pastilles : ' || (j -> 'par_canton')::text;

  -- Un canton : la liste filtrée, les pastilles sans le filtre du canton.
  j := pg_temp.chercher('vd');
  assert (j ->> 'total')::integer = 1 and pg_temp.noms(j) = array['[Essai] Ami Architectes Sàrl'] and pg_temp.pastille(j, null) = 3
     and pg_temp.pastille(j, 'FR') = 1, 'VD : ' || j::text;
  b := j -> 'bureaux' -> 0;
  assert b ->> 'origine' = 'main' and b ->> 'ajoute_par_nom' = '[Essai] Membre' and b ->> 'canton_source' = 'main'
     and (b ->> 'projects_total')::integer = 0 and b -> 'cantons_chantiers' = '[]'::jsonb, 'VD : le bureau ajouté à la main : ' || b::text;
  j := pg_temp.chercher('inconnu');
  assert (j ->> 'total')::integer = 3 and pg_temp.noms(j) = array['[Essai] Bureau Sans Adresse', '[Essai] Bureau Sans Lieu', '[Essai] Direct'],
    'sans canton : ' || pg_temp.noms(j)::text;
  j := pg_temp.chercher('ZH');
  assert (j ->> 'total')::integer = 0 and j -> 'bureaux' = '[]'::jsonb and jsonb_array_length(j -> 'par_canton') = 5, 'canton vide';

  -- L'origine ; le nom ; ensemble.
  j := pg_temp.chercher(null, 'main');
  assert (j ->> 'total')::integer = 4 and pg_temp.pastille(j, 'FR') is null and pg_temp.pastille(j, null) = 1, 'main : ' || j::text;
  j := pg_temp.chercher(null, null, 'activite', 50, 0, 'essai ami');
  assert pg_temp.noms(j) = array['[Essai] Ami Architectes Sàrl'], 'nom';
  j := pg_temp.chercher('NE', 'main', 'nom', 50, 0, 'essai');
  assert pg_temp.noms(j) = array['[Essai] Collègue Neuchâtelois'], 'canton, origine, nom';
  j := pg_temp.chercher(null, null, 'activite', 50, 0, 'essai_%');
  assert (j ->> 'total')::integer = 0, 'les jokers sont pris à la lettre';

  -- Tri par nom ; pages.
  j := pg_temp.chercher(null, null, 'nom');
  assert pg_temp.noms(j) = array['[Essai] Ami Architectes Sàrl', '[Essai] Atelier du Lac SA', '[Essai] ' || repeat('b', 192),
    '[Essai] Bureau Sans Adresse', '[Essai] Bureau Sans Lieu', '[Essai] Collègue Neuchâtelois', '[Essai] Direct'],
    'tri par nom : ' || pg_temp.noms(j)::text;
  j := pg_temp.chercher(null, null, 'nom', 3, 3);
  assert (j ->> 'total')::integer = 7 and pg_temp.noms(j) = array['[Essai] Bureau Sans Adresse', '[Essai] Bureau Sans Lieu', '[Essai] Collègue Neuchâtelois'],
    'page 2 : ' || pg_temp.noms(j)::text;
  j := pg_temp.chercher(null, null, 'nom', 3, 6);
  assert pg_temp.noms(j) = array['[Essai] Direct'], 'dernière page';
  j := pg_temp.chercher(null, null, 'nom', 3, 9);
  assert j -> 'bureaux' = '[]'::jsonb and (j ->> 'total')::integer = 7, 'au-delà : vide, le total reste';

  -- Les refus.
  assert pg_temp.erreur($q$select public.architectes_chercher('XX')$q$) like '22023 Canton inconnu%', 'canton inconnu';
  assert pg_temp.erreur($q$select public.architectes_chercher(null, null, 'annuaire')$q$) like '22023 Origine inconnue%', 'origine inconnue';
  assert pg_temp.erreur($q$select public.architectes_chercher(null, null, null, 'hasard')$q$) like '22023 Tri inconnu%', 'tri inconnu';
  assert pg_temp.erreur($q$select public.architectes_chercher(null, null, null, 'nom', 0)$q$) like '22023 Page demandée%', 'limite 0';
  assert pg_temp.erreur($q$select public.architectes_chercher(null, null, null, 'nom', 201)$q$) like '22023 Page demandée%', 'limite 201';
  assert pg_temp.erreur($q$select public.architectes_chercher(null, null, null, 'nom', 10, -1)$q$) like '22023 Page demandée%', 'page négative';
  assert pg_temp.erreur(format('select public.architectes_chercher(null, %L)', repeat('a', 101))) like '22023 La recherche est trop longue%', 'recherche trop longue';
  -- Les défauts : tous, tri par activité, 50.
  assert (public.architectes_chercher() ->> 'total')::integer = (select count(*) from public.architects), 'défauts : tout le carnet';
end;
$$;
reset role;

-- =====================================================================================================================
-- 8. Les droits sous les rôles de l'API.
set local role anon;
select pg_temp.personne() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.architectes_chercher()$q$) like '42501 %', 'anon : chercher refusé';
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Anon', 'essai anon')$q$) like '42501 %', 'anon : ajouter refusé';
  assert pg_temp.erreur($q$select public.canton_de_adresse('1700 Fribourg')$q$) like '42501 %', 'anon : canton refusé';
  assert pg_temp.erreur($q$select count(*) from public.npa_localites$q$) like '42501 %', 'anon : localités refusées';
end;
$$;
reset role;

set local role authenticated;
select pg_temp.hors_equipe() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.architecte_ajouter('[Essai] Intrus', 'essai intrus')$q$) = '42501 Réservé à l''équipe.', 'hors équipe : refusé';
  assert pg_temp.bureau('essai intrus') is null, 'hors équipe : rien d''écrit';
end;
$$;
select pg_temp.membre() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.architectes_canton_recalculer()$q$) like '42501 %', 'membre : recalcul refusé';
  assert pg_temp.erreur($q$insert into public.npa_localites (npa, localite, canton, source) values (1234, 'X', 'VD', '[Essai]')$q$) like '42501 %',
    'membre : localités non écrites';
  assert (select count(*) from public.npa_localites) = 12, 'membre : lit les localités';
end;
$$;
reset role;

-- Avant le recalcul : les vrais bureaux n'ont pas bougé du tout.
do $$
begin
  assert (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a where name not like '[Essai]%')
       = (select empreinte from t_avant), 'avant le recalcul : les vrais bureaux, même empreinte';
end;
$$;

-- =====================================================================================================================
-- 9. Le recalcul après un remplissage des localités (clé de service).
set local role service_role;
select pg_temp.serveur() \g /dev/null
insert into public.npa_localites (npa, localite, canton, source) values (8001, 'Zürich', 'ZH', '[Essai]');
do $$
declare
  n integer;
  a public.architects;
  avant timestamptz := (pg_temp.bureau('essai ami architectes')).updated_at;
begin
  -- Le bureau sans lieu (8001 Zürich) gagne ZH ; le canton donné à la main (ami, VD) ne bouge pas.
  update public.npa_localites set canton = 'VD' where npa = 1000;
  n := public.architectes_canton_recalculer();
  a := pg_temp.bureau('essai bureau sans lieu');
  assert a.canton = 'ZH' and a.canton_source = 'adresse', 'recalcul : ZH';
  assert (pg_temp.bureau('essai ami architectes')).canton = 'VD' and (pg_temp.bureau('essai ami architectes')).canton_source = 'main'
     and (pg_temp.bureau('essai ami architectes')).updated_at = avant, 'recalcul : canton main intact, pas réécrit';
  assert n >= 1, 'recalcul : au moins un bureau changé';
  assert public.architectes_canton_recalculer() = 0, 'recalcul : sans effet la seconde fois';
  -- Une localité retirée : le canton déduit s'efface.
  delete from public.npa_localites where npa = 8001;
  perform public.architectes_canton_recalculer();
  assert (pg_temp.bureau('essai bureau sans lieu')).canton is null, 'localité retirée : canton vide';
end;
$$;
reset role;

-- =====================================================================================================================
-- 10. La charge : 3000 bureaux de plus, la recherche reste légère.
insert into public.architects (name, name_key, address)
  select '[Essai] Charge ' || g, 'essai charge ' || g, 'Rue ' || g || ', ' || (case g % 3 when 0 then '1700 Fribourg' when 1 then '2000 Neuchâtel' else '1000 Lausanne' end)
  from generate_series(1, 3000) g;

set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  t0 timestamptz;
  ms numeric;
  j jsonb;
begin
  t0 := clock_timestamp();
  j := public.architectes_chercher(null, null, null, 'activite', 50, 0);
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  assert ms < 300, 'charge : tout le carnet en ' || round(ms) || ' ms';
  t0 := clock_timestamp();
  j := public.architectes_chercher('NE', 'essai charge', null, 'nom', 50, 0);
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  assert ms < 300 and (j ->> 'total')::integer = 1000 and pg_temp.pastille(j, 'FR') = 1000, 'charge : un canton en ' || round(ms) || ' ms';
end;
$$;
reset role;

-- =====================================================================================================================
-- 11. Les vrais bureaux n'ont pas bougé, hors le canton que le recalcul (partie 9) leur a donné dans cette transaction
--     annulée, à partir des localités d'essai.
do $$
begin
  assert (select count(*) from public.architects where name not like '[Essai]%') = (select n from t_avant)
     and (select md5(coalesce(string_agg((to_jsonb(a) - 'canton' - 'canton_source' - 'updated_at')::text, '|' order by a.id), ''))
          from public.architects a where name not like '[Essai]%')
       = (select empreinte_sans_canton from t_avant), 'les vrais bureaux : même nombre, même empreinte hors canton';
  assert not exists (select 1 from public.architects where name not like '[Essai]%' and canton_source = 'main'),
    'aucun vrai bureau n''a de canton « main »';
end;
$$;

rollback;

\echo 'architectes_canton : tous les essais passent'
