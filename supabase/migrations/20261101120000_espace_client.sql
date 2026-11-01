-- Espace client du devis : preuve de l'acceptation signée et messages du client (questions, demandes de nouvelle version).
-- Écrits par le serveur seulement (clé de service, depuis la page publique du lien) ; l'équipe les lit.

-- Preuve d'une acceptation en ligne : une par version acceptée du devis (un devis modifié et renvoyé peut être accepté à nouveau).
create table public.quote_acceptances (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  quote_version int not null,
  accepted_at timestamptz not null default now(),
  accepted_name text not null check (char_length(accepted_name) between 2 and 120),
  -- Texte exact de la case cochée par le client.
  consent_text text not null check (char_length(consent_text) between 1 and 500),
  -- Signature tracée au doigt ou à la souris, en PNG (200 Ko au plus).
  signature_png bytea not null check (octet_length(signature_png) between 1 and 204800),
  -- Empreinte SHA-256 du PDF envoyé avec le lien (null si ce PDF n'avait pas pu être gardé à l'envoi).
  pdf_sha256 text check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  -- Empreinte du jeton du lien utilisé (le jeton lui-même n'est jamais enregistré).
  accept_token_hash text not null check (accept_token_hash ~ '^[0-9a-f]{64}$'),
  -- Adresse IP et navigateur du client, hachés avec une clé du serveur (HMAC-SHA256) : jamais en clair.
  ip_hash text check (ip_hash ~ '^[0-9a-f]{64}$'),
  user_agent_hash text check (user_agent_hash ~ '^[0-9a-f]{64}$'),
  -- E-mail de confirmation (avec le PDF accepté) parti au client.
  confirmation_sent_at timestamptz,
  unique (quote_id, quote_version)
);

alter table public.quote_acceptances enable row level security;
create policy "Équipe : lecture des acceptations" on public.quote_acceptances
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.quote_acceptances from anon;
revoke insert, update, delete on public.quote_acceptances from authenticated;

-- Acceptation signée en une seule transaction : le devis n'est marqué accepté (suivi « Gagné ») que si le lien, la version,
-- la validité et le suivi sont encore bons au moment de l'écriture, et la preuve n'est gardée qu'avec lui. Renvoie l'identifiant
-- de la preuve, ou null si le devis a changé entre l'affichage de la page et le clic (rien n'est écrit).
create function public.accept_quote_signed(
  p_quote_id uuid,
  p_version int,
  p_token_hash text,
  p_accepted_at timestamptz,
  p_name text,
  p_title text,
  p_gross numeric,
  p_consent_text text,
  p_signature_png bytea,
  -- Facultatifs : jalons du suivi déjà posés, PDF non gardé à l'envoi, adresse IP ou navigateur non transmis.
  p_replied_at timestamptz default null,
  p_quoted_at timestamptz default null,
  p_pdf_sha256 text default null,
  p_ip_hash text default null,
  p_user_agent_hash text default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  proof_id uuid;
begin
  update public.quotes q
  set accepted_at = p_accepted_at,
      accepted_name = p_name,
      accepted_version = p_version,
      accepted_title = p_title,
      accepted_gross = p_gross,
      outcome = 'gagne',
      outcome_updated_at = p_accepted_at,
      replied_at = coalesce(q.replied_at, p_replied_at),
      quoted_at = coalesce(q.quoted_at, p_quoted_at)
  where q.id = p_quote_id
    and q.accept_token_hash = p_token_hash
    and q.version = p_version
    and q.sent_version = p_version
    and (q.accepted_version is null or q.accepted_version <> p_version)
    and q.accept_until >= (now() at time zone 'Europe/Zurich')::date
    and (q.outcome is null or q.outcome <> 'perdu');
  if not found then
    return null;
  end if;
  insert into public.quote_acceptances (
    quote_id, quote_version, accepted_at, accepted_name, consent_text, signature_png, pdf_sha256, accept_token_hash, ip_hash, user_agent_hash
  )
  values (
    p_quote_id, p_version, p_accepted_at, p_name, p_consent_text, p_signature_png, p_pdf_sha256, p_token_hash, p_ip_hash, p_user_agent_hash
  )
  returning id into proof_id;
  return proof_id;
end;
$$;

revoke execute on function public.accept_quote_signed(uuid, int, text, timestamptz, text, text, numeric, text, bytea, timestamptz, timestamptz, text, text, text)
  from public, anon, authenticated;

-- Empreinte du jeton de chaque envoi par e-mail (le devis ne garde que celle du dernier) : le lien d'un envoi remplacé
-- ouvre encore une page avec l'entreprise et « Demander une nouvelle version », sans permettre d'accepter ni de télécharger.
-- Serveur seulement : aucune règle d'accès, l'équipe n'y a pas accès.
create table public.quote_sent_tokens (
  accept_token_hash text primary key check (accept_token_hash ~ '^[0-9a-f]{64}$'),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index quote_sent_tokens_quote_id_idx on public.quote_sent_tokens (quote_id);

alter table public.quote_sent_tokens enable row level security;
revoke all on public.quote_sent_tokens from anon, authenticated;

-- Liens déjà envoyés avant cette migration : le jeton en cours de chaque devis.
insert into public.quote_sent_tokens (accept_token_hash, quote_id, created_at)
select q.accept_token_hash, q.id, coalesce(q.sent_at, now()) from public.quotes q where q.accept_token_hash is not null;

-- Messages du client depuis l'espace du devis : une question (avec, au choix, un téléphone pour être rappelé) ou une
-- demande de nouvelle version d'un devis échu ou modifié depuis l'envoi.
create table public.quote_messages (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  kind text not null check (kind in ('question', 'nouvelle_version')),
  body text check (char_length(body) between 1 and 2000),
  phone text check (char_length(phone) between 3 and 40),
  -- Version du devis affichée au client quand il a écrit.
  quote_version int not null,
  created_at timestamptz not null default now(),
  constraint quote_messages_question_body check (kind <> 'question' or body is not null)
);

create index quote_messages_quote_id_created_at_idx on public.quote_messages (quote_id, created_at desc);

alter table public.quote_messages enable row level security;
create policy "Équipe : lecture des messages des clients" on public.quote_messages
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.quote_messages from anon;
revoke insert, update, delete on public.quote_messages from authenticated;

-- Pas plus de 5 messages par devis et par heure : la page est publique, un lien transféré ne doit pas inonder l'équipe.
-- Le verrou par devis rend le comptage sûr quand deux messages arrivent en même temps.
create function public.quote_messages_rate_limit() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('quote_messages:' || new.quote_id::text, 0));
  if (select count(*) from public.quote_messages m where m.quote_id = new.quote_id and m.created_at > now() - interval '1 hour') >= 5 then
    raise exception 'quote_messages_rate_limit' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke execute on function public.quote_messages_rate_limit() from public, anon, authenticated;

create trigger quote_messages_rate_limit
  before insert on public.quote_messages
  for each row execute function public.quote_messages_rate_limit();
