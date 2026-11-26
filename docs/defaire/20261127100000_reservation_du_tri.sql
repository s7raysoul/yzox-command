-- Défaire la migration 20261127100000_reservation_du_tri, en une seule transaction :
--   1. public.analyse_reserver et public.analyse_rendre sont retirées (le code publié avec elles retombe alors sur le tri
--      d'avant : la base répond « fonction introuvable », PGRST202 ou 42883, et le tri lit la vue projects_to_analyze, avec
--      la règle « qui cède à qui » entre collectes, uneAutreCollecteTrie).
--   2. public.analyse_reservations est retirée, avec ses lignes : des réservations en cours, rien d'autre (aucun avis, aucune
--      analyse n'y vit). Un tri en route à ce moment-là échoue à sa prise suivante ou à la fin (analyse_rendre introuvable) ;
--      ce qu'il n'a pas trié reste sans analyse et sera repris à la collecte suivante.
--   3. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : la vue projects_to_analyze, les analyses, les notes et price_items ne sont pas touchées.
-- Ordre : de préférence hors d'une collecte (05:00 à 07:00 UTC le matin, ou une collecte lancée à la main), après avoir
-- remis le code d'avant si c'est lui qui est en cause ; le code publié avec la migration sait faire sans elle.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261127100000_reservation_du_tri.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261127100000_reservation_du_tri.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien (les fonctions, la table et
-- la ligne d'historique sont déjà absentes).

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop function if exists public.analyse_reserver(uuid, integer, text[]);
drop function if exists public.analyse_rendre(uuid, uuid[]);

-- 2.
drop table if exists public.analyse_reservations;

-- 3.
delete from supabase_migrations.schema_migrations where version = '20261127100000';

notify pgrst, 'reload schema';

commit;
