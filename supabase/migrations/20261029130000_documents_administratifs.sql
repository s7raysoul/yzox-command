-- Dossier administratif des entreprises : attestations AVS, SUVA, impôts, LPP, CCT, assurance RC, registre du commerce,
-- extrait des poursuites. Demandées dans presque chaque appel d'offres ; une alerte prévient avant leur échéance.

-- Fichiers privés, lus seulement par l'équipe connectée au moyen de liens signés de courte durée.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'documents', 'documents', false, 10485760,
  array['application/pdf','image/jpeg','image/png','image/webp','image/heic','image/heif']
)
on conflict (id) do nothing;

-- Les règles de storage.objects valent pour tous les dépôts : chacune est limitée au dépôt « documents ».
create policy "Équipe : dépôt des documents administratifs" on storage.objects
  for insert to authenticated with check (bucket_id = 'documents');
create policy "Équipe : lecture des documents administratifs" on storage.objects
  for select to authenticated using (bucket_id = 'documents');
create policy "Équipe : suppression des documents administratifs" on storage.objects
  for delete to authenticated using (bucket_id = 'documents');

create table public.company_documents (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  doc_type text not null
    check (doc_type in ('avs','suva','impots','lpp','cct','rc','registre_commerce','poursuites','autre')),
  label text,
  -- Chemin dans le dépôt « documents » : <entreprise>/<uuid>/<nom du fichier>.
  storage_path text not null unique,
  file_name text not null,
  issued_on date,
  -- Échéance indiquée sur l'attestation (vide = sans date, jamais signalée).
  expires_on date,
  notes text,
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  check (expires_on is null or issued_on is null or expires_on >= issued_on)
);

create index company_documents_company_id_idx on public.company_documents (company_id);
create index company_documents_expires_on_idx on public.company_documents (expires_on);

alter table public.company_documents enable row level security;

create policy "Équipe : lecture des documents administratifs" on public.company_documents
  for select to authenticated using (true);
create policy "Équipe : ajout des documents administratifs" on public.company_documents
  for insert to authenticated with check (true);
create policy "Équipe : modification des documents administratifs" on public.company_documents
  for update to authenticated using (true) with check (true);
create policy "Équipe : suppression des documents administratifs" on public.company_documents
  for delete to authenticated using (true);
