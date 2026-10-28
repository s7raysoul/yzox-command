-- Analyse IA de chaque projet (indépendante des entreprises : faite une seule fois par projet)
create table public.project_analyses (
  project_id uuid primary key references public.projects (id) on delete cascade,
  summary text,
  work_type text,
  size text check (size in ('petit','moyen','grand')),
  is_relevant_work boolean,
  -- [{ "cfc": "24", "confidence": "haute"|"moyenne"|"faible", "reason": "..." }]
  trades jsonb not null default '[]',
  model text not null,
  input_tokens integer,
  output_tokens integer,
  error text,
  analyzed_at timestamptz not null default now()
);

alter table public.project_analyses enable row level security;

create policy "Équipe : lecture des analyses" on public.project_analyses
  for select to authenticated using (true);

-- Projets encore jamais analysés (utilisé par l'agent de tri, avec la clé de service)
create view public.projects_to_analyze with (security_invoker = true) as
select p.*
from public.projects p
where not exists (select 1 from public.project_analyses a where a.project_id = p.id);

-- Pertinence projet × entreprise, recalculée à chaque lecture :
-- modifier une entreprise met les résultats à jour sans relancer l'IA.
-- score : 3 = très pertinent, 2 = pertinent, 1 = possible.
create view public.project_matches with (security_invoker = true) as
with trade_matches as (
  select
    a.project_id,
    c.id as company_id,
    t ->> 'cfc' as cfc,
    t ->> 'reason' as reason,
    case t ->> 'confidence' when 'haute' then 3 when 'moyenne' then 2 else 1 end as score
  from public.project_analyses a
  join public.projects p on p.id = a.project_id
  cross join lateral jsonb_array_elements(a.trades) as t
  join public.companies c
    on c.is_active
   and (t ->> 'cfc') = any (c.cfc_codes)
   and p.canton = any (c.cantons)
   and (a.size is null or a.size = any (c.project_sizes))
   and (p.kind <> 'appel_offres' or c.wants_public_tenders)
  where a.error is null
    and coalesce(a.is_relevant_work, true)
)
select
  m.project_id,
  m.company_id,
  max(m.score) as score,
  (array_agg(m.reason order by m.score desc))[1] as reason,
  array_agg(distinct m.cfc) as matched_cfc,
  p.published_on,
  p.canton,
  p.kind
from trade_matches m
join public.projects p on p.id = m.project_id
group by m.project_id, m.company_id, p.published_on, p.canton, p.kind;
