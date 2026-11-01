-- Devis à la carte : des postes proposés en option (quotes.positions[].option), hors du total du devis, que le client coche
-- sur la page du lien avant de signer. La preuve d'acceptation garde les options choisies, et le montant gagné du suivi
-- (outcome_amount, hors TVA comme à l'envoi) devient celui du devis de base plus ces options.

-- Options cochées par le client, telles qu'affichées au moment de signer : [{ index, designation, quantity, unit, unit_price, total }].
alter table public.quote_acceptances
  add column chosen_options jsonb not null default '[]'::jsonb check (jsonb_typeof(chosen_options) = 'array');

-- Nouvelle signature : la fonction est remplacée (et non surchargée), l'appel par paramètres nommés reste sans ambiguïté.
drop function public.accept_quote_signed(uuid, int, text, timestamptz, text, text, numeric, text, bytea, timestamptz, timestamptz, text, text, text);

create function public.accept_quote_signed(
  p_quote_id uuid,
  p_version int,
  p_token_hash text,
  p_accepted_at timestamptz,
  p_name text,
  p_title text,
  p_gross numeric,
  -- Total hors TVA accepté (devis de base et options choisies) : montant gagné du suivi.
  p_net numeric,
  p_consent_text text,
  p_signature_png bytea,
  p_chosen_options jsonb default '[]'::jsonb,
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
      outcome_amount = p_net,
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
    quote_id, quote_version, accepted_at, accepted_name, consent_text, signature_png, pdf_sha256, accept_token_hash, ip_hash, user_agent_hash,
    chosen_options
  )
  values (
    p_quote_id, p_version, p_accepted_at, p_name, p_consent_text, p_signature_png, p_pdf_sha256, p_token_hash, p_ip_hash, p_user_agent_hash,
    p_chosen_options
  )
  returning id into proof_id;
  return proof_id;
end;
$$;

revoke execute on function public.accept_quote_signed(uuid, int, text, timestamptz, text, text, numeric, numeric, text, bytea, jsonb, timestamptz, timestamptz, text, text, text)
  from public, anon, authenticated;
