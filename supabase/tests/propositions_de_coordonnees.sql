-- Essais de la migration 20261213100000 (« les propositions de coordonnées ») sur la base locale, sans rien y laisser :
-- transaction annulée ; fiches « [Essai] ».
--   1. La forme : la réservation sans IA (definer, search_path vide, clé de service seulement), les deux gestes (membres),
--      la table (RLS, rien pour anon ni écriture pour l'équipe), coordonnees_reserver inchangée pour « sans_ia ».
--   2. La réservation sans IA : accordée plafond à 0, à 0 $, modèle posé ; refus « ne plus contacter », « déjà en cours » ;
--      membre et anon refusés ; solde à 0 $ accepté, un coût ou des jetons refusés ; le plafond la compte à part.
--   3. Les propositions : insérées par le serveur ; une même coordonnée une fois (forme comparable : casse, écriture du
--      numéro) ; ignorées pour une fiche « ne plus contacter » et pour une sorte que la fiche a ; une page interdite refusée ;
--      un membre ne peut pas écrire la table ; elles disparaissent quand la fiche reçoit la coordonnée ou la marque.
--   4. « Garder » : écrit sur la fiche (e-mail + page + « gardee » ; site + « manuel »), qui et quand ; refusé deux fois, pour
--      une fiche qui a déjà la coordonnée, hors équipe. « Écarter » : ne revient plus.
--   5. Les vraies fiches n'ont pas bougé.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/propositions_de_coordonnees.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- Les recherches déjà au registre (vraies) sont reculées de deux mois DANS CETTE TRANSACTION ANNULÉE.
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
         (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a) as empreinte;
grant select on t_avant to service_role, authenticated;

create function pg_temp.serveur() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"role":"service_role"}', true) $f$;
create function pg_temp.id(k text) returns uuid language sql as $f$
  select id from public.architects where name_key = k $f$;
grant execute on function pg_temp.erreur(text), pg_temp.serveur(), pg_temp.id(text) to service_role, authenticated, anon;

-- Un membre de l'équipe d'essai (un profil : is_team_member) et un compte hors équipe.
insert into auth.users (id, email, instance_id, aud, role) values
  ('00000000-0000-4000-8000-0000000000e1', 'essai-membre@exemple.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
  ('00000000-0000-4000-8000-0000000000e2', 'essai-dehors@exemple.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
insert into public.profiles (id, full_name) values ('00000000-0000-4000-8000-0000000000e1', '[Essai] Membre')
  on conflict (id) do nothing;
delete from public.profiles where id = '00000000-0000-4000-8000-0000000000e2';

insert into public.architects (name, name_key, address, nature) values
  ('[Essai] Zorglub Architectes', 'essai zorglub architectes', 'Rue de l''Essai 1, 1700 Fribourg', 'bureau'),
  ('[Essai] Marqué', 'essai marque', '1700 Fribourg', 'bureau'),
  ('[Essai] Avec e-mail', 'essai avec email', '1700 Fribourg', 'bureau');
update public.architects set ne_plus_contacter = true, ne_plus_contacter_le = now() where name_key = 'essai marque';
update public.architects set email = 'deja@exemple.invalid' where name_key = 'essai avec email';

-- =====================================================================================================================
-- 1. La forme.
do $$
begin
  assert to_regprocedure('public.coordonnees_reserver_sans_ia(uuid,text[])') is not null, 'la réservation sans IA existe';
  assert (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.coordonnees_reserver_sans_ia(uuid,text[])'::regprocedure), 'definer, search_path vide';
  assert has_function_privilege('service_role', 'public.coordonnees_reserver_sans_ia(uuid,text[])', 'execute');
  assert not has_function_privilege('authenticated', 'public.coordonnees_reserver_sans_ia(uuid,text[])', 'execute');
  assert not has_function_privilege('anon', 'public.coordonnees_reserver_sans_ia(uuid,text[])', 'execute');
  assert has_function_privilege('authenticated', 'public.architectes_proposition_garder(uuid)', 'execute');
  assert has_function_privilege('authenticated', 'public.architectes_proposition_ecarter(uuid)', 'execute');
  assert not has_function_privilege('anon', 'public.architectes_proposition_garder(uuid)', 'execute');
  assert not has_function_privilege('anon', 'public.architectes_proposition_ecarter(uuid)', 'execute');
  assert (select relrowsecurity from pg_class where oid = 'public.architectes_propositions'::regclass), 'RLS';
  assert not has_table_privilege('anon', 'public.architectes_propositions', 'select'), 'rien pour anon';
  assert has_table_privilege('authenticated', 'public.architectes_propositions', 'select');
  assert not has_table_privilege('authenticated', 'public.architectes_propositions', 'insert'), 'l''équipe n''écrit pas la table';
  assert not has_table_privilege('authenticated', 'public.architectes_propositions', 'update');
  assert not has_table_privilege('authenticated', 'public.architectes_propositions', 'delete');
  assert (select count(*) from pg_constraint where conname = 'architectes_recherches_session_gratuite') = 1;
end $$;

set local role service_role;
select pg_temp.serveur();
do $$
begin
  -- coordonnees_reserver refuse toujours « sans_ia » (déclencheur) et un coût de 0.
  assert pg_temp.erreur($q$select public.coordonnees_reserver(pg_temp.id('essai zorglub architectes'), 1, 'sans_ia', 'x', array['email'])$q$) like '22023%',
    'la réservation payante refuse « sans_ia »';
end $$;

-- =====================================================================================================================
-- 2. La réservation sans IA.
reset role;
update public.app_settings set coordonnees_budget_usd = 0 where id;
set local role service_role;
select pg_temp.serveur();
create temp table t_r on commit drop as select public.coordonnees_reserver_sans_ia(pg_temp.id('essai zorglub architectes'), array['email', 'telephone', 'site']) as r;
do $$
declare
  v jsonb := (select r from t_r);
  l public.architectes_recherches;
begin
  assert (v->>'accorde')::boolean, 'accordée plafond à 0 : ' || v::text;
  select * into l from public.architectes_recherches where id = (v->>'recherche_id')::uuid;
  assert l.declenchee_par = 'sans_ia' and l.cout_usd = 0 and l.cout_reserve_usd = 0 and l.modele = 'adresse du site (sans IA)' and l.etat = 'en_cours';
  -- Déjà en cours.
  assert (public.coordonnees_reserver_sans_ia(pg_temp.id('essai zorglub architectes'))->>'raison') = 'deja_en_cours';
  -- Ne plus contacter.
  assert (public.coordonnees_reserver_sans_ia(pg_temp.id('essai marque'))->>'raison') = 'ne_plus_contacter';
  -- Le solde : un coût refusé, 0 $ accepté.
  assert pg_temp.erreur(format($q$select public.coordonnees_solder(%L, 'trouve', 0.5)$q$, l.id)) like '22023%', 'un coût refusé';
  assert pg_temp.erreur(format($q$select public.coordonnees_solder(%L, 'trouve', 0, 10, 0)$q$, l.id)) like '22023%', 'des jetons refusés';
  perform public.coordonnees_solder(l.id, 'trouve', 0, 0, 0, 0, null, null, true, true, true, array['site:evident_verifie']);
  assert (select etat from public.architectes_recherches where id = l.id) = 'solde';
  assert (public.coordonnees_budget()->>'recherches_sans_ia')::int = 1;
  assert (public.coordonnees_budget()->>'recherches')::int = 0, 'pas comptée comme payante';
  assert (public.coordonnees_budget()->>'depense_usd')::numeric = 0;
end $$;
reset role;
do $$
begin
  -- Une ligne « sans_ia » ne peut pas recevoir de coût, même en postgres.
  assert pg_temp.erreur($q$update public.architectes_recherches set cout_usd = 1 where declenchee_par = 'sans_ia'$q$) like '23514%';
end $$;
-- Membre et anon refusés.
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e1"}', true);
do $$
begin
  assert pg_temp.erreur($q$select public.coordonnees_reserver_sans_ia(pg_temp.id('essai zorglub architectes'))$q$) like '42501%';
end $$;
reset role;

-- =====================================================================================================================
-- 3. Les propositions.
set local role service_role;
select pg_temp.serveur();
insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values
  (pg_temp.id('essai zorglub architectes'), 'email', 'Info@Zorglub.example', 'https://annuaire.example.org/z', 'nom_absent'),
  (pg_temp.id('essai zorglub architectes'), 'telephone', '026 000 12 34', 'https://annuaire.example.org/z', 'trop_loin'),
  (pg_temp.id('essai zorglub architectes'), 'site', 'https://www.zorglub.example/', 'https://www.zorglub.example/', 'non_verifie'),
  (pg_temp.id('essai marque'), 'email', 'info@marque.example', 'https://annuaire.example.org/m', 'nom_absent'),
  (pg_temp.id('essai avec email'), 'email', 'autre@exemple.invalid', 'https://annuaire.example.org/a', 'nom_absent'),
  (pg_temp.id('essai avec email'), 'telephone', '026 000 56 78', 'https://annuaire.example.org/a', 'coupure');
-- La même coordonnée, écrite autrement : ignorée.
insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values
  (pg_temp.id('essai zorglub architectes'), 'email', 'info@zorglub.example', 'https://autre.example.org/', 'trop_loin'),
  (pg_temp.id('essai zorglub architectes'), 'telephone', '026 000 12 34 ', 'https://autre.example.org/', 'coupure')
  on conflict (architect_id, sorte, valeur_cle) do nothing;
do $$
begin
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai zorglub architectes')) = 3, 'une fois chacune';
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai marque')) = 0, 'rien pour une fiche marquée';
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai avec email')) = 1, 'pas d''e-mail proposé à une fiche qui en a un';
  assert (select etat from public.architectes_propositions where sorte = 'site' and architect_id = pg_temp.id('essai zorglub architectes')) = 'a_verifier';
  assert (select valeur_cle from public.architectes_propositions where sorte = 'telephone' and architect_id = pg_temp.id('essai zorglub architectes')) = '0260001234';
  -- Une page interdite, une raison mal formée, un numéro mal formé : refusés par la base.
  assert pg_temp.erreur($q$insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values (pg_temp.id('essai zorglub architectes'), 'email', 'x@y.example', 'https://www.local.ch/fr/d/x', 'nom_absent')$q$) like '23514%';
  assert pg_temp.erreur($q$insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values (pg_temp.id('essai zorglub architectes'), 'email', 'x@y.example', 'https://tel.search.ch/x', 'nom_absent')$q$) like '23514%';
  assert pg_temp.erreur($q$insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values (pg_temp.id('essai zorglub architectes'), 'site', 'https://architectes.ch/', 'https://exemple.example/', 'non_verifie')$q$) like '23514%';
  assert pg_temp.erreur($q$insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values (pg_temp.id('essai zorglub architectes'), 'email', 'x@y.example', 'https://a.example/', 'Pas un code')$q$) like '23514%';
  assert pg_temp.erreur($q$insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values (pg_temp.id('essai zorglub architectes'), 'telephone', '+41 26 000 99 99', 'https://a.example/', 'coupure')$q$) like '23514%';
end $$;
reset role;

-- Un membre lit, n'écrit pas ; anon ne lit rien.
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e1"}', true);
do $$
begin
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai zorglub architectes')) = 3, 'le membre lit';
  assert pg_temp.erreur($q$insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values (pg_temp.id('essai zorglub architectes'), 'email', 'x@y.example', 'https://a.example/', 'nom_absent')$q$) like '42501%';
  assert pg_temp.erreur($q$update public.architectes_propositions set etat = 'gardee'$q$) like '42501%';
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e2"}', true);
do $$
begin
  assert (select count(*) from public.architectes_propositions) = 0, 'hors équipe : rien';
  assert pg_temp.erreur(format($q$select public.architectes_proposition_garder(%L)$q$, gen_random_uuid())) like '42501%', 'hors équipe : refusé';
end $$;
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
do $$
begin
  assert pg_temp.erreur($q$select count(*) from public.architectes_propositions$q$) like '42501%', 'anon : rien';
end $$;
reset role;

-- =====================================================================================================================
-- 4. Garder, écarter.
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e1"}', true);
create temp table t_p on commit drop as select id, sorte from public.architectes_propositions where architect_id = pg_temp.id('essai zorglub architectes');
do $$
declare
  v_email uuid := (select id from t_p where sorte = 'email');
  v_tel uuid := (select id from t_p where sorte = 'telephone');
  v_site uuid := (select id from t_p where sorte = 'site');
  f public.architects;
begin
  perform public.architectes_proposition_garder(v_email);
  select * into f from public.architects where id = pg_temp.id('essai zorglub architectes');
  assert f.email = 'Info@Zorglub.example' and f.email_source_url = 'https://annuaire.example.org/z' and f.email_confidence = 'gardee', 'e-mail gardé';
  assert (select etat = 'gardee' and decide_par = '00000000-0000-4000-8000-0000000000e1' and decide_le is not null from public.architectes_propositions where id = v_email), 'qui et quand';
  assert pg_temp.erreur(format($q$select public.architectes_proposition_garder(%L)$q$, v_email)) like '55000%', 'pas deux fois';
  perform public.architectes_proposition_garder(v_site);
  select * into f from public.architects where id = pg_temp.id('essai zorglub architectes');
  assert f.website = 'https://www.zorglub.example/' and f.website_provenance = 'manuel', 'site gardé, provenance manuel';
  perform public.architectes_proposition_ecarter(v_tel);
  assert (select etat from public.architectes_propositions where id = v_tel) = 'ecartee';
  assert pg_temp.erreur(format($q$select public.architectes_proposition_garder(%L)$q$, v_tel)) like '55000%', 'une écartée ne se garde plus';
  assert (select phone from public.architects where id = pg_temp.id('essai zorglub architectes')) is null;
end $$;
reset role;
-- Une écartée ne revient pas ; une fiche qui reçoit la coordonnée, ou la marque, perd ses propositions « à vérifier ».
set local role service_role;
select pg_temp.serveur();
insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values
  (pg_temp.id('essai zorglub architectes'), 'telephone', '026 000 12 34', 'https://encore.example.org/', 'coupure')
  on conflict (architect_id, sorte, valeur_cle) do nothing;
insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values
  (pg_temp.id('essai zorglub architectes'), 'telephone', '026 000 77 77', 'https://encore.example.org/', 'coupure');
do $$
begin
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai zorglub architectes') and sorte = 'telephone') = 2;
  assert (select etat from public.architectes_propositions where valeur_cle = '0260001234' and architect_id = pg_temp.id('essai zorglub architectes')) = 'ecartee', 'l''écartée ne revient pas';
end $$;
reset role;
update public.architects set phone = '026 000 88 88' where name_key = 'essai zorglub architectes';
update public.architects set ne_plus_contacter = true, ne_plus_contacter_le = now() where name_key = 'essai avec email';
do $$
begin
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai zorglub architectes') and etat = 'a_verifier') = 0, 'le téléphone saisi retire la proposition';
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai zorglub architectes')) = 3, 'les décisions restent';
  assert (select count(*) from public.architectes_propositions where architect_id = pg_temp.id('essai avec email')) = 0, 'la marque retire tout';
end $$;
-- « Garder » refusé pour une fiche qui a déjà la coordonnée, ou marquée.
set local role service_role;
select pg_temp.serveur();
insert into public.architectes_propositions (architect_id, sorte, valeur, source_url, raison) values
  (pg_temp.id('essai zorglub architectes'), 'telephone', '026 000 11 11', 'https://encore.example.org/', 'coupure');
reset role;
do $$
begin
  -- Le déclencheur l'a ignorée : la fiche a déjà un téléphone.
  assert (select count(*) from public.architectes_propositions where valeur_cle = '0260001111') = 0;
end $$;

-- =====================================================================================================================
-- 4 ter. La recherche complète : « complete » réservée sur le plafond comme une recherche payante ; le dossier par fiche.
reset role;
update public.app_settings set coordonnees_budget_usd = 5 where id;
insert into public.architects (name, name_key, address, nature) values ('[Essai] Complet', 'essai complet', '1700 Fribourg', 'bureau');
set local role service_role;
select pg_temp.serveur();
create temp table t_c on commit drop as select public.coordonnees_reserver(pg_temp.id('essai complet'), 1.79, 'complete', '[Essai] modèle', array['email', 'telephone']) as r;
do $$
declare
  v jsonb := (select r from t_c);
  l public.architectes_recherches;
begin
  assert (v->>'accorde')::boolean, 'complete accordée : ' || v::text;
  select * into l from public.architectes_recherches where id = (v->>'recherche_id')::uuid;
  assert l.declenchee_par = 'complete' and l.cout_reserve_usd = 1.79;
  assert pg_temp.erreur($q$select public.coordonnees_reserver(pg_temp.id('essai complet'), 1, 'inconnu', 'x', array['email'])$q$) like '22023%', 'un déclencheur inconnu refusé';
  -- Le solde : coût réel, plus bas que la réserve ; la ligne compte comme une recherche payante dans le plafond.
  perform public.coordonnees_solder(l.id, 'trouve', 0.42, 60000, 3000, 3, null, null, true, true, false, null);
  assert (select cout_usd from public.architectes_recherches where id = l.id) = 0.42;
  assert (public.coordonnees_budget()->>'recherches')::int >= 1;
  insert into public.architectes_dossiers (architect_id, recherche_id, cout_usd, rapport, sources)
    values (pg_temp.id('essai complet'), l.id, 0.42, '{"version": 1, "registre": {}, "bureau": {}}'::jsonb, array['https://www.exemple.example/']);
  assert pg_temp.erreur($q$insert into public.architectes_dossiers (architect_id, rapport) values (pg_temp.id('essai complet'), '[1]'::jsonb)$q$) like '23514%', 'un rapport qui n''est pas un objet refusé';
  assert pg_temp.erreur($q$insert into public.architectes_dossiers (architect_id, rapport, cout_usd) values (pg_temp.id('essai complet'), '{}'::jsonb, 101)$q$) like '23514%', 'un coût hors bornes refusé';
end $$;
reset role;
do $$
begin
  assert (select relrowsecurity from pg_class where oid = 'public.architectes_dossiers'::regclass), 'RLS';
  assert not has_table_privilege('anon', 'public.architectes_dossiers', 'select'), 'rien pour anon';
  assert has_table_privilege('authenticated', 'public.architectes_dossiers', 'select');
  assert not has_table_privilege('authenticated', 'public.architectes_dossiers', 'insert'), 'l''équipe n''écrit pas la table';
end $$;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e1"}', true);
do $$
begin
  assert (select count(*) from public.architectes_dossiers where architect_id = pg_temp.id('essai complet')) = 1, 'le membre lit';
  assert pg_temp.erreur($q$insert into public.architectes_dossiers (architect_id, rapport) values (pg_temp.id('essai complet'), '{}'::jsonb)$q$) like '42501%';
end $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated","sub":"00000000-0000-4000-8000-0000000000e2"}', true);
do $$
begin
  assert (select count(*) from public.architectes_dossiers) = 0, 'hors équipe : rien';
end $$;
reset role;

-- =====================================================================================================================
-- 5. Les vraies fiches.
delete from public.architects where name_key like 'essai %';
do $$
begin
  assert (select n from t_avant) = (select count(*) from public.architects), 'même nombre de fiches';
  assert (select empreinte from t_avant) = (select md5(coalesce(string_agg(a::text, '|' order by a.id), '')) from public.architects a), 'mêmes fiches';
end $$;

rollback;
\echo 'propositions_de_coordonnees : tous les essais passent'
