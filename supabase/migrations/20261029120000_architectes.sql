-- Carnet des architectes : les auteurs des plans relevés dans les avis (Fribourg, Neuchâtel), un bureau par fiche.
-- L'e-mail professionnel est cherché par l'IA sur le site du bureau ou un annuaire professionnel, jamais deviné.
create table public.architects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  -- Nom normalisé (minuscules, sans accents ni forme juridique) : « GMS Architectes S.A. » = « gms architectes SA ».
  name_key text not null unique,
  address text,
  email text,
  website text,
  phone text,
  -- Page où l'e-mail a été trouvé, niveau de confiance et date de la dernière recherche (aussi quand rien n'a été trouvé).
  email_source_url text,
  email_confidence text,
  email_checked_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger architects_updated_at before update on public.architects
  for each row execute function public.set_updated_at();

alter table public.architects enable row level security;

create policy "Équipe : lecture des architectes" on public.architects
  for select to authenticated using (true);
create policy "Équipe : création des architectes" on public.architects
  for insert to authenticated with check (true);
create policy "Équipe : modification des architectes" on public.architects
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des architectes" on public.architects
  for delete to authenticated using (true);

-- Lien projet → architecte, posé après chaque collecte par la clé de service (jamais dans les lignes de la collecte).
alter table public.projects
  add column architect_id uuid references public.architects (id) on delete set null;

create index projects_architect_id_idx on public.projects (architect_id);

-- Nouvelle tâche de fond « architects » (recherche des e-mails manquants).
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects'));

-- Vue du carnet : projets liés, projets pertinents des 90 derniers jours et historique des envois par bureau.
create view public.architect_overview with (security_invoker = true) as
with relevant as (
  select distinct project_id
  from public.project_matches
  where score >= 2 and published_on >= current_date - 90
),
linked as (
  select
    p.architect_id,
    count(*) as projects_total,
    count(r.project_id) as relevant_90d,
    max(p.published_on) as last_project_on
  from public.projects p
  left join relevant r on r.project_id = p.id
  where p.architect_id is not null
  group by p.architect_id
),
contacts as (
  select
    p.architect_id,
    count(*) as drafts_sent,
    count(*) filter (where d.replied_at is not null) as replies,
    count(*) filter (where d.outcome = 'gagne') as won
  from public.offer_drafts d
  join public.projects p on p.id = d.project_id
  where d.status = 'envoye' and p.architect_id is not null
  group by p.architect_id
)
select
  a.*,
  coalesce(l.projects_total, 0) as projects_total,
  coalesce(l.relevant_90d, 0) as relevant_90d,
  l.last_project_on,
  coalesce(c.drafts_sent, 0) as drafts_sent,
  coalesce(c.replies, 0) as replies,
  coalesce(c.won, 0) as won
from public.architects a
left join linked l on l.architect_id = a.id
left join contacts c on c.architect_id = a.id;
