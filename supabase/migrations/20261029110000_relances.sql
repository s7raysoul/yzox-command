-- Relances au bon moment : envoi resté sans réponse, ou permis de construire délivré (Vaud).
-- Préparées chaque matin par la tâche « followups », elles ne partent jamais sans le clic de l'utilisateur.
create table public.follow_ups (
  id uuid primary key default gen_random_uuid(),
  draft_id uuid not null references public.offer_drafts (id) on delete cascade,
  reason text not null check (reason in ('sans_reponse','permis_delivre')),
  status text not null default 'a_valider' check (status in ('a_valider','envoye','ignore')),
  subject text not null,
  body text not null,
  recipient_email text,
  model text,
  send_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  -- Une seule relance par motif et par envoi.
  unique (draft_id, reason)
);

create index follow_ups_status_idx on public.follow_ups (status);

create trigger follow_ups_updated_at before update on public.follow_ups
  for each row execute function public.set_updated_at();

alter table public.follow_ups enable row level security;

create policy "Équipe : lecture des relances" on public.follow_ups
  for select to authenticated using (true);
create policy "Équipe : création des relances" on public.follow_ups
  for insert to authenticated with check (true);
create policy "Équipe : modification des relances" on public.follow_ups
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des relances" on public.follow_ups
  for delete to authenticated using (true);

-- Décision communale lue dans la couche CAMAC (Vaud), uniquement pour les projets qui ont reçu un envoi.
-- Écrite par la tâche de fond (clé de service), jamais par la collecte : un passage de collecte ne l'efface pas.
alter table public.projects
  add column decision text,
  add column decision_on date,
  add column decision_checked_at timestamptz;

-- Nouvelle tâche de fond « followups ».
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups'));
