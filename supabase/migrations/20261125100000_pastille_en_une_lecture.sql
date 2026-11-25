-- La pastille de l'icône en une lecture (20261125100000). Le nombre posé sur l'icône de l'application est relu à chaque
-- rendu de la mise en page par le serveur, donc après chaque geste : day_counts (les décomptes de toutes les entreprises),
-- puis chantiers_chiffres (depuis minuit à Zurich, toutes les entreprises), puis parfois chantiers_page (la liste
-- nouveaux_du_matin, note 4 ou plus, quand il y a à la fois des avis forts depuis minuit et des appels d'offres forts qui
-- finissent bientôt). Deux à trois lectures lourdes l'une après l'autre, environ 2,5 s en production, qui tiennent la file
-- commune : le 25.11.2026, plus de 90 des quelque 130 lectures lourdes de la journée venaient de la pastille.
-- chantiers_chiffres et chantiers_page calculent chacune le rail de tous les chantiers ouverts pour n'en garder que trois
-- nombres.
--
-- 1. public.pastille(p_jour, p_decomptes) : en un appel, les trois nombres des avis que la pastille lit
--    (lireNombresDeLaPastille de src/today/nombres-du-matin.ts) et, sur demande, les décomptes de toutes les entreprises
--    (day_counts(jour, nul) : ce que la pastille lit de getDayCounts, counts.toutes ?? counts). Le rail n'est calculé que
--    pour les chantiers qui peuvent compter : les avis entrés depuis minuit, et les appels d'offres dont l'heure limite
--    n'est pas passée et qui finissent dans 7 jours (chantiers_rail_partiel sait le faire pour une liste de chantiers,
--    comme pour la ligne d'un seul chantier). La forme exacte de la réponse est dite en tête de la fonction.
-- 2. public.file_commune() : la même, avec pastille dans sa liste (une lecture lourde passe par la file commune) : 19
--    fonctions au lieu de 18.
--
-- Les fonctions d'avant ne changent pas (l'écran Aujourd'hui, Chantiers, l'alerte du matin, le récapitulatif les appellent).
-- Aucune table, aucune donnée touchée ; aucune note touchée (pas de recalcul). La fonction nouvelle : security invoker,
-- search_path vide, stable, plan_cache_mode, exécutée par authenticated et service_role seulement, comme chantiers_ecran.
-- Essai : supabase/tests/pastille.sql. Défaire : docs/defaire/20261125100000_pastille_en_une_lecture.sql.

-- Le crochet de l'API est remplacé : attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que
-- de bloquer les requêtes.
set local lock_timeout = '5s';

create function public.pastille(p_jour date default null, p_decomptes boolean default true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
-- 20261125100000 : ce que la pastille de l'icône lisait en deux ou trois appels, en une lecture. Chaque clé rend exactement
-- ce que la pastille tirait des appels d'avant (essai : supabase/tests/pastille.sql) :
--   jour                      date (AAAA-MM-JJ) : p_jour, sinon le jour de Zurich du calcul.
--   depuis                    instant : minuit à Zurich de ce jour (minuitAZurich), d'où l'on compte les nouveaux avis.
--   nouveaux_forts            entier : les nouveaux avis depuis minuit notés 4 ou 5 (encore dans Nouveau), toutes les
--                             entreprises : nouveaux_du_matin_par_note 4 + 5 de chantiers_chiffres(nul, nul, depuis)
--                             (NombresDeLaPastille.nouveauxForts).
--   fin_proche_forts          entier : les appels d'offres notés 4 ou 5 qui finissent dans 7 jours, encore dans Nouveau :
--                             fin_proche_a_decider_par_note 4 + 5 du même appel (finProcheForts).
--   fin_proche_forts_du_jour  entier : ceux de ces appels d'offres qui sont aussi des nouveaux avis depuis minuit (comptés
--                             une seule fois) : les lignes de chantiers_page(nul, 'nouveaux_du_matin', p_note_min => 4,
--                             p_depuis => depuis) en Nouveau, appel d'offres, fin proche, notées 4 ou plus
--                             (finProcheFortsDuJour ; 0 quand l'un des deux nombres est 0, comme avant : il ne peut pas
--                             en être autrement).
--   day_counts                jsonb : day_counts(jour, nul), les décomptes de toutes les entreprises, quand p_decomptes
--                             est vrai (par défaut) ; null sinon (rien n'est calculé pour eux : l'écran Aujourd'hui les a
--                             déjà, dans la lecture de l'accueil).
-- La pastille : nouveaux_forts + (fin_proche_forts − fin_proche_forts_du_jour) + chosesHorsTri(day_counts) (pastilleDuJour,
-- src/today/nombres-du-matin.ts) ; la règle reste dans l'application.
declare
  v_aujourdhui date := (now() at time zone 'Europe/Zurich')::date;
  v_jour date := coalesce(p_jour, v_aujourdhui);
  v_depuis timestamptz := v_jour::timestamp at time zone 'Europe/Zurich';
  v_projets uuid[];
  v_n record;
begin
  if p_decomptes is null then
    raise exception 'pastille : decomptes vrai ou faux' using errcode = '22023';
  end if;

  -- Les seuls chantiers qui peuvent compter (le rail en garde les mêmes règles, recalculées pour eux) : un nouvel avis
  -- depuis minuit (nouveau_du_matin : avis créé depuis p_depuis) ; un appel d'offres dont l'heure limite n'est pas passée
  -- et dont le dernier jour (jour_limite, la fenêtre du rail) tombe dans les 7 jours (fin_proche : v_jour du rail, le jour
  -- de Zurich du calcul, et non p_jour). Lus sous les règles d'accès de la personne, comme le rail.
  v_projets := array(
    select p.id from public.projects p
    where p.created_at >= v_depuis
       or (p.kind = 'appel_offres' and p.offer_deadline > now() and public.jour_limite(p.offer_deadline) <= v_aujourdhui + 7));

  -- Les trois nombres en un seul passage sur les lignes du rail de ces chantiers, pour toutes les entreprises, sans note
  -- minimale (NOTE_FORTE : 4). Une ligne Nouveau a le rang 1 (etape = 'nouveau') ; nouveau_du_matin n'est vrai que pour
  -- elle ; fin_proche peut l'être aussi pour une ligne Gardé (rang 2), qui ne compte pas.
  select
    count(*) filter (where r.nouveau_du_matin and r.note_tri >= 4) as nouveaux_forts,
    count(*) filter (where r.fin_proche and r.rang = 1 and r.note_tri >= 4) as fin_proche_forts,
    count(*) filter (where r.fin_proche and r.rang = 1 and r.sorte = 'appel_offres' and r.nouveau_du_matin and r.note_tri >= 4)
      as fin_proche_forts_du_jour
  into v_n
  from public.chantiers_rail_partiel(null, v_projets, null, false, v_depuis) r;

  return jsonb_build_object(
    'jour', v_jour,
    'depuis', v_depuis,
    'nouveaux_forts', v_n.nouveaux_forts,
    'fin_proche_forts', v_n.fin_proche_forts,
    'fin_proche_forts_du_jour', v_n.fin_proche_forts_du_jour,
    'day_counts', case when p_decomptes then public.day_counts(v_jour, null) end);
end;
$function$;

revoke execute on function public.pastille(date, boolean) from public, anon;
grant execute on function public.pastille(date, boolean) to authenticated, service_role;

-- La file commune (20261119300000, 20261122100000), telle quelle, avec pastille dans sa liste. create or replace : la
-- fonction garde ses droits (anon, authenticated, service_role) ; le crochet ne cesse jamais d'exister, l'API ne tombe pas.
-- Aucun rechargement de PostgREST : le crochet est relu à chaque requête.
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
    'chantiers_ecran',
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
    'pastille',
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
  'La file commune des lectures lourdes (20261119300000 ; chantiers_ecran ajoutée par 20261122100000, pastille par 20261125100000) : crochet de PostgREST (pgrst.db_pre_request du rôle authenticator). Pour un appel d''une fonction lourde de sa liste, prend le verrou consultatif (7320, 1) jusqu''à la fin de la requête : une seule à la fois, dans l''ordre d''arrivée ; au-delà de 7 s d''attente, HTTP 503 « YZ503 ». Rien pour les autres requêtes. Couper : alter role authenticator reset pgrst.db_pre_request; notify pgrst, ''reload config'';';
