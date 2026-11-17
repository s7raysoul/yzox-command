-- Lot 5 « le devis », dernière relecture (17.11.2026) : la signature efface la prochaine relance ; la trace d'un montant
-- final saisi à la main ; le lien d'avant ne signe plus après une remise en main propre.
--
--   r.  La signature (en ligne et sur papier) efface next_action_on dans la même écriture et retire les relances à valider
--       du devis ; une date de relance posée sur un devis signé (en ligne dans la version envoyée, ou sur papier) est
--       refusée (YZ010, « Ce devis est signé : il n'y a plus de relance à prévoir. ») ; une relance ne se prépare pas pour
--       un devis signé (YZ010, « Le client a signé ce devis : relance caduque. »). Reprise : les devis déjà signés qui gardent
--       une date de relance, et leurs relances à valider, sont nettoyés (0 en local).
--   u.  quotes.outcome_amount_origine ('envoi', 'saisi', 'avant') et outcome_amount_saisi_le : d'où vient le montant final.
--       Un montant d'avant la migration est marqué « avant » (origine inconnue), jamais deviné ; aucune date de saisie
--       inventée. La signature en ligne pose « envoi ».
--   3a. accept_quote_signed exige que le dernier envoi soit un e-mail ou un lien : après une remise en main propre, le lien
--       d'avant (jeton d'une version précédente) ne signe plus.
--
-- Données écrites : la reprise (relances des devis signés ; origine « avant » des montants existants) — 0 en local ;
-- elle ne change pas quotes.updated_at (quotes_updated_at coupé le temps de chaque reprise).
-- Défaire : docs/defaire/20261117260000_devis_derniere_relecture.sql.

-- u. D'où vient le montant final.
alter table public.quotes
  add column outcome_amount_origine text check (outcome_amount_origine in ('envoi', 'saisi', 'avant')),
  add column outcome_amount_saisi_le timestamptz,
  add constraint quotes_montant_origine_coherent check (outcome_amount is not null or outcome_amount_origine is null),
  add constraint quotes_montant_saisi_le check ((outcome_amount_saisi_le is not null) = (outcome_amount_origine is not distinct from 'saisi'));
grant insert (outcome_amount_origine, outcome_amount_saisi_le), update (outcome_amount_origine, outcome_amount_saisi_le)
  on public.quotes to authenticated;
-- Reprise : un montant d'avant reste tel quel, origine inconnue. Sans toucher updated_at (quotes_updated_at coupé le temps
-- de la reprise, comme 20261104100000_jeu_de_plans) : à l'accueil, un devis envoyé puis corrigé redevient « devis prêt »
-- s'il a été modifié depuis moins de 60 jours ; la reprise ne doit en faire remonter aucun.
alter table public.quotes disable trigger quotes_updated_at;
update public.quotes set outcome_amount_origine = 'avant' where outcome_amount is not null;
alter table public.quotes enable trigger quotes_updated_at;

-- Un montant effacé efface son origine (la contrainte le demande ; le code d'avant ne l'écrit pas).
create function public.quotes_montant_origine()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.outcome_amount is null then
    new.outcome_amount_origine := null;
    new.outcome_amount_saisi_le := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.quotes_montant_origine() from public, anon, authenticated, service_role;
create trigger quotes_montant_origine
  before insert or update of outcome_amount, outcome_amount_origine on public.quotes
  for each row execute function public.quotes_montant_origine();

-- r, 3a. La signature en ligne.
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
      -- 20261117260000 : le montant signé vient de l'envoi ; plus de prochaine relance.
      outcome_amount_origine = case when p_net is not null then 'envoi' else q.outcome_amount_origine end,
      outcome_amount_saisi_le = case when p_net is not null then null else q.outcome_amount_saisi_le end,
      next_action_on = null,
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
    and q.signed_on_paper_on is null
    -- 20261117260000 : le dernier envoi est un e-mail ou un lien ; après une remise en main propre, le lien d'avant ne
    -- vaut plus (il garde le jeton d'une version précédente).
    and q.sent_channel in ('email', 'lien');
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

-- r. La signature sur papier.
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
  -- 20261117260000 : signé, plus de prochaine relance (dans la même écriture).
  new.next_action_on := null;
  -- Qui l'a noté : la personne connectée (l'équipe), sinon ce que le serveur écrit.
  new.signed_on_paper_by := coalesce((select auth.uid()), new.signed_on_paper_by);
  return new;
end;
$function$;

-- r. Le verrou du devis signé : plus de date de relance.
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
    -- 20261117260000 : un devis signé (en ligne dans la version envoyée, ou sur papier) n'a plus de relance à prévoir ;
    -- la remettre à nul reste permis.
    if new.next_action_on is not null and new.next_action_on is distinct from old.next_action_on
       and (old.signed_on_paper_on is not null or old.accepted_version is not distinct from old.sent_version) then
      raise exception 'Ce devis est signé : il n''y a plus de relance à prévoir.' using errcode = 'YZ010';
    end if;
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

-- r. Les relances à valider d'un devis qui vient d'être signé sont retirées (en ligne et sur papier) ; aucune ne se prépare
-- pour un devis signé.
create function public.quotes_signe_relances()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.accepted_at is not null and new.accepted_version is not distinct from new.sent_version
      and (new.accepted_at, new.accepted_version) is distinct from (old.accepted_at, old.accepted_version))
     or (new.signed_on_paper_on is not null and old.signed_on_paper_on is null) then
    delete from public.follow_ups f where f.quote_id = new.id and f.status = 'a_valider';
  end if;
  return null;
end;
$$;
revoke execute on function public.quotes_signe_relances() from public, anon, authenticated, service_role;
create trigger quotes_signe_relances
  after update of accepted_at, accepted_version, signed_on_paper_on on public.quotes
  for each row execute function public.quotes_signe_relances();

create function public.follow_ups_devis_signe()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.quote_id is not null and new.status = 'a_valider'
     and (tg_op = 'INSERT' or new.status is distinct from old.status or new.quote_id is distinct from old.quote_id)
     and exists (select 1 from public.quotes q where q.id = new.quote_id
                 and ((q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) or q.signed_on_paper_on is not null)) then
    raise exception 'Le client a signé ce devis : relance caduque.' using errcode = 'YZ010';
  end if;
  return new;
end;
$$;
revoke execute on function public.follow_ups_devis_signe() from public, anon, authenticated, service_role;
create trigger follow_ups_devis_signe
  before insert or update of status, quote_id on public.follow_ups
  for each row execute function public.follow_ups_devis_signe();

-- Reprise r : les devis déjà signés ne gardent ni date de relance ni relance à valider.
delete from public.follow_ups f using public.quotes q
where f.quote_id = q.id and f.status = 'a_valider'
  and ((q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) or q.signed_on_paper_on is not null);
-- Sans toucher updated_at non plus (même coupure) : la date de la dernière vraie modification reste.
alter table public.quotes disable trigger quotes_updated_at;
update public.quotes set next_action_on = null
where next_action_on is not null
  and ((accepted_at is not null and accepted_version is not distinct from sent_version) or signed_on_paper_on is not null);
alter table public.quotes enable trigger quotes_updated_at;
