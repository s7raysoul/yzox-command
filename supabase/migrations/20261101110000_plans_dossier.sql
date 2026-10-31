-- Plans (PDF et images) gardés du dossier d'appel d'offres déposé sur la fiche d'un projet, pour les devis sur plans sans
-- redemander les fichiers. Les fichiers sont dans le dépôt « dossiers » (dossier-plans/<projet>/<uuid>/<nom>), que seul le
-- serveur lit. Écrits par le serveur seulement ; remplacés à chaque nouveau dépôt, supprimés après 120 jours (tâche du
-- matin) et avec le projet (lignes en cascade, fichiers au passage suivant de la tâche du matin).
create table public.project_plan_files (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  path text not null unique check (char_length(path) between 1 and 1000),
  -- Nom lu dans le dossier (chemin dans le ZIP compris), affiché pour choisir les plans du devis.
  name text not null check (char_length(name) between 1 and 500),
  size bigint not null check (size >= 0),
  media_type text not null check (media_type in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  created_at timestamptz not null default now()
);

-- Liste des plans d'un projet (formulaire « Nouveau devis ») et clé étrangère ; nettoyage par date de dépôt.
create index project_plan_files_project_id_idx on public.project_plan_files (project_id);
create index project_plan_files_created_at_idx on public.project_plan_files (created_at);

alter table public.project_plan_files enable row level security;

create policy "Équipe : lecture des plans du dossier" on public.project_plan_files
  for select to authenticated using ((select public.is_team_member()));

revoke insert, update, delete on public.project_plan_files from authenticated, anon;
