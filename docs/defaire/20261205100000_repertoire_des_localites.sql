-- Défaire la migration 20261205100000_repertoire_des_localites, en une seule transaction :
--   1. Les lignes du répertoire officiel des localités (état du 1.12.2026) quittent npa_localites. Elles se rechargent en
--      repassant la migration ; aucune saisie n'y vit.
--   2. Les colonnes part_adresses et etat_du de npa_localites sont retirées.
--   3. public.architectes_canton_recalculer() : les bureaux dont le canton venait de l'adresse le perdent (il ne se déduit
--      plus de rien) ; un canton donné à la main (« main ») reste.
--   4. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : la table npa_localites, les colonnes et fonctions de 20261204100000, les notes, price_items et
-- public.file_commune() restent. Le code n'a pas à être remis avant : il ne lit pas ces colonnes.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261205100000_repertoire_des_localites.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261205100000_repertoire_des_localites.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
delete from public.npa_localites
where source = 'swisstopo, Répertoire officiel des localités (ortschaftenverzeichnis_plz_2056.csv.zip), état du 1.12.2026';

-- 2.
alter table public.npa_localites
  drop column if exists part_adresses,
  drop column if exists etat_du;

-- 3.
select public.architectes_canton_recalculer();

-- 4.
delete from supabase_migrations.schema_migrations where version = '20261205100000';

notify pgrst, 'reload schema';

commit;
