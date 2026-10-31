-- Envoi des devis sur plans au client : e-mail depuis la boîte de l'entreprise avec le PDF en pièce jointe, puis suivi
-- commercial (mêmes étapes que les offres) et relance proposée si le client ne répond pas.

alter table public.quotes
  add column client_email text check (char_length(client_email) <= 320),
  -- Dernier envoi par e-mail (écrit par le serveur seulement) ; sent_version = version du devis envoyée.
  add column sent_at timestamptz,
  add column sent_version int,
  add column sent_to text,
  add column sent_subject text,
  add column sent_message_id text,
  add column send_error text,
  -- Suivi commercial, comme offer_drafts : après l'envoi, l'étape est « devis » et le montant est le total HT envoyé.
  add column outcome text check (outcome in ('en_attente','reponse','visite','devis','gagne','perdu')),
  add column outcome_amount numeric check (outcome_amount >= 0),
  add column outcome_note text,
  add column next_action_on date,
  add column outcome_updated_at timestamptz,
  add column replied_at timestamptz,
  add column quoted_at timestamptz;

create index quotes_sent_at_idx on public.quotes (sent_at) where sent_at is not null;
create index quotes_next_action_idx on public.quotes (next_action_on) where next_action_on is not null;

-- L'équipe modifie le contenu du devis, l'e-mail du client et le suivi ; l'envoi lui-même est écrit par le serveur.
grant update (client_email, outcome, outcome_amount, outcome_note, next_action_on, outcome_updated_at, replied_at, quoted_at)
  on public.quotes to authenticated;

-- Relances : une relance porte soit sur un envoi d'offre (draft_id), soit sur un devis sur plans (quote_id).
alter table public.follow_ups
  alter column draft_id drop not null,
  add column quote_id uuid references public.quotes (id) on delete cascade,
  add constraint follow_ups_one_target check (num_nonnulls(draft_id, quote_id) = 1),
  -- Une seule relance par motif et par devis (contrainte complète : l'upsert de PostgREST s'appuie dessus).
  add constraint follow_ups_quote_id_reason_key unique (quote_id, reason);

create index follow_ups_quote_id_idx on public.follow_ups (quote_id) where quote_id is not null;
