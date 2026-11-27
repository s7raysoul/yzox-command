-- Défaire la migration 20261129100000_poste_materiel, en une seule transaction :
--   1. Les six fonctions poste_materiel_prix_payes, poste_materiel_de_article, poste_materiel_de_entreprise,
--      poste_materiel_delier, poste_materiel_lier et poste_materiel_rattachement sont retirées.
--   2. La table poste_materiel_liens est retirée, AVEC SES LIGNES : les liens « ce poste utilise cet article » confirmés par
--      le patron sont perdus (ils se refont depuis l'écran ; les relever avant si besoin :
--      select * from public.poste_materiel_liens;). Rien d'autre n'y vit.
--   3. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : price_items (la bibliothèque de prix), les prix d'achat (prix_achat_*), les devis, les notes et
-- public.file_commune() ne sont pas touchés.
-- Ordre : remettre d'abord le code d'avant s'il appelle ces fonctions (sinon « Proposer un prix » et les liens répondent
-- « fonction introuvable », PGRST202 ou 42883) ; puis ce script.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261129100000_poste_materiel.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261129100000_poste_materiel.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien (fonctions, table et ligne
-- d'historique sont déjà absentes).

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop function if exists public.poste_materiel_prix_payes(jsonb);
drop function if exists public.poste_materiel_de_article(text, text, text, text);
drop function if exists public.poste_materiel_de_entreprise(uuid, uuid);
drop function if exists public.poste_materiel_delier(uuid);
drop function if exists public.poste_materiel_lier(uuid, text, text, text, text, numeric);
drop function if exists public.poste_materiel_rattachement(uuid);

-- 2.
drop table if exists public.poste_materiel_liens;

-- 3.
delete from supabase_migrations.schema_migrations where version = '20261129100000';

notify pgrst, 'reload schema';

commit;
