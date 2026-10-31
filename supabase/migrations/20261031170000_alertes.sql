-- Alertes (notifications Web Push) : un abonnement par appareil où un membre de l'équipe les a activées. Le serveur
-- envoie avec la clé de service ; un abonnement expiré (refusé par le service d'envoi) est supprimé au premier envoi.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Adresse du service d'envoi du navigateur (propre à l'appareil) et clés de chiffrement des messages.
  endpoint text not null unique check (char_length(endpoint) between 1 and 2000),
  p256dh text not null check (char_length(p256dh) between 1 and 200),
  auth text not null check (char_length(auth) between 1 and 100),
  user_agent text check (char_length(user_agent) <= 500),
  created_at timestamptz not null default now()
);

create index push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

-- Chacun ne voit, n'ajoute et ne supprime que ses propres abonnements, et seulement s'il fait partie de l'équipe.
create policy "Équipe : lecture de ses alertes" on public.push_subscriptions
  for select to authenticated using ((select public.is_team_member()) and user_id = (select auth.uid()));
create policy "Équipe : ajout de ses alertes" on public.push_subscriptions
  for insert to authenticated with check ((select public.is_team_member()) and user_id = (select auth.uid()));
create policy "Équipe : suppression de ses alertes" on public.push_subscriptions
  for delete to authenticated using ((select public.is_team_member()) and user_id = (select auth.uid()));

revoke update on public.push_subscriptions from authenticated;

-- Collecte du matin : une tâche par source en parallèle ; la dernière terminée envoie l'alerte. La date posée en une
-- seule requête (« where alerted_at is null ») garantit une seule alerte même si deux collectes finissent ensemble.
alter table public.jobs add column alerted_at timestamptz;
