-- Défaire la migration 20261115100000_rail_des_chantiers (v4.0, lot 1b), en une seule transaction : retrait des neuf
-- fonctions (recherche_generale, chantiers_chiffres, chantiers_page, chantiers_rail, rail_jours_delai_passe, jour_ou_nul,
-- rail_fin_suivie, localite_adresse, cle_texte), des deux colonnes calculées (projects.cle_recherche,
-- project_analyses.cle_resume), des colonnes companies.short_name et offer_drafts.sent_via, puis de la ligne de la migration
-- dans supabase_migrations.schema_migrations.
-- Aucune autre table, fonction ni vue n'avait changé.
--
-- Ce qui se perd : les noms courts saisis (l'application les déduit alors du nom) et le moyen d'envoi noté sur les
-- brouillons partis depuis la mise en ligne (les envois eux-mêmes, leur date et leur suivi restent).
--
-- Quand : seulement APRÈS avoir republié le code d'avant la v4.0 (docs/deploiement.md, « Défaire ») ; dans l'autre ordre, le
-- code de la v4.0 appelle des fonctions qui n'existent plus (PGRST202) et lit des colonnes absentes.
--
-- Comment : en ligne, le fichier entier dans SQL Editor de Supabase, en une seule exécution ; ou par psql, arrêté à la
-- première erreur :
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115100000_rail_des_chantiers.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115100000_rail_des_chantiers.sql
--
-- Aucune méta-commande psql : SQL Editor envoie tout le texte au serveur, qui les refuse. Le fichier est hors de
-- supabase/migrations, que db push lirait. Une erreur annule tout ; passé une deuxième fois, il ne change rien (chaque
-- retrait vérifie d'abord que l'objet existe).

begin;

drop function if exists public.recherche_generale(text, integer);
drop function if exists public.chantiers_chiffres(uuid[]);
drop function if exists public.chantiers_page(uuid[], text, integer, integer);
drop function if exists public.chantiers_rail(uuid[]);
drop function if exists public.rail_jours_delai_passe();
drop function if exists public.jour_ou_nul(text);
drop function if exists public.rail_fin_suivie(text, timestamptz, date, date, timestamptz);
drop function if exists public.localite_adresse(text);

-- Les colonnes calculées appellent cle_texte : elles partent avant la fonction.
alter table public.projects drop column if exists cle_recherche;
alter table public.project_analyses drop column if exists cle_resume;
drop function if exists public.cle_texte(text);

alter table public.offer_drafts drop column if exists sent_via;
alter table public.companies drop column if exists short_name;

delete from supabase_migrations.schema_migrations where version = '20261115100000';

commit;
