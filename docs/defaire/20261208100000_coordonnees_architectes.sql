-- Défaire la migration 20261208100000_coordonnees_architectes, en une seule transaction :
--   1. Les fonctions coordonnees_a_chercher, regler_budget_coordonnees et coordonnees_budget sont retirées.
--   2. La table architectes_recherches (le registre) est retirée, AVEC SES LIGNES : l'historique des recherches et de leur
--      coût est perdu. Le relever avant si besoin : select * from public.architectes_recherches order by cherche_le;
--   3. Les colonnes coordonnees_budget_usd, coordonnees_budget_change_le, coordonnees_budget_change_par de app_settings
--      sont retirées (le plafond est perdu ; il se refixe après réapplication).
--   4. Les colonnes phone_source_url et phone_confidence de architects sont retirées ; les téléphones trouvés restent dans
--      architects.phone. Les commentaires d'email_checked_at et email_search_failed_at sont retirés.
--   5. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : 20261207100000 et les précédentes, les notes, price_items et public.file_commune() restent.
-- Ordre : remettre d'abord le code d'avant s'il appelle ces fonctions ou écrit ces colonnes ; puis ce script ; puis, si
-- besoin, docs/defaire/20261207100000_architectes_personnes.sql.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261208100000_coordonnees_architectes.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261208100000_coordonnees_architectes.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop function if exists public.coordonnees_a_chercher(integer, integer, integer);
drop function if exists public.regler_budget_coordonnees(numeric, uuid);
drop function if exists public.coordonnees_budget();

-- 2.
drop table if exists public.architectes_recherches;

-- 3.
alter table public.app_settings
  drop column if exists coordonnees_budget_usd,
  drop column if exists coordonnees_budget_change_le,
  drop column if exists coordonnees_budget_change_par;

-- 4.
alter table public.architects
  drop column if exists phone_source_url,
  drop column if exists phone_confidence;
comment on column public.architects.email_checked_at is null;
comment on column public.architects.email_search_failed_at is null;

-- 5.
delete from supabase_migrations.schema_migrations where version = '20261208100000';

notify pgrst, 'reload schema';

commit;
