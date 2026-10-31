-- Devis sur plans : l'entreprise dépose des plans d'architecte et décrit les travaux ; l'IA établit les postes et leurs
-- quantités d'après les plans, et chaque poste prend le prix de la bibliothèque de l'entreprise (jamais un prix de l'IA).
-- Les plans sont supprimés du stockage dès qu'ils ont été lus : seuls leurs noms restent.
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  client_name text check (char_length(client_name) <= 200),
  client_address text check (char_length(client_address) <= 500),
  description text not null check (char_length(description) between 1 and 10000),
  -- Dossier des plans dans le stockage (plans/<entreprise>/<uuid>), vidé dès la lecture ; [{ name, size }] des plans lus.
  plans_folder text,
  files jsonb not null default '[]',
  status text not null default 'processing' check (status in ('processing','done','error')),
  error text,
  -- [{ cfc, designation, quantity, unit, matched_item_id, item_label, unit_price, total, confidence, source, note, edited }]
  positions jsonb not null default '[]',
  -- Hypothèses et points à vérifier, rédigés par l'IA (affichés dans l'application seulement).
  remarks text,
  -- Total hors taxes des postes chiffrés.
  total numeric,
  model text,
  input_tokens int,
  output_tokens int,
  -- Incrémenté à chaque enregistrement : deux personnes ne peuvent pas écraser leurs modifications sans le savoir.
  version int not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index quotes_company_id_created_at_idx on public.quotes (company_id, created_at desc);

create trigger quotes_updated_at before update on public.quotes
  for each row execute function public.set_updated_at();

alter table public.quotes enable row level security;

-- Comme les autres tables de l'équipe : réservé aux comptes qui ont un profil (is_team_member).
create policy "Équipe : lecture des devis" on public.quotes
  for select to authenticated using ((select public.is_team_member()));
create policy "Équipe : ajout des devis" on public.quotes
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : modification des devis" on public.quotes
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "Équipe : suppression des devis" on public.quotes
  for delete to authenticated using ((select public.is_team_member()));

-- L'équipe ne modifie que le contenu du devis. Le dossier des plans, le statut et le résultat de la lecture sont écrits
-- par le serveur seulement : le dossier est lu puis vidé avec la clé de service.
revoke update on public.quotes from authenticated;
grant update (title, client_name, client_address, positions, total, version) on public.quotes to authenticated;

-- Nouvelle tâche de fond « quote » (avec IA).
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects','digest','estimate','quote'));

-- Logo de chaque entreprise, repris en tête de ses devis (PDF et Excel). PNG ou JPEG : les seuls formats du PDF.
alter table public.companies add column logo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', false, 2097152, array['image/png','image/jpeg'])
on conflict (id) do nothing;

-- Les règles de storage.objects valent pour tous les dépôts : chacune est limitée au dépôt « logos ».
create policy "Équipe : dépôt des logos" on storage.objects
  for insert to authenticated with check (bucket_id = 'logos' and (select public.is_team_member()));
create policy "Équipe : lecture des logos" on storage.objects
  for select to authenticated using (bucket_id = 'logos' and (select public.is_team_member()));
create policy "Équipe : suppression des logos" on storage.objects
  for delete to authenticated using (bucket_id = 'logos' and (select public.is_team_member()));
