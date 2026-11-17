-- Lot 5 « le devis », seconde relecture (17.11.2026) : quatre corrections de la base des devis.
--
--   N1. Le journal des envois ne joint plus un PDF à une remise en main propre : elle garde le jeton du lien d'avant, et
--       le PDF de ce jeton est celui de l'envoi d'avant. Le PDF n'est joint qu'à un envoi qui porte un nouveau jeton
--       (e-mail, lien). Une remise en main propre garde ce qu'elle a remis : postes, totaux, rabais, escompte,
--       introduction, conditions, validité, client.
--   N2. Pas de signature sur papier pendant un envoi réservé (YZ013, « Un envoi de ce devis est en cours : répondez
--       d'abord s'il est parti. ») : sinon l'enregistrement de l'e-mail est refusé ensuite et « Oui, il est parti »
--       échoue à chaque essai.
--   N3. Un devis signé (en ligne ou sur papier) garde « gagné » : un autre résultat est refusé (YZ010, « Ce devis est signé :
--       son suivi reste « Gagné ». ») ; la signature sur papier pose « gagné » elle-même. La note interne et le montant
--       final restent modifiables. Les devis d'avant déjà signés puis remis à « Devis envoyé » ne sont pas réécrits ;
--       ils ne peuvent plus que revenir à « gagné ».
--
-- Aucune donnée écrite (les lignes du journal déjà écrites ne sont pas touchées : 0 en local). Défaire :
-- docs/defaire/20261117240000_devis_seconde_relecture.sql.

-- N1. Le PDF d'un envoi seulement pour un nouveau jeton.
CREATE OR REPLACE FUNCTION public.quotes_journal_envoi()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    -- 20261117240000 : le PDF seulement pour un envoi qui porte un nouveau jeton (e-mail, lien) ; une remise en main propre
    -- garde le jeton du lien d'avant, et le PDF de ce jeton n'est pas celui qu'elle a remis.
    left join public.quote_sent_pdfs p on p.quote_id = new.id and p.accept_token_hash = new.accept_token_hash
      and new.sent_channel is distinct from 'main_propre'
      and (tg_op = 'INSERT' or new.accept_token_hash is distinct from old.accept_token_hash);
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.quote_sent_pdfs_au_journal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.quote_envois e set pdf = new.pdf, file_name = new.file_name
  where e.quote_id = new.quote_id and e.accept_token_hash = new.accept_token_hash and e.pdf is null
    -- 20261117240000 : jamais à une remise en main propre (elle garde le jeton du lien d'avant).
    and e.channel is distinct from 'main_propre';
  return null;
end;
$function$;

-- N2, N3. La signature sur papier : pas pendant une réservation ; elle pose « gagné ».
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

-- N3. Un devis signé garde « gagné ».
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
