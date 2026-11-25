-- Contrôle externe, partie base (20261126100000) : trois défauts trouvés par un contrôle indépendant de l'application.
--
-- 1. public.bibliotheque_remplacer(p_company, p_lignes) : « Remplacer » la bibliothèque de prix d'une entreprise en une
--    seule transaction. Jusqu'ici, l'import (src/estimates/library.ts, importPriceFile) supprimait les prix par une requête,
--    puis insérait les nouveaux par paquets de 500, une requête par paquet : un paquet refusé (coupure à 8 s, réseau, base
--    occupée) laissait l'entreprise sans ses anciens prix. Ici, la suppression et toutes les insertions sont une seule
--    instruction de l'API, donc une seule transaction : un échec annule tout, les anciens prix restent.
--    Security invoker : les règles « Équipe : … » de price_items (is_team_member()) s'appliquent comme pour l'import d'avant,
--    fait avec le client de l'utilisateur ; le contrôle d'équipe est en plus redit en tête, pour un refus clair. Exécutée
--    par authenticated seulement (comme index_price_items). Les lignes sont contrôlées avant toute suppression, avec les
--    règles de checkPriceItem (désignation 1 à 500 caractères, CFC 30, unité 20, notes 1000, prix de 0 à 10 000 000) ;
--    5000 lignes au plus (MAX_IMPORT_ROWS). Deux remplacements de la même entreprise passent l'un après l'autre (verrou
--    consultatif de la transaction, clés 7321 et l'entreprise ; la file commune tient 7320, 1) : sans lui, le second
--    garderait les lignes du premier en plus des siennes.
--    C'est une écriture (un geste), pas une lecture lourde : elle n'entre pas dans public.file_commune(), qui ne change pas.
--    Aucune ligne de price_items n'est écrite par cette migration.
-- 2. public.quotes_signe_verrouille() : pendant un envoi réservé (quote_send_reservations), seul un changement de version
--    était refusé ; l'équipe a le droit d'écrire directement postes, total, rabais, textes, client : une écriture sans
--    changement de version modifiait le devis pendant l'envoi, et le journal des envois (quote_envois) gardait autre chose
--    que le PDF parti. Désormais, tant que l'envoi attend, tout ce que portent le PDF et le journal est figé (même refus,
--    même code YZ013, même phrase qu'avant). Une seule exception, écrite par le serveur pendant la réservation
--    (src/quotes/send.ts, recordSent) : l'e-mail du client vide qui devient l'adresse de l'envoi réservé. Le suivi
--    (étape, montant final, note, relance), le carnet (client_id), le lieu du chantier et les plans restent permis.
-- 3. Les droits : devis_prix_manquants(jsonb), devis_postes_de_base(jsonb) (calculs purs) et les deux fonctions de
--    déclencheur set_updated_at() et offer_drafts_ouverte_selon_canal() n'ont plus le droit d'exécution de public ni
--    d'anon (un déclencheur ne vérifie pas ce droit quand il se déclenche) ; set_updated_at() reçoit search_path vide.
--    file_commune() garde le droit d'anon : c'est le crochet de chaque requête de l'API, anonymes comprises.
--
-- Rien d'autre ne change : aucune table, aucune donnée, aucune fonction de note (pas de recalcul nécessaire ; le recalcul
-- n'est pas lancé). Compatible avec le code déjà en ligne : il n'appelle pas la nouvelle fonction, et n'écrit jamais le
-- contenu d'un devis pendant une réservation sans changer de version (sauf le téléphone seul, voir docs/deploiement.md).
-- Essais : supabase/tests/bibliotheque_remplacer.sql, supabase/tests/devis_suretes.sql, supabase/tests/droits_des_fonctions.sql.
-- Défaire : docs/defaire/20261126100000_controle_externe.sql.

-- Attendre un verrou cinq secondes au plus, puis renoncer (rien n'est changé) plutôt que de bloquer les requêtes.
set local lock_timeout = '5s';

-- =====================================================================================================================
-- 1. Remplacer la bibliothèque de prix en une transaction.

create function public.bibliotheque_remplacer(p_company uuid, p_lignes jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
-- p_lignes : un tableau d'objets { cfc, designation, unit, unit_price, notes } (ces clés seulement ; cfc, unit et notes
-- peuvent être nuls ou absents ; unit_price est un nombre). Rend le nombre de lignes écrites.
declare
  v_rang bigint;
  v_ecrites integer;
begin
  if not coalesce(public.is_team_member(), false) then
    raise exception 'Réservé à l''équipe.' using errcode = '42501';
  end if;
  if p_company is null or not exists (select 1 from public.companies c where c.id = p_company) then
    raise exception 'Entreprise introuvable.' using errcode = '22023';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Liste de prix illisible.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lignes) = 0 then
    raise exception 'Aucune ligne à importer.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lignes) > 5000 then
    raise exception 'Trop de lignes : 5000 au plus.' using errcode = '22023';
  end if;

  -- Les contrôles de checkPriceItem (src/estimates/library.ts), avant toute suppression : la première ligne qui n'y répond
  -- pas fait tout refuser, rien n'est supprimé.
  select t.o into v_rang
  from jsonb_array_elements(p_lignes) with ordinality as t(e, o)
  -- (case : l'ordre d'évaluation d'un « and » n'est pas garanti ; ni les clés d'un non-objet, ni le prix d'un non-nombre ne
  -- sont lus.)
  where not case when jsonb_typeof(t.e) <> 'object' then false else coalesce(
    not exists (select 1 from jsonb_object_keys(t.e) k where k not in ('cfc', 'designation', 'unit', 'unit_price', 'notes'))
    and jsonb_typeof(t.e -> 'designation') = 'string'
    and btrim(t.e ->> 'designation') <> ''
    and char_length(t.e ->> 'designation') <= 500
    and coalesce(jsonb_typeof(t.e -> 'cfc'), 'null') in ('null', 'string')
    and coalesce(char_length(t.e ->> 'cfc'), 0) <= 30
    and coalesce(jsonb_typeof(t.e -> 'unit'), 'null') in ('null', 'string')
    and coalesce(char_length(t.e ->> 'unit'), 0) <= 20
    and coalesce(jsonb_typeof(t.e -> 'notes'), 'null') in ('null', 'string')
    and coalesce(char_length(t.e ->> 'notes'), 0) <= 1000
    and case when jsonb_typeof(t.e -> 'unit_price') = 'number'
             then (t.e ->> 'unit_price')::numeric between 0 and 10000000 else false end,
    false) end
  order by t.o
  limit 1;
  if v_rang is not null then
    raise exception 'Ligne % de la liste invalide : rien n''a été remplacé.', v_rang using errcode = '22023';
  end if;

  -- Un remplacement à la fois pour une entreprise (rendu à la fin de la transaction).
  perform pg_advisory_xact_lock(7321, hashtext(p_company::text));

  delete from public.price_items where company_id = p_company;
  insert into public.price_items (company_id, cfc, designation, unit, unit_price, notes)
  select p_company, t.e ->> 'cfc', t.e ->> 'designation', t.e ->> 'unit', (t.e ->> 'unit_price')::numeric, t.e ->> 'notes'
  from jsonb_array_elements(p_lignes) with ordinality as t(e, o)
  order by t.o;
  get diagnostics v_ecrites = row_count;
  return v_ecrites;
end;
$$;

revoke execute on function public.bibliotheque_remplacer(uuid, jsonb) from public, anon;
grant execute on function public.bibliotheque_remplacer(uuid, jsonb) to authenticated;

comment on function public.bibliotheque_remplacer(uuid, jsonb) is
  'Remplace toute la bibliothèque de prix d''une entreprise en une transaction : un échec laisse les anciens prix (20261126100000).';

-- =====================================================================================================================
-- 2. Le devis figé pendant un envoi réservé : tout ce que portent le PDF et le journal des envois, pas seulement la version.
-- (La définition d'avant, 20261117260000, telle quelle, sauf le bloc « Un envoi réservé ».)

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
  -- Un envoi réservé : le devis qui part est figé jusqu'à la confirmation (ou « Non, il n'est pas parti »).
  -- 20261126100000 : pas seulement la version. Tout ce que portent le PDF et le journal des envois (quote_envois, écrit par
  -- quotes_journal_envoi à l'enregistrement de l'envoi) : sans cela, une écriture directe de l'équipe sans changer la version
  -- (elle a le droit d'écrire ces colonnes) aurait mis dans le journal d'autres montants que ceux du PDF parti. Une seule
  -- exception : l'e-mail du client, vide, qui devient l'adresse de l'envoi réservé (recordSent, src/quotes/send.ts, l'écrit
  -- avant de retirer la réservation). La réservation n'est lue que si l'une de ces colonnes change.
  if (new.version, new.company_id, new.number, new.title, new.client_name, new.client_address, new.client_phone,
      new.positions, new.total, new.remarks, new.discount_kind, new.discount_value, new.cash_discount_percent,
      new.cash_discount_days, new.intro_text, new.terms_text, new.validity_days, new.created_at, new.client_email)
     is distinct from
     (old.version, old.company_id, old.number, old.title, old.client_name, old.client_address, old.client_phone,
      old.positions, old.total, old.remarks, old.discount_kind, old.discount_value, old.cash_discount_percent,
      old.cash_discount_days, old.intro_text, old.terms_text, old.validity_days, old.created_at, old.client_email) then
    select r.recipient into v_r from public.quote_send_reservations r where r.quote_id = old.id;
    if found and (
         (new.version, new.company_id, new.number, new.title, new.client_name, new.client_address, new.client_phone,
          new.positions, new.total, new.remarks, new.discount_kind, new.discount_value, new.cash_discount_percent,
          new.cash_discount_days, new.intro_text, new.terms_text, new.validity_days, new.created_at)
         is distinct from
         (old.version, old.company_id, old.number, old.title, old.client_name, old.client_address, old.client_phone,
          old.positions, old.total, old.remarks, old.discount_kind, old.discount_value, old.cash_discount_percent,
          old.cash_discount_days, old.intro_text, old.terms_text, old.validity_days, old.created_at)
         or (new.client_email is distinct from old.client_email
             and not (old.client_email is null and new.client_email is not distinct from v_r.recipient))) then
      raise exception 'Un envoi de ce devis attend votre confirmation : il ne peut pas être modifié avant.' using errcode = 'YZ013';
    end if;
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

-- =====================================================================================================================
-- 3. Les droits.
-- Calculs purs (sans table), appelés par reserver_envoi_devis (serveur) et par les déclencheurs quotes_envoi_chiffre et
-- quotes_signe_sur_papier (sous le rôle qui écrit le devis : authenticated ou service_role ; anon n'écrit aucun devis) :
-- ils gardent authenticated et service_role.
revoke execute on function public.devis_prix_manquants(jsonb) from public, anon;
revoke execute on function public.devis_postes_de_base(jsonb) from public, anon;
grant execute on function public.devis_prix_manquants(jsonb) to authenticated, service_role;
grant execute on function public.devis_postes_de_base(jsonb) to authenticated, service_role;

-- Fonctions de déclencheur : le droit d'exécution n'est vérifié qu'à la création d'un déclencheur, jamais quand il se
-- déclenche ; personne n'a à les appeler. search_path vide pour set_updated_at (elle ne lit que now()).
alter function public.set_updated_at() set search_path = '';
revoke execute on function public.set_updated_at() from public, anon;
revoke execute on function public.offer_drafts_ouverte_selon_canal() from public, anon;

notify pgrst, 'reload schema';
