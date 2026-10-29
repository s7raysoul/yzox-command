-- Comptes de l'équipe : un profil par utilisateur (nom affiché et rôle), attribution des brouillons et notes sur les projets.
-- Les administrateurs invitent, changent les rôles et retirent les membres : ces écritures passent par le serveur après contrôle.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  role text not null default 'membre' check (role in ('admin', 'membre')),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

-- Lecture seule pour l'équipe : aucun rôle ne se change depuis le navigateur.
create policy "Équipe : lecture des profils" on public.profiles
  for select to authenticated using (true);

-- Comptes existants : administrateurs (aujourd'hui, le compte de départ).
insert into public.profiles (id, full_name, role)
select id, coalesce(nullif(trim(raw_user_meta_data ->> 'full_name'), ''), split_part(email, '@', 1)), 'admin'
from auth.users
on conflict (id) do nothing;

-- Profil créé avec chaque compte (invitation, pnpm user:create) : administrateur s'il n'y en a encore aucun, sinon membre.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)),
    case when exists (select 1 from public.profiles where role = 'admin') then 'membre' else 'admin' end
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Brouillon attribué à un membre. La clé vise profiles plutôt qu'auth.users pour que l'API joigne le nom
-- (profiles(full_name)) ; c'est équivalent, le profil disparaissant avec le compte.
alter table public.offer_drafts
  add column assigned_to uuid references public.profiles (id) on delete set null;

create index offer_drafts_assigned_to_idx on public.offer_drafts (assigned_to);

-- Notes de l'équipe sur un projet : tout le monde les lit, chacun ajoute et supprime les siennes.
create table public.project_notes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  body text not null check (length(trim(body)) between 1 and 5000),
  created_at timestamptz not null default now()
);

create index project_notes_project_id_idx on public.project_notes (project_id, created_at desc);

alter table public.project_notes enable row level security;

create policy "Équipe : lecture des notes" on public.project_notes
  for select to authenticated using (true);
create policy "Équipe : ajout de ses notes" on public.project_notes
  for insert to authenticated with check (author_id = (select auth.uid()));
create policy "Équipe : suppression de ses notes" on public.project_notes
  for delete to authenticated using (author_id = (select auth.uid()));
