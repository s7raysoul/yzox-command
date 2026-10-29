-- Réglages de l'application (une seule ligne) : jeton secret du lien d'abonnement à l'agenda des échéances (.ics).
-- Aucune politique RLS : seuls les traitements serveur (clé de service) lisent et écrivent cette table.
-- Le récapitulatif du matin y ajoutera ses propres colonnes.
create table public.app_settings (
  id boolean primary key default true check (id),
  calendar_token text,
  updated_at timestamptz not null default now()
);

create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

alter table public.app_settings enable row level security;

insert into public.app_settings (id) values (true) on conflict (id) do nothing;
