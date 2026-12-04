-- Essais de la migration 20261209100000 (« le plafond réservé dans la base, le journal de « ne plus contacter », le doublon
-- et le téléphone à l'ajout ») sur la base locale, sans rien y laisser : transaction annulée ; comptes, fiches, recherches
-- « [Essai] ». Le verrou entre sessions réelles : supabase/tests/plafond_reserve_verrous.sh.
--   1. La forme : registre (etat, réservation, un seul « en cours » par fiche, plus d'écriture directe), fonctions (clé de
--      service seulement, definer, search_path vide), journal (RLS, lecture équipe, aucune écriture par l'API).
--   2. Réserver et solder, une par une : plafond à 0, accord, double appui, plafond atteint, solde (une seule fois, coût
--      réel, modèle servi), échec, ligne restée en cours comptée à son coût au pire et visible, fiche « ne plus contacter »,
--      paramètres refusés ; la file ne rend pas une fiche en cours.
--   3. Le journal : pose, raison changée, retrait (avec la raison levée), suppression d'une fiche marquée ; jamais modifié
--      ni effacé par l'API.
--   4. architecte_ajouter : le doublon dit ce qu'est la fiche existante, avec de quoi l'ouvrir ; le téléphone « manuel ».
--   5. La garde YZ020 : casse et espaces des deux côtés.
--   6. Les vraies fiches et les réglages n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/plafond_reserve.sql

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
         (select count(*) from public.architectes_recherches) as n_recherches,
         (select count(*) from public.architectes_ne_plus_contacter_journal) as n_journal;
create temp table t_ids (cle text primary key, id uuid) on commit drop;
grant select on t_avant to authenticated, service_role, anon;
grant select, insert, update, delete on t_ids to authenticated, service_role, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c00000-0000-4000-8000-00000000d001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-plafond-membre@exemple.local', '{"full_name":"[Essai] Membre"}');

create function pg_temp.membre() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5c00000-0000-4000-8000-00000000d001","role":"authenticated"}', true) $f$;
create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.personne() returns void language sql as $f$
  select set_config('request.jwt.claims', '', true) $f$;
create function pg_temp.id(k text) returns uuid language sql as $f$
  select id from public.architects where name_key = k $f$;
create function pg_temp.reserver(k text, c numeric) returns jsonb language sql as $f$
  select public.coordonnees_reserver(pg_temp.id(k), c, 'matin', '[Essai] modèle', array['email', 'telephone']) $f$;
grant execute on function pg_temp.erreur(text), pg_temp.membre(), pg_temp.serveur(), pg_temp.personne(), pg_temp.id(text),
  pg_temp.reserver(text, numeric) to authenticated, service_role, anon;

-- Dans cette transaction, plus aucune recherche ce mois-ci (les vraies ont été reculées plus haut).
do $$
begin
  assert not exists (select 1 from public.architectes_recherches
                     where cherche_le >= date_trunc('month', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich'),
    'aucune recherche ce mois-ci dans la transaction de l''essai';
end;
$$;

-- =====================================================================================================================
-- 1. La forme.
do $$
declare
  c text;
begin
  assert exists (select 1 from information_schema.columns where table_name = 'architectes_recherches' and column_name = 'etat')
     and exists (select 1 from information_schema.columns where table_name = 'architectes_recherches' and column_name = 'cout_reserve_usd')
     and exists (select 1 from information_schema.columns where table_name = 'architectes_recherches' and column_name = 'solde_le'), 'registre : colonnes';
  assert (select indisunique from pg_index where indexrelid = 'public.architectes_recherches_une_en_cours'::regclass), 'un seul « en cours » par fiche';
  assert not has_table_privilege('service_role', 'public.architectes_recherches', 'insert')
     and not has_table_privilege('service_role', 'public.architectes_recherches', 'update')
     and not has_table_privilege('service_role', 'public.architectes_recherches', 'delete')
     and not has_table_privilege('authenticated', 'public.architectes_recherches', 'insert'), 'registre : aucune écriture directe';
  foreach c in array array['public.coordonnees_reserver(uuid,numeric,text,text,text[])',
                           'public.coordonnees_solder(uuid,text,numeric,integer,integer,integer,text,text,boolean,boolean,boolean,text[])'] loop
    assert has_function_privilege('service_role', c, 'execute') and not has_function_privilege('authenticated', c, 'execute')
       and not has_function_privilege('anon', c, 'execute') and not has_function_privilege('public', c, 'execute'), c || ' : clé de service seulement';
    assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = c::regprocedure), c || ' : definer, search_path vide';
    assert position(split_part(substr(c, 8), '(', 1) in pg_get_functiondef('public.file_commune()'::regprocedure)) = 0, c || ' : hors de la file commune';
  end loop;
  assert (select relrowsecurity from pg_class where oid = 'public.architectes_ne_plus_contacter_journal'::regclass), 'journal : RLS';
  assert has_table_privilege('authenticated', 'public.architectes_ne_plus_contacter_journal', 'select')
     and not has_table_privilege('authenticated', 'public.architectes_ne_plus_contacter_journal', 'insert')
     and not has_table_privilege('authenticated', 'public.architectes_ne_plus_contacter_journal', 'update')
     and not has_table_privilege('authenticated', 'public.architectes_ne_plus_contacter_journal', 'delete')
     and not has_table_privilege('service_role', 'public.architectes_ne_plus_contacter_journal', 'insert')
     and not has_table_privilege('service_role', 'public.architectes_ne_plus_contacter_journal', 'update')
     and not has_table_privilege('service_role', 'public.architectes_ne_plus_contacter_journal', 'delete')
     and not has_table_privilege('anon', 'public.architectes_ne_plus_contacter_journal', 'select'), 'journal : lu, jamais écrit par l''API';
  assert exists (select 1 from pg_trigger where tgname = 'architects_ne_plus_contacter_journal' and tgrelid = 'public.architects'::regclass), 'journal : déclencheur';
  assert not has_function_privilege('authenticated', 'public.architects_ne_plus_contacter_journal()', 'execute'), 'journal : fonction de déclencheur seulement';
  assert (select n_journal from t_avant) = (select count(*) from public.architects where ne_plus_contacter), 'journal : les marques d''avant y sont';
end;
$$;

-- =====================================================================================================================
-- 2. Réserver et solder (clé de service).
insert into public.architects (name, name_key) values
  ('[Essai] Plafond A SA', 'essai plafond a'), ('[Essai] Plafond B SA', 'essai plafond b'),
  ('[Essai] Plafond C SA', 'essai plafond c'), ('[Essai] Plafond D SA', 'essai plafond d'),
  ('[Essai] Plafond Marque SA', 'essai plafond marque');
update public.architects set ne_plus_contacter = true where name_key = 'essai plafond marque';

set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
declare
  j jsonb;
  b jsonb;
begin
  -- Plafond à 0 : refusé, rien d'écrit.
  j := pg_temp.reserver('essai plafond a', 1);
  assert not (j ->> 'accorde')::boolean and j ->> 'raison' = 'plafond_a_zero' and j -> 'recherche_id' = 'null'::jsonb, 'plafond à 0 : ' || j::text;
  assert (select count(*) from public.architectes_recherches) = (select n_recherches from t_avant), 'plafond à 0 : rien d''écrit';
end;
$$;
reset role;
update public.app_settings set coordonnees_budget_usd = 3 where id;
set local role service_role;
do $$
declare
  j jsonb;
  b jsonb;
  r public.architectes_recherches;
begin
  -- A : accordé, une ligne « en cours » au coût au pire.
  j := pg_temp.reserver('essai plafond a', 1);
  assert (j ->> 'accorde')::boolean and (j ->> 'reste_usd')::numeric = 2 and (j ->> 'budget_usd')::numeric = 3
     and (j ->> 'en_cours_usd')::numeric = 1, 'A accordé : ' || j::text;
  insert into t_ids values ('A', (j ->> 'recherche_id')::uuid);
  select * into r from public.architectes_recherches where id = (j ->> 'recherche_id')::uuid;
  assert r.etat = 'en_cours' and r.cout_usd = 1 and r.cout_reserve_usd = 1 and r.resultat is null and r.modele = '[Essai] modèle'
     and r.declenchee_par = 'matin' and r.architect_id = pg_temp.id('essai plafond a') and r.demande = array['email', 'telephone'], 'ligne en cours';
  b := public.coordonnees_budget();
  assert (b ->> 'depense_usd')::numeric = 1 and (b ->> 'en_cours')::integer = 1 and (b ->> 'en_cours_usd')::numeric = 1
     and (b ->> 'reste_usd')::numeric = 2 and b ->> 'en_cours_depuis' is not null, 'budget : la réservation comptée et montrée : ' || b::text;
  -- Double appui sur A : refusé.
  j := pg_temp.reserver('essai plafond a', 0.5);
  assert not (j ->> 'accorde')::boolean and j ->> 'raison' = 'deja_en_cours' and j ->> 'message' = 'Une recherche est déjà en cours pour cette fiche.', 'double appui';
  -- B : accordé ; C à 1,5 : refusé (reste 1) ; C à 1 : accordé (reste 0) ; D : refusé.
  j := pg_temp.reserver('essai plafond b', 1);
  assert (j ->> 'accorde')::boolean, 'B accordé';
  insert into t_ids values ('B', (j ->> 'recherche_id')::uuid);
  j := pg_temp.reserver('essai plafond c', 1.5);
  assert not (j ->> 'accorde')::boolean and j ->> 'raison' = 'plafond_atteint' and (j ->> 'reste_usd')::numeric = 1, 'C à 1,5 refusé : ' || j::text;
  j := pg_temp.reserver('essai plafond c', 1);
  assert (j ->> 'accorde')::boolean and (j ->> 'reste_usd')::numeric = 0, 'C à 1 accordé';
  insert into t_ids values ('C', (j ->> 'recherche_id')::uuid);
  j := pg_temp.reserver('essai plafond d', 0.01);
  assert not (j ->> 'accorde')::boolean and j ->> 'raison' = 'plafond_atteint', 'D refusé';
  -- Solder A au coût réel : le reste remonte ; une seconde fois : refusé.
  j := public.coordonnees_solder((select id from t_ids where cle = 'A'), 'trouve', 0.4, 12000, 800, 2, '[Essai] modèle servi', null, true, true, false);
  assert (j ->> 'solde')::boolean and j -> 'recherche' ->> 'etat' = 'solde' and (j -> 'recherche' ->> 'cout_usd')::numeric = 0.4
     and (j -> 'recherche' ->> 'cout_reserve_usd')::numeric = 1 and j -> 'recherche' ->> 'modele' = '[Essai] modèle servi'
     and (j -> 'recherche' ->> 'jetons_entree')::integer = 12000 and (j -> 'recherche' ->> 'telephone_trouve')::boolean
     and j -> 'recherche' ->> 'solde_le' is not null, 'A soldé : ' || j::text;
  assert (public.coordonnees_budget() ->> 'reste_usd')::numeric = 0.6, 'reste après solde : 0,6';
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.1)', (select id from t_ids where cle = 'A'), 'rien'))
    = '55000 Cette recherche est déjà soldée.', 'solder deux fois';
  -- D à 0,5 : accordé maintenant.
  j := pg_temp.reserver('essai plafond d', 0.5);
  assert (j ->> 'accorde')::boolean, 'D accordé après le solde de A';
  -- B : échec ; l'erreur est obligatoire, et refusée pour un autre résultat ; modèle null : celui de la réservation.
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.2)', (select id from t_ids where cle = 'B'), 'echec'))
    like '22023 Une erreur se donne pour un échec%', 'échec sans erreur';
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.2, p_erreur => %L)', (select id from t_ids where cle = 'B'), 'rien', 'x'))
    like '22023 Une erreur se donne pour un échec%', 'erreur sans échec';
  j := public.coordonnees_solder((select id from t_ids where cle = 'B'), 'echec', 0.2, p_erreur => 'Réponse coupée.');
  assert j -> 'recherche' ->> 'resultat' = 'echec' and j -> 'recherche' ->> 'erreur' = 'Réponse coupée.' and j -> 'recherche' ->> 'modele' = '[Essai] modèle', 'B en échec';
  -- Le coût réel peut dépasser le coût au pire : c'est la vérité, il est compté (reste à 0, jamais négatif).
  -- C reste « en cours » (processus coupé) : comptée à son coût au pire, visible.
  b := public.coordonnees_budget();
  assert (b ->> 'en_cours')::integer = 2 and (b ->> 'en_cours_usd')::numeric = 1.5 and (b ->> 'depense_usd')::numeric = 0.4 + 0.2 + 1 + 0.5,
    'en cours : C et D, au coût au pire : ' || b::text;
  assert not exists (select 1 from jsonb_array_elements(public.coordonnees_a_chercher(500) -> 'fiches') f where (f ->> 'id')::uuid = pg_temp.id('essai plafond c')),
    'la file ne rend pas une fiche en cours';
  assert exists (select 1 from jsonb_array_elements(public.coordonnees_a_chercher(500) -> 'fiches') f where (f ->> 'id')::uuid = pg_temp.id('essai plafond a')),
    'la file rend une fiche soldée (selon ses dates)';
  -- Fiche « ne plus contacter » : refusée (avant même le plafond).
  update public.app_settings set coordonnees_budget_usd = 100 where id;
end;
$$;
reset role;
update public.app_settings set coordonnees_budget_usd = 100 where id;
set local role service_role;
do $$
declare
  j jsonb;
begin
  j := pg_temp.reserver('essai plafond marque', 1);
  assert not (j ->> 'accorde')::boolean and j ->> 'raison' = 'ne_plus_contacter', 'ne plus contacter : ' || j::text;
  -- Les paramètres refusés.
  assert pg_temp.erreur($q$select pg_temp.reserver('essai plafond d', 0)$q$) like '22023 Le coût au pire%', 'coût 0';
  assert pg_temp.erreur($q$select pg_temp.reserver('essai plafond d', 101)$q$) like '22023 Le coût au pire%', 'coût 101';
  assert pg_temp.erreur(format('select public.coordonnees_reserver(%L, 1, %L, %L)', pg_temp.id('essai plafond d'), 'hasard', 'm')) like '22023 Déclencheur inconnu%', 'déclencheur';
  assert pg_temp.erreur(format('select public.coordonnees_reserver(%L, 1, %L, null)', pg_temp.id('essai plafond d'), 'bouton')) like '22023 Le modèle est obligatoire%', 'modèle';
  assert pg_temp.erreur(format('select public.coordonnees_reserver(%L, 1, %L, %L, %L)', pg_temp.id('essai plafond d'), 'bouton', 'm', '{fax}')) like '22023 La demande%', 'demande';
  assert pg_temp.erreur($q$select public.coordonnees_reserver(null, 1, 'bouton', 'm')$q$) like '22023 La fiche est obligatoire%', 'fiche nulle';
  assert pg_temp.erreur(format('select public.coordonnees_reserver(%L, 1, %L, %L)', gen_random_uuid(), 'bouton', 'm')) = 'P0002 Fiche introuvable.', 'fiche inconnue';
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.1)', gen_random_uuid(), 'rien')) = 'P0002 Recherche introuvable.', 'recherche inconnue';
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, -1)', (select id from t_ids where cle = 'C'), 'rien')) like '22023 Le coût est%', 'coût négatif';
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 1)', (select id from t_ids where cle = 'C'), 'peut-etre')) like '22023 Résultat inconnu%', 'résultat inconnu';
  -- Le registre ne se modifie ni ne s'efface par l'API, même par la clé de service.
  assert pg_temp.erreur($q$update public.architectes_recherches set cout_usd = 0$q$) like '42501 %', 'serveur : ne modifie pas';
  assert pg_temp.erreur($q$delete from public.architectes_recherches$q$) like '42501 %', 'serveur : n''efface pas';
  assert pg_temp.erreur($q$insert into public.architectes_recherches (demande, resultat) values ('{email}', 'rien')$q$) like '42501 %', 'serveur : n''insère pas';
end;
$$;
reset role;
-- Même en direct (propriétaire), deux « en cours » pour une fiche sont impossibles.
do $$
begin
  assert pg_temp.erreur(format($q$insert into public.architectes_recherches (architect_id, demande, etat, cout_usd) values (%L, '{email}', 'en_cours', 1)$q$,
    pg_temp.id('essai plafond c'))) like '23505 %architectes_recherches_une_en_cours%', 'index unique';
end;
$$;
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select pg_temp.reserver('essai plafond d', 1)$q$) like '42501 %', 'membre : ne réserve pas';
  assert pg_temp.erreur(format('select public.coordonnees_solder(%L, %L, 0.1)', (select id from t_ids where cle = 'C'), 'rien')) like '42501 %', 'membre : ne solde pas';
  assert (select count(*) from public.architectes_recherches where etat = 'en_cours' and modele = '[Essai] modèle') = 2, 'membre : voit les lignes en cours';
end;
$$;
reset role;
set local role anon;
select pg_temp.personne() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$select public.coordonnees_reserver(null, 1, 'bouton', 'm')$q$) like '42501 %', 'anon : réserver';
end;
$$;
reset role;

-- =====================================================================================================================
-- 3. Le journal de « ne plus contacter », en membre.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  f uuid := pg_temp.id('essai plafond b');
begin
  update public.architects set ne_plus_contacter = true, ne_plus_contacter_raison = 'Demande par lettre' where id = f;
  update public.architects set ne_plus_contacter_raison = 'Demande par lettre du 1.12' where id = f;
  update public.architects set notes = '[Essai] note' where id = f;
  update public.architects set ne_plus_contacter = false where id = f;
  assert (select array_agg(action || ':' || coalesce(raison, '-') order by n)
          from public.architectes_ne_plus_contacter_journal where architect_id = f)
       = array['pose:Demande par lettre', 'raison:Demande par lettre du 1.12', 'retrait:Demande par lettre du 1.12'],
    'journal : ' || (select array_agg(action || ':' || coalesce(raison, '-') order by n)::text from public.architectes_ne_plus_contacter_journal where architect_id = f);
  assert (select bool_and(par = 'e5c00000-0000-4000-8000-00000000d001' and nom = '[Essai] Plafond B SA')
          from public.architectes_ne_plus_contacter_journal where architect_id = f), 'journal : auteur et nom';
  -- Jamais modifié ni effacé par l'API.
  assert pg_temp.erreur($q$update public.architectes_ne_plus_contacter_journal set raison = 'x'$q$) like '42501 %', 'journal : membre ne modifie pas';
  assert pg_temp.erreur($q$delete from public.architectes_ne_plus_contacter_journal$q$) like '42501 %', 'journal : membre n''efface pas';
  assert pg_temp.erreur(format($q$insert into public.architectes_ne_plus_contacter_journal (architect_id, nom, action) values (%L, 'x', 'pose')$q$, f)) like '42501 %',
    'journal : membre n''écrit pas';
  -- Une fiche marquée supprimée : la preuve reste.
  update public.architects set ne_plus_contacter = true, ne_plus_contacter_raison = 'Par téléphone' where name_key = 'essai plafond d';
  insert into t_ids values ('fiche D', pg_temp.id('essai plafond d'));
end;
$$;
reset role;
-- La fiche D a une recherche au registre (clé étrangère « set null ») : la supprimer, en membre.
set local role authenticated;
select pg_temp.membre() \g /dev/null
delete from public.architects where name_key = 'essai plafond d';
do $$
begin
  assert (select array_agg(action || ':' || raison order by n) from public.architectes_ne_plus_contacter_journal
          where architect_id = (select id from t_ids where cle = 'fiche D')) = array['pose:Par téléphone', 'suppression:Par téléphone'],
    'suppression : la preuve reste';
end;
$$;
reset role;
set local role service_role;
select pg_temp.serveur() \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$delete from public.architectes_ne_plus_contacter_journal$q$) like '42501 %', 'journal : serveur n''efface pas';
  assert (select count(*) from public.architectes_ne_plus_contacter_journal where nom like '[Essai]%') >= 6, 'journal : le serveur lit';
end;
$$;
reset role;

-- =====================================================================================================================
-- 4. architecte_ajouter : le doublon et le téléphone.
insert into public.architects (name, name_key, address) values ('[Essai] Prenom Nom', 'essai prenom nom', 'Rue 3, 1630 Bulle');
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  j jsonb;
begin
  -- Une fiche venue des avis, nature inconnue : « Une fiche porte déjà ce nom. », de quoi l'ouvrir, et le conseil.
  j := public.architecte_ajouter('[Essai] Prénom Nom', 'essai prenom nom', p_nature => 'personne');
  assert j ->> 'action' = 'existe' and j ->> 'message' = 'Une fiche porte déjà ce nom.'
     and (j -> 'existante' ->> 'id')::uuid = pg_temp.id('essai prenom nom') and j -> 'existante' ->> 'name' = '[Essai] Prenom Nom'
     and j -> 'existante' -> 'nature' = 'null'::jsonb and j -> 'existante' ->> 'canton' = 'FR' and j -> 'existante' ->> 'localite' = 'Bulle'
     and j ->> 'conseil' = 'S''il s''agit de quelqu''un d''autre, ajoutez une précision au nom (par exemple la localité).'
     and (j -> 'bureau' ->> 'id')::uuid = pg_temp.id('essai prenom nom'), 'doublon inconnu : ' || j::text;
  -- Ce que le membre ajoute ne change pas le message : c'est la fiche existante qui compte.
  j := public.architecte_ajouter('[Essai] Plafond A', 'essai plafond a', p_nature => 'personne');
  assert j ->> 'message' = 'Un bureau porte déjà ce nom.' and j -> 'existante' ->> 'nature' = 'bureau', 'doublon bureau';
  update public.architects set nature = 'personne' where name_key = 'essai prenom nom';
  j := public.architecte_ajouter('[Essai] PRENOM NOM', 'essai prenom nom', p_nature => 'bureau');
  assert j ->> 'message' = 'Une personne porte déjà ce nom.', 'doublon personne';
  -- Une création : ni « existante » ni conseil.
  j := public.architecte_ajouter('[Essai] Nouveau Tel', 'essai nouveau tel', p_telephone => ' 026 000 00 00 ');
  assert j ->> 'action' = 'cree' and j -> 'existante' = 'null'::jsonb and j -> 'conseil' = 'null'::jsonb, 'création';
  assert (select phone = '026 000 00 00' and phone_confidence = 'manuel' and phone_source_url is null from public.architects where name_key = 'essai nouveau tel'),
    'téléphone donné : « manuel », sans page source';
  j := public.architecte_ajouter('[Essai] Sans Tel', 'essai sans tel');
  assert (select phone is null and phone_confidence is null from public.architects where name_key = 'essai sans tel'), 'sans téléphone : rien';
end;
$$;
reset role;

-- =====================================================================================================================
-- 5. La garde YZ020 : minuscules et espaces des deux côtés.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000d0a00', '[Essai] Plafond', '[Essai] P', '{9991}', '{FR}', false);
insert into public.projects (id, source, source_ref, kind, canton, title) values
  ('e5c00000-0000-4000-8000-0000000d0001', 'fr_fo', '[Essai] PLAFOND-1', 'enquete', 'FR', '[Essai]');
update public.architects set email = ' Mixte@Essai-Plafond.Example ' where name_key = 'essai plafond marque';
do $$
begin
  assert pg_temp.erreur($q$insert into public.offer_drafts (project_id, company_id, kind, recipient_email)
    values ('e5c00000-0000-4000-8000-0000000d0001', '00000000-0000-4000-8000-0000000d0a00', 'prise_de_contact', 'mixte@essai-plafond.example')$q$)
    like 'PGRST %"YZ020"%', 'garde : adresse de la fiche en majuscules et espaces, destinataire en minuscules';
end;
$$;

-- =====================================================================================================================
-- 6. Les vraies fiches n'ont pas bougé.
do $$
begin
  assert (select count(*) from public.architects where name not like '[Essai]%') = (select n from t_avant)
     and (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a where name not like '[Essai]%')
       = (select empreinte from t_avant), 'les vraies fiches';
end;
$$;

rollback;

\echo 'plafond_reserve : tous les essais passent'
