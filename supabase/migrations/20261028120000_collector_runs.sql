-- Journal des passages des collecteurs (un passage = une source)
create table public.collector_runs (
  id uuid primary key default gen_random_uuid(),
  source text not null
    check (source in ('simap','vd_camac','ge_sitg','ne_sitn','vs_amtsblatt','fr_fo')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running','success','error')),
  fetched_count integer,
  new_count integer,
  error text
);

create index collector_runs_source_started_idx on public.collector_runs (source, started_at desc);

alter table public.collector_runs enable row level security;

create policy "Équipe : lecture du journal des collectes" on public.collector_runs
  for select to authenticated using (true);
