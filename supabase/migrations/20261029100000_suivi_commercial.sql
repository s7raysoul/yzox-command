-- Suivi commercial : après l'envoi, on note à la main la suite donnée (réponse, visite, devis, gagné, perdu).
-- Les statistiques sont calculées en base (fonctions ci-dessous) : pas de limite de 1000 lignes côté API.
alter table public.offer_drafts
  add column outcome text check (outcome in ('en_attente','reponse','visite','devis','gagne','perdu')),
  add column outcome_amount numeric check (outcome_amount >= 0),
  add column outcome_note text,
  add column next_action_on date,
  add column outcome_updated_at timestamptz,
  -- Première réponse (réponse, visite, devis ou gagné) : conservée même si l'affaire est perdue ensuite.
  add column replied_at timestamptz,
  -- Premier devis (devis ou gagné).
  add column quoted_at timestamptz;

create index offer_drafts_outcome_idx on public.offer_drafts (outcome);
create index offer_drafts_next_action_idx on public.offer_drafts (next_action_on) where next_action_on is not null;

-- Les envois déjà faits démarrent « en attente ».
update public.offer_drafts
set outcome = 'en_attente', outcome_updated_at = sent_at
where status = 'envoye' and outcome is null;

-- Statistiques par entreprise, par canton et par source depuis une date.
-- Préparés : brouillons créés sur la période ; les autres compteurs portent sur les envois de la période.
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
  select
    k.dimension,
    k.key,
    count(*) filter (where d.created_at >= p_since),
    count(*) filter (where s.is_sent),
    count(*) filter (where s.is_sent and d.replied_at is not null),
    count(*) filter (where s.is_sent and d.quoted_at is not null),
    count(*) filter (where s.is_sent and d.outcome = 'gagne'),
    count(*) filter (where s.is_sent and d.outcome = 'perdu'),
    coalesce(sum(d.outcome_amount) filter (where s.is_sent and d.outcome = 'gagne'), 0)
  from public.offer_drafts d
  join public.projects p on p.id = d.project_id
  cross join lateral (select d.status = 'envoye' and d.sent_at >= p_since as is_sent) s
  cross join lateral (values ('company', d.company_id::text), ('canton', p.canton), ('source', p.source)) as k (dimension, key)
  -- Seuls les groupes avec au moins un brouillon préparé ou envoyé sur la période.
  where d.created_at >= p_since or s.is_sent
  group by k.dimension, k.key
  order by k.dimension, k.key
$$;

-- Communes ou architectes qui répondent le plus (envois de la période avec une réponse ou gagnés).
create or replace function public.outcome_top(p_since timestamptz, p_dimension text, p_limit int)
returns table (key text, replies bigint, won bigint, won_amount numeric)
language sql stable
as $$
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
  where d.status = 'envoye'
    and d.sent_at >= p_since
    and (d.replied_at is not null or d.outcome = 'gagne')
    and t.key is not null
  group by t.key
  order by 3 desc, 2 desc, 1
  limit least(greatest(coalesce(p_limit, 10), 0), 100)
$$;

-- Réservées à l'équipe connectée (Supabase les ouvre par défaut au rôle anon).
revoke execute on function public.outcome_stats(timestamptz) from public, anon;
grant execute on function public.outcome_stats(timestamptz) to authenticated;
revoke execute on function public.outcome_top(timestamptz, text, int) from public, anon;
grant execute on function public.outcome_top(timestamptz, text, int) to authenticated;
