-- Tâches de fond (collecte, analyse, lecture de dossier, rédaction) : sur Netlify, une requête
-- ne peut pas durer plusieurs minutes, ces traitements tournent donc en arrière-plan.
create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  type text not null check (type in ('collect','dossier','draft','drafts','daily')),
  status text not null default 'queued' check (status in ('queued','running','done','error')),
  payload jsonb not null default '{}',
  result jsonb,
  error text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

create index jobs_created_idx on public.jobs (created_at desc);

-- Lecture seule pour l'équipe ; les tâches sont créées et mises à jour côté serveur (clé de service).
alter table public.jobs enable row level security;
create policy "Équipe : lecture des tâches" on public.jobs
  for select to authenticated using (true);

-- Dépôt temporaire des dossiers d'appel d'offres : supprimés dès que la fiche est établie.
insert into storage.buckets (id, name, public, file_size_limit)
values ('dossiers', 'dossiers', false, 52428800)
on conflict (id) do nothing;

create policy "Équipe : dépôt des dossiers" on storage.objects
  for insert to authenticated with check (bucket_id = 'dossiers');
