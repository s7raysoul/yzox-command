-- Défaire la migration 20261122100000_chantiers_en_une_lecture, en une seule transaction : public.file_commune() reprend sa
-- définition d'avant (20261119300000, sans chantiers_ecran dans sa liste ; create or replace : le crochet de l'API ne cesse
-- jamais d'exister et garde ses droits, l'API ne tombe pas), puis public.chantiers_ecran est retirée, puis la migration
-- quitte supabase_migrations.schema_migrations. Rien n'est perdu : aucune table, aucune donnée, aucune autre fonction.
-- Ordre : le code qui appelle chantiers_ecran doit être retiré avant (sinon il reçoit « fonction introuvable », PGRST202,
-- et doit retomber sur ses lectures d'avant).
--
--   en ligne : SQL Editor de Supabase, le fichier entier, tel quel, en une seule exécution ; ou
--              psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261122100000_chantiers_en_une_lecture.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261122100000_chantiers_en_une_lecture.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il ne change rien (la même file_commune est
-- reposée, la fonction et la ligne d'historique sont déjà absentes).

begin;

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- 1. La file commune d'avant (20261119300000), telle quelle, d'abord : elle ne nomme plus chantiers_ecran.
create or replace function public.file_commune()
returns void
language plpgsql
-- Sous le rôle de la requête (anon, authenticated, service_role) : le crochet ne lit aucune table.
set search_path = ''
-- L'attente la plus longue, pour le crochet seulement (rendu à la sortie de la fonction : la lecture garde ses réglages).
-- Sous les 8 s de la coupure de l'instruction : la requête renonce avec un code clair (YZ503) plutôt qu'avec 57014.
set lock_timeout = '7s'
as $$
declare
  v_chemin text := current_setting('request.path', true);
  v_nom text;
  v_debut timestamptz;
begin
  -- Toute requête qui n'est pas un appel de fonction : rien (lecture de table, écriture, en-têtes de l'API). Ni une requête
  -- anonyme : anon ne peut exécuter aucune fonction de la liste, et des appels anonymes ne doivent pas pouvoir tenir la file.
  if v_chemin is null or strpos(v_chemin, '/rpc/') = 0 or current_user = 'anon' then
    return;
  end if;
  v_nom := split_part(substr(v_chemin, strpos(v_chemin, '/rpc/') + 5), '/', 1);
  if not (v_nom = any (array[
    'accueil',
    'attestations_a_renouveler',
    'chantiers_chiffres',
    'chantiers_chiffres_par_entreprise',
    'chantiers_page',
    'day_counts',
    'day_gestures',
    'draft_holes',
    'draft_readiness',
    'lettres_et_offres',
    'lettres_et_offres_comptes',
    'map_points',
    'notes_verifier',
    'notes_verifier_tranche',
    'project_overview',
    'recherche_generale',
    'tour_du_jour'
  ])) then
    return;
  end if;

  v_debut := clock_timestamp();
  begin
    perform pg_advisory_xact_lock(7320, 1);
  exception when lock_not_available then
    -- Plus de 7 s d'attente : la base est occupée. HTTP 503 (PostgREST lit le statut dans « detail » et y ajoute de
    -- lui-même Retry-After: 0). Message en ASCII seulement : avec un seul caractère accentué (même écrit é),
    -- PostgREST 14.18 répond 500 « Something went wrong » au lieu de cette erreur (mesuré le 19.11.2026). L'application
    -- reconnaît le code YZ503 et dit elle-même la chose en français.
    raise sqlstate 'PGRST' using
      message = json_build_object(
        'code', 'YZ503',
        'message', 'Base occupee : la lecture n''a pas pu passer dans la file commune.',
        'details', format('%s attendait depuis %s ms.', v_nom, round(extract(epoch from clock_timestamp() - v_debut) * 1000)),
        'hint', 'Reessayer dans un instant.')::text,
      detail = json_build_object('status', 503, 'headers', json_build_object())::text;
  end;
  perform set_config('response.headers',
    json_build_array(json_build_object('x-file-attente-ms', round(extract(epoch from clock_timestamp() - v_debut) * 1000)::text))::text,
    true);
end;
$$;
comment on function public.file_commune() is
  'La file commune des lectures lourdes (20261119300000) : crochet de PostgREST (pgrst.db_pre_request du rôle authenticator). Pour un appel d''une fonction lourde de sa liste, prend le verrou consultatif (7320, 1) jusqu''à la fin de la requête : une seule à la fois, dans l''ordre d''arrivée ; au-delà de 7 s d''attente, HTTP 503 « YZ503 ». Rien pour les autres requêtes. Couper : alter role authenticator reset pgrst.db_pre_request; notify pgrst, ''reload config'';';

-- 2. La lecture de l'écran Chantiers.
drop function if exists public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz);

-- 3. L'historique des migrations.
delete from supabase_migrations.schema_migrations where version = '20261122100000';

commit;
