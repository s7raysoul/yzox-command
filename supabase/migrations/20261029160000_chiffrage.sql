-- Aide au chiffrage : bibliothèque de prix unitaires de chaque entreprise, et rapprochement par l'IA des positions
-- d'une série de prix d'appel d'offres avec cette bibliothèque. Les prix viennent toujours de la bibliothèque,
-- jamais de l'IA : ce sont des suggestions que l'entreprise valide avant toute offre.

create table public.price_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  cfc text,
  designation text not null,
  unit text,
  unit_price numeric not null check (unit_price >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index price_items_company_id_idx on public.price_items (company_id);

create trigger price_items_updated_at before update on public.price_items
  for each row execute function public.set_updated_at();

alter table public.price_items enable row level security;

create policy "Équipe : lecture des prix" on public.price_items
  for select to authenticated using (true);
create policy "Équipe : ajout des prix" on public.price_items
  for insert to authenticated with check (true);
create policy "Équipe : modification des prix" on public.price_items
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des prix" on public.price_items
  for delete to authenticated using (true);

-- Un chiffrage par projet et par entreprise : le dernier fichier déposé remplace le précédent.
-- Le fichier de la série de prix est supprimé du stockage dès qu'il a été lu.
create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  status text not null default 'processing' check (status in ('processing','done','error')),
  file_name text,
  -- [{ row, position, designation, context, quantity, unit, matched_item_id, item_label, unit_price, total, confidence, note, edited }]
  positions jsonb not null default '[]',
  total numeric,
  -- Fichier trop long ou temps dépassé : une partie des positions n'a pas été rapprochée.
  truncated boolean not null default false,
  model text,
  input_tokens int,
  output_tokens int,
  error text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, company_id)
);

create index estimates_company_id_idx on public.estimates (company_id);

create trigger estimates_updated_at before update on public.estimates
  for each row execute function public.set_updated_at();

alter table public.estimates enable row level security;

create policy "Équipe : lecture des chiffrages" on public.estimates
  for select to authenticated using (true);
create policy "Équipe : ajout des chiffrages" on public.estimates
  for insert to authenticated with check (true);
create policy "Équipe : modification des chiffrages" on public.estimates
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des chiffrages" on public.estimates
  for delete to authenticated using (true);

-- Nouvelle tâche de fond « estimate » (avec IA).
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects','digest','estimate'));
