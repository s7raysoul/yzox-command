-- Horloge d'essai : rejouer les tests SQL à une heure choisie (minuit, changement d'heure, fin de mois…), sur une COPIE
-- JETABLE seulement, jamais sur la base partagée ni en ligne. pg_catalog est propre à chaque base : now() et
-- clock_timestamp() ne changent que dans la copie. current_date ne se règle pas : les tests ne s'en servent plus (ils
-- prennent le jour de Zurich, (now() at time zone 'Europe/Zurich')::date).
--
--   1. copie :   docker exec supabase_db_yzox-command sh -c "pg_dump -U supabase_admin -d postgres -Fc -f /tmp/c.dump \
--                  && psql -U supabase_admin -d postgres -c 'create database essai_heure' -c 'alter database essai_heure owner to postgres' \
--                  && pg_restore -U supabase_admin -d essai_heure /tmp/c.dump; rm -f /tmp/c.dump"
--   2. horloge : docker exec -i supabase_db_yzox-command psql -U supabase_admin -d essai_heure < supabase/tests/outils/horloge_essai.sql
--   3. statistiques (sans elles, les essais de temps échouent sur une copie restaurée) :
--                docker exec -i supabase_db_yzox-command psql -U supabase_admin -d essai_heure -c 'analyze'
--   4. l'heure : docker exec -i supabase_db_yzox-command psql -U supabase_admin -d postgres \
--                  -c "alter database essai_heure set essai.maintenant = '2026-11-18 00:15:00 Europe/Zurich'"
--   5. les tests, avec -d essai_heure (et les essais à deux sessions avec essai_heure en argument) ; puis
--                drop database essai_heure.
--
-- Rejoué le 17.11.2026 à 00 h 15, 12 h 00 et 23 h 45 (Zurich), et au jour du passage à l'heure d'hiver : tout passe. Une
-- date à plusieurs semaines fait échouer les tests qui comptent de vraies lignes locales (avis « nouveaux » dans une
-- fenêtre) : ce n'est pas une fragilité d'heure.
set allow_system_table_mods = on;
create or replace function pg_catalog.now() returns timestamptz language sql stable parallel safe
  as $$ select coalesce(nullif(pg_catalog.current_setting('essai.maintenant', true), '')::timestamptz, pg_catalog.transaction_timestamp()) $$;
create or replace function pg_catalog.clock_timestamp() returns timestamptz language sql volatile parallel safe
  as $$ select coalesce(nullif(pg_catalog.current_setting('essai.maintenant', true), '')::timestamptz, pg_catalog.transaction_timestamp())
         + (pg_catalog.timeofday()::timestamptz - pg_catalog.transaction_timestamp()) $$;
