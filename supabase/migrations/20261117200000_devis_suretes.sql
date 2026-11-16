-- Lot 5 « le devis », première vague : les sûretés du devis tenues par la base (17.11.2026, règles du patron).
--
--   1. Un devis signé (quotes.accepted_at posé) est verrouillé, pour tous les rôles (équipe, serveur) : ni son contenu, ni
--      son envoi, ni sa signature ne changent, et il ne se supprime pas (YZ010). Restent permis : le suivi, les notes
--      internes, les consultations, le lieu. Une signature plus récente d'une version envoyée reste permise (un devis signé
--      avant cette migration puis renvoyé dans une nouvelle version peut encore être signé par le client).
--      La preuve de signature (quote_acceptances) ne se modifie ni ne s'efface (YZ011), sauf la date de la confirmation
--      envoyée au client ; le PDF signé (quote_sent_pdfs dont le jeton a une preuve) n'est jamais remplacé (YZ011) ;
--      l'historique des jetons envoyés (quote_sent_tokens) ne se modifie ni ne s'efface.
--   2. « En faire une copie » : quotes.copied_from (le devis d'origine), posé à l'insertion. Une copie ne naît jamais signée
--      ni envoyée : l'équipe n'insère plus les colonnes d'envoi, de signature et de consultation.
--   3. L'envoi par e-mail est réservé avant de partir : quote_send_reservations (une ligne au plus par devis : le verrou),
--      posée par reserver_envoi_devis (le serveur seulement) ; tant qu'elle existe, le devis ne change pas et ne se supprime
--      pas (YZ013).
--   4. Un devis ne part pas tant qu'un poste du devis de base n'a pas de prix : devis_prix_manquants (la règle du rail) et
--      le déclencheur quotes_envoi_chiffre sur tout nouvel envoi (YZ012), quel que soit le canal.
--   5. Chaque envoi est gardé : quote_envois, un journal écrit par la base à chaque envoi (version, date, canal,
--      destinataire, jeton, et ce que le client a reçu : titre, client, postes, total, hypothèses). Un devis envoyé, corrigé
--      puis renvoyé garde ainsi chaque version partie. Reprise : une ligne par devis déjà envoyé (contenu seulement si la
--      version envoyée est encore celle du devis).
--   6. Le devis sans plans : quotes.description peut être vide.
--
-- Rien n'est réécrit dans les devis existants : un devis déjà signé est verrouillé dès maintenant (rien d'autre), un devis
-- déjà envoyé ne change pas (le refus du prix manquant ne vise qu'un nouvel envoi), un PDF déjà gardé l'est désormais pour
-- de bon s'il a été signé. Données écrites : la reprise du journal des envois (0 ligne en local).
-- Codes : YZ010 (signé), YZ011 (preuve et PDF signé), YZ012 (prix manquant), YZ013 (envoi en cours), YZ014 (version),
-- YZ015 (perdu), 22023 (devis introuvable), 42501 (droits). Défaire : docs/defaire/20261117200000_devis_suretes.sql.

-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Les prix manquants : la règle du rail (chantiers_rail_partiel) et de quoteTotals, en une fonction.
create function public.devis_prix_manquants(p_positions jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select count(*)::integer
  from jsonb_array_elements(case when jsonb_typeof(p_positions) = 'array' then p_positions else '[]'::jsonb end) e
  where coalesce(e.value ->> 'option', 'false') <> 'true'
    and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number'
$$;
grant execute on function public.devis_prix_manquants(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 2. La copie et le devis sans plans.
alter table public.quotes add column copied_from uuid references public.quotes (id) on delete set null;
create index quotes_copied_from_idx on public.quotes (copied_from) where copied_from is not null;
alter table public.quotes drop constraint quotes_description_check;
alter table public.quotes add constraint quotes_description_check check (char_length(description) <= 10000);

-- Une copie ne naît jamais signée ni envoyée : l'équipe insère tout sauf l'envoi, la signature et les consultations.
revoke insert on public.quotes from authenticated;
grant insert (id, company_id, title, client_name, client_address, client_email, client_phone, description, plans_folder,
  files, status, error, positions, remarks, total, model, input_tokens, output_tokens, version, created_by, created_at,
  updated_at, outcome, outcome_amount, outcome_note, next_action_on, outcome_updated_at, replied_at, quoted_at, number,
  group_id, project_id, works_start_on, site_lat, site_lon, site_label, site_located_at, show_site, copied_from)
  on public.quotes to authenticated;
-- Truncate passe outre les déclencheurs : retiré à l'équipe et aux visiteurs sur les tables du devis (comme au lot 4).
revoke truncate on public.quotes, public.quote_acceptances, public.quote_sent_pdfs, public.quote_sent_tokens from anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. La réservation de l'envoi par e-mail : la ligne est le verrou ; tout ce qui part y est figé.
create table public.quote_send_reservations (
  quote_id uuid primary key references public.quotes (id) on delete cascade,
  reserved_at timestamptz not null default now(),
  version integer not null,
  recipient text not null check (char_length(recipient) between 3 and 320),
  subject text not null check (char_length(subject) between 1 and 200),
  text_body text not null check (char_length(text_body) between 1 and 20000),
  html_body text not null check (char_length(html_body) between 1 and 200000),
  accept_token_hash text not null check (accept_token_hash ~ '^[0-9a-f]{64}$'),
  token_encrypted text not null check (char_length(token_encrypted) between 1 and 500),
  accept_until date not null,
  pdf bytea not null check (octet_length(pdf) between 1 and 20971520),
  file_name text not null check (char_length(file_name) between 1 and 300),
  presign_png bytea check (presign_png is null or octet_length(presign_png) between 1 and 204800),
  presign_name text check (presign_name is null or char_length(presign_name) between 2 and 120),
  presign_role text check (presign_role is null or char_length(presign_role) <= 120),
  presign_at timestamptz,
  constraint quote_send_reservations_presign_complete
    check ((presign_png is null) = (presign_name is null) and (presign_png is null) = (presign_at is null))
);
alter table public.quote_send_reservations enable row level security;
create policy "Équipe : lecture des envois réservés" on public.quote_send_reservations
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.quote_send_reservations from anon, authenticated;
grant select (quote_id, reserved_at, version, recipient) on public.quote_send_reservations to authenticated;
revoke truncate on public.quote_send_reservations from service_role;

create function public.reserver_envoi_devis(
  p_quote_id uuid, p_version integer, p_recipient text, p_subject text, p_text_body text, p_html_body text,
  p_accept_token_hash text, p_token_encrypted text, p_accept_until date, p_pdf bytea, p_file_name text,
  p_presign_png bytea default null, p_presign_name text default null, p_presign_role text default null,
  p_presign_at timestamptz default null)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  q record;
  v_le timestamptz;
begin
  select x.status, x.version, x.accepted_at, x.sent_at, x.outcome, x.positions into q
  from public.quotes x where x.id = p_quote_id for update;
  if not found or q.status <> 'done' then
    raise exception 'Devis introuvable.' using errcode = '22023';
  end if;
  if q.version <> p_version then
    raise exception 'Le devis a été modifié entre-temps : rechargez la page avant de l''envoyer. Rien n''est parti.' using errcode = 'YZ014';
  end if;
  if q.accepted_at is not null then
    raise exception 'Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger.' using errcode = 'YZ010';
  end if;
  if q.sent_at is not null and q.outcome = 'perdu' then
    raise exception 'Ce devis est classé « Perdu » dans le suivi : remettez-le à l''étape « Devis envoyé » avant de le renvoyer.' using errcode = 'YZ015';
  end if;
  if public.devis_prix_manquants(q.positions) > 0 then
    raise exception 'Un poste n''a pas de prix : donnez-le, retirez le poste ou faites-en une option avant d''envoyer.' using errcode = 'YZ012';
  end if;
  insert into public.quote_send_reservations (quote_id, version, recipient, subject, text_body, html_body, accept_token_hash,
    token_encrypted, accept_until, pdf, file_name, presign_png, presign_name, presign_role, presign_at)
  values (p_quote_id, p_version, p_recipient, p_subject, p_text_body, p_html_body, p_accept_token_hash, p_token_encrypted,
    p_accept_until, p_pdf, p_file_name, p_presign_png, p_presign_name, p_presign_role, p_presign_at)
  on conflict (quote_id) do nothing
  returning reserved_at into v_le;
  if v_le is null then
    raise exception 'Un envoi de ce devis est déjà en cours ou attend votre confirmation : rien n''est reparti.' using errcode = 'YZ013';
  end if;
  return v_le;
end;
$$;
revoke execute on function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Le devis signé verrouillé ; un devis dont l'envoi attend sa confirmation ne change pas non plus.
create function public.quotes_signe_verrouille()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.accepted_at is not null then
      raise exception 'Ce devis est signé : il ne peut pas être supprimé.' using errcode = 'YZ010';
    end if;
    if exists (select 1 from public.quote_send_reservations r where r.quote_id = old.id) then
      raise exception 'Un envoi de ce devis attend votre confirmation : il ne peut pas être supprimé avant.' using errcode = 'YZ013';
    end if;
    return old;
  end if;
  if old.accepted_at is not null then
    -- Le contenu, l'envoi et le lien du devis signé.
    if (new.company_id, new.number, new.title, new.client_name, new.client_address, new.client_email, new.description,
        new.files, new.positions, new.remarks, new.total, new.version, new.group_id, new.status, new.plans_folder,
        new.error, new.model, new.input_tokens, new.output_tokens, new.created_at,
        new.sent_at, new.sent_version, new.sent_channel, new.sent_to, new.sent_subject, new.sent_message_id,
        new.accept_token_hash, new.accept_until)
       is distinct from
       (old.company_id, old.number, old.title, old.client_name, old.client_address, old.client_email, old.description,
        old.files, old.positions, old.remarks, old.total, old.version, old.group_id, old.status, old.plans_folder,
        old.error, old.model, old.input_tokens, old.output_tokens, old.created_at,
        old.sent_at, old.sent_version, old.sent_channel, old.sent_to, old.sent_subject, old.sent_message_id,
        old.accept_token_hash, old.accept_until)
      -- Un chantier, un devis d'origine ou un auteur supprimés détachent le devis (on delete set null) : seulement vers nul.
      or (new.project_id is distinct from old.project_id and new.project_id is not null)
      or (new.copied_from is distinct from old.copied_from and new.copied_from is not null)
      or (new.created_by is distinct from old.created_by and new.created_by is not null)
      -- La signature : elle ne s'efface ni ne se réécrit ; seule une signature plus récente de la version envoyée la
      -- remplace (accept_quote_signed, sur un devis renvoyé dans une nouvelle version avant cette migration).
      or ((new.accepted_at, new.accepted_name, new.accepted_version, new.accepted_title, new.accepted_gross, new.accepted_net)
            is distinct from
          (old.accepted_at, old.accepted_name, old.accepted_version, old.accepted_title, old.accepted_gross, old.accepted_net)
          and not (new.accepted_at is not null and new.accepted_version > old.accepted_version
                   and new.accepted_version = new.sent_version and new.accepted_version = new.version)) then
      raise exception 'Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger.' using errcode = 'YZ010';
    end if;
    return new;
  end if;
  -- Un envoi réservé : la version qui part est figée jusqu'à la confirmation (ou « Non, il n'est pas parti »).
  if new.version is distinct from old.version
     and exists (select 1 from public.quote_send_reservations r where r.quote_id = old.id) then
    raise exception 'Un envoi de ce devis attend votre confirmation : il ne peut pas être modifié avant.' using errcode = 'YZ013';
  end if;
  return new;
end;
$$;
revoke execute on function public.quotes_signe_verrouille() from public, anon, authenticated, service_role;
-- Après quotes_freeze_accepted_net et quotes_sent_channel (ordre alphabétique des déclencheurs « avant ») : il juge la
-- ligne telle qu'elle sera écrite.
create trigger quotes_signe_verrouille
  before update on public.quotes
  for each row execute function public.quotes_signe_verrouille();
create trigger quotes_signe_garde
  before delete on public.quotes
  for each row execute function public.quotes_signe_verrouille();

-- 4. Le refus d'un envoi avec un prix manquant, quel que soit le canal (e-mail, lien, main propre).
create function public.quotes_envoi_chiffre()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sent_version is distinct from old.sent_version and new.sent_version is not null
     and public.devis_prix_manquants(new.positions) > 0 then
    raise exception 'Un poste n''a pas de prix : donnez-le, retirez le poste ou faites-en une option avant d''envoyer.' using errcode = 'YZ012';
  end if;
  return new;
end;
$$;
revoke execute on function public.quotes_envoi_chiffre() from public, anon, authenticated, service_role;
create trigger quotes_envoi_chiffre
  before update of sent_version, sent_at on public.quotes
  for each row execute function public.quotes_envoi_chiffre();

-- La preuve de signature : jamais modifiée ni effacée (seule la date de la confirmation envoyée au client se pose).
create function public.quote_acceptances_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'La preuve de signature du client ne peut être ni modifiée ni effacée.' using errcode = 'YZ011';
  end if;
  if (to_jsonb(new) - 'confirmation_sent_at') is distinct from (to_jsonb(old) - 'confirmation_sent_at')
     or (old.confirmation_sent_at is not null and new.confirmation_sent_at is distinct from old.confirmation_sent_at) then
    raise exception 'La preuve de signature du client ne peut être ni modifiée ni effacée.' using errcode = 'YZ011';
  end if;
  return new;
end;
$$;
revoke execute on function public.quote_acceptances_garde() from public, anon, authenticated, service_role;
create trigger quote_acceptances_garde
  before update or delete on public.quote_acceptances
  for each row execute function public.quote_acceptances_garde();

-- Le PDF signé par le client : jamais remplacé ni effacé (l'upsert de storeSentPdf passe par « on conflict do update »).
create function public.quote_sent_pdfs_signe_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.quote_acceptances a where a.quote_id = old.quote_id and a.accept_token_hash = old.accept_token_hash) then
    raise exception 'Le PDF signé par le client ne peut pas être remplacé.' using errcode = 'YZ011';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke execute on function public.quote_sent_pdfs_signe_garde() from public, anon, authenticated, service_role;
create trigger quote_sent_pdfs_signe_garde
  before update or delete on public.quote_sent_pdfs
  for each row execute function public.quote_sent_pdfs_signe_garde();

-- L'historique des jetons envoyés : un lien remplacé montre encore l'entreprise ; rien ne le réécrit (le serveur l'ajoute).
revoke update, delete on public.quote_sent_tokens from service_role;
-- La preuve : le serveur l'ajoute et pose la date de la confirmation, rien d'autre (le déclencheur le redit pour tous).
revoke update, delete on public.quote_acceptances from service_role;
grant update (confirmation_sent_at) on public.quote_acceptances to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 5. Le journal des envois : chaque version partie, ce que le client a reçu.
create table public.quote_envois (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes (id) on delete cascade,
  version integer,
  sent_at timestamptz not null,
  channel text check (channel is null or channel in ('email', 'lien', 'main_propre')),
  sent_to text,
  subject text,
  accept_token_hash text,
  -- Ce que le client a reçu (nul pour une reprise dont la version envoyée n'est plus celle du devis : pas gardée avant).
  title text,
  client_name text,
  client_address text,
  client_email text,
  positions jsonb,
  total numeric,
  remarks text,
  contenu_garde boolean not null default true,
  created_at timestamptz not null default now()
);
create index quote_envois_quote_id_idx on public.quote_envois (quote_id, sent_at);
alter table public.quote_envois enable row level security;
create policy "Équipe : lecture des envois de devis" on public.quote_envois
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.quote_envois from anon, authenticated, service_role;
grant select on public.quote_envois to authenticated, service_role;

create function public.quotes_journal_envoi()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sent_at is not null
     and (tg_op = 'INSERT' or (new.sent_at, new.sent_version) is distinct from (old.sent_at, old.sent_version)) then
    insert into public.quote_envois (quote_id, version, sent_at, channel, sent_to, subject, accept_token_hash, title,
      client_name, client_address, client_email, positions, total, remarks)
    values (new.id, new.sent_version, new.sent_at, new.sent_channel, new.sent_to, new.sent_subject, new.accept_token_hash,
      new.title, new.client_name, new.client_address, new.client_email, new.positions, new.total, new.remarks);
  end if;
  return null;
end;
$$;
revoke execute on function public.quotes_journal_envoi() from public, anon, authenticated, service_role;
create trigger quotes_journal_envoi
  after insert or update of sent_at, sent_version on public.quotes
  for each row execute function public.quotes_journal_envoi();

-- Reprise : chaque devis déjà envoyé a sa ligne ; le contenu seulement si la version envoyée est encore celle du devis.
insert into public.quote_envois (quote_id, version, sent_at, channel, sent_to, subject, accept_token_hash, title, client_name,
  client_address, client_email, positions, total, remarks, contenu_garde, created_at)
select q.id, q.sent_version, q.sent_at, q.sent_channel, q.sent_to, q.sent_subject, q.accept_token_hash,
  case when g.meme then q.title end, case when g.meme then q.client_name end, case when g.meme then q.client_address end,
  case when g.meme then q.client_email end, case when g.meme then q.positions end, case when g.meme then q.total end,
  case when g.meme then q.remarks end, g.meme, q.sent_at
from public.quotes q
cross join lateral (select q.sent_version is not distinct from q.version as meme) g
where q.sent_at is not null;
