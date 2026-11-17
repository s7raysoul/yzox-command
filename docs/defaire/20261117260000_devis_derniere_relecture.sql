-- Défaire la migration 20261117260000_devis_derniere_relecture (lot 5), en une seule transaction : la signature en
-- ligne, la signature sur papier et le verrou du devis signé reprennent leur définition de 20261117250000 ; les gardes
-- des relances et l'origine du montant final sont retirées ; puis la migration quitte supabase_migrations.schema_migrations.
--
-- Perdu : l'origine des montants finaux (« saisi le … », « repris du total envoyé ») ; les dates de relance et les
-- relances à valider retirées des devis signés ne reviennent pas (le script dit combien de montants ont une origine).
--
-- Ordre : voir la note de mise en ligne (l'ordre pour défaire toute la base de la version 4) : après les plus récentes,
-- avant 20261117250000. Quand : après avoir remis le code d'avant (celui qui n'écrit pas outcome_amount_origine).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117260000_devis_derniere_relecture.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117260000_devis_derniere_relecture.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117260000') then
    raise exception 'une migration plus récente que 20261117260000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117260000') then
    raise exception 'la migration 20261117260000 n''est pas en place : rien à défaire';
  end if;
  raise notice 'montants finaux dont l''origine se perd : % (dont saisis à la main : %)',
    (select count(*) from public.quotes where outcome_amount_origine is not null),
    (select count(*) from public.quotes where outcome_amount_origine = 'saisi');
end;
$$;

drop trigger follow_ups_devis_signe on public.follow_ups;
drop function public.follow_ups_devis_signe();
drop trigger quotes_signe_relances on public.quotes;
drop function public.quotes_signe_relances();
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

CREATE OR REPLACE FUNCTION public.quotes_signe_sur_papier()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  -- 20261117240000 : pas pendant un envoi réservé (son enregistrement serait refusé ensuite, « Oui, il est parti » aussi).
  if exists (select 1 from public.quote_send_reservations r where r.quote_id = new.id) then
    raise exception 'Un envoi de ce devis est en cours : répondez d''abord s''il est parti.' using errcode = 'YZ013';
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
  -- 20261117240000 : signé, il est gagné (le suivi le dit, comme pour une signature en ligne).
  if new.outcome is distinct from 'gagne' then
    new.outcome := 'gagne';
    new.outcome_updated_at := now();
  end if;
  -- Qui l'a noté : la personne connectée (l'équipe), sinon ce que le serveur écrit.
  new.signed_on_paper_by := coalesce((select auth.uid()), new.signed_on_paper_by);
  return new;
end;
$function$;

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
    -- 20261117250000 (décision du patron) : un devis parti chez le client ne se supprime plus, il s'abandonne ; on garde
    -- ce que le client a reçu (le journal des envois et ses PDF). Seul un devis jamais envoyé se supprime.
    if old.sent_at is not null or exists (select 1 from public.quote_envois e where e.quote_id = old.id) then
      raise exception 'Ce devis est parti chez le client : abandonnez-le.' using errcode = 'YZ019';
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

drop trigger quotes_montant_origine on public.quotes;
drop function public.quotes_montant_origine();
revoke insert (outcome_amount_origine, outcome_amount_saisi_le), update (outcome_amount_origine, outcome_amount_saisi_le)
  on public.quotes from authenticated;
alter table public.quotes
  drop constraint quotes_montant_saisi_le, drop constraint quotes_montant_origine_coherent,
  drop column outcome_amount_saisi_le, drop column outcome_amount_origine;

delete from supabase_migrations.schema_migrations where version = '20261117260000';

commit;
