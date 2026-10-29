-- Récapitulatif du matin : e-mail interne à l'équipe (nouveaux projets pertinents, brouillons et relances à valider,
-- échéances de la semaine, documents à renouveler, actions du suivi). Réglages dans la ligne unique de app_settings,
-- toujours sans politique RLS : seuls les traitements serveur les lisent et les écrivent.

-- La table vient de l'agenda ; on la crée seulement si elle manque.
create table if not exists public.app_settings (
  id boolean primary key default true check (id),
  calendar_token text,
  updated_at timestamptz not null default now()
);

create or replace trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

alter table public.app_settings enable row level security;

alter table public.app_settings
  add column if not exists digest_enabled boolean not null default false,
  add column if not exists digest_recipients text[] not null default '{}' check (cardinality(digest_recipients) <= 20),
  -- Boîte d'envoi : une entreprise dont l'envoi d'e-mails est configuré (company_mail_settings).
  add column if not exists digest_sender_company_id uuid references public.companies (id) on delete set null,
  -- Heure de préparation du dernier récapitulatif envoyé : le suivant part de là.
  add column if not exists digest_last_sent_at timestamptz;

insert into public.app_settings (id) values (true) on conflict (id) do nothing;

-- Nouvelle tâche de fond « digest » (sans IA).
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects','digest'));
