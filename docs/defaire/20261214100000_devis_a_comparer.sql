-- Défaire la migration 20261214100000_devis_a_comparer, en une seule transaction :
--   1. La règle restrictive sur les tâches (« Administrateurs : tâches des devis à comparer ») et les trois règles du seau
--      « devis-recus » sont retirées. Les tâches « devis_recu », effacées plus bas (6), ne restent pas lisibles par l'équipe.
--   2. Le seau « devis-recus » est supprimé s'il est vide. S'il contient des fichiers, il est GARDÉ (un avis le dit) : la base
--      ne peut pas effacer un fichier du stockage, seulement sa fiche. Pour le retirer aussi : vider le seau dans le tableau
--      de bord de Supabase (Storage → devis-recus), puis repasser ce script. Sans ses règles, un seau gardé n'est lisible que
--      par la clé de service.
--   3. Les fonctions (écriture, lecture, plafond, ménage, aides, et celle du déclencheur « devis effacé ») sont retirées.
--   4. Les tables sont retirées, AVEC LEURS LIGNES : les devis reçus lus, leurs comparaisons, les gestes du patron et le
--      registre des dépenses sont perdus. Les prix posés créés par ses gestes restent dans price_items (ils sont à lui ; rien
--      ici n'y touche).
--   5. Les trois colonnes du plafond quittent app_settings.
--   6. L'index « un fichier, une tâche à la fois » est retiré ; les tâches « devis_recu » sont effacées, puis la contrainte
--      des types de tâche reprend sa liste d'avant (sans « devis_recu ») ; les autres tâches ne sont pas touchées.
--   7. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : price_items, les devis, les notes et public.file_commune() ne sont pas touchés.
-- Ordre : remettre d'abord le code d'avant s'il appelle ces fonctions ou crée des tâches « devis_recu » ; puis ce script.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261214100000_devis_a_comparer.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261214100000_devis_a_comparer.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop policy if exists "Administrateurs : tâches des devis à comparer" on public.jobs;
drop policy if exists "Administrateurs : dépôt des devis reçus" on storage.objects;
drop policy if exists "Administrateurs : lecture des devis reçus" on storage.objects;
drop policy if exists "Administrateurs : suppression des devis reçus" on storage.objects;

-- 2.
do $$
declare
  v_fichiers bigint;
begin
  if not exists (select 1 from storage.buckets b where b.id = 'devis-recus') then
    return;
  end if;
  select count(*) into v_fichiers from storage.objects o where o.bucket_id = 'devis-recus';
  if v_fichiers > 0 then
    raise notice 'Le seau « devis-recus » contient % fichier(s) : il est gardé. Le vider (Storage → devis-recus), puis repasser ce script.', v_fichiers;
    return;
  end if;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets b where b.id = 'devis-recus';
end;
$$;

-- 3.
drop function if exists public.devis_recus_prix_par_travail(uuid, text, integer, integer);
drop function if exists public.devis_recus_entreprises_comparees();
drop function if exists public.devis_recus_unite_commune(text);
drop function if exists public.devis_recus_solder(uuid, text, numeric, integer, integer, text, uuid);
drop function if exists public.devis_recus_reserver(text, numeric, text);
drop function if exists public.devis_recus_regler_budget(numeric, uuid);
drop function if exists public.devis_recus_budget();
drop function if exists public.devis_recus_fichiers_orphelins(interval);
drop function if exists public.devis_recus_depenses_relier(uuid[], uuid);
drop function if exists public.devis_recu_retirer(uuid, uuid);
drop function if exists public.devis_recu_comparaison_retirer(uuid, uuid);
drop function if exists public.devis_recu_resume_poser(uuid, jsonb, uuid);
drop function if exists public.devis_recu_relier(uuid, uuid, uuid, uuid, text);
-- La signature d'une version précédente de la migration (essais locaux du 11.12.2026), retirée si elle est restée.
drop function if exists public.devis_recu_relier(uuid, uuid, uuid);
drop function if exists public.devis_recu_geste(uuid, integer, jsonb, uuid);
drop function if exists public.devis_recu_rapprocher(uuid, jsonb, uuid);
drop function if exists public.devis_recus_composition(uuid, jsonb);
drop function if exists public.devis_recus_poste_controle(uuid, text, uuid, text, numeric);
drop function if exists public.devis_recus_nombre_de_mots(text);
drop function if exists public.devis_recus_choix(text, numeric, text, text, uuid, text, numeric, jsonb);
-- Le nom d'une aide d'une version précédente de la migration (essais locaux du 11.12.2026), retirée si elle est restée.
drop function if exists public.devis_recus_poste_refus(uuid, text, uuid);
drop function if exists public.devis_recu_comparaison(uuid, uuid, text, uuid, uuid);
drop function if exists public.devis_recu_enregistrer(jsonb, jsonb, jsonb, uuid);

-- 4. (les contraintes des tables appellent devis_recus_texte_sur et devis_recus_natures : les tables d'abord)
drop table if exists public.devis_recus_depenses;
drop table if exists public.devis_recus_gestes;
drop table if exists public.devis_recus_rapprochements;
drop table if exists public.devis_recus_comparaisons;
drop table if exists public.devis_recus_lignes;
drop table if exists public.devis_recus_chapitres;
drop table if exists public.devis_recus;
drop function if exists public.devis_recus_comparaison_devis_efface();
drop function if exists public.devis_recus_serveur_seulement();
drop function if exists public.devis_recus_auteur(uuid);
drop function if exists public.devis_recus_texte_sur(text, integer);
drop function if exists public.devis_recus_natures();
drop function if exists public.devis_recus_resume_valide(jsonb);

-- 5.
alter table public.app_settings
  drop column if exists devis_recus_budget_change_par,
  drop column if exists devis_recus_budget_change_le,
  drop column if exists devis_recus_budget_usd;

-- 6.
drop index if exists public.jobs_devis_recu_un_fichier_unique;
delete from public.jobs where type = 'devis_recu';
alter table public.jobs drop constraint if exists jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects','digest','estimate','quote','contact','achats'));

-- 7.
delete from supabase_migrations.schema_migrations where version = '20261214100000';

notify pgrst, 'reload schema';

commit;
