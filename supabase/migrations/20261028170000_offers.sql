-- Renseignements administratifs repris dans les offres
alter table public.companies
  add column legal_name text,
  add column uid_number text,
  add column signatory_name text,
  add column signatory_role text,
  add column contact_name text,
  add column employees_count integer check (employees_count >= 0),
  add column founded_year integer check (founded_year between 1800 and 2100),
  add column insurance_rc text,
  add column certifications text,
  add column presentation text;

-- Brouillon d'offre (appel d'offres) ou de prise de contact (mise à l'enquête), un par projet et par entreprise
create table public.offer_drafts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  kind text not null check (kind in ('offre','prise_de_contact')),
  status text not null default 'brouillon' check (status in ('brouillon','pret','envoye')),
  content jsonb not null default '{}',
  model text,
  input_tokens integer,
  output_tokens integer,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, company_id)
);

create trigger offer_drafts_updated_at before update on public.offer_drafts
  for each row execute function public.set_updated_at();

alter table public.offer_drafts enable row level security;

create policy "Équipe : lecture des brouillons" on public.offer_drafts
  for select to authenticated using (true);
create policy "Équipe : création des brouillons" on public.offer_drafts
  for insert to authenticated with check (true);
create policy "Équipe : modification des brouillons" on public.offer_drafts
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des brouillons" on public.offer_drafts
  for delete to authenticated using (true);
