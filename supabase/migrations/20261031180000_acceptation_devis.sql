-- Acceptation du devis en ligne par le client : l'e-mail d'envoi contient un lien personnel (/devis/accepter/<jeton>),
-- valable pour la version envoyée seulement, jusqu'à la fin de sa validité ; un nouvel envoi remplace le jeton.
-- Écrites par le serveur seulement (clé de service) : l'équipe les lit, mais ne les modifie pas (droits de mise à jour inchangés).
alter table public.quotes
  -- Empreinte SHA-256 (hexadécimal) du jeton du lien : le jeton lui-même n'est jamais enregistré.
  add column accept_token_hash text unique check (accept_token_hash ~ '^[0-9a-f]{64}$'),
  -- Dernier jour (heure suisse) où le lien permet d'accepter : la date « Valable jusqu'au » du PDF envoyé.
  add column accept_until date,
  add column accepted_at timestamptz,
  add column accepted_name text check (char_length(accepted_name) between 2 and 120),
  -- Version du devis acceptée : un devis modifié et renvoyé peut être accepté à nouveau.
  add column accepted_version int,
  -- Titre et total TTC acceptés : la page du client les affiche même si le devis est modifié ensuite.
  add column accepted_title text,
  add column accepted_gross numeric;

-- PDF tel qu'il a été envoyé avec le lien d'acceptation : le client télécharge ce document-là, même si les réglages de
-- l'entreprise (validité, conditions, signataire, logo) changent ensuite. Un par devis (le dernier envoi), supprimé avec
-- lui. Serveur seulement : aucune règle d'accès, l'équipe n'y a pas accès.
create table public.quote_sent_pdfs (
  quote_id uuid primary key references public.quotes (id) on delete cascade,
  accept_token_hash text not null check (accept_token_hash ~ '^[0-9a-f]{64}$'),
  file_name text not null check (char_length(file_name) between 1 and 300),
  pdf bytea not null,
  created_at timestamptz not null default now()
);

alter table public.quote_sent_pdfs enable row level security;
revoke all on public.quote_sent_pdfs from anon, authenticated;
