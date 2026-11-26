-- Défaire la migration 20261128100000_prix_achat, en une seule transaction :
--   1. Les trois règles du seau « achats » sont retirées (plus personne de l'équipe n'y dépose, n'y lit, n'y supprime).
--   2. Le seau « achats » est supprimé s'il est vide. S'il contient des fichiers, il est GARDÉ (un avis le dit) : la base
--      ne peut pas effacer un fichier du stockage, seulement sa fiche, et le fichier resterait payé sans être visible. Pour
--      le retirer aussi : vider le seau dans le tableau de bord de Supabase (Storage → achats), puis repasser ce script.
--      Sans ses règles, un seau gardé n'est lisible que par la clé de service.
--   3. Les fonctions prix_achat_articles, prix_achat_retirer et prix_achat_enregistrer sont retirées.
--   4. Les tables prix_achat_lignes puis prix_achat_documents sont retirées, AVEC LEURS LIGNES : les prix d'achat
--      chargés sont perdus. Ils se rechargent depuis la sauvegarde du dossier (prix-fournisseurs-20261126, hors dépôt) ou
--      en redéposant les factures. Rien d'autre n'y vit.
--   5. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : price_items (la bibliothèque de prix), les devis, les notes et public.file_commune() ne sont pas touchés.
-- Ordre : remettre d'abord le code d'avant s'il appelle ces fonctions (sinon l'écran des prix d'achat répond « fonction
-- introuvable », PGRST202 ou 42883) ; puis ce script.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261128100000_prix_achat.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261128100000_prix_achat.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien (règles, seau vide,
-- fonctions, tables et ligne d'historique sont déjà absents).

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1.
drop policy if exists "Équipe : dépôt des pièces d'achat" on storage.objects;
drop policy if exists "Équipe : lecture des pièces d'achat" on storage.objects;
drop policy if exists "Équipe : suppression des pièces d'achat" on storage.objects;

-- 2.
do $$
declare
  v_fichiers bigint;
begin
  if not exists (select 1 from storage.buckets b where b.id = 'achats') then
    return;
  end if;
  select count(*) into v_fichiers from storage.objects o where o.bucket_id = 'achats';
  if v_fichiers > 0 then
    raise notice 'Le seau « achats » contient % fichier(s) : il est gardé. Le vider (Storage → achats), puis repasser ce script.', v_fichiers;
    return;
  end if;
  -- Le stockage refuse une suppression directe sans ce réglage (storage.protect_delete) ; il vaut pour cette transaction.
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.buckets b where b.id = 'achats';
end;
$$;

-- 3.
drop function if exists public.prix_achat_articles(text, text, integer, integer);
drop function if exists public.prix_achat_retirer(uuid);
drop function if exists public.prix_achat_enregistrer(jsonb, jsonb);

-- 4.
drop table if exists public.prix_achat_lignes;
drop table if exists public.prix_achat_documents;

-- 5.
delete from supabase_migrations.schema_migrations where version = '20261128100000';

notify pgrst, 'reload schema';

commit;
