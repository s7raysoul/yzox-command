-- Signaux d'intérêt du client sur un devis envoyé : consultations de l'espace client (balise envoyée par le navigateur
-- après 3 secondes de page visible) et téléchargements du PDF. Écrits par le serveur seulement (clé de service) ; l'équipe
-- les lit avec le devis, sans pouvoir les modifier (droits de mise à jour par colonne inchangés). Comptés depuis le premier envoi.
alter table public.quotes
  add column view_count int not null default 0 check (view_count >= 0),
  add column first_viewed_at timestamptz,
  add column last_viewed_at timestamptz,
  add column pdf_download_count int not null default 0 check (pdf_download_count >= 0),
  add column pdf_downloaded_at timestamptz,
  -- Dernière alerte « consulte le devis » envoyée à l'équipe : au plus une par jour.
  add column view_alerted_at timestamptz,
  -- Premier envoi par e-mail depuis la mise en service du suivi : avant, une consultation n'était pas comptée, et un
  -- compteur à zéro ne veut pas dire « jamais ouvert ». Null pour les devis envoyés auparavant (et pas renvoyés depuis).
  add column views_tracked_since timestamptz;

-- Devis « chauds » de l'accueil : consultés récemment.
create index quotes_last_viewed_at_idx on public.quotes (last_viewed_at desc) where last_viewed_at is not null;

-- Compte une consultation (p_kind 'page') ou un téléchargement du PDF ('pdf') et dit s'il faut alerter l'équipe : à la
-- première consultation, puis au plus une fois par jour, seulement si p_alertable (devis pas encore accepté). Le verrou
-- de la ligne rend la décision sûre quand deux balises arrivent en même temps.
create function public.record_quote_signal(p_quote_id uuid, p_kind text, p_alertable boolean)
returns table (views int, alert boolean)
language plpgsql
set search_path = ''
as $$
declare
  last_alert timestamptz;
  should_alert boolean;
begin
  select q.view_alerted_at into last_alert from public.quotes q where q.id = p_quote_id for update;
  if not found then
    return;
  end if;
  if p_kind = 'pdf' then
    return query
      update public.quotes q
      set pdf_download_count = q.pdf_download_count + 1, pdf_downloaded_at = now()
      where q.id = p_quote_id
      returning q.view_count, false;
    return;
  end if;
  if p_kind <> 'page' then
    raise exception 'record_quote_signal: kind %', p_kind using errcode = '22023';
  end if;
  should_alert := p_alertable and (last_alert is null or last_alert < now() - interval '1 day');
  return query
    update public.quotes q
    set view_count = q.view_count + 1,
        first_viewed_at = coalesce(q.first_viewed_at, now()),
        last_viewed_at = now(),
        view_alerted_at = case when should_alert then now() else q.view_alerted_at end
    where q.id = p_quote_id
    returning q.view_count, should_alert;
end;
$$;

revoke execute on function public.record_quote_signal(uuid, text, boolean) from public, anon, authenticated;

-- Jeton du dernier lien envoyé, chiffré avec ENCRYPTION_KEY (AES-256-GCM) : les relances du devis remettent le lien au
-- client. Un par devis (le dernier envoi), supprimé avec lui. Serveur seulement : aucune règle d'accès, l'équipe n'y a pas accès.
create table public.quote_accept_tokens (
  quote_id uuid primary key references public.quotes (id) on delete cascade,
  accept_token_hash text not null check (accept_token_hash ~ '^[0-9a-f]{64}$'),
  token_encrypted text not null check (char_length(token_encrypted) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.quote_accept_tokens enable row level security;
revoke all on public.quote_accept_tokens from anon, authenticated;
