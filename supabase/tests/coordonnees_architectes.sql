-- Essais de la migration 20261208100000 (« la recherche des coordonnées des architectes : le socle ») sur la base locale,
-- sans rien y laisser : transaction annulée ; comptes, entreprise, chantiers, lettres, fiches et recherches « [Essai] ».
--   1. La forme : colonnes du téléphone, registre (RLS, lecture équipe, écriture serveur seulement, jamais modifié ni
--      effacé), plafond dans app_settings (0 par défaut), fonctions (droits, rien pour anon, hors de la file commune).
--   2. Le plafond : 0 par défaut ; réglé par un administrateur, refusé à un membre ; la clé de service au nom d'un
--      administrateur seulement ; montants refusés ; dépensé et reste du mois (une recherche du mois d'avant ne compte pas).
--   3. Le registre : écrit par le serveur, refusé au membre, lu par l'équipe, invisible hors équipe ; contrôles.
--   4. La file : l'ordre (lettre, puis à la main, puis activité), les exclusions (rien ne manque, « ne plus contacter »,
--      cherchée il y a moins de 90 jours, échec de moins de 7 jours), le total ; les délais en paramètre ; refus.
--   5. La charge : 3000 fiches de plus, la file et la recherche de l'écran en moins de 300 ms.
--   6. Les vraies fiches et les réglages n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/coordonnees_architectes.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- Les recherches déjà au registre (vraies : essai payant du 4.12.2026) sont reculées de deux mois DANS CETTE TRANSACTION
-- ANNULÉE, pour que l'essai compte le mois à partir de zéro ; l'annulation finale les rend telles quelles (rien ne change
-- dans la base).
update public.architectes_recherches set cherche_le = cherche_le - interval '62 days';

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
         (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a) as empreinte,
         (select md5(coalesce(string_agg(s::text, '|'), '')) from public.app_settings s) as reglages,
         (select count(*) from public.architectes_recherches) as n_recherches,
         (select (public.coordonnees_a_chercher(500) ->> 'total')::integer) as file_avant;
grant select on t_avant to authenticated, service_role, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c00000-0000-4000-8000-00000000c101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-coordonnees-admin@exemple.local', '{"full_name":"[Essai] Administrateur"}'),
  ('e5c00000-0000-4000-8000-00000000c102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-coordonnees-membre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5c00000-0000-4000-8000-00000000c103', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-coordonnees-dehors@exemple.local', '{"full_name":"[Essai] Hors équipe"}');
update public.profiles set role = 'admin' where id = 'e5c00000-0000-4000-8000-00000000c101';
update public.profiles set role = 'membre' where id = 'e5c00000-0000-4000-8000-00000000c102';
delete from public.profiles where id = 'e5c00000-0000-4000-8000-00000000c103';

create function pg_temp.qui(u text) returns void language sql as $f$
  select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $f$;
create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.personne() returns void language sql as $f$
  select set_config('request.jwt.claims', '', true) $f$;
create function pg_temp.id(k text) returns uuid language sql as $f$
  select id from public.architects where name_key = k $f$;
-- Les fiches d'essai de la file, dans l'ordre rendu.
create function pg_temp.file_essai(j jsonb) returns text[] language sql as $f$
  select coalesce(array_agg(f ->> 'name' order by n), '{}') from jsonb_array_elements(j -> 'fiches') with ordinality x(f, n)
  where f ->> 'name' like '[Essai] F%' $f$;
grant execute on function pg_temp.erreur(text), pg_temp.qui(text), pg_temp.serveur(), pg_temp.personne(), pg_temp.id(text),
  pg_temp.file_essai(jsonb) to authenticated, service_role, anon;

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  c text;
begin
  assert exists (select 1 from information_schema.columns where table_name = 'architects' and column_name = 'phone_source_url')
     and exists (select 1 from information_schema.columns where table_name = 'architects' and column_name = 'phone_confidence'), 'téléphone';
  assert (select relrowsecurity from pg_class where oid = 'public.architectes_recherches'::regclass), 'registre : RLS';
  assert has_table_privilege('authenticated', 'public.architectes_recherches', 'select')
     and not has_table_privilege('authenticated', 'public.architectes_recherches', 'insert')
     and not has_table_privilege('authenticated', 'public.architectes_recherches', 'update')
     and not has_table_privilege('authenticated', 'public.architectes_recherches', 'delete'), 'registre : l''équipe lit seulement';
  -- Depuis 20261209100000 : plus d'écriture directe, même pour le serveur (coordonnees_reserver, coordonnees_solder).
  assert not has_table_privilege('service_role', 'public.architectes_recherches', 'insert')
     and not has_table_privilege('service_role', 'public.architectes_recherches', 'update')
     and not has_table_privilege('service_role', 'public.architectes_recherches', 'delete'), 'registre : le serveur n''écrit qu''par les fonctions';
  assert not has_table_privilege('anon', 'public.architectes_recherches', 'select'), 'registre : rien pour anon';
  assert (select column_default = '0' and is_nullable = 'NO' from information_schema.columns
          where table_name = 'app_settings' and column_name = 'coordonnees_budget_usd'), 'plafond : 0 par défaut';
  assert (select coordonnees_budget_usd from public.app_settings where id) = 0, 'plafond : 0 à la mise en ligne';
  foreach c in array array['public.coordonnees_budget()', 'public.regler_budget_coordonnees(numeric,uuid)', 'public.coordonnees_a_chercher(integer,integer,integer)'] loop
    assert not has_function_privilege('anon', c, 'execute') and not has_function_privilege('public', c, 'execute'), c || ' : anon refusé';
    assert has_function_privilege('authenticated', c, 'execute') and has_function_privilege('service_role', c, 'execute'), c || ' : équipe et serveur';
    assert (select proconfig @> array['search_path=""'] from pg_proc where oid = c::regprocedure), c || ' : search_path vide';
    assert position(split_part(substr(c, 8), '(', 1) in pg_get_functiondef('public.file_commune()'::regprocedure)) = 0, c || ' : hors de la file commune';
  end loop;
  assert (select prosecdef from pg_proc where oid = 'public.coordonnees_budget()'::regprocedure)
     and (select prosecdef from pg_proc where oid = 'public.regler_budget_coordonnees(numeric,uuid)'::regprocedure)
     and not (select prosecdef from pg_proc where oid = 'public.coordonnees_a_chercher(integer,integer,integer)'::regprocedure), 'definer pour les réglages, invoker pour la file';
end;
$$;

-- =====================================================================================================================
-- 2. Le plafond.
set local role authenticated;
select pg_temp.qui('e5c00000-0000-4000-8000-00000000c102') \g /dev/null
do $$
begin
  assert (public.coordonnees_budget() ->> 'budget_usd')::numeric = 0 and (public.coordonnees_budget() ->> 'reste_usd')::numeric = 0, 'membre : lit le plafond (0)';
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(5)$q$) = '42501 Le plafond se règle par un administrateur.', 'membre : refusé';
  assert pg_temp.erreur($q$update public.app_settings set coordonnees_budget_usd = 5$q$) = '', 'membre : aucune ligne visible';
  assert (select count(*) from public.app_settings) = 0, 'membre : app_settings fermée';
end;
$$;
select pg_temp.qui('e5c00000-0000-4000-8000-00000000c103') \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.coordonnees_budget()$q$) = '42501 Réservé à l''équipe.', 'hors équipe : refusé';
end;
$$;
select pg_temp.qui('e5c00000-0000-4000-8000-00000000c101') \g /dev/null
do $$
declare
  j jsonb;
begin
  j := public.regler_budget_coordonnees(5);
  assert (j ->> 'budget_usd')::numeric = 5 and (j ->> 'reste_usd')::numeric = 5 and (j ->> 'change_par')::uuid = 'e5c00000-0000-4000-8000-00000000c101'
     and j ->> 'change_le' is not null, 'administrateur : 5 dollars : ' || j::text;
  assert (j ->> 'periode_debut')::timestamptz = date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich'
     and (j ->> 'periode_fin')::timestamptz > now(), 'période : le mois civil, heure de Zurich';
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(-1)$q$) like '22023 Le plafond est un montant%', 'négatif';
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(10000.01)$q$) like '22023 Le plafond est un montant%', 'trop';
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(1.234)$q$) like '22023 Le plafond est un montant%', 'au centime';
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(null)$q$) like '22023 Le plafond est un montant%', 'nul';
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(7)$q$) = '22023 L''auteur du réglage est obligatoire.', 'serveur sans auteur';
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(7, 'e5c00000-0000-4000-8000-00000000c102')$q$) = '42501 Le plafond se règle par un administrateur.', 'serveur, auteur pas administrateur';
  assert (public.regler_budget_coordonnees(5, 'e5c00000-0000-4000-8000-00000000c101') ->> 'budget_usd')::numeric = 5, 'serveur au nom d''un administrateur';
end;
$$;

-- =====================================================================================================================
-- 3. Le registre. Depuis 20261209100000, seules coordonnees_reserver et coordonnees_solder l'écrivent (essais :
--    plafond_reserve.sql) ; ici, des lignes déjà soldées sont posées en direct par le propriétaire (postgres), comme ces
--    fonctions les laisseraient.
reset role;
insert into public.architects (name, name_key) values ('[Essai] Registre Cible SA', 'essai registre cible');
insert into public.architectes_recherches (architect_id, declenchee_par, demande, resultat, email_trouve, recherches_web, jetons_entree, jetons_sortie, cout_usd, modele)
  values (pg_temp.id('essai registre cible'), 'essai', '{email,telephone}', 'partiel', true, 2, 12000, 800, 1.2, '[Essai] modèle'),
         (pg_temp.id('essai registre cible'), 'matin', '{email,telephone}', 'rien', false, 1, 5000, 300, 0.3, '[Essai] modèle'),
         (pg_temp.id('essai registre cible'), 'matin', '{email}', 'trouve', true, 1, 5000, 300, 9.0, '[Essai] modèle');
-- La troisième date du mois d'avant : elle ne compte pas.
update public.architectes_recherches set cherche_le = (date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich') - interval '1 second'
  where cout_usd = 9.0 and modele = '[Essai] modèle';
do $$
begin
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat) values ('{email}', 'echec')$q$) like '23514 %architectes_recherches_echec%', 'échec sans erreur';
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat, erreur) values ('{email}', 'rien', 'x')$q$) like '23514 %architectes_recherches_echec%', 'erreur sans échec';
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat) values ('{fax}', 'rien')$q$) like '23514 %architectes_recherches_demande%', 'demande inconnue';
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat, cout_usd) values ('{email}', 'rien', -1)$q$) like '23514 %architectes_recherches_cout%', 'coût négatif';
end;
$$;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb := public.coordonnees_budget();
begin
  assert (j ->> 'depense_usd')::numeric = (select coalesce(sum(cout_usd), 0) from public.architectes_recherches
                                            where cherche_le >= (j ->> 'periode_debut')::timestamptz)
     and (j ->> 'recherches')::integer = (select count(*) from public.architectes_recherches where cherche_le >= (j ->> 'periode_debut')::timestamptz),
    'dépensé : le mois en cours seulement';
  assert (select n_recherches from t_avant) > 0 or ((j ->> 'depense_usd')::numeric = 1.5 and (j ->> 'reste_usd')::numeric = 3.5 and (j ->> 'recherches')::integer = 2),
    'dépensé 1,5, reste 3,5 : ' || j::text;
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat) values ('{email}', 'rien')$q$) like '42501 %', 'serveur : n''écrit plus en direct';
  assert pg_temp.erreur($q$update public.architectes_recherches set cout_usd = 0$q$) like '42501 %', 'serveur : ne modifie pas';
  assert pg_temp.erreur($q$delete from public.architectes_recherches$q$) like '42501 %', 'serveur : n''efface pas';
end;
$$;
reset role;
-- Le dépassement se voit : reste à 0, jamais négatif.
insert into public.architectes_recherches (demande, resultat, cout_usd, modele) values ('{email}', 'rien', 4.0, '[Essai] modèle');
set local role service_role;
do $$
begin
  assert (public.coordonnees_budget() ->> 'reste_usd')::numeric = 0, 'dépassé : reste 0';
end;
$$;
reset role;
set local role authenticated;
select pg_temp.qui('e5c00000-0000-4000-8000-00000000c102') \g /dev/null
do $$
begin
  assert (select count(*) from public.architectes_recherches where modele = '[Essai] modèle') = 4, 'membre : lit le registre';
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat) values ('{email}', 'rien')$q$) like '42501 %', 'membre : n''écrit pas';
end;
$$;
select pg_temp.qui('e5c00000-0000-4000-8000-00000000c103') \g /dev/null
do $$
begin
  assert (select count(*) from public.architectes_recherches) = 0, 'hors équipe : ne voit rien';
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. La file. Les fiches viennent « des avis » : une session sans identité (sinon le déclencheur les dirait « main »).
select pg_temp.personne() \g /dev/null
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000c1a00', '[Essai] File', '[Essai] F', '{9992}', '{FR}', false);
insert into public.architects (name, name_key, email, phone, email_checked_at, email_search_failed_at, ne_plus_contacter) values
  ('[Essai] FA Deux Lettres SA', 'essai fa', null, null, null, null, false),
  ('[Essai] FB Une Lettre SA', 'essai fb', null, null, null, null, false),
  ('[Essai] FD Chantier Récent SA', 'essai fd', null, null, null, null, false),
  ('[Essai] FE Sans Chantier SA', 'essai fe', null, null, null, null, false),
  ('[Essai] FF Complet SA', 'essai ff', 'ff@essai.example', '000', null, null, false),
  ('[Essai] FG Ne Plus Contacter SA', 'essai fg', null, null, null, null, true),
  ('[Essai] FH Cherche Il Y A 10 Jours SA', 'essai fh', null, null, now() - interval '10 days', null, false),
  ('[Essai] FI Cherche Il Y A 100 Jours SA', 'essai fi', null, null, now() - interval '100 days', null, false),
  ('[Essai] FJ Echec Il Y A 3 Jours SA', 'essai fj', null, null, null, now() - interval '3 days', false),
  ('[Essai] FK Lettre Mais E-mail Connu SA', 'essai fk', 'fk@essai.example', null, null, null, false),
  ('[Essai] FL Echec Il Y A 10 Jours SA', 'essai fl', null, null, null, now() - interval '10 days', false);
set local role authenticated;
select pg_temp.qui('e5c00000-0000-4000-8000-00000000c102') \g /dev/null
select public.architecte_ajouter('[Essai] FC Ajoute A La Main', 'essai fc', p_nature => 'personne') \g /dev/null
reset role;
select pg_temp.personne() \g /dev/null
insert into public.projects (id, source, source_ref, kind, canton, title, architect_id, published_on) values
  ('e5c00000-0000-4000-8000-0000000c1001', 'fr_fo', '[Essai] FILE-1', 'enquete', 'FR', '[Essai]', pg_temp.id('essai fa'), current_date - 30),
  ('e5c00000-0000-4000-8000-0000000c1002', 'fr_fo', '[Essai] FILE-2', 'enquete', 'FR', '[Essai]', pg_temp.id('essai fa'), current_date - 31),
  ('e5c00000-0000-4000-8000-0000000c1003', 'fr_fo', '[Essai] FILE-3', 'enquete', 'FR', '[Essai]', pg_temp.id('essai fb'), current_date - 2),
  ('e5c00000-0000-4000-8000-0000000c1004', 'fr_fo', '[Essai] FILE-4', 'enquete', 'FR', '[Essai]', pg_temp.id('essai fd'), current_date - 1),
  ('e5c00000-0000-4000-8000-0000000c1005', 'fr_fo', '[Essai] FILE-5', 'enquete', 'FR', '[Essai]', pg_temp.id('essai fk'), current_date - 400),
  ('e5c00000-0000-4000-8000-0000000c1006', 'fr_fo', '[Essai] FILE-6', 'enquete', 'FR', '[Essai]', pg_temp.id('essai fi'), current_date - 200);
insert into public.offer_drafts (project_id, company_id, kind, status) values
  ('e5c00000-0000-4000-8000-0000000c1001', '00000000-0000-4000-8000-0000000c1a00', 'prise_de_contact', 'brouillon'),
  ('e5c00000-0000-4000-8000-0000000c1002', '00000000-0000-4000-8000-0000000c1a00', 'prise_de_contact', 'pret'),
  ('e5c00000-0000-4000-8000-0000000c1003', '00000000-0000-4000-8000-0000000c1a00', 'prise_de_contact', 'brouillon'),
  ('e5c00000-0000-4000-8000-0000000c1005', '00000000-0000-4000-8000-0000000c1a00', 'prise_de_contact', 'brouillon'),
  -- Une offre et une lettre ignorée ne comptent pas.
  ('e5c00000-0000-4000-8000-0000000c1004', '00000000-0000-4000-8000-0000000c1a00', 'offre', 'brouillon'),
  ('e5c00000-0000-4000-8000-0000000c1006', '00000000-0000-4000-8000-0000000c1a00', 'prise_de_contact', 'ignore');

set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb := public.coordonnees_a_chercher(500);
  f jsonb;
begin
  -- Ordre : lettre (2 lettres, puis 1), à la main, puis activité (dernier chantier, puis les fiches sans chantier par nom).
  assert pg_temp.file_essai(j) = array['[Essai] FA Deux Lettres SA', '[Essai] FB Une Lettre SA', '[Essai] FC Ajoute A La Main',
    '[Essai] FD Chantier Récent SA', '[Essai] FI Cherche Il Y A 100 Jours SA', '[Essai] FK Lettre Mais E-mail Connu SA',
    '[Essai] FE Sans Chantier SA', '[Essai] FL Echec Il Y A 10 Jours SA'], 'ordre : ' || pg_temp.file_essai(j)::text;
  assert (j ->> 'total')::integer = (select file_avant from t_avant) + 8 + 1, 'total : 8 fiches F de plus, et la cible du registre';
  select x into f from jsonb_array_elements(j -> 'fiches') x where x ->> 'name' = '[Essai] FA Deux Lettres SA';
  assert f ->> 'rang' = 'lettre' and (f ->> 'lettres_en_attente')::integer = 2 and f -> 'manque' = '["email", "telephone"]'::jsonb, 'FA : ' || f::text;
  select x into f from jsonb_array_elements(j -> 'fiches') x where x ->> 'name' = '[Essai] FK Lettre Mais E-mail Connu SA';
  assert f ->> 'rang' = 'activite' and (f ->> 'lettres_en_attente')::integer = 1 and f -> 'manque' = '["telephone"]'::jsonb,
    'FK : une lettre, mais l''e-mail est connu (le matin le reporte) : pas au rang « lettre »';
  select x into f from jsonb_array_elements(j -> 'fiches') x where x ->> 'name' = '[Essai] FC Ajoute A La Main';
  assert f ->> 'rang' = 'main' and f ->> 'nature' = 'personne', 'FC : à la main';
  assert (j ->> 'avec_lettre')::integer >= 2 and (j ->> 'revoir_jours')::integer = 90 and (j ->> 'reessai_jours')::integer = 7, 'compteurs';
  -- Les délais en paramètre : revoir après 5 jours ramène FH ; réessayer après 2 jours ramène FJ.
  assert '[Essai] FH Cherche Il Y A 10 Jours SA' = any (pg_temp.file_essai(public.coordonnees_a_chercher(500, 5, 7))), 'revoir après 5 jours';
  assert '[Essai] FJ Echec Il Y A 3 Jours SA' = any (pg_temp.file_essai(public.coordonnees_a_chercher(500, 90, 2))), 'réessayer après 2 jours';
  -- La limite.
  assert jsonb_array_length(public.coordonnees_a_chercher(3) -> 'fiches') = 3, 'limite';
  assert pg_temp.erreur($q$select public.coordonnees_a_chercher(0)$q$) like '22023 %', 'limite 0';
  assert pg_temp.erreur($q$select public.coordonnees_a_chercher(501)$q$) like '22023 %', 'limite 501';
  assert pg_temp.erreur($q$select public.coordonnees_a_chercher(30, 0)$q$) like '22023 Délais%', 'délai 0';
end;
$$;
reset role;

set local role anon;
select pg_temp.personne() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.coordonnees_a_chercher()$q$) like '42501 %', 'anon : file';
  assert pg_temp.erreur($q$select public.coordonnees_budget()$q$) like '42501 %', 'anon : plafond';
  assert pg_temp.erreur($q$select public.regler_budget_coordonnees(1)$q$) like '42501 %', 'anon : régler';
end;
$$;
reset role;

-- =====================================================================================================================
-- 5. La charge : 3000 fiches de plus (l'annuaire en apportera 2 000 et plus).
select pg_temp.serveur() \g /dev/null
insert into public.architects (name, name_key, address, origine, source_nom, source_id)
  select '[Essai] Charge ' || g || ' SA', 'essai charge ' || g, 'Rue ' || g || ', 1700 Fribourg', 'annuaire', '[Essai] Registre', 'CHE-' || g
  from generate_series(1, 3000) g;
analyze public.architects;
set local role authenticated;
select pg_temp.qui('e5c00000-0000-4000-8000-00000000c102') \g /dev/null
do $$
declare
  t0 timestamptz;
  ms numeric;
  j jsonb;
  i integer;
begin
  -- Plusieurs appels de suite (comme une connexion réutilisée par l'API), puis la mesure.
  for i in 1..6 loop
    j := public.coordonnees_a_chercher(30);
  end loop;
  t0 := clock_timestamp();
  j := public.coordonnees_a_chercher(30);
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  assert ms < 300 and (j ->> 'total')::integer >= 3000, 'charge : la file en ' || round(ms) || ' ms';
  raise notice 'file : % ms pour % fiches en attente', round(ms), j ->> 'total';
  for i in 1..6 loop
    j := public.architectes_chercher(p_limite => 50);
  end loop;
  t0 := clock_timestamp();
  j := public.architectes_chercher(p_limite => 50, p_nature => 'bureau', p_ne_plus_contacter => false);
  ms := extract(epoch from clock_timestamp() - t0) * 1000;
  assert ms < 300, 'charge : l''écran en ' || round(ms) || ' ms';
  raise notice 'écran : % ms pour % fiches', round(ms), j ->> 'total';
end;
$$;
reset role;

-- =====================================================================================================================
-- 6. Les vraies fiches et les réglages (hors plafond, réglé ici) n'ont pas bougé.
do $$
begin
  assert (select count(*) from public.architects where name not like '[Essai]%') = (select n from t_avant)
     and (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a where name not like '[Essai]%')
       = (select empreinte from t_avant), 'les vraies fiches';
  update public.app_settings set coordonnees_budget_usd = 0, coordonnees_budget_change_le = null, coordonnees_budget_change_par = null, updated_at = updated_at;
end;
$$;

rollback;

\echo 'coordonnees_architectes : tous les essais passent'
