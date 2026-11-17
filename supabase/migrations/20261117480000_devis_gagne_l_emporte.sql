-- Statistiques : « le devis l'emporte » en une seule règle (17.11.2026, seconde relecture du lot « ce qui manque côté offre »).
--
-- won_wall (20261117440000) écarte l'envoi gagné dès qu'un devis gagné de la même entreprise existe sur le chantier ;
-- outcome_stats ne l'écartait que si ce devis avait été envoyé, et ne comptait pas un devis gagné jamais envoyé : pour un
-- devis signé sur papier, le mur montrait le montant du devis, les Statistiques celui de la lettre. Désormais, dans
-- outcome_stats aussi, le devis gagné l'emporte, envoyé ou non :
--   - l'envoi gagné est écarté par tout devis gagné de la même entreprise sur le chantier ;
--   - un devis gagné jamais envoyé compte (préparé à sa création ; parti à sa signature : accepted_at, sinon le jour de
--     signed_on_paper_on, sinon outcome_updated_at), avec le montant du mur.
-- Rien d'autre ne change (fonction réécrite depuis sa définition d'avant). Aucune donnée écrite.
-- Défaire : docs/defaire/20261117480000_devis_gagne_l_emporte.sql.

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
      -- 20261117440000, 20261117480000 : un gain par chantier et par entreprise : un devis gagné de la même entreprise sur le
      -- même chantier, envoyé ou non (signé sur papier), compte à la place de l'envoi (la règle de won_wall).
      d.outcome = 'gagne' and not exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id) as is_won
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    union all
    -- Devis sur plans : préparé à sa création, envoyé à sent_at ; seuls les devis envoyés au client sont suivis, et
    -- (20261117480000) un devis gagné jamais envoyé (signé sur papier, remis en main propre) : parti à sa signature.
    select
      true,
      false,
      q.company_id,
      null,
      'devis_plans',
      q.created_at,
      coalesce(q.sent_at, q.accepted_at, q.signed_on_paper_on::timestamp at time zone 'Europe/Zurich', q.outcome_updated_at) >= p_since,
      q.replied_at,
      q.quoted_at,
      q.outcome,
      -- 20261117440000 : le montant de won_wall (le HT signé de la version envoyée, sinon le montant noté, sinon le total).
      case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version then coalesce(q.accepted_net, q.outcome_amount, q.total, 0)
        else coalesce(q.outcome_amount, q.total, 0) end,
      q.outcome = 'gagne'
    from public.quotes q
    where q.sent_at is not null or q.outcome = 'gagne'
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
