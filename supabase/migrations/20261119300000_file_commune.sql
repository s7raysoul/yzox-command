-- La file commune des lectures lourdes (20261119300000). La base de production est le plus petit serveur de Supabase
-- (processeur partagé, 0,5 Go) : une lecture lourde y prend 0,4 à 0,7 s seule, mais plusieurs lancées ensemble s'y
-- effondrent (19.11.2026, 18:12 UTC : 6 chantiers_page et 3 chantiers_chiffres_par_entreprise partis dans les mêmes 30 ms,
-- 2,6 à 4,1 s chacun et trois coupés à 8,6 s). La file de l'application (src/lib/supabase/file-lectures.ts) ne vaut que
-- pour un processus ; sur l'hébergeur, chaque requête a le sien.
--
-- Ici, c'est la base qui fait passer les lectures lourdes une par une, quel que soit le processus qui les demande :
--   - public.file_commune() est le crochet de PostgREST (« pre-request ») : PostgREST l'appelle avant chaque requête de
--     l'API, dans la transaction de la requête, après avoir posé le rôle et les réglages request.* (request.path vaut
--     « /rpc/<nom> » pour un appel de fonction, mesuré sur PostgREST 14.18, la version de la production).
--   - Pour un appel d'une des fonctions lourdes de la liste ci-dessous, il prend le verrou consultatif (7320, 1) jusqu'à la
--     fin de la transaction, donc de la requête : une seule de ces lectures tourne à la fois, les autres attendent, servies
--     dans l'ordre d'arrivée (la file d'attente des verrous de Postgres). Toute autre requête (tables, écritures, autres
--     fonctions, requêtes anonymes) n'attend rien : le crochet rend la main aussitôt (3 à 5 µs mesurés). La connexion
--     (Auth) ne passe pas par PostgREST : elle n'est pas concernée.
--   - L'attente compte à part : le crochet est une instruction à lui, avec sa propre coupure à 8 s ; la lecture qui suit
--     garde ses 8 s entières. Au-delà de 7 s d'attente (lock_timeout du crochet seulement), la requête renonce avec
--     HTTP 503 et le code « YZ503 », sans avoir rien lu ; elle n'a pris aucune place.
--   - Chaque lecture qui est passée par la file reçoit l'en-tête « x-file-attente-ms » : son attente, en millisecondes.
--   - Le verrou est rendu à la fin de la transaction, quoi qu'il arrive : réponse, erreur, coupure à 8 s, connexion perdue.
--     Personne ne peut le garder au-delà d'une requête (aucune transaction de PostgREST ne reste ouverte).
--
-- La liste : les fonctions qui prennent plus d'environ 100 ms seules en production ou qu'on y a vues dépasser 1 s
-- (pg_stat_statements de la production et mesures sur la copie, 19.11.2026). Les lectures courtes (quelques ms) ne sont pas
-- dans la file : elles ne pèsent rien et n'ont pas à attendre derrière une lourde. Ajouter ou retirer une fonction : une
-- migration qui remplace public.file_commune() (create or replace), rien d'autre, pas de rechargement de PostgREST.
--
-- Le réglage : pgrst.db_pre_request sur le rôle authenticator, puis notify pgrst, 'reload config' (envoyé à la fin de la
-- transaction). Couper la file en une commande (SQL Editor) :
--   alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
-- La fonction peut rester : sans le réglage, personne ne l'appelle. L'inverse est interdit : tant que le réglage est posé,
-- retirer ou renommer public.file_commune(), ou lui retirer un droit, fait tomber toute l'API (404, code 42883 ; 401, code
-- 42501 ; mesuré). On coupe toujours d'abord.
--
-- Aucune table, aucune donnée, aucune fonction de note touchée : pas de recalcul. Les fonctions lourdes ne changent pas.
-- Défaire : docs/defaire/20261119300000_file_commune.sql.

create function public.file_commune()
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
-- PostgREST appelle le crochet sous le rôle de la requête : ces trois rôles doivent pouvoir l'exécuter, sinon toute l'API
-- tombe. Personne d'autre.
revoke all on function public.file_commune() from public;
grant execute on function public.file_commune() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.file_commune';
notify pgrst, 'reload config';
