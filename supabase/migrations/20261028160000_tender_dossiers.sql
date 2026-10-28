-- Dossier d'appel d'offres déposé par l'utilisateur, et fiche extraite par l'IA.
-- Les fichiers eux-mêmes ne sont pas conservés : seule la liste des noms et la fiche le sont.
create table public.tender_dossiers (
  project_id uuid primary key references public.projects (id) on delete cascade,
  status text not null default 'processing' check (status in ('processing','done','error')),
  -- [{ "name": "...", "size": 123, "used": true, "note": "..." }]
  files jsonb not null default '[]',
  extraction jsonb,
  model text,
  input_tokens integer,
  output_tokens integer,
  error text,
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger tender_dossiers_updated_at before update on public.tender_dossiers
  for each row execute function public.set_updated_at();

alter table public.tender_dossiers enable row level security;

create policy "Équipe : lecture des dossiers" on public.tender_dossiers
  for select to authenticated using (true);
create policy "Équipe : dépôt des dossiers" on public.tender_dossiers
  for insert to authenticated with check (true);
create policy "Équipe : mise à jour des dossiers" on public.tender_dossiers
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des dossiers" on public.tender_dossiers
  for delete to authenticated using (true);
