-- L'écran Chantiers en une lecture (20261122100000) : son premier affichage lisait jusqu'à sept lectures lourdes, l'une
-- après l'autre (Nouveau avec les nombres du jour, puis chaque étape de Gardé à Signé qui n'est pas vide, les nombres par
-- entreprise en « Toutes », les décomptes du jour de la coque) ; la base de production n'en sert qu'environ une par seconde,
-- chacune avec son aller-retour entre l'hébergeur et la base. public.chantiers_ecran les rend en un seul appel, où le rail
-- des chantiers est calculé une seule fois (comme public.accueil pour l'écran Aujourd'hui, 20261119100000), puis chaque
-- partie en est tirée par la fonction qui la calcule déjà (chantiers_page_sur, day_counts). Chaque clé rend exactement ce
-- que rendait l'appel qu'elle remplace (essai : supabase/tests/chantiers_ecran.sql).
--
-- 1. public.chantiers_ecran(p_companies, p_limite, p_apres, p_note_min, p_apres_cle, p_limite_etapes, p_par_entreprise,
--    p_decomptes, p_decomptes_entreprise, p_depuis) : la forme exacte de sa réponse est dite en tête de la fonction.
-- 2. public.file_commune() : la même, avec chantiers_ecran dans sa liste (une lecture lourde passe par la file commune).
--
-- Les fonctions d'avant ne changent pas (les pages suivantes de Chantiers, Chercher, les Statistiques, le récapitulatif du
-- matin et la pastille les appellent). Aucune table, aucune donnée touchée ; aucune note touchée (pas de recalcul). La
-- fonction nouvelle : security invoker, search_path vide, stable, exécutée par authenticated et service_role seulement,
-- comme accueil. Défaire : docs/defaire/20261122100000_chantiers_en_une_lecture.sql.

-- Le crochet de l'API est remplacé : attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que
-- de bloquer les requêtes.
set local lock_timeout = '5s';

create function public.chantiers_ecran(p_companies uuid[] default null, p_limite integer default 50, p_apres integer default 0,
  p_note_min integer default null, p_apres_cle text default null, p_limite_etapes integer default 300,
  p_par_entreprise boolean default false, p_decomptes boolean default false, p_decomptes_entreprise uuid default null,
  p_depuis timestamp with time zone default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
-- 20261122100000 : ce que l'écran Chantiers lisait en plusieurs appels, en une lecture : le rail des chantiers est calculé
-- une seule fois (pour le choix p_companies, et pour chaque entreprise active quand p_companies est nul et p_par_entreprise
-- vrai), puis chaque partie en est tirée par les fonctions des appels d'avant. Chaque clé rend exactement ce que rendait
-- l'appel qu'elle remplace (essai : supabase/tests/chantiers_ecran.sql) :
--   jour            date (AAAA-MM-JJ), le jour de Zurich du calcul.
--   nouveau         jsonb : chantiers_page(p_companies, 'nouveau', p_limite, p_apres, p_note_min, p_chiffres => true,
--                   p_depuis => p_depuis, p_apres_cle => p_apres_cle), nombres compris (ce que lit lancerChantiers en
--                   premier). Une clé de suite illisible ou d'une autre liste lève 22023, comme chantiers_page, avant tout
--                   calcul du rail.
--   sans_filtre     jsonb : avec une note minimale, chantiers_chiffres(p_companies, null, p_depuis) (les nombres sans
--                   filtre) ; null sans note minimale (ceux de nouveau sont déjà sans filtre).
--   etapes          jsonb : { garde, contacte, devis, signe } : chacune chantiers_page(p_companies, étape, p_limite_etapes,
--                   0, p_chiffres => false, p_depuis => p_depuis), ou null quand nouveau -> chiffres -> etapes la dit
--                   vide (la règle de lancerChantiers, « une étape vide n'est pas lue »).
--   par_entreprise  jsonb : chantiers_chiffres_par_entreprise(null, p_depuis) ({ "<id de l'entreprise>": nombres } pour
--                   chaque entreprise active), quand p_companies est nul et p_par_entreprise vrai ; null sinon (rien
--                   n'est calculé pour lui).
--   day_counts      jsonb : day_counts(jour, p_decomptes_entreprise) quand p_decomptes est vrai (les décomptes de la coque :
--                   p_decomptes_entreprise est l'entreprise choisie sur l'appareil, nulle pour toutes, qui peut différer
--                   de celle de la page, ?entreprise=) ; null sinon (rien n'est calculé pour eux).
-- Les nombres par entreprise et les décomptes ne sont calculés que sur demande (p_par_entreprise, p_decomptes : faux par
-- défaut).
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_actives uuid[];
  v_n integer;
  v_rail public.ligne_du_rail[];
  v_l text;
  v_nouveau jsonb;
  v_sans_filtre jsonb;
  v_etapes jsonb := '{}'::jsonb;
  v_par jsonb;
begin
  if p_limite_etapes is null or p_limite_etapes not between 0 and 500 then
    raise exception 'chantiers_ecran : de 0 à 500 lignes par étape' using errcode = '22023';
  end if;
  if p_par_entreprise is null or p_decomptes is null then
    raise exception 'chantiers_ecran : par_entreprise et decomptes vrais ou faux' using errcode = '22023';
  end if;
  -- Avec une clé de suite, les réglages de Nouveau sont vérifiés d'abord, sur un rail vide (environ 6 ms, aucun calcul du
  -- rail) : une clé refusée (22023 : une page gardée d'avant, une autre liste) l'est avant que le rail ne soit lu, comme par
  -- chantiers_page. Sans clé, les mêmes contrôles sont faits par la lecture de Nouveau, plus bas.
  if p_apres_cle is not null then
    perform public.chantiers_page_sur('{}'::public.ligne_du_rail[], p_companies, 'nouveau', p_limite, p_apres, p_note_min, null,
      false, p_depuis, p_apres_cle);
  end if;

  if p_companies is null and p_par_entreprise then
    v_actives := array(select c.id from public.companies c where c.is_active order by c.id);
    v_par := '{}'::jsonb;
  end if;

  for v_n, v_rail in
    with r as materialized (
      select x.choix, x.ligne from public.chantiers_rail_choix(true, p_companies, v_actives, null, null, false, p_depuis) x
    ),
    choix as (
      select 0 as n
      union all
      select g from generate_series(1, coalesce(cardinality(v_actives), 0)) g
    )
    select ch.n, coalesce(array_agg(r.ligne) filter (where r.choix is not null), '{}'::public.ligne_du_rail[])
    from choix ch left join r on r.choix = ch.n
    group by ch.n
    order by ch.n
  loop
    if v_n = 0 then
      v_nouveau := public.chantiers_page_sur(v_rail, p_companies, 'nouveau', p_limite, p_apres, p_note_min, null, true, p_depuis,
        p_apres_cle);
      if p_note_min is not null then
        v_sans_filtre := public.chantiers_page_sur(v_rail, p_companies, null, 0, 0, null, null, true, p_depuis) -> 'chiffres';
      end if;
      foreach v_l in array array['garde', 'contacte', 'devis', 'signe'] loop
        v_etapes := v_etapes || jsonb_build_object(v_l,
          case when coalesce((v_nouveau -> 'chiffres' -> 'etapes' ->> v_l)::integer, 0) > 0
            then public.chantiers_page_sur(v_rail, p_companies, v_l, p_limite_etapes, 0, null, null, false, p_depuis) end);
      end loop;
    else
      v_par := v_par || jsonb_build_object(v_actives[v_n]::text,
        public.chantiers_page_sur(v_rail, array[v_actives[v_n]], null, 0, 0, null, null, true, p_depuis) -> 'chiffres');
    end if;
  end loop;

  return jsonb_build_object(
    'jour', v_jour,
    'nouveau', v_nouveau,
    'sans_filtre', v_sans_filtre,
    'etapes', v_etapes,
    'par_entreprise', v_par,
    'day_counts', case when p_decomptes then public.day_counts(v_jour, p_decomptes_entreprise) end);
end;
$function$;

revoke execute on function public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz) from public, anon;
grant execute on function public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz) to authenticated, service_role;

-- La file commune (20261119300000), telle quelle, avec chantiers_ecran dans sa liste. create or replace : la fonction garde
-- ses droits (anon, authenticated, service_role) ; le crochet ne cesse jamais d'exister, l'API ne tombe pas. Aucun
-- rechargement de PostgREST : le crochet est relu à chaque requête.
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
  'La file commune des lectures lourdes (20261119300000 ; chantiers_ecran ajoutée par 20261122100000) : crochet de PostgREST (pgrst.db_pre_request du rôle authenticator). Pour un appel d''une fonction lourde de sa liste, prend le verrou consultatif (7320, 1) jusqu''à la fin de la requête : une seule à la fois, dans l''ordre d''arrivée ; au-delà de 7 s d''attente, HTTP 503 « YZ503 ». Rien pour les autres requêtes. Couper : alter role authenticator reset pgrst.db_pre_request; notify pgrst, ''reload config'';';
