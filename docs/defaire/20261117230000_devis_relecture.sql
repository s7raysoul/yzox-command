-- Défaire la migration 20261117230000_devis_relecture (lot 5), en une seule transaction : le verrou du devis signé, le
-- refus du prix manquant, la garde des entreprises, la signature en ligne, la réservation et le journal des envois
-- reprennent leur définition de 20261117220000 ; le devis signé sur papier, la date d'un envoi réservé et ce que le
-- journal gardait en plus (rabais, escompte, introduction, conditions, validité, fiche, PDF) sont retirés ; puis la
-- migration quitte supabase_migrations.schema_migrations.
--
-- Perdu : les signatures sur papier notées (le devis redevient modifiable s'il n'est pas signé en ligne : le script dit
-- combien, et s'arrête s'il y en a, pour ne pas déverrouiller en silence), les PDF gardés dans le journal, ce que le
-- journal gardait en plus. S'arrête aussi si un envoi réservé attend (sa date serait perdue).
--
-- Ordre : d'abord les plus récentes (voir la note de mise en ligne : l'ordre pour défaire toute la base de la version 4),
-- puis celle-ci, puis 20261117220000. Quand : après avoir remis le code d'avant (celui qui n'écrit ni signed_on_paper_on
-- ni p_dated_at).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117230000_devis_relecture.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117230000_devis_relecture.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117230000') then
    raise exception 'une migration plus récente que 20261117230000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117230000') then
    raise exception 'la migration 20261117230000 n''est pas en place : rien à défaire';
  end if;
  if exists (select 1 from public.quotes where signed_on_paper_on is not null) then
    raise exception 'des devis sont signés sur papier (%) : les défaire les déverrouillerait ; décidez d''abord quoi en faire',
      (select count(*) from public.quotes where signed_on_paper_on is not null);
  end if;
  if exists (select 1 from public.quote_send_reservations) then
    raise exception 'un envoi réservé attend sa confirmation (%) : confirmez-le ou retirez-le d''abord',
      (select count(*) from public.quote_send_reservations);
  end if;
  raise notice 'PDF gardés dans le journal des envois (perdus) : %', (select count(*) from public.quote_envois where pdf is not null);
end;
$$;

drop trigger quote_sent_pdfs_au_journal on public.quote_sent_pdfs;
drop function public.quote_sent_pdfs_au_journal();
drop trigger quotes_journal_envoi on public.quotes;
CREATE OR REPLACE FUNCTION public.quotes_journal_envoi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;

create trigger quotes_journal_envoi
  after insert or update of sent_at, sent_version on public.quotes
  for each row execute function public.quotes_journal_envoi();
alter table public.quote_envois
  drop column accept_until, drop column discount_kind, drop column discount_value, drop column cash_discount_percent,
  drop column cash_discount_days, drop column intro_text, drop column terms_text, drop column validity_days,
  drop column client_id, drop column client_phone, drop column file_name, drop column pdf;

drop function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz, timestamptz, text);
CREATE OR REPLACE FUNCTION public.reserver_envoi_devis(p_quote_id uuid, p_version integer, p_recipient text, p_subject text, p_text_body text, p_html_body text, p_accept_token_hash text, p_token_encrypted text, p_accept_until date, p_pdf bytea, p_file_name text, p_presign_png bytea DEFAULT NULL::bytea, p_presign_name text DEFAULT NULL::text, p_presign_role text DEFAULT NULL::text, p_presign_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$
;

revoke execute on function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz)
  to service_role;
revoke select (dated_at, channel) on public.quote_send_reservations from authenticated;
alter table public.quote_send_reservations drop constraint quote_send_reservations_email_complet, drop column dated_at, drop column channel;
alter table public.quote_send_reservations
  alter column recipient set not null, alter column subject set not null, alter column text_body set not null,
  alter column html_body set not null, alter column accept_token_hash set not null, alter column token_encrypted set not null,
  alter column accept_until set not null, alter column pdf set not null, alter column file_name set not null;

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
    coalesce(p_chosen_options, '[]'::jsonb)
  )
  returning id into proof_id;
  return proof_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.companies_devis_signe_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.quotes q where q.company_id = old.id and q.accepted_at is not null) then
    raise exception 'Cette entreprise a un devis signé : elle ne peut pas être supprimée.' using errcode = 'YZ016';
  end if;
  return old;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.quotes_envoi_chiffre()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.sent_version is distinct from old.sent_version and new.sent_version is not null
     and public.devis_prix_manquants(new.positions) > 0 then
    raise exception 'Un poste n''a pas de prix : donnez-le, retirez le poste ou faites-en une option avant d''envoyer.' using errcode = 'YZ012';
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.quotes_signe_verrouille()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
$function$
;

drop trigger quotes_envoi_chiffre on public.quotes;
create trigger quotes_envoi_chiffre
  before update of sent_version, sent_at on public.quotes
  for each row execute function public.quotes_envoi_chiffre();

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
      when new.sent_message_id is not null and new.sent_message_id is distinct from old.sent_message_id then 'email'
      when new.accept_token_hash is not null and new.accept_token_hash is distinct from old.accept_token_hash then 'lien'
      else 'main_propre'
    end;
  end if;
  return new;
end;
$function$;

drop trigger quotes_signe_sur_papier on public.quotes;
drop function public.quotes_signe_sur_papier();
revoke update (signed_on_paper_on, signed_on_paper_by) on public.quotes from authenticated;
alter table public.quotes drop column signed_on_paper_on, drop column signed_on_paper_by;
drop function public.devis_postes_de_base(jsonb);

delete from supabase_migrations.schema_migrations where version = '20261117230000';

commit;
