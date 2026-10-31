-- Statistiques : les devis sur plans envoyés au client comptent comme les envois d'offres, par entreprise et par source
-- (source « devis_plans »). Ils n'ont pas de canton : aucun projet collecté derrière, seulement une adresse saisie.
-- Même signature de retour qu'avant (le type généré ne change pas).
create or replace function public.outcome_stats(p_since timestamptz)
returns table (
  dimension text,
  key text,
  prepared bigint,
  sent bigint,
  replies bigint,
  quotes bigint,
  won bigint,
  lost bigint,
  won_amount numeric
)
language sql stable
as $$
  with items as (
    select
      false as is_plan_quote,
      d.company_id,
      p.canton,
      p.source,
      d.created_at,
      d.status = 'envoye' and d.sent_at >= p_since as is_sent,
      d.replied_at,
      d.quoted_at,
      d.outcome,
      d.outcome_amount
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    union all
    -- Devis sur plans : préparé à sa création, envoyé à sent_at ; seuls les devis envoyés au client sont suivis.
    select
      true,
      q.company_id,
      null,
      'devis_plans',
      q.created_at,
      q.sent_at >= p_since,
      q.replied_at,
      q.quoted_at,
      q.outcome,
      q.outcome_amount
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
    count(*) filter (where i.is_sent and i.outcome = 'gagne'),
    count(*) filter (where i.is_sent and i.outcome = 'perdu'),
    coalesce(sum(i.outcome_amount) filter (where i.is_sent and i.outcome = 'gagne'), 0)
  from items i
  cross join lateral (values ('company', i.company_id::text), ('canton', i.canton), ('source', i.source)) as k (dimension, key)
  -- Seuls les groupes avec au moins un élément préparé ou envoyé sur la période ; pas de canton pour les devis sur plans.
  where (i.created_at >= p_since or i.is_sent)
    and not (i.is_plan_quote and k.dimension = 'canton')
  group by k.dimension, k.key
  order by k.dimension, k.key
$$;

-- Réservée à l'équipe connectée (droits repris tels quels).
revoke execute on function public.outcome_stats(timestamptz) from public, anon;
grant execute on function public.outcome_stats(timestamptz) to authenticated;
