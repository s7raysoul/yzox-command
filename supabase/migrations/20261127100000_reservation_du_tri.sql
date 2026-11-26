-- La réservation du tri (20261127100000) : un avis n'est envoyé à l'IA que par une seule tâche à la fois.
--
-- Jusqu'ici, le tri d'une collecte (src/analysis/analyze.ts, analyzePending) lisait la vue projects_to_analyze (tout avis
-- sans analyse) : deux collectes de la même source en même temps recevaient les mêmes avis, et l'IA était payée deux fois.
-- La règle « qui cède à qui » du code (src/jobs/run.ts, uneAutreCollecteTrie) vaut pour la tâche, pas pour l'avis, et
-- laisse deux trous (docs/deploiement.md, v4.2) : une collecte du matin qui démarre pendant le tri d'une collecte à la
-- demande (le matin ne cède jamais : les deux trient) ; une collecte qui cède à une autre qui a déjà fini son tri (ses
-- avis neufs attendent la collecte suivante). Ici, chaque avis se réserve avant l'appel à l'IA.
--
-- 1. public.analyse_reservations : une ligne par avis réservé (clé primaire sur l'avis : un avis, une tâche au plus). La
--    tâche est l'identifiant de la tâche de fond (jobs.id), ou un identifiant tiré au hasard pour un passage sans tâche
--    (pnpm analyze) : pas de clé étrangère vers jobs. L'avis supprimé emporte sa réservation (cascade).
--    Ni l'équipe ni anon n'y ont accès (RLS sans règle, droits retirés) ; la clé de service seule, sans truncate.
--
-- 2. public.analyse_reserver(p_tache, p_limite, p_sources) : réserve pour la tâche p_tache au plus p_limite avis à trier,
--    et les rend (lignes de projects, comme la vue). Les mêmes avis que la vue, dans le même ordre : sans analyse, de la
--    source demandée (p_sources nul : toutes ; un tableau vide : aucune), du plus récent au plus ancien (published_on
--    desc nulls last, puis l'identifiant pour un ordre stable) ; seulement ceux que personne ne tient, la tâche elle-même
--    comprise : une tâche reçoit chaque avis une fois au plus (un avis dont l'appel à l'IA a échoué sans rien enregistrer
--    n'est pas repris dans le même passage : il l'est au passage suivant, après analyse_rendre ou l'expiration, comme le dit
--    déjà analyze.ts).
--    - Prise atomique : les appels passent un par un (verrou consultatif de la transaction, clés 7322 et 1 ; la file
--      commune tient 7320, la bibliothèque de prix 7321). Après le verrou, chaque instruction de la fonction voit tout ce
--      que l'appel d'avant a écrit (nouvel instantané à chaque instruction) : deux appels ne rendent jamais le même avis.
--      « on conflict do nothing » en plus, par prudence. Un appel attend un autre 5 s au plus (lock_timeout), puis
--      renonce : erreur 55P03, rien de réservé. En pratique un appel dure quelques millisecondes.
--    - L'expiration : 15 minutes après la prise (la coupure d'une fonction de fond chez l'hébergeur, LIMITE_HEBERGEUR_MS,
--      src/jobs/budget-collecte.ts). Une réservation est prise après le début de sa tâche ; la tâche
--      est coupée au plus tard 15 minutes après son début (son tri s'arrête même à 12 minutes, FIN_DU_TRI_MS) : tant que
--      la tâche vit, ses réservations tiennent ; une tâche coupée ne retient ses avis que jusqu'à 15 minutes après sa
--      dernière prise, jamais pour toujours. L'heure est celle de la base (clock_timestamp, prise sous le verrou).
--    - Le ménage, à chaque appel, sous le verrou : les réservations expirées et celles des avis déjà analysés sont
--      effacées (la table reste de quelques centaines de lignes au plus).
--    - Paramètres : p_tache obligatoire, p_limite de 1 à 1000 (l'API ne rend pas plus de 1000 lignes) ; sinon 22023.
--
-- 3. public.analyse_rendre(p_tache, p_projets) : la tâche rend ses réservations (toutes si p_projets est nul, sinon
--    celles-là seulement) ; jamais celles d'une autre tâche. Rend le nombre rendu. Un avis rendu se reprend tout de suite. À appeler
--    à la fin du tri, qu'il ait fini, manqué de temps ou échoué.
--
-- La réservation tombe-t-elle quand l'analyse est écrite ? Elle devient sans effet : un avis analysé n'est jamais rendu par
-- analyse_reserver, réservé ou non. Aucun déclencheur n'est ajouté sur project_analyses (déjà chargée des déclencheurs des
-- notes, et relecture.ts y écrit aussi) ; la ligne restée est effacée par analyse_rendre à la fin du tri, ou par le ménage
-- du prochain appel. Une analyse retirée (retour en arrière d'une relecture) remet l'avis dans le tri, comme avant.
--
-- Légères (un appel : quelques millisecondes sur la base locale, voir docs/deploiement.md) : ce sont des écritures de la clé
-- de service, pas des lectures lourdes de l'équipe ; elles n'entrent pas dans public.file_commune(), qui ne change pas (le
-- crochet les laisse passer tout de suite).
-- Security invoker, search_path vide, volatiles (l'API les appelle en écriture), la clé de service seule (service_role).
--
-- Compatible avec le code déjà en ligne : il lit encore projects_to_analyze, qui ne change pas, et ignore les réservations
-- (même comportement qu'avant). Le code qui les utilise sait faire sans elles (fonction introuvable : PGRST202 ou 42883,
-- il retombe sur la vue et sur uneAutreCollecteTrie).
-- Aucune donnée, aucune ligne de price_items, aucune fonction de note touchée : pas de recalcul des notes.
-- Essais : supabase/tests/reservation_du_tri.sql, supabase/tests/reservation_du_tri_verrous.sh.
-- Défaire : docs/defaire/20261127100000_reservation_du_tri.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. La table des réservations.

create table public.analyse_reservations (
  project_id uuid primary key references public.projects (id) on delete cascade,
  tache uuid not null,
  prise_le timestamptz not null,
  expire_le timestamptz not null,
  constraint analyse_reservations_expire_apres_prise check (expire_le > prise_le)
);
alter table public.analyse_reservations enable row level security;
revoke all on public.analyse_reservations from public, anon, authenticated;
revoke truncate on public.analyse_reservations from service_role;

comment on table public.analyse_reservations is
  'Les avis réservés par une tâche de tri, avant l''appel à l''IA : un avis, une tâche au plus ; expire seule 15 minutes après la prise (20261127100000). La clé de service seule.';

-- =====================================================================================================================
-- 2. Réserver un lot d'avis à trier.

create function public.analyse_reserver(p_tache uuid, p_limite integer, p_sources text[] default null)
returns setof public.projects
language plpgsql
volatile
security invoker
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_maintenant timestamptz;
  v_ids uuid[];
begin
  if p_tache is null then
    raise exception 'analyse_reserver : la tâche est obligatoire.' using errcode = '22023';
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 1000 then
    raise exception 'analyse_reserver : de 1 à 1000 avis par prise (p_limite = %).', p_limite using errcode = '22023';
  end if;

  -- Un appel à la fois (rendu à la fin de la transaction) ; l'heure se lit après l'attente.
  perform pg_advisory_xact_lock(7322, 1);
  v_maintenant := clock_timestamp();

  -- Le ménage : réservations expirées, ou d'avis déjà analysés (sans effet).
  delete from public.analyse_reservations r
  where r.expire_le <= v_maintenant
     or exists (select 1 from public.project_analyses a where a.project_id = r.project_id);

  -- Les avis que la vue projects_to_analyze rendrait, dans son ordre, sauf ceux qu'une tâche tient (elle-même comprise).
  with choisis as (
    select p.id
    from public.projects p
    where not exists (select 1 from public.project_analyses a where a.project_id = p.id)
      and (p_sources is null or p.source = any (p_sources))
      and not exists (select 1 from public.analyse_reservations r where r.project_id = p.id)
    order by p.published_on desc nulls last, p.id
    limit p_limite
  ), pris as (
    insert into public.analyse_reservations (project_id, tache, prise_le, expire_le)
    select c.id, p_tache, v_maintenant, v_maintenant + interval '15 minutes' from choisis c
    on conflict (project_id) do nothing
    returning project_id
  )
  select coalesce(array_agg(project_id), '{}') into v_ids from pris;

  return query
    select p.*
    from public.projects p
    where p.id = any (v_ids)
      and not exists (select 1 from public.project_analyses a where a.project_id = p.id)
    order by p.published_on desc nulls last, p.id;
end;
$$;

revoke all on function public.analyse_reserver(uuid, integer, text[]) from public, anon, authenticated;
grant execute on function public.analyse_reserver(uuid, integer, text[]) to service_role;

comment on function public.analyse_reserver(uuid, integer, text[]) is
  'Réserve pour la tâche p_tache au plus p_limite avis sans analyse (de p_sources, nul : toutes), que personne ne tient, du plus récent au plus ancien, et les rend ; la réservation expire 15 minutes après la prise (20261127100000). La clé de service seule.';

-- =====================================================================================================================
-- 3. Rendre ses réservations.

create function public.analyse_rendre(p_tache uuid, p_projets uuid[] default null)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
set lock_timeout = '5s'
as $$
declare
  v_rendus integer;
begin
  if p_tache is null then
    raise exception 'analyse_rendre : la tâche est obligatoire.' using errcode = '22023';
  end if;
  delete from public.analyse_reservations r
  where r.tache = p_tache
    and (p_projets is null or r.project_id = any (p_projets));
  get diagnostics v_rendus = row_count;
  return v_rendus;
end;
$$;

revoke all on function public.analyse_rendre(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.analyse_rendre(uuid, uuid[]) to service_role;

comment on function public.analyse_rendre(uuid, uuid[]) is
  'La tâche p_tache rend ses réservations de tri (toutes si p_projets est nul) ; jamais celles d''une autre. Rend le nombre rendu (20261127100000). La clé de service seule.';
