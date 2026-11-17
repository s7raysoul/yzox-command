-- Lot 5 « le devis », relecture (17.11.2026) : ce que le journal des envois garde, le devis signé sur papier, et les
-- brèches fermées (signature à version nulle, devis sans poste, renvoi d'un lien dans la même version, lien ou main
-- propre pendant une réservation, signature pendant une lecture de plans, suppression d'un devis gagné).
--
--   G2. quote_envois garde tout ce que le client a reçu : rabais, escompte, introduction, conditions, validité (en jours
--       et accept_until), fiche du carnet, et le PDF de chaque envoi (copié de quote_sent_pdfs par son jeton, à l'envoi ou
--       dès que le PDF est gardé ; quote_sent_pdfs n'est jamais modifié par là, le PDF signé non plus).
--   1.  accept_quote_signed n'écrit rien sur un devis qui n'est pas prêt (status <> 'done') ni signé sur papier.
--   2.  Le verrou de la signature : une signature plus récente ne passe que si l'ancienne avait une version (plus de
--       comparaison nulle qui laissait réécrire la signature).
--   3.  YZ018 « Ce devis n'a encore aucun poste. » : un envoi (ou une signature sur papier) sans aucun poste du devis de
--       base est refusé (devis_postes_de_base).
--   4.  Le refus du prix manquant et du devis sans poste voit tout nouvel envoi : nouvelle version, nouvelle date ou nouveau
--       lien dans la même version.
--   5.  Pendant une réservation, seul l'envoi réservé s'enregistre : pour un e-mail, celui qui porte son jeton ; pour un lien
--       ou une remise en main propre, un envoi de ce canal-là. Le reste : YZ013.
--   6.  quotes.signed_on_paper_on (le jour) et signed_on_paper_by : l'équipe le pose une fois, de nul vers une date, sur un
--       devis prêt, pas signé en ligne, chiffré ; ensuite le devis est verrouillé comme un devis signé en ligne (sans
--       preuve en ligne), suivi, note interne et montant final restent modifiables.
--   m.  Un devis noté gagné ne se supprime pas (YZ010) ; une entreprise qui a un devis signé (en ligne, sur papier) ou
--       noté gagné non plus (YZ016).
--   p.  quote_send_reservations.dated_at : le jour que portent le PDF et l'e-mail réservés ; reserver_envoi_devis prend
--       p_dated_at (défaut maintenant).
--   5b. quotes_sent_channel : un e-mail réservé confirmé sans identifiant de message (« Oui, il est parti ») reste noté
--       « email » (il passait à « lien » quand le précédent envoi était déjà un e-mail).
--   q.  Le lien à partager et « Remis en main propre » prennent la même réservation le temps d'écrire leur envoi :
--       quote_send_reservations.channel ('email', 'lien', 'main_propre') ; hors e-mail, le contenu de l'e-mail est
--       facultatif ; reserver_envoi_devis prend p_channel (défaut 'email'), les autres paramètres facultatifs hors e-mail.
--
-- Données écrites : la reprise du journal (ce que les envois déjà gardés avaient reçu, quand la version partie est encore
-- celle du devis ; le PDF quand il est encore gardé) — 0 ligne en local. Défaire :
-- docs/defaire/20261117230000_devis_relecture.sql.

-- ---------------------------------------------------------------------------------------------------------------------
-- 3. Les postes du devis de base (hors options).
create function public.devis_postes_de_base(p_positions jsonb)
returns integer
language sql
immutable
set search_path = ''
as $$
  select count(*)::integer
  from jsonb_array_elements(case when jsonb_typeof(p_positions) = 'array' then p_positions else '[]'::jsonb end) e
  where coalesce(e.value ->> 'option', 'false') <> 'true'
$$;
grant execute on function public.devis_postes_de_base(jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- 6. Le devis signé sur papier.
alter table public.quotes
  add column signed_on_paper_on date,
  add column signed_on_paper_by uuid references auth.users (id) on delete set null;
grant update (signed_on_paper_on, signed_on_paper_by) on public.quotes to authenticated;

create function public.quotes_signe_sur_papier()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
begin
  if tg_op = 'UPDATE' and new.signed_on_paper_on is not distinct from old.signed_on_paper_on then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.signed_on_paper_on is not null then
    raise exception 'Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger.' using errcode = 'YZ010';
  end if;
  if new.signed_on_paper_on is null then
    return new;
  end if;
  if new.accepted_at is not null then
    raise exception 'Ce devis est déjà signé en ligne.' using errcode = 'YZ010';
  end if;
  if new.status <> 'done' then
    raise exception 'Le devis n''est pas prêt.' using errcode = '22023';
  end if;
  if public.devis_postes_de_base(new.positions) = 0 then
    raise exception 'Ce devis n''a encore aucun poste.' using errcode = 'YZ018';
  end if;
  if public.devis_prix_manquants(new.positions) > 0 then
    raise exception 'Un poste n''a pas de prix : donnez-le, retirez le poste ou faites-en une option avant d''envoyer.' using errcode = 'YZ012';
  end if;
  if new.signed_on_paper_on > v_jour then
    raise exception 'La date de la signature ne peut pas être dans le futur.' using errcode = '22023';
  end if;
  if new.signed_on_paper_on < (new.created_at at time zone 'Europe/Zurich')::date then
    raise exception 'La date de la signature ne peut pas précéder le devis.' using errcode = '22023';
  end if;
  -- Qui l'a noté : la personne connectée (l'équipe), sinon ce que le serveur écrit.
  new.signed_on_paper_by := coalesce((select auth.uid()), new.signed_on_paper_by);
  return new;
end;
$$;
revoke execute on function public.quotes_signe_sur_papier() from public, anon, authenticated, service_role;
create trigger quotes_signe_sur_papier
  before insert or update of signed_on_paper_on on public.quotes
  for each row execute function public.quotes_signe_sur_papier();

-- ---------------------------------------------------------------------------------------------------------------------
-- 1, 2, 5, 6, m. Le verrou du devis signé (en ligne ou sur papier).
create or replace function public.quotes_signe_verrouille()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_r record;
begin
  if tg_op = 'DELETE' then
    if old.accepted_at is not null or old.signed_on_paper_on is not null then
      raise exception 'Ce devis est signé : il ne peut pas être supprimé.' using errcode = 'YZ010';
    end if;
    -- 20261117230000 : un devis noté gagné ne se supprime pas non plus.
    if old.outcome = 'gagne' then
      raise exception 'Ce devis est noté gagné : il ne peut pas être supprimé.' using errcode = 'YZ010';
    end if;
    if exists (select 1 from public.quote_send_reservations r where r.quote_id = old.id) then
      raise exception 'Un envoi de ce devis attend votre confirmation : il ne peut pas être supprimé avant.' using errcode = 'YZ013';
    end if;
    return old;
  end if;
  if old.accepted_at is not null or old.signed_on_paper_on is not null then
    -- Le contenu, l'envoi et le lien du devis signé.
    if (new.company_id, new.number, new.title, new.client_name, new.client_address, new.client_email, new.description,
        new.files, new.positions, new.remarks, new.total, new.version, new.group_id, new.status, new.plans_folder,
        new.error, new.model, new.input_tokens, new.output_tokens, new.created_at,
        new.sent_at, new.sent_version, new.sent_channel, new.sent_to, new.sent_subject, new.sent_message_id,
        new.accept_token_hash, new.accept_until, new.signed_on_paper_on)
       is distinct from
       (old.company_id, old.number, old.title, old.client_name, old.client_address, old.client_email, old.description,
        old.files, old.positions, old.remarks, old.total, old.version, old.group_id, old.status, old.plans_folder,
        old.error, old.model, old.input_tokens, old.output_tokens, old.created_at,
        old.sent_at, old.sent_version, old.sent_channel, old.sent_to, old.sent_subject, old.sent_message_id,
        old.accept_token_hash, old.accept_until, old.signed_on_paper_on)
      -- 20261117210000 : ce que le devis a en propre (rabais, escompte, introduction, conditions, validité).
      or (new.discount_kind, new.discount_value, new.cash_discount_percent, new.cash_discount_days, new.intro_text,
          new.terms_text, new.validity_days)
         is distinct from
         (old.discount_kind, old.discount_value, old.cash_discount_percent, old.cash_discount_days, old.intro_text,
          old.terms_text, old.validity_days)
      -- 20261117210000 : la fiche du carnet : rattacher un devis signé (de nul vers une fiche) reste permis, pas en changer.
      or (new.client_id is distinct from old.client_id and old.client_id is not null)
      -- Un chantier, un devis d'origine ou un auteur supprimés détachent le devis (on delete set null) : seulement vers nul.
      or (new.project_id is distinct from old.project_id and new.project_id is not null)
      or (new.copied_from is distinct from old.copied_from and new.copied_from is not null)
      or (new.created_by is distinct from old.created_by and new.created_by is not null)
      or (new.signed_on_paper_by is distinct from old.signed_on_paper_by and new.signed_on_paper_by is not null)
      -- La signature : elle ne s'efface ni ne se réécrit ; seule une signature plus récente de la version envoyée la
      -- remplace (accept_quote_signed, sur un devis renvoyé dans une nouvelle version avant 20261117200000), et seulement
      -- si l'ancienne avait une version (20261117230000 : une version nulle ne laisse plus passer de réécriture).
      or ((new.accepted_at, new.accepted_name, new.accepted_version, new.accepted_title, new.accepted_gross, new.accepted_net)
            is distinct from
          (old.accepted_at, old.accepted_name, old.accepted_version, old.accepted_title, old.accepted_gross, old.accepted_net)
          and not coalesce(new.accepted_at is not null and old.accepted_at is not null and old.accepted_version is not null
                           and new.accepted_version > old.accepted_version
                           and new.accepted_version = new.sent_version and new.accepted_version = new.version, false)) then
      raise exception 'Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger.' using errcode = 'YZ010';
    end if;
    return new;
  end if;
  -- Un envoi réservé : la version qui part est figée jusqu'à la confirmation (ou « Non, il n'est pas parti »).
  if new.version is distinct from old.version
     and exists (select 1 from public.quote_send_reservations r where r.quote_id = old.id) then
    raise exception 'Un envoi de ce devis attend votre confirmation : il ne peut pas être modifié avant.' using errcode = 'YZ013';
  end if;
  -- 20261117230000 : pendant une réservation, seul l'envoi réservé s'enregistre. Un e-mail : celui qui porte le jeton de la
  -- réservation (le canal n'est pas lu : quotes_sent_channel le recalcule en « lien » quand un e-mail sans identifiant suit
  -- un e-mail) ; un lien à partager ou une remise en main propre : un envoi de ce canal-là. La réservation n'est lue que si
  -- un envoi change (seul le serveur écrit l'envoi).
  if (new.sent_at, new.sent_version, new.sent_channel, new.accept_token_hash)
       is distinct from (old.sent_at, old.sent_version, old.sent_channel, old.accept_token_hash) then
    select r.channel, r.accept_token_hash into v_r from public.quote_send_reservations r where r.quote_id = old.id;
    if found and not (case when v_r.channel = 'email' then new.accept_token_hash is not distinct from v_r.accept_token_hash
                           else new.sent_channel is not distinct from v_r.channel end) then
      raise exception 'Un envoi de ce devis par e-mail attend votre confirmation : rien d''autre ne part avant.' using errcode = 'YZ013';
    end if;
  end if;
  return new;
end;
$$;

-- 5. Le canal d'un e-mail réservé confirmé sans identifiant de message.
CREATE OR REPLACE FUNCTION public.quotes_sent_channel()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'INSERT' then
    if new.sent_at is not null and new.sent_channel is null then
      new.sent_channel := case
        when new.sent_message_id is not null then 'email'
        when new.accept_token_hash is not null then 'lien'
        else 'main_propre'
      end;
    end if;
  elsif new.sent_at is not null and new.sent_at is distinct from old.sent_at and new.sent_channel is not distinct from old.sent_channel then
    new.sent_channel := case
      -- 20261117230000 : l'e-mail réservé qui part sans identifiant de message (« Oui, il est parti ») reste un e-mail.
      when exists (select 1 from public.quote_send_reservations r
                   where r.quote_id = new.id and r.channel = 'email' and r.accept_token_hash = new.accept_token_hash) then 'email'
      when new.sent_message_id is not null and new.sent_message_id is distinct from old.sent_message_id then 'email'
      when new.accept_token_hash is not null and new.accept_token_hash is distinct from old.accept_token_hash then 'lien'
      else 'main_propre'
    end;
  end if;
  return new;
end;
$function$;

-- 3, 4. Tout nouvel envoi (nouvelle version, nouvelle date, nouveau lien) : chiffré, avec au moins un poste.
create or replace function public.quotes_envoi_chiffre()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sent_version is not null
     and (new.sent_version, new.sent_at, new.accept_token_hash) is distinct from (old.sent_version, old.sent_at, old.accept_token_hash) then
    if public.devis_postes_de_base(new.positions) = 0 then
      raise exception 'Ce devis n''a encore aucun poste.' using errcode = 'YZ018';
    end if;
    if public.devis_prix_manquants(new.positions) > 0 then
      raise exception 'Un poste n''a pas de prix : donnez-le, retirez le poste ou faites-en une option avant d''envoyer.' using errcode = 'YZ012';
    end if;
  end if;
  return new;
end;
$$;
drop trigger quotes_envoi_chiffre on public.quotes;
create trigger quotes_envoi_chiffre
  before update of sent_version, sent_at, accept_token_hash on public.quotes
  for each row execute function public.quotes_envoi_chiffre();

-- m. Une entreprise qui a un devis signé (en ligne ou sur papier) ou noté gagné ne se supprime pas.
create or replace function public.companies_devis_signe_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.quotes q where q.company_id = old.id and (q.accepted_at is not null or q.signed_on_paper_on is not null)) then
    raise exception 'Cette entreprise a un devis signé : elle ne peut pas être supprimée.' using errcode = 'YZ016';
  end if;
  if exists (select 1 from public.quotes q where q.company_id = old.id and q.outcome = 'gagne') then
    raise exception 'Cette entreprise a un devis noté gagné : elle ne peut pas être supprimée.' using errcode = 'YZ016';
  end if;
  return old;
end;
$$;

-- 1. La signature en ligne : seulement sur un devis prêt, pas signé sur papier.
CREATE OR REPLACE FUNCTION public.accept_quote_signed(p_quote_id uuid, p_version integer, p_token_hash text, p_accepted_at timestamp with time zone, p_name text, p_title text, p_gross numeric, p_consent_text text, p_signature_png bytea, p_net numeric DEFAULT NULL::numeric, p_chosen_options jsonb DEFAULT '[]'::jsonb, p_replied_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_quoted_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_pdf_sha256 text DEFAULT NULL::text, p_ip_hash text DEFAULT NULL::text, p_user_agent_hash text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
      outcome_amount = coalesce(p_net, q.outcome_amount),
      outcome_updated_at = p_accepted_at,
      replied_at = coalesce(q.replied_at, p_replied_at),
      quoted_at = coalesce(q.quoted_at, p_quoted_at)
  where q.id = p_quote_id
    and q.accept_token_hash = p_token_hash
    and q.version = p_version
    and q.sent_version = p_version
    and (q.accepted_version is null or q.accepted_version <> p_version)
    and q.accept_until >= (now() at time zone 'Europe/Zurich')::date
    and (q.outcome is null or q.outcome <> 'perdu')
    -- 20261117230000 : un devis en lecture de plans joints, ou signé sur papier, ne se signe pas en ligne.
    and q.status = 'done'
    and q.signed_on_paper_on is null;
  if not found then
    return null;
  end if;
  insert into public.quote_acceptances (
    quote_id, quote_version, accepted_at, accepted_name, consent_text, signature_png, pdf_sha256, accept_token_hash, ip_hash, user_agent_hash,
    chosen_options
  )
  values (
    p_quote_id, p_version, p_accepted_at, p_name, p_consent_text, p_signature_png, p_pdf_sha256, p_token_hash, p_ip_hash, p_user_agent_hash,
    coalesce(p_chosen_options, '[]'::jsonb)
  )
  returning id into proof_id;
  return proof_id;
end;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- p. La date que porte un envoi réservé ; 3. le devis sans poste refusé à la réservation.
alter table public.quote_send_reservations
  add column dated_at timestamptz not null default now(),
  -- q. Le canal réservé ; hors e-mail, rien de l'e-mail n'est gardé.
  add column channel text not null default 'email' check (channel in ('email', 'lien', 'main_propre'));
alter table public.quote_send_reservations
  alter column recipient drop not null, alter column subject drop not null, alter column text_body drop not null,
  alter column html_body drop not null, alter column accept_token_hash drop not null, alter column token_encrypted drop not null,
  alter column accept_until drop not null, alter column pdf drop not null, alter column file_name drop not null,
  add constraint quote_send_reservations_email_complet check (channel <> 'email' or (recipient is not null and subject is not null
    and text_body is not null and html_body is not null and accept_token_hash is not null and token_encrypted is not null
    and accept_until is not null and pdf is not null and file_name is not null));
grant select (dated_at, channel) on public.quote_send_reservations to authenticated;
drop function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz);
create function public.reserver_envoi_devis(
  p_quote_id uuid, p_version integer, p_recipient text default null, p_subject text default null, p_text_body text default null,
  p_html_body text default null, p_accept_token_hash text default null, p_token_encrypted text default null,
  p_accept_until date default null, p_pdf bytea default null, p_file_name text default null,
  p_presign_png bytea default null, p_presign_name text default null, p_presign_role text default null,
  p_presign_at timestamptz default null, p_dated_at timestamptz default null, p_channel text default 'email')
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  q record;
  v_le timestamptz;
begin
  select x.status, x.version, x.accepted_at, x.signed_on_paper_on, x.sent_at, x.outcome, x.positions into q
  from public.quotes x where x.id = p_quote_id for update;
  if not found or q.status <> 'done' then
    raise exception 'Devis introuvable.' using errcode = '22023';
  end if;
  if q.version <> p_version then
    raise exception 'Le devis a été modifié entre-temps : rechargez la page avant de l''envoyer. Rien n''est parti.' using errcode = 'YZ014';
  end if;
  if q.accepted_at is not null or q.signed_on_paper_on is not null then
    raise exception 'Ce devis est signé : il ne peut plus être modifié. Faites-en une copie pour le corriger.' using errcode = 'YZ010';
  end if;
  if q.sent_at is not null and q.outcome = 'perdu' then
    raise exception 'Ce devis est classé « Perdu » dans le suivi : remettez-le à l''étape « Devis envoyé » avant de le renvoyer.' using errcode = 'YZ015';
  end if;
  if public.devis_postes_de_base(q.positions) = 0 then
    raise exception 'Ce devis n''a encore aucun poste.' using errcode = 'YZ018';
  end if;
  if public.devis_prix_manquants(q.positions) > 0 then
    raise exception 'Un poste n''a pas de prix : donnez-le, retirez le poste ou faites-en une option avant d''envoyer.' using errcode = 'YZ012';
  end if;
  if coalesce(p_channel, 'email') not in ('email', 'lien', 'main_propre') then
    raise exception 'Canal d''envoi inconnu.' using errcode = '22023';
  end if;
  if coalesce(p_channel, 'email') = 'email' and (p_recipient is null or p_subject is null or p_text_body is null or p_html_body is null
     or p_accept_token_hash is null or p_token_encrypted is null or p_accept_until is null or p_pdf is null or p_file_name is null) then
    raise exception 'Envoi par e-mail incomplet.' using errcode = '22023';
  end if;
  insert into public.quote_send_reservations (quote_id, version, recipient, subject, text_body, html_body, accept_token_hash,
    token_encrypted, accept_until, pdf, file_name, presign_png, presign_name, presign_role, presign_at, dated_at, channel)
  values (p_quote_id, p_version, p_recipient, p_subject, p_text_body, p_html_body, p_accept_token_hash, p_token_encrypted,
    p_accept_until, p_pdf, p_file_name, p_presign_png, p_presign_name, p_presign_role, p_presign_at, coalesce(p_dated_at, now()),
    coalesce(p_channel, 'email'))
  on conflict (quote_id) do nothing
  returning reserved_at into v_le;
  if v_le is null then
    raise exception 'Un envoi de ce devis est déjà en cours ou attend votre confirmation : rien n''est reparti.' using errcode = 'YZ013';
  end if;
  return v_le;
end;
$$;
revoke execute on function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz, timestamptz, text)
  to service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- G2. Le journal des envois : tout ce que le client a reçu, PDF compris.
alter table public.quote_envois
  add column accept_until date,
  add column discount_kind text,
  add column discount_value numeric,
  add column cash_discount_percent numeric,
  add column cash_discount_days integer,
  add column intro_text text,
  add column terms_text text,
  add column validity_days integer,
  -- La fiche du carnet au moment de l'envoi (sans clé : le journal ne retient pas une fiche qu'on voudrait supprimer).
  add column client_id uuid,
  add column client_phone text,
  add column file_name text,
  add column pdf bytea;

create or replace function public.quotes_journal_envoi()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sent_at is not null
     and (tg_op = 'INSERT' or (new.sent_at, new.sent_version, new.accept_token_hash)
            is distinct from (old.sent_at, old.sent_version, old.accept_token_hash)) then
    insert into public.quote_envois (quote_id, version, sent_at, channel, sent_to, subject, accept_token_hash, title,
      client_name, client_address, client_email, positions, total, remarks, accept_until, discount_kind, discount_value,
      cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days, client_id, client_phone, file_name, pdf)
    select new.id, new.sent_version, new.sent_at, new.sent_channel, new.sent_to, new.sent_subject, new.accept_token_hash,
      new.title, new.client_name, new.client_address, new.client_email, new.positions, new.total, new.remarks,
      new.accept_until, new.discount_kind, new.discount_value, new.cash_discount_percent, new.cash_discount_days,
      new.intro_text, new.terms_text, new.validity_days, new.client_id, new.client_phone, p.file_name, p.pdf
    from (select 1) x
    left join public.quote_sent_pdfs p on p.quote_id = new.id and p.accept_token_hash = new.accept_token_hash;
  end if;
  return null;
end;
$$;
drop trigger quotes_journal_envoi on public.quotes;
create trigger quotes_journal_envoi
  after insert or update of sent_at, sent_version, accept_token_hash on public.quotes
  for each row execute function public.quotes_journal_envoi();

-- Le PDF gardé après l'envoi noté (lien à partager) : recopié dans la ligne du journal de son jeton, une fois.
create function public.quote_sent_pdfs_au_journal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.quote_envois e set pdf = new.pdf, file_name = new.file_name
  where e.quote_id = new.quote_id and e.accept_token_hash = new.accept_token_hash and e.pdf is null;
  return null;
end;
$$;
revoke execute on function public.quote_sent_pdfs_au_journal() from public, anon, authenticated, service_role;
create trigger quote_sent_pdfs_au_journal
  after insert or update of pdf on public.quote_sent_pdfs
  for each row execute function public.quote_sent_pdfs_au_journal();

-- Reprise : le dernier envoi de chaque devis reçoit ce qu'il avait en propre si sa version est encore celle du devis ;
-- chaque ligne reçoit le PDF encore gardé pour son jeton.
update public.quote_envois e set accept_until = q.accept_until, discount_kind = q.discount_kind, discount_value = q.discount_value,
  cash_discount_percent = q.cash_discount_percent, cash_discount_days = q.cash_discount_days, intro_text = q.intro_text,
  terms_text = q.terms_text, validity_days = q.validity_days, client_id = q.client_id, client_phone = q.client_phone
from public.quotes q
where q.id = e.quote_id and e.contenu_garde and e.version is not distinct from q.sent_version and q.sent_version = q.version
  and e.sent_at = q.sent_at;
update public.quote_envois e set pdf = p.pdf, file_name = p.file_name
from public.quote_sent_pdfs p
where p.quote_id = e.quote_id and p.accept_token_hash = e.accept_token_hash and e.pdf is null;
