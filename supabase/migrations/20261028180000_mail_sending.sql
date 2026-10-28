-- Accès d'envoi des e-mails par entreprise (serveur SMTP, ex. Infomaniak).
-- Aucune politique RLS : seuls les traitements serveur (clé de service) lisent et écrivent cette table.
-- Le mot de passe est chiffré par l'application (AES-256-GCM, clé ENCRYPTION_KEY) et n'est jamais renvoyé au navigateur.
create table public.company_mail_settings (
  company_id uuid primary key references public.companies (id) on delete cascade,
  smtp_host text not null default 'mail.infomaniak.com',
  smtp_port integer not null default 465,
  smtp_user text not null,
  from_name text,
  password_encrypted text not null,
  verified_at timestamptz,
  updated_at timestamptz not null default now()
);

create trigger company_mail_settings_updated_at before update on public.company_mail_settings
  for each row execute function public.set_updated_at();

alter table public.company_mail_settings enable row level security;

-- Suivi de l'envoi des brouillons
alter table public.offer_drafts
  add column recipient_email text,
  add column sent_at timestamptz,
  add column send_error text;
