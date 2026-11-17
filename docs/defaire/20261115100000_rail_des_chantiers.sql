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
-- ORDRE OBLIGATOIRE : le lot 1c (docs/defaire/20261115110000_lignes_du_rail.sql) se défait AVANT ce script ; lancé alors que
-- le lot 1c est encore en place, ce script s'arrête sur une erreur claire, sans rien changer.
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

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115100000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115100000') then
    raise exception 'une migration plus récente que 20261115100000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115100000') then
    raise exception '20261115100000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

-- Le lot 1c doit être défait d'abord : sinon ce script retirerait des fonctions que ses fonctions appellent encore.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261115110000')
     or to_regprocedure('public.titre_court(text, text)') is not null then
    raise exception 'Défaites d''abord le lot 1c : docs/defaire/20261115110000_lignes_du_rail.sql, puis relancez ce script.';
  end if;
end;
$$;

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
