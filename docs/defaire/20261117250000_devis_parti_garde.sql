-- Défaire la migration 20261117250000_devis_parti_garde (lot 5), en une seule transaction : la garde des devis et celle
-- des entreprises reprennent leur définition de 20261117240000 (un devis envoyé, pas signé, redevient supprimable, son
-- journal et ses PDF avec lui) ; puis la migration quitte supabase_migrations.schema_migrations.
--
-- Rien n'est perdu au moment de défaire. Ordre : voir la note de mise en ligne (l'ordre pour défaire toute la base de la
-- version 4) : après les plus récentes, avant 20261117240000.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117250000_devis_parti_garde.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117250000_devis_parti_garde.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117250000') then
    raise exception 'une migration plus récente que 20261117250000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117250000') then
    raise exception 'la migration 20261117250000 n''est pas en place : rien à défaire';
  end if;
  raise notice 'devis envoyés qui redeviennent supprimables : %', (select count(*) from public.quotes where sent_at is not null and accepted_at is null and signed_on_paper_on is null);
end;
$$;

CREATE OR REPLACE FUNCTION public.quotes_signe_verrouille()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    -- 20261117240000 : un devis signé garde « gagné » ; la note interne et le montant final restent modifiables.
    if new.outcome is distinct from old.outcome and new.outcome is distinct from 'gagne' then
      raise exception 'Ce devis est signé : son suivi reste « Gagné ».' using errcode = 'YZ010';
    end if;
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
$function$;

CREATE OR REPLACE FUNCTION public.companies_devis_signe_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.quotes q where q.company_id = old.id and (q.accepted_at is not null or q.signed_on_paper_on is not null)) then
    raise exception 'Cette entreprise a un devis signé : elle ne peut pas être supprimée.' using errcode = 'YZ016';
  end if;
  if exists (select 1 from public.quotes q where q.company_id = old.id and q.outcome = 'gagne') then
    raise exception 'Cette entreprise a un devis noté gagné : elle ne peut pas être supprimée.' using errcode = 'YZ016';
  end if;
  return old;
end;
$function$;

delete from supabase_migrations.schema_migrations where version = '20261117250000';

commit;
