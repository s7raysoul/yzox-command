-- Défaire la migration 20261204100000_architectes_canton, en une seule transaction :
--   1. Les fonctions architectes_canton_recalculer, architectes_chercher et architecte_ajouter sont retirées.
--   2. Les déclencheurs architects_canton et architects_origine, et leurs fonctions, sont retirés.
--   3. Les colonnes canton, canton_source, origine, ajoute_par, ajoute_le de architects sont retirées, avec leurs contrôles
--      et leurs index. LES BUREAUX AJOUTÉS À LA MAIN RESTENT (lignes, nom, adresse, e-mail, notes, chantiers reliés) mais
--      perdent la marque « ajouté à la main », leur auteur et la date, et tous les bureaux perdent leur canton. Les relever
--      avant si besoin :
--        select id, name, canton, canton_source, origine, ajoute_par, ajoute_le from public.architects
--        where origine <> 'avis' or canton is not null;
--   4. La table npa_localites (le répertoire des localités) est retirée, AVEC SES LIGNES (elles se réimportent du
--      répertoire officiel), puis canton_de_adresse et cantons_suisses.
--   5. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : les autres colonnes et règles d'accès de architects, architect_overview, recherche_generale, les notes,
-- price_items et public.file_commune() ne sont pas touchés.
-- Ordre : remettre d'abord le code d'avant s'il appelle ces fonctions ou lit ces colonnes (sinon l'écran Architectes répond
-- « fonction introuvable », PGRST202 ou 42883, ou « colonne inconnue », 42703) ; puis ce script.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261204100000_architectes_canton.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261204100000_architectes_canton.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien (tout est déjà absent).

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop function if exists public.architectes_canton_recalculer();
drop function if exists public.architectes_chercher(text, text, text, text, integer, integer);
drop function if exists public.architecte_ajouter(text, text, text, text, text, text, text, text);

-- 2.
drop trigger if exists architects_canton on public.architects;
drop trigger if exists architects_origine on public.architects;
drop function if exists public.architects_canton();
drop function if exists public.architects_origine();

-- 3. (les contrôles et index de ces colonnes partent avec elles)
alter table public.architects
  drop column if exists canton,
  drop column if exists canton_source,
  drop column if exists origine,
  drop column if exists ajoute_par,
  drop column if exists ajoute_le;

-- 4.
drop table if exists public.npa_localites;
drop function if exists public.canton_de_adresse(text);
drop function if exists public.cantons_suisses();

-- 5.
delete from supabase_migrations.schema_migrations where version = '20261204100000';

notify pgrst, 'reload schema';

commit;
