-- Défaire la migration 20261206100000_canton_des_localites, en une seule transaction :
--   1. public.canton_de_adresse reprend la règle de 20261204100000 (corps recopié tel quel) : un numéro postal d'un seul
--      canton, sinon la localité écrite exactement comme dans le répertoire et dans un seul canton ; ni seuil de 95 %, ni
--      comparaison sans parenthèse, ni localité avec des chiffres (« 1000 Lausanne 12 »).
--   2. public.canton_de_adresse_detail est retirée.
--   3. public.architectes_canton_recalculer() : les bureaux qui avaient reçu leur canton par ces règles le perdent ; un
--      canton donné à la main (« main ») reste.
--   4. La migration quitte supabase_migrations.schema_migrations.
-- Rien d'autre : npa_localites et ses lignes, les colonnes et fonctions de 20261204100000 et 20261205100000, les notes,
-- price_items et public.file_commune() restent. Le code n'a pas à être remis avant : il n'appelle pas ces fonctions.
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261206100000_canton_des_localites.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261206100000_canton_des_localites.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien.

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1. (avant de retirer canton_de_adresse_detail, dont la version de 20261206100000 dépend)
create or replace function public.canton_de_adresse(p_adresse text)
returns text
language plpgsql
stable
set search_path = ''
as $$
-- Le canton d'une adresse suisse, lu dans npa_localites, ou null. L'adresse finit par « 1700 Fribourg » (ou « CH-1700
-- Fribourg ») : c'est la forme de 404 adresses sur 408 dans la base locale le 4.12.2026. Un numéro postal d'un seul canton
-- suffit ; s'il en couvre plusieurs, la localité doit trancher (même clé public.cle_texte) ; sinon, null (jamais deviné).
declare
  v_m text[];
  v_npa integer;
  v_cle text;
  v_cantons text[];
begin
  if p_adresse is null then
    return null;
  end if;
  v_m := regexp_match(p_adresse, '(?:^|[\s,])(?:CH-?)?([1-9][0-9]{3})\s+([^,0-9]+?)\s*$', 'i');
  if v_m is null then
    return null;
  end if;
  v_npa := v_m[1]::integer;
  v_cle := public.cle_texte(v_m[2]);
  select array_agg(distinct n.canton) into v_cantons from public.npa_localites n where n.npa = v_npa;
  if cardinality(v_cantons) = 1 then
    return v_cantons[1];
  end if;
  if cardinality(v_cantons) > 1 then
    select array_agg(distinct n.canton) into v_cantons from public.npa_localites n where n.npa = v_npa and n.localite_cle = v_cle;
    if cardinality(v_cantons) = 1 then
      return v_cantons[1];
    end if;
  end if;
  return null;
end;
$$;

comment on function public.canton_de_adresse(text) is
  'Le canton d''une adresse qui finit par « NPA Localité », lu dans npa_localites ; null si le numéro postal est inconnu ou couvre plusieurs cantons sans que la localité tranche (20261204100000).';

-- 2.
drop function if exists public.canton_de_adresse_detail(text);

-- 3.
select public.architectes_canton_recalculer();

-- 4.
delete from supabase_migrations.schema_migrations where version = '20261206100000';

notify pgrst, 'reload schema';

commit;
