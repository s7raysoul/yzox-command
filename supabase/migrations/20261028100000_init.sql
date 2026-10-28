-- Yzox-Command : schéma initial (entreprises et projets)

create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Entreprises du groupe, chacune avec son profil de ciblage
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  activity_description text,
  cfc_codes text[] not null default '{}',
  cantons text[] not null default '{VD,FR,VS,GE,NE}'
    check (cantons <@ array['VD','FR','VS','GE','NE']),
  communes text[] not null default '{}',
  base_locality text,
  radius_km integer check (radius_km > 0),
  project_sizes text[] not null default '{petit,moyen,grand}'
    check (project_sizes <@ array['petit','moyen','grand']),
  wants_public_tenders boolean not null default true,
  email text,
  phone text,
  website text,
  address text,
  signature text,
  reference_projects text,
  letter_template text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger companies_updated_at before update on public.companies
  for each row execute function public.set_updated_at();

-- Projets détectés : mises à l'enquête et appels d'offres, toutes sources confondues
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  source text not null
    check (source in ('simap','vd_camac','ge_sitg','ne_sitn','vs_amtsblatt','fr_fo')),
  source_ref text not null,
  kind text not null check (kind in ('enquete','appel_offres')),
  canton text not null check (canton in ('VD','FR','VS','GE','NE')),
  commune text,
  address text,
  parcel text,
  lv95_east double precision,
  lv95_north double precision,
  title text,
  nature text,
  description text,
  applicant text,
  owner text,
  architect text,
  architect_contact text,
  contracting_authority text,
  contact_email text,
  published_on date,
  inquiry_start date,
  inquiry_end date,
  offer_deadline timestamptz,
  official_url text,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source, source_ref)
);

create index projects_published_on_idx on public.projects (published_on desc);
create index projects_canton_idx on public.projects (canton);

create trigger projects_updated_at before update on public.projects
  for each row execute function public.set_updated_at();

-- Accès : toute personne connectée fait partie de l'équipe.
-- Les projets sont écrits uniquement par les collecteurs (clé de service, hors RLS).
alter table public.companies enable row level security;
alter table public.projects enable row level security;

create policy "Équipe : lecture des entreprises" on public.companies
  for select to authenticated using (true);
create policy "Équipe : création des entreprises" on public.companies
  for insert to authenticated with check (true);
create policy "Équipe : modification des entreprises" on public.companies
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des entreprises" on public.companies
  for delete to authenticated using (true);

create policy "Équipe : lecture des projets" on public.projects
  for select to authenticated using (true);
