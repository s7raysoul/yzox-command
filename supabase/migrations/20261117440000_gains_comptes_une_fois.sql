-- Lot 7a, Statistiques : les gains comptés une fois, offres déposées comprises (17.11.2026, relevé du designer de
-- « Le résultat » et « C'est signé », branche ce-qui-manque-offre ; décision du patron du 17.11.2026).
--
-- Ce que compte « gagné » : un gain par chantier et par entreprise.
--   - Un envoi (lettre ou offre) compte dès qu'il est parti : envoyé (status « envoye ») ou déposé (depose_le, l'offre
--     déposée hors de l'application, « Le résultat » de la nouvelle interface).
--   - Un chantier gagné par une lettre et par un devis signé pour la même entreprise compte une fois : le devis (son montant,
--     sa date). L'envoi gagné de la même entreprise ne compte plus, quelle que soit l'année du devis.
--   - Un chantier gagné par deux entreprises du groupe compte deux gains (une ligne et un montant par entreprise) ; à l'étape
--     Signé du rail, il reste un seul chantier (inchangé : une ligne par chantier).
--
-- Fonctions réécrites (définition d'avant reprise, seules ces règles changent) :
--   - won_wall (le mur et « Gagné depuis le 1er janvier ») : offres déposées ; envoi écarté seulement par un devis gagné de la
--     même entreprise (avant : de n'importe quelle entreprise du chantier).
--   - day_stakes (« Gagné ce mois » de l'accueil) : les mêmes deux règles ; avec une entreprise choisie, le devis de celle-ci.
--   - outcome_stats (les tuiles « Envoyés », « Gagnés en N jours » et le détail par entreprise) : une offre déposée est partie
--     (à la première de ses deux dates) ; l'envoi gagné est écarté quand un devis gagné envoyé de la même entreprise existe
--     sur le chantier ; le montant d'un devis gagné est celui du mur (avant : outcome_amount seul, nul si non noté).
--   - outcome_top (communes et architectes) : offres déposées (les devis n'y sont pas : rien à écarter).
--   - day_gestures (et day_counts, qui le relit) : le geste « Signé » (noter le début des travaux) d'une offre déposée
--     gagnée ; écarté seulement par un devis gagné de la même entreprise (avant : par le « Signé » d'un devis du chantier,
--     de n'importe quelle entreprise). La relance (« suivi ») d'une offre déposée n'y entre pas : elle reste où elle était.
-- outcome_stats et outcome_top prennent search_path = '' (noms déjà qualifiés). Droits inchangés (create or replace).
--
-- Aucune donnée écrite. Défaire : docs/defaire/20261117440000_gains_comptes_une_fois.sql.

CREATE OR REPLACE FUNCTION public.won_wall(p_year integer)
 RETURNS TABLE(month integer, kind text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, signed boolean, won_at timestamp with time zone, title text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with period as (
    select make_date(p_year, 1, 1)::timestamp at time zone 'Europe/Zurich' as starts_at,
           make_date(p_year + 1, 1, 1)::timestamp at time zone 'Europe/Zurich' as ends_at
  ),
  quote_won as (
    select
      'devis'::text as kind, q.id, q.company_id, q.project_id,
      -- HT accepté seulement si la signature porte sur la dernière version envoyée (comme day_stakes).
      case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version then coalesce(q.accepted_net, q.outcome_amount, q.total, 0)
        else coalesce(q.outcome_amount, q.total, 0) end as amount_ht,
      q.accepted_at is not null as signed,
      coalesce(q.accepted_at, q.outcome_updated_at) as won_at,
      coalesce(q.accepted_title, q.title) as title
    from public.quotes q
    cross join period pe
    where q.outcome = 'gagne'
      and coalesce(q.accepted_at, q.outcome_updated_at) >= pe.starts_at
      and coalesce(q.accepted_at, q.outcome_updated_at) < pe.ends_at
  ),
  draft_won as (
    select
      'envoi'::text, d.id, d.company_id, d.project_id, coalesce(d.outcome_amount, 0), false, d.outcome_updated_at,
      -- Même titre que projectHeading : titre officiel, sinon résumé de l'IA, sinon texte de l'avis.
      coalesce(p.title, a.summary, p.description, p.nature, 'Projet')
    from public.offer_drafts d
    cross join period pe
    join public.projects p on p.id = d.project_id
    left join public.project_analyses a on a.project_id = p.id
    -- 20261117440000 : parti (envoyé) ou déposé (offre déposée hors de l'application).
    where (d.status = 'envoye' or d.depose_le is not null) and not d.group_member and d.outcome = 'gagne'
      and d.outcome_updated_at >= pe.starts_at and d.outcome_updated_at < pe.ends_at
      -- 20261117440000 : un gain par chantier et par entreprise : un devis gagné de la même entreprise sur le même chantier
      -- (de n'importe quelle année) compte à la place de l'envoi ; le gain d'une autre entreprise reste.
      and not exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id)
  )
  select extract(month from (w.won_at at time zone 'Europe/Zurich'))::int, w.*
  from (select * from quote_won union all select * from draft_won) w
  order by w.won_at, w.id;
$function$;

CREATE OR REPLACE FUNCTION public.day_stakes(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with period as (
    select
      (p_today - (extract(day from p_today)::int - 1))::timestamp at time zone 'Europe/Zurich' as starts_at,
      ((p_today - (extract(day from p_today)::int - 1)) + interval '1 month')::date::timestamp at time zone 'Europe/Zurich' as ends_at
  ),
  devis as (
    select q.* from public.quotes q where p_company is null or q.company_id = p_company
  ),
  -- À signer : seulement les devis que le client peut signer en ligne, mêmes conditions que la page du client (usableQuote)
  -- et accept_quote_signed : envoyés par e-mail ou par un lien, jeton en place, version envoyée non modifiée depuis, fin de
  -- validité connue et à venir, signature absente ou d'une version précédente (devis rouvert puis renvoyé). Ni un devis remis
  -- en main propre, ni un envoi d'offre noté « Devis » dans le Suivi.
  quote_sign as (
    select q.id, coalesce(q.outcome_amount, q.total, 0) as amount, q.last_viewed_at
    from devis q
    where q.sent_at is not null
      and q.sent_channel in ('email', 'lien')
      and q.accept_token_hash is not null
      and q.sent_version = q.version
      and q.outcome = 'devis'
      and (q.accepted_at is null or q.accepted_version is distinct from q.sent_version)
      and q.accept_until >= p_today
  ),
  -- Devis remis en main propre qui attendent une réponse : ils ne sont pas « à signer » (pas de lien), mais la case le dit
  -- (« 1 devis remis en main propre »), pour ne pas écrire « Aucun devis en attente » au-dessus d'un devis qui attend.
  quote_handed as (
    select q.id
    from devis q
    where q.sent_at is not null
      and q.sent_channel = 'main_propre'
      and q.outcome = 'devis'
      and (q.accepted_at is null or q.accepted_version is distinct from q.sent_version)
  ),
  quote_won as (
    select
      q.project_id,
      -- HT accepté seulement si la signature porte sur la dernière version envoyée (comme day_gestures).
      case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version then coalesce(q.accepted_net, q.outcome_amount, q.total, 0)
        else coalesce(q.outcome_amount, q.total, 0) end as amount
    from devis q
    cross join period mo
    where q.outcome = 'gagne'
      and coalesce(q.accepted_at, q.outcome_updated_at) >= mo.starts_at
      and coalesce(q.accepted_at, q.outcome_updated_at) < mo.ends_at
  ),
  draft_won as (
    select coalesce(d.outcome_amount, 0) as amount
    from public.offer_drafts d
    cross join period mo
    left join public.project_contacts pc on pc.id = d.contact_id
    -- 20261117440000 : parti ou déposé ; un gain par chantier et par entreprise (comme won_wall).
    where (d.status = 'envoye' or d.depose_le is not null) and not d.group_member and d.outcome = 'gagne'
      and d.outcome_updated_at >= mo.starts_at and d.outcome_updated_at < mo.ends_at
      and (p_company is null or p_company = any (coalesce(pc.company_ids, array[d.company_id])))
      and not exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = coalesce(p_company, d.company_id))
  )
  select jsonb_build_object(
    -- quote_id : le devis quand la case n'en compte qu'un (lien direct vers sa feuille du Suivi), sinon null.
    'to_sign', (
      select jsonb_build_object('amount', coalesce(sum(s.amount), 0), 'count', count(*),
        'quote_id', case when count(*) = 1 then (array_agg(s.id))[1] end)
      from quote_sign s
    ),
    'read_week', (
      select jsonb_build_object('amount', coalesce(sum(r.amount), 0), 'count', count(*),
        'quote_id', case when count(*) = 1 then (array_agg(r.id))[1] end)
      from quote_sign r
      where r.last_viewed_at >= now() - interval '7 days'
    ),
    'won_month', (
      select jsonb_build_object('amount', coalesce(sum(w.amount), 0), 'count', count(*))
      from (select amount from quote_won union all select amount from draft_won) w
    ),
    'handed', (
      select jsonb_build_object('count', count(*), 'quote_id', case when count(*) = 1 then (array_agg(h.id))[1] end)
      from quote_handed h
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.outcome_stats(p_since timestamp with time zone)
 RETURNS TABLE(dimension text, key text, prepared bigint, sent bigint, replies bigint, quotes bigint, won bigint, lost bigint, won_amount numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with items as (
    select
      false as is_plan_quote,
      d.group_member,
      d.company_id,
      p.canton,
      p.source,
      d.created_at,
      -- 20261117440000 : parti (envoyé) ou déposé : la première des deux dates.
      least(case when d.status = 'envoye' then d.sent_at end, d.depose_le) >= p_since as is_sent,
      d.replied_at,
      d.quoted_at,
      d.outcome,
      d.outcome_amount,
      -- 20261117440000 : un gain par chantier et par entreprise : un devis gagné suivi (envoyé) de la même entreprise sur le
      -- même chantier compte à la place de l'envoi.
      d.outcome = 'gagne' and not exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id and gq.sent_at is not null) as is_won
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    union all
    -- Devis sur plans : préparé à sa création, envoyé à sent_at ; seuls les devis envoyés au client sont suivis.
    select
      true,
      false,
      q.company_id,
      null,
      'devis_plans',
      q.created_at,
      q.sent_at >= p_since,
      q.replied_at,
      q.quoted_at,
      q.outcome,
      -- 20261117440000 : le montant de won_wall (le HT signé de la version envoyée, sinon le montant noté, sinon le total).
      case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version then coalesce(q.accepted_net, q.outcome_amount, q.total, 0)
        else coalesce(q.outcome_amount, q.total, 0) end,
      q.outcome = 'gagne'
    from public.quotes q
    where q.sent_at is not null
  )
  select
    k.dimension,
    k.key,
    count(*) filter (where i.created_at >= p_since),
    count(*) filter (where i.is_sent),
    count(*) filter (where i.is_sent and i.replied_at is not null),
    count(*) filter (where i.is_sent and i.quoted_at is not null),
    count(*) filter (where i.is_sent and i.is_won),
    count(*) filter (where i.is_sent and i.outcome = 'perdu'),
    coalesce(sum(i.outcome_amount) filter (where i.is_sent and i.is_won), 0)
  from items i
  cross join lateral (values ('company', i.company_id::text), ('canton', i.canton), ('source', i.source)) as k (dimension, key)
  -- Seuls les groupes avec au moins un élément préparé ou envoyé sur la période ; pas de canton pour les devis sur plans.
  where (i.created_at >= p_since or i.is_sent)
    and not (i.is_plan_quote and k.dimension = 'canton')
    and not (i.group_member and k.dimension <> 'company')
  group by k.dimension, k.key
  order by k.dimension, k.key
$function$;

CREATE OR REPLACE FUNCTION public.outcome_top(p_since timestamp with time zone, p_dimension text, p_limit integer)
 RETURNS TABLE(key text, replies bigint, won bigint, won_amount numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select
    t.key,
    count(*) filter (where d.replied_at is not null),
    count(*) filter (where d.outcome = 'gagne'),
    coalesce(sum(d.outcome_amount) filter (where d.outcome = 'gagne'), 0)
  from public.offer_drafts d
  join public.projects p on p.id = d.project_id
  cross join lateral (
    select nullif(trim(case p_dimension when 'commune' then p.commune when 'architect' then p.architect end), '') as key
  ) t
  -- 20261117440000 : parti (envoyé) ou déposé, la première des deux dates (comme outcome_stats).
  where least(case when d.status = 'envoye' then d.sent_at end, d.depose_le) >= p_since
    and not d.group_member
    and (d.replied_at is not null or d.outcome = 'gagne')
    and t.key is not null
  group by t.key
  order by 3 desc, 2 desc, 1
  limit least(greatest(coalesce(p_limit, 10), 0), 100)
$function$;

CREATE OR REPLACE FUNCTION public.day_gestures(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, ref text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, amount_ttc numeric, due_on date, event_at timestamp with time zone, company_ids uuid[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with quote_rows as (
    select
      q.id, q.company_id, q.project_id, q.total, q.outcome_amount, q.accepted_at, q.accepted_net, q.accepted_gross,
      q.outcome_updated_at, q.next_action_on, q.last_viewed_at, q.sent_at, q.updated_at, s.signed_online,
      -- HT d'un devis : celui accepté en ligne, sinon celui noté dans le suivi, sinon le total du devis.
      case when s.signed_online then coalesce(q.accepted_net, q.outcome_amount, q.total) else coalesce(q.outcome_amount, q.total) end as amount,
      m.last_open,
      g.group_sent_at,
      case
        when m.last_open is not null then 'client'
        when q.outcome = 'gagne' and q.works_start_on is null
          and coalesce(q.accepted_at, q.outcome_updated_at) >= now() - interval '60 days' then 'signe'
        -- 20261117210000 : un envoi réservé pas encore confirmé n'est ni à relancer ni à envoyer (la page du devis le dit).
        when s.suspens then null
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.replied_at is null and not s.a_renvoyer
          and q.last_viewed_at >= now() - interval '48 hours'
          and (q.outcome_updated_at is null or q.outcome_updated_at < q.last_viewed_at) then 'relu'
        when q.sent_at is not null and (q.outcome is null or q.outcome not in ('gagne', 'perdu')) and not s.a_renvoyer
          and q.next_action_on <= p_today then 'suivi'
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.next_action_on is null and not s.a_renvoyer then 'sans_suite'
        -- 20261117210000 : envoyé puis modifié, ni signé ni perdu : à renvoyer, comme un devis prêt (rail : « a_renvoyer »).
        when s.a_renvoyer and q.updated_at >= now() - interval '60 days' then 'devis_pret'
        when q.sent_at is null and g.group_sent_at is not null and (q.outcome is null or q.outcome <> 'perdu') then 'part_non_envoyee'
        -- Devis prêt (lu par l'IA ou saisi), jamais envoyé, ni gagné ni perdu, préparé ou modifié depuis 60 jours au plus, dont
        -- aucune autre part du groupe n'est jamais partie (même perdue : la part restante d'un groupe refusé n'est pas signalée).
        -- « Ne pas l'envoyer » le classe « perdu » : il sort de la règle.
        when q.sent_at is null and (q.outcome is null or q.outcome not in ('gagne', 'perdu'))
          and q.updated_at >= now() - interval '60 days'
          and not exists (
            select 1 from public.quotes o where o.group_id = q.group_id and o.id <> q.id and o.sent_at is not null
          ) then 'devis_pret'
      end as kind
    from public.quotes q
    -- Signé en ligne : la signature porte sur la dernière version envoyée. Un devis signé, rouvert puis renvoyé dans une
    -- nouvelle version attend une nouvelle signature : son HT est celui du suivi, plus l'ancien HT accepté.
    cross join lateral (
      select q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signed_online,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens,
        q.sent_version is not null and q.version > q.sent_version
          and not (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version)
          and (q.outcome is null or q.outcome not in ('gagne', 'perdu')) as a_renvoyer
    ) s
    left join lateral (
      select max(qm.created_at) as last_open
      from public.quote_messages qm
      where qm.quote_id = q.id and qm.handled_at is null
    ) m on true
    -- Devis groupé : les autres parts envoyées et pas perdues. Une part jamais envoyée ne reçoit pas de résultat : elle
    -- n'est plus signalée quand le client a refusé tout ce qu'il a reçu du groupe.
    left join lateral (
      select max(o.sent_at) as group_sent_at
      from public.quotes o
      where o.group_id = q.group_id and o.id <> q.id and o.sent_at is not null and o.outcome is distinct from 'perdu'
    ) g on true
    where q.status = 'done'
  ),
  draft_rows as (
    select
      d.id, d.company_id, d.project_id, d.outcome_amount, d.outcome_updated_at, d.next_action_on,
      -- Envoi d'un message commun : les entreprises du message (comme le Suivi filtré) ; sinon la sienne.
      coalesce(pc.company_ids, array[d.company_id]) as company_ids,
      case
        when d.outcome = 'gagne' and d.works_start_on is null and d.outcome_updated_at >= now() - interval '60 days' then 'signe'
        when d.status = 'envoye' and (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= p_today then 'suivi'
      end as kind
    from public.offer_drafts d
    left join public.project_contacts pc on pc.id = d.contact_id
    -- 20261117440000 : une offre déposée gagnée a aussi son « Signé » (sa relance reste lue ailleurs : lettres_et_offres).
    where (d.status = 'envoye' or d.depose_le is not null) and not d.group_member
  ),
  -- Brouillons qui peuvent partir : leur projet est déjà dans « Relisez N brouillons prêts à partir ».
  ready as materialized (
    select distinct r.project_id from public.draft_readiness(p_today) r where r.sendable
  ),
  -- Appels d'offres gardés au Tri dont l'offre n'est pas partie, délai à venir (même règle que « Appels d'offres retenus »
  -- du Tri, src/app/(app)/tri/load.ts), sans devis sur plans envoyé pour ce projet ni brouillon qui peut partir.
  kept as (
    select t.project_id, t.company_ids, t.decided_at, p.offer_deadline, od.company_id as draft_company
    from public.project_triage t
    join public.projects p on p.id = t.project_id
    -- Brouillon commencé (le plus récent) : la chose à faire l'ouvre au lieu d'en préparer un autre.
    left join lateral (
      select d.company_id
      from public.offer_drafts d
      where d.project_id = t.project_id and d.status in ('brouillon', 'pret')
      order by d.updated_at desc
      limit 1
    ) od on true
    where t.decision = 'garder'
      and p.kind = 'appel_offres'
      and (p.offer_deadline is null or p.offer_deadline > now())
      and not exists (select 1 from public.offer_drafts d where d.project_id = t.project_id and d.status = 'envoye')
      and not exists (select 1 from public.quotes q where q.project_id = t.project_id and q.sent_at is not null)
      and not exists (select 1 from ready r where r.project_id = t.project_id)
  ),
  lignes as (
    select
      r.kind,
      'devis'::text as ref,
      r.id,
      r.company_id,
      r.project_id,
      case r.kind
        when 'signe' then case when r.signed_online then coalesce(r.accepted_net, r.outcome_amount) else r.outcome_amount end
        when 'part_non_envoyee' then r.total
        when 'devis_pret' then r.total
        else r.amount
      end as amount_ht,
      case when r.kind = 'signe' and r.signed_online then r.accepted_gross end as amount_ttc,
      case when r.kind in ('relu', 'suivi') then r.next_action_on end as due_on,
      case r.kind
        when 'client' then r.last_open
        when 'signe' then coalesce(r.accepted_at, r.outcome_updated_at)
        when 'relu' then r.last_viewed_at
        when 'suivi' then r.next_action_on::timestamp at time zone 'Europe/Zurich'
        when 'sans_suite' then r.sent_at
        when 'devis_pret' then r.updated_at
        else r.group_sent_at
      end as event_at,
      array[r.company_id] as company_ids
    from quote_rows r
    where r.kind is not null
    union all
    select
      d.kind, 'envoi'::text, d.id, d.company_id, d.project_id, d.outcome_amount, null::numeric,
      case when d.kind = 'suivi' then d.next_action_on end,
      case d.kind when 'signe' then d.outcome_updated_at else d.next_action_on::timestamp at time zone 'Europe/Zurich' end,
      d.company_ids
    from draft_rows d
    where d.kind is not null
      and not exists (select 1 from quote_rows r where r.kind = d.kind and d.kind <> 'signe' and r.project_id = d.project_id)
      -- 20261117440000 : « Signé » : un par chantier et par entreprise ; un devis gagné de la même entreprise le porte.
      and not (d.kind = 'signe' and exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id))
    union all
    select
      'offre_gardee', 'projet'::text, k.project_id, coalesce(k.draft_company, k.company_ids[1]), k.project_id, null::numeric, null::numeric,
      (k.offer_deadline at time zone 'Europe/Zurich')::date,
      coalesce(k.offer_deadline, k.decided_at),
      -- Gardée pour ces entreprises, plus celle du brouillon commencé (que le bouton ouvre).
      array_remove(k.company_ids || k.draft_company, null)
    from kept k
  )
  select l.kind, l.ref, l.id, l.company_id, l.project_id, l.amount_ht, l.amount_ttc, l.due_on, l.event_at, l.company_ids
  from lignes l
  where p_company is null or p_company = any (l.company_ids);
$function$;
