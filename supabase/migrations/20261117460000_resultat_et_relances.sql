-- Lot « ce qui manque côté offre » (branche ce-qui-manque-offre) : le résultat et les relances (17.11.2026, trois défauts vus
-- au navigateur).
--
-- 1. Plus de relance après un résultat ou un écart.
--    - offer_drafts_relance_annulee (après un changement d'outcome vers gagné ou perdu : « C'est signé », « Gagnée »,
--      « Perdue ») retire aussi les relances par e-mail en attente (follow_ups « a_valider ») de la lettre ou de l'offre,
--      dans la même écriture. Une relance déjà réservée (« Envoi en cours ») ou partie reste. « Annuler » ne la remet pas :
--      la tâche du matin la repropose si elle est encore due (plus de ligne pour ce motif).
--    - project_company_triage_relances (nouveau, après une décision « ecarter ») : de même pour les lettres et offres du
--      chantier écarté pour l'entreprise (tri_decision_de).
--    - follow_ups_suivi_termine (nouveau, avant d'écrire une relance d'envoi : préparer, envoyer, la rattacher à un autre
--      envoi) : refus par public.refuser, 55000 → 409 :
--        « Ce chantier est signé : il n'y a plus de relance à prévoir. »  (outcome gagne)
--        « Ce chantier est perdu : il n'y a plus de relance à prévoir. »  (outcome perdu)
--        « Ce chantier est écarté : il n'y a plus de relance à prévoir. » (écarté pour l'entreprise, envoi)
--      Une relance préparée par la tâche du matin pour un chantier écarté n'est pas écrite (sans erreur) ; une réservation
--      qui échoue (« envoye » → « a_valider ») sur un envoi au résultat noté devient « ignore » (elle n'est pas partie). La
--      ligne de l'envoi est verrouillée (for share) : un résultat noté en même temps attend, ou est attendu.
-- 2. lettres_et_offres : une offre encore à préparer, questions parties, dont la relance est due ou proposée est aussi dans
--    « à relancer » (avant : seulement dans « offres à préparer », où sa page lit son bordereau ; elle y reste). Un envoi
--    d'un chantier écarté pour l'entreprise n'est plus « à relancer ». Le nombre d'une famille reste ses lignes.
-- 3. chantiers_page : chaque ligne Signé dit signe_ht, le montant gagné (HT) pour les entreprises de la ligne : devis
--    gagnés (le montant du mur) et lettres ou offres gagnées (outcome_amount) dont l'entreprise n'a pas de devis gagné sur
--    le chantier (un gain par chantier et par entreprise, la règle de 20261117440000) ; nul si aucun montant n'est connu.
--    devis_ht reste le montant du devis de la ligne.
--
-- Aucune donnée écrite par la migration elle-même (les relances déjà en attente pour un envoi gagné ou perdu restent : la
-- note de mise en ligne donne la requête pour les compter). Défaire : docs/defaire/20261117460000_resultat_et_relances.sql.

CREATE OR REPLACE FUNCTION public.offer_drafts_relance_annulee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.outcome in ('gagne', 'perdu') and new.outcome is distinct from old.outcome then
    update public.relances_postales r
    set statut = 'annulee', annulee_le = now(), annulee_raison = 'suivi_termine'
    where r.draft_id = new.id and r.statut = 'preparation';
    -- 20261117460000 : les relances par e-mail en attente aussi (retirées : la tâche du matin la reproposera si le résultat
    -- est annulé et qu'elle est encore due). Une relance déjà réservée ou partie reste.
    delete from public.follow_ups f where f.draft_id = new.id and f.status = 'a_valider';
  end if;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text, bordereau_telecharge_le timestamp with time zone, bordereau_telecharge_prix integer, relance_postale_id uuid, bordereau_telecharge_perime boolean, relance_postale_numero integer, derniere_lettre_le date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.is_team_member())
  ),
  d as materialized (
    select o.*, e.nom_court, p.commune, p.kind as p_kind, p.inquiry_end, p.offer_deadline,
      public.titre_court(an.summary, p.commune) as titre_court,
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'garder') as garde,
      -- 20261117460000 : écarté pour l'entreprise : plus de relance (follow_ups_suivi_termine).
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'ecarter') as ecarte,
      -- La fin du délai : la remise de l'offre, ou la fin du jour de fin d'enquête (minuit à Zurich, le lendemain).
      case when p.kind = 'appel_offres' then p.offer_deadline
        else (p.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich' end as fin
    from public.offer_drafts o
    join entreprises e on e.id = o.company_id
    join public.projects p on p.id = o.project_id
    left join public.project_analyses an on an.project_id = o.project_id
  ),
  rd as materialized (
    select r.* from public.draft_readiness((select j from jour)) r where r.company_id in (select id from entreprises)
  ),
  -- 20261117330000 : la relance par la poste en préparation de chaque lettre (une au plus), ses passages à compléter (même
  -- règle que la lettre : relance_postale_trous) et son destinataire (un nom et une adresse avec un NPA). Prête : aucun des
  -- deux ne manque. Une lettre au suivi terminé (gagné, perdu) n'en montre aucune.
  rp as materialized (
    select x.*, x.trous = 0 and not x.sans_dest as prete
    from (
      select r.id, r.draft_id, r.prepare_le, r.imprimee_le,
        -- 20261117340000 : le numéro de la lettre (la première relance est la deuxième lettre) et la date de la dernière
        -- lettre partie (la lettre elle-même, ou la dernière relance postée), pour « Nous vous avons écrit le … ».
        r.rang + 1 as numero,
        greatest(coalesce(d.depart_date_lettre, (d.sent_at at time zone 'Europe/Zurich')::date),
          (select max(r2.date_lettre) from public.relances_postales r2 where r2.draft_id = r.draft_id and r2.statut = 'postee')) as derniere,
        -- Sans crochet, aucun passage : content_holes n'est lu que pour les textes qui en ont.
        case when strpos(coalesce(r.objet, '') || r.texte, '[') = 0 then 0
          else (select count(*) from public.relance_postale_trous(r.id))::integer end as trous,
        (nullif(btrim(coalesce(r.recipient_name, '')), '') is null or coalesce(r.recipient_address, '') !~ '[1-9][0-9]{3}') as sans_dest
      from public.relances_postales r
      join d on d.id = r.draft_id
      where r.statut = 'preparation' and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
    ) x
  ),
  lignes as (
    -- Est-elle partie ?
    select 'est_elle_partie'::text as famille, 2 as famille_ordre, d.id as draft_id,
      coalesce(case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end, d.sent_at) as urgence,
      case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme, null::uuid as rp_id
    from d
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and ((d.status in ('brouillon', 'pret') and d.ouverte_messagerie_le is not null and coalesce(d.channel, 'email') = 'email')
        or (d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'))
    union all
    -- 20261116190000 : une relance réservée pour l'envoi (« Envoi en cours ») n'est pas partie : « Relance : est-elle partie ? ».
    select 'est_elle_partie', 2, d.id,
      (select min(f.sent_at) from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours'),
      null, true, null::uuid
    from d
    where exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret'
      and d.outcome is distinct from 'pas_joint'
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and (d.ouverte_messagerie_le is null or coalesce(d.channel, 'email') <> 'email')
      and not (d.channel = 'courrier' and d.status = 'pret')
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Offres à préparer.
    select 'offres_a_preparer', 3, d.id, d.offer_deadline, null, false, null::uuid
    from d
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
    union all
    -- À relancer aujourd'hui.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.sent_at, d.depose_le), null, false, null::uuid
    from d
    where ((d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') or d.depose_le is not null)
      and not d.group_member
      and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
      and (d.next_action_on <= (select j from jour)
        or exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider'))
      -- 20261117460000 : une offre encore à préparer dont les questions sont parties et dont la relance est due ou proposée
      -- est aussi à relancer (elle reste dans « offres à préparer », où sa page lit son bordereau) ; un chantier écarté pour
      -- l'entreprise n'a plus de relance.
      and not d.ecarte
      and not exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
      -- 20261117330000 : une lettre dont la relance par la poste est en préparation suit sa relance (lignes ci-dessous).
      and not exists (select 1 from rp where rp.draft_id = d.id)
    union all
    -- 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, le chantier
    -- reste gardé ; la date de rappel (next_action_on) est aujourd'hui ou passée, ou pas encore choisie.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.outcome_updated_at, d.updated_at), null, false, null::uuid
    from d
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.outcome = 'pas_joint' and d.garde
      and (d.next_action_on is null or d.next_action_on <= (select j from jour))
    union all
    -- 20261117330000 : la relance par la poste suit trois familles : à relancer (pas prête : passages ou destinataire), à
    -- imprimer (prête, pas imprimée), est-elle partie ? (imprimée, pas encore notée postée). Jamais deux à la fois.
    select case when not rp.prete then 'a_relancer' when rp.imprimee_le is null then 'lettres_a_imprimer' else 'est_elle_partie' end,
      case when not rp.prete then 5 when rp.imprimee_le is null then 4 else 2 end,
      d.id, coalesce(rp.imprimee_le, rp.prepare_le), rp.imprimee_le, rp.imprimee_le is not null, rp.id
    from rp
    join d on d.id = rp.draft_id
    where not d.group_member
  ),
  sortie as (
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    -- 20261117330000 : pour une relance par la poste, prête, passages et destinataire sont ceux de la relance.
    case when l.rp_id is not null then rp.prete else rd.letter_ready end,
    case when l.rp_id is not null then rp.trous else coalesce(rd.holes_depart, 0) end,
    case when l.rp_id is not null then rp.sans_dest else coalesce(rd.missing_recipient, false) end,
    case when l.rp_id is not null then 0 else coalesce(rd.fiche_manques, 0) end,
    case when l.rp_id is not null then false else coalesce(rd.empty_text, false) end,
    case when l.rp_id is not null then array_remove(array[
      case when rp.sans_dest then 'destinataire' end,
      case when rp.trous > 0 then 'trous' end], null)
    when rd.draft_id is not null then array_remove(array[
      case when rd.missing_recipient then 'destinataire' end,
      case when rd.empty_text and d.channel is distinct from 'telephone' then 'texte' end,
      case when rd.holes_depart > 0 then 'trous' end,
      case when rd.fiche_manques > 0 then 'fiche' end,
      -- 20261116220000 : « carte de l'entreprise à compléter ».
      case when cardinality(rd.carte_manques) > 0 then 'carte' end], null) end,
    l.ouverte_le, l.envoi_non_confirme,
    case when d.kind = 'offre' then d.offer_deadline end,
    case when d.kind = 'offre' then case td.status when 'done' then 'lu' when 'processing' then 'en_lecture' when 'error' then 'erreur'
      else 'a_deposer' end end,
    bo.etat,
    case when es.status = 'done' then jsonb_array_length(es.positions) end,
    case when es.status = 'done' then (select count(*)::integer from jsonb_array_elements(es.positions) x
                                       where coalesce(x ->> 'unit_price', '') = '') end,
    pc.n, pc.sortes,
    case when d.kind = 'offre' then d.status = 'envoye' end,
    case when l.famille = 'a_relancer' then d.next_action_on end,
    case when l.famille = 'a_relancer' then exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider') end,
    case when d.status = 'envoye' then d.sent_at end,
    case when d.status = 'envoye' then d.sent_via end,
    d.depose_le, d.outcome,
    case when l.rp_id is not null then 'relance_postale'
      when l.famille = 'a_relancer' then case when d.outcome = 'pas_joint' and d.status in ('brouillon', 'pret') then 'rappel' else 'relance' end end,
    case when l.rp_id is not null then rp.trous else rd.holes_lettre end,
    bo.raison,
    -- 20261116180000 : « Appel à préparer » (une lettre par téléphone) ou une lettre à relire.
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end,
    -- 20261116190000 : « Est-elle partie ? » d'une lettre ou d'une relance.
    case when l.famille = 'est_elle_partie' then
      case when l.rp_id is not null then 'relance_postale'
        when d.kind = 'offre' or (d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') then 'relance' else 'lettre' end end,
    null::uuid,
    rd.carte_manques,
    null::text,
    -- 20261117310000 : le dernier téléchargement du bordereau rempli (« Bordereau téléchargé le … · N prix »).
    case when d.kind = 'offre' then es.bordereau_telecharge_le end,
    case when d.kind = 'offre' then es.bordereau_telecharge_prix end,
    l.rp_id,
    -- 20261117340000 : le dernier fichier téléchargé est d'une version d'avant du chiffrage (un prix changé depuis).
    case when d.kind = 'offre' and es.bordereau_telecharge_le is not null
      then coalesce(es.bordereau_telecharge_version < es.version, false) end,
    rp.numero,
    rp.derniere
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join rp on rp.id = l.rp_id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  -- 20261116170000 : les séries de prix gardées du projet ; la retenue (la choisie, ou la seule) ; celle du chiffrage.
  -- 20261116210000 : n compte les séries lisibles seulement (t : toutes) ; la retenue : la choisie, sinon la seule lisible,
  -- sinon (aucune lisible) la plus récente, qui dit pourquoi elle ne se remplit pas.
  left join lateral (
    select (count(*) filter (where s.lisible))::integer as n, count(*)::integer as t
    from public.dossier_series s where s.project_id = d.project_id and d.kind = 'offre'
      -- 20261117340000 : une série ajoutée depuis l'offre d'une autre entreprise ne compte pas pour celle-ci.
      and (s.company_id is null or s.company_id = d.company_id)
  ) sn on true
  -- 20261116250000 : le choix de l'entreprise de la ligne (dossier_series_choix), pas celui d'une autre entreprise du groupe.
  left join public.dossier_series_choix ch on ch.project_id = d.project_id and ch.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre'
      and (s.company_id is null or s.company_id = d.company_id)
      and (s.id = ch.serie_id or (ch.serie_id is null and ((sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))))
    order by (s.id = ch.serie_id) desc nulls last, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
                     -- 20261117340000 : « plus récente » pour l'entreprise de la ligne seulement.
                     and (s2.company_id is null or s2.company_id = d.company_id)
                     -- 20261116220000 : après le choix de la série chiffrée (choisie_le), sinon après son dépôt.
                     -- 20261116250000 : après le choix de l'entreprise, quand elle a choisi la série chiffrée.
                     and s2.deposee_le > case when ch.serie_id = se.id then ch.choisie_le else se.deposee_le end) as plus_recente
  ) nv on se.id is not null
  -- L'état du bordereau, et pourquoi en clair.
  left join lateral (
    select x.etat, x.raison from (
      select case
        when d.kind <> 'offre' then null
        -- 20261116220000 : un chiffrage en cours depuis plus que le délai de la réservation s'est arrêté en route.
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai() then 'a_relancer'
        when es.status = 'processing' then 'en_lecture'
        when es.status = 'error' then 'erreur'
        -- 20261116240000 : une série lisible plus récente que celle du chiffrage attend (et aucune autre n'a été choisie) :
        -- à choisir, avant l'échec du dernier chiffrage (qui ne cache plus la série plus récente).
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id) then 'a_choisir'
        -- 20261116230000 : le dernier chiffrage a échoué (son message dans error), l'ancien reste affiché : un état à part.
        when es.status = 'done' and nullif(btrim(es.error), '') is not null then 'dernier_echec'
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null) then 'a_relancer'
        when es.status = 'done' and se.id is null then 'a_relancer'
        when es.status = 'done' and se.empreinte <> es.source_empreinte then 'a_relancer'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id then 'a_relancer'
        when es.status = 'done' and not se.remplissable then 'non_remplissable'
        when es.status = 'done' then 'chiffre'
        when sn.n >= 2 and sc.id is null then 'a_choisir'
        when sc.id is not null and not sc.remplissable then 'non_remplissable'
        when sn.t = 0 and td.status = 'done' then 'aucun_fichier'
        else 'aucun'
      end as etat,
      case
        when d.kind <> 'offre' then null
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai()
          then 'Le chiffrage s''est arrêté en route : relancez-le.'
        when es.status = 'processing' then 'Le chiffrage est en cours.'
        when es.status = 'error' then coalesce(nullif(btrim(es.error), ''), 'Le chiffrage a échoué : relancez-le.')
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id)
          then 'Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.'
            || case when nullif(btrim(es.error), '') is not null then ' Le dernier chiffrage a échoué : ' || rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .') || '.' else '' end
        when es.status = 'done' and nullif(btrim(es.error), '') is not null
          -- La raison seule (le préfixe d'une ancienne ligne n'est pas répété), le nom de la série entre guillemets.
          then format('Le dernier chiffrage a échoué : %s. Le chiffrage affiché est celui de %s.',
            rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .'),
            coalesce('« ' || coalesce(se.name, nullif(btrim(es.file_name), '')) || ' »', 'la série d''avant'))
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null)
          then 'Chiffrage d''avant la lecture fidèle : relancez-le pour pouvoir remplir le bordereau.'
        when es.status = 'done' and se.id is null
          then case when es.source is null then 'Relancez le chiffrage de ce bordereau.'
            else 'La série de prix chiffrée n''est plus gardée : déposez-la de nouveau et relancez le chiffrage.' end
        when es.status = 'done' and se.empreinte <> es.source_empreinte
          then 'Le fichier gardé n''est pas celui qui a été chiffré : relancez le chiffrage.'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id
          then 'Une autre série de prix a été choisie : relancez le chiffrage sur celle-ci.'
        when es.status = 'done' and not se.remplissable then se.raison
        when es.status = 'done' then null
        when sn.n >= 2 and sc.id is null then format('%s séries de prix dans le dossier : choisissez celle à chiffrer.', sn.n)
        when sc.id is not null and not sc.remplissable then sc.raison
        when sn.t = 0 and td.status = 'done' then 'Le dossier ne contient pas de série de prix : déposez-la à part.'
      end as raison
    ) x
  ) bo on true
  left join lateral (
    select count(*)::integer as n, array_agg(a.sorte order by a.ordre) as sortes
    from public.attestations_de(d.company_id, (d.offer_deadline at time zone 'Europe/Zurich')::date) a
    where l.famille = 'offres_a_preparer' and a.etat in ('manque', 'a_renouveler') and a.sorte in (select s.sorte from public.attestations_demandees() s)
  ) pc on l.famille = 'offres_a_preparer'
  )
  select * from sortie
  union all
  -- 20261116200000 : une relance de devis réservée (« Envoi en cours ») n'est pas partie : « Relance du devis : est-elle
  -- partie ? », dans la même famille, après les lettres (partie_sorte = 'relance_devis', quote_id rempli, draft_id vide).
  select 'est_elle_partie', 2,
    ((select count(*) from sortie s where s.famille = 'est_elle_partie') + row_number() over (order by f.sent_at, q.id))::integer,
    null, q.project_id, q.company_id, e.nom_court, p.commune, coalesce(nullif(btrim(q.title), ''), q.number), 'devis', 'email',
    f.sent_at, null, null, null, null, null, null, null, true,
    null, null, null, null, null, null, null, null, null, null, q.sent_at, 'email', null, q.outcome, null, null, null, null,
    -- 20261116220000 : le numéro du devis (« Relance du devis n° 2026-001 : est-elle partie ? »).
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), ''), null::timestamptz, null::integer, null::uuid, null::boolean, null::integer, null::date
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$;

CREATE OR REPLACE FUNCTION public.chantiers_page(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0, p_note_min integer DEFAULT NULL::integer, p_cle text DEFAULT NULL::text, p_chiffres boolean DEFAULT true, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone, p_apres_cle text DEFAULT NULL::text, p_cles text[] DEFAULT NULL::text[], p_commune text DEFAULT NULL::text, p_canton text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  v_cles constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve',
    -- Hors de listes (colonnes du rail) : plus loin pour une entreprise, encore à trier pour une autre ; appel d'offres
    -- qui se termine d'ici 7 jours ; Nouveau arrivé depuis la dernière collecte.
    'encore_a_trier', 'fin_proche', 'nouveaux_du_matin'];
  v_notes constant int[] := array[5, 4, 3, 2, 1, 0];
  -- Listes qui ne contiennent jamais une ligne seulement Nouveau.
  v_avancees constant text[] := array[
    'a_relire', 'questions_a_envoyer', 'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances',
    'offres_gardees_a_rendre', 'messages_clients', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve', 'encore_a_trier'];
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_projets uuid[];
  v_groupe uuid;
  v_avances boolean := false;
  v_note_min integer := p_note_min;
  v_resultat jsonb;
  -- 20261115270000 : la place d'ordre d'où reprendre (p_apres_cle, clé opaque lue en quatre parts).
  v_suite text[];
  v_k1 integer;
  v_k2 numeric;
  v_k3 numeric;
  v_k4 text;
  -- 20261115280000 : l'empreinte de la liste, des entreprises et des filtres, portée par la clé de suite.
  v_fp text;
begin
  if p_liste is not null and not (p_liste = any (v_cles)) then
    raise exception 'chantiers_page : liste inconnue « % »', p_liste using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 500 then
    raise exception 'chantiers_page : de 0 à 500 lignes par page' using errcode = '22023';
  end if;
  if p_apres is null or p_apres < 0 then
    raise exception 'chantiers_page : position de départ négative' using errcode = '22023';
  end if;
  if p_note_min is not null and p_note_min not between 0 and 5 then
    raise exception 'chantiers_page : note minimale de 0 à 5' using errcode = '22023';
  end if;
  if p_cle is not null and (p_liste is not null or p_cle !~ '^[pq]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'chantiers_page : un chantier (p:… ou q:…) sans liste' using errcode = '22023';
  end if;
  -- 20261117300000 : plusieurs chantiers d'un coup (p_cles : 1 à 100 clés p:…), seuls.
  if p_cles is not null and (p_cle is not null or p_liste is not null or p_apres_cle is not null
      or p_commune is not null or p_canton is not null or cardinality(p_cles) not between 1 and 100
      or exists (select 1 from unnest(p_cles) k
                 where k is null or k !~ '^p:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
    raise exception 'chantiers_page : de 1 à 100 chantiers (p:…), sans chantier seul, liste, suite ni commune' using errcode = '22023';
  end if;
  -- 20261117300000 : la liste d'une commune (p_commune et p_canton ensemble), sans chantier seul.
  if (p_commune is null) <> (p_canton is null)
     or (p_commune is not null and (p_cle is not null or public.commune_cle(p_commune) is null)) then
    raise exception 'chantiers_page : une commune et son canton, ensemble, sans chantier seul' using errcode = '22023';
  end if;
  v_fp := left(md5(coalesce(p_liste, '') || '|'
    || coalesce((select string_agg(distinct x::text, ',' order by x::text) from unnest(p_companies) as x), case when p_companies is null then '*' else '' end)
    || '|' || coalesce(p_note_min::text, '') || '|' || coalesce(extract(epoch from p_depuis)::text, '')
    -- 20261117300000 : la commune entre dans l'empreinte (rien ne change sans commune : les clés d'avant restent bonnes).
    || case when p_commune is not null then '|c:' || p_canton || ':' || public.commune_cle(p_commune) else '' end), 12);
  if p_apres_cle is not null then
    if p_cle is not null or p_apres <> 0 then
      raise exception 'chantiers_page : une clé de suite, sans chantier ni position' using errcode = '22023';
    end if;
    -- 20261115280000 : lecture et conversions dans le même bloc (une clé forgée rend 22023, jamais 22003).
    begin
      v_suite := regexp_match(convert_from(decode(translate(p_apres_cle, '-_', '+/')
        || repeat('=', (4 - length(p_apres_cle) % 4) % 4), 'base64'), 'UTF8'),
        '^v2\|([0-9a-f]{12})\|(-?[0-9]+)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|([pq]:[0-9a-f-]{36})$');
      v_k1 := v_suite[2]::integer;
      v_k2 := v_suite[3]::numeric;
      v_k3 := v_suite[4]::numeric;
      v_k4 := v_suite[5];
    exception when others then
      v_suite := null;
    end;
    if v_suite is null then
      raise exception 'chantiers_page : clé de suite illisible' using errcode = '22023';
    end if;
    if v_suite[1] <> v_fp then
      raise exception 'chantiers_page : clé de suite d''une autre liste (liste, entreprises ou filtres différents)' using errcode = '22023';
    end if;
  end if;
  if p_chiffres is null then
    raise exception 'chantiers_page : chiffres vrai ou faux' using errcode = '22023';
  end if;
  if p_cle like 'p:%' then
    v_projets := array[substring(p_cle from 3)::uuid];
    v_note_min := null;
  elsif p_cle like 'q:%' then
    v_groupe := substring(p_cle from 3)::uuid;
    v_note_min := null;
  elsif p_cles is not null then
    v_projets := array(select distinct substring(k from 3)::uuid from unnest(p_cles) k);
    v_note_min := null;
  elsif p_commune is not null then
    -- Même canton, même clé de commune (commune_cle : « Carouge (GE) » et « Carouge » se rejoignent).
    v_projets := array(select p.id from public.projects p
                       where p.canton = p_canton and public.commune_cle(p.commune) = public.commune_cle(p_commune));
  elsif not p_chiffres and p_liste = any (v_avancees) then
    v_avances := true;
  end if;

  with
  -- Les lignes du choix, sans les Nouveau notés sous p_note_min ; « encore à trier » éteint sous elle.
  -- 20261117320000 : les lignes du rail, lues une fois avant tout filtre (une commune y cherche ses avis sans ligne).
  r0 as materialized (
    select x.* from public.chantiers_rail_partiel(p_companies, v_projets, v_groupe, v_avances, p_depuis) x
  ),
  r as materialized (
    select x.*,
      x.encore_a_trier and (v_note_min is null or x.note_tri is null or x.note_tri >= v_note_min) as encore
    from r0 x
    -- Un avis pas encore lu par l'IA (sans note) reste visible, compté dans nouveau_sans_note.
    where (v_note_min is null or x.rang <> 1 or x.note_tri is null or x.note_tri >= v_note_min)
      -- 20261117300000 : plusieurs chantiers ou une commune : seulement leurs lignes (pas un devis sans chantier).
      and (p_cles is null and p_commune is null or x.project_id = any (v_projets))
  ),
  comptes as (
    select k, (select count(*) from r where case k
      when 'encore_a_trier' then r.encore
      when 'fin_proche' then r.fin_proche
      when 'nouveaux_du_matin' then r.nouveau_du_matin
      else k = any (r.listes) end) as n
    from unnest(v_cles) k
  ),
  liste as (
    select r.* from r
    where case
      when p_cle is not null then r.cle = p_cle
      when p_cles is not null then r.cle = any (p_cles)
      -- 20261117300000 : une commune sans liste : tous ses chantiers, sur le rail ou hors du rail.
      when p_liste is null and p_commune is not null then r.etape is not null or r.hors_rail is not null
      when p_liste is null then r.etape is not null
      when p_liste = 'encore_a_trier' then r.encore
      when p_liste = 'fin_proche' then r.fin_proche
      when p_liste = 'nouveaux_du_matin' then r.nouveau_du_matin
      else p_liste = any (r.listes)
    end
    union all
    -- 20261117320000 : une commune sans liste montre tout : un avis de la commune qui n'a aucune ligne (fermé depuis plus
    -- de 7 jours sans rien de décidé ni d'envoyé, ni de devis) y figure, hors du rail, état « termine », sans liste ;
    -- les mêmes champs qu'une ligne du rail (titre, architecte, échéance, fin suivie comme une ligne « clos »).
    select 'p:' || p.id, p.id, null::uuid, null::text, 'termine'::text, 0, 'termine'::text, null::text, '{}'::uuid[],
      p.kind, p.canton, p.commune, coalesce(p.title, a.summary, p.description, p.nature),
      coalesce(ar.name, nullif(btrim(p.architect), '')), null::text,
      case when fx.fenetre is not null then case when p.kind = 'appel_offres' then 'offre' else 'fin_enquete' end end,
      fx.fenetre, case when p.kind = 'appel_offres' and fx.fenetre is not null then p.offer_deadline end,
      p.inquiry_end, p.offer_deadline, null::date, null::date, null::text,
      case when p.kind = 'appel_offres' then p.offer_deadline
        else public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at)::timestamp at time zone 'Europe/Zurich' end,
      0, 0, null::text, null::text, false, false, false, false, false, false, false, '{}'::text[], false,
      case when p.kind = 'appel_offres' then fx.fenetre end,
      case when p.kind = 'appel_offres' then
        case when (p.offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then '24:00'
          else to_char(p.offer_deadline at time zone 'Europe/Zurich', 'HH24:MI') end
      end,
      null::text, a.size, null::text, null::text, null::numeric, null::numeric, null::integer, null::uuid, null::text,
      false, 0, 0, false, 0, null::timestamptz, null::uuid, false, '{}'::uuid[], null::integer, false, false,
      false
    from public.projects p
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    cross join lateral (
      select case when p.kind = 'appel_offres' then public.jour_limite(p.offer_deadline) else p.inquiry_end end as fenetre
    ) fx
    where p_commune is not null and p_liste is null and p.id = any (v_projets)
      and not exists (select 1 from r0 where r0.project_id = p.id)
  ),
  -- 20261115240000 : après la note, la vraie échéance de l'avis, la plus proche d'abord, à la même échelle de temps :
  -- l'heure limite de l'offre d'un appel d'offres, la fin de la journée de fin d'enquête (minuit à Zurich, le lendemain)
  -- d'une enquête ; sans échéance (enquête sans fin publiée, devis sans projet) en dernier ; puis l'entrée la plus récente,
  -- puis la clé (unique : ordre total, la pagination ne saute ni ne répète aucune ligne). echeance_* (la prochaine
  -- échéance, questions comprises) ne sert plus à l'ordre.
  -- 20261115270000 : le même ordre en quatre parts sans nul (k1 : la note, la plus haute d'abord, sans note en dernier ; k2 :
  -- l'échéance en secondes, sans échéance en dernier ; k3 : l'entrée, la plus récente d'abord ; puis la clé), pour reprendre
  -- une liste à une place d'ordre (p_apres_cle), même si la ligne de cette place n'y est plus.
  choix as (
    select l.*, o.k1, o.k2, o.k3, row_number() over (order by o.k1, o.k2, o.k3, l.cle) as ord
    from liste l
    cross join lateral (
      -- 20261117320000 : un avis « termine » après tous les autres (k1 = 2), le plus récemment fermé d'abord.
      select case when l.hors_rail = 'termine' then 2 else coalesce(-l.note_tri, 1) end as k1,
        case when l.hors_rail = 'termine' then coalesce(-extract(epoch from l.entre_le), 'Infinity'::numeric)
        else coalesce(extract(epoch from case l.sorte
          when 'appel_offres' then l.offer_deadline
          when 'enquete' then (l.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
        end), 'Infinity'::numeric) end as k2,
        coalesce(-extract(epoch from l.entre_le), 'Infinity'::numeric) as k3
    ) o
  ),
  -- La page et une ligne de plus (qui dit s'il y a une suite) : choix n'est lu qu'une fois.
  page_plus as (
    select c.* from choix c
    where case when p_apres_cle is null then c.ord > p_apres and c.ord <= p_apres + p_limite + 1
      else (c.k1, c.k2, c.k3, c.cle) > (v_k1, v_k2, v_k3, v_k4) end
    order by c.ord
    limit p_limite + 1
  ),
  page as (
    select c.* from page_plus c order by c.ord limit p_limite
  ),
  -- 20261115280000 : la règle unique (tri_a_trier) : les entreprises qui ont chaque chantier de la page à trier
  -- (nouveaux_par_entreprise, lue une fois), revenu : avec un « plus tard » revenu.
  a_trier as materialized (
    select n.project_id, n.company_id, n.revenu from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select pg.project_id from page pg where pg.project_id is not null))
  ),
  -- Toutes les entreprises que le chantier concerne, quel que soit le choix d'entreprises (une décision vaut pour tout le
  -- chantier) : celles que l'analyse juge pertinentes (score 1 à 3, entreprises actives), plus celles qui y ont un brouillon,
  -- un message commun, un devis ou une décision « garder » à elle. cochee : celles que le Tri coche par défaut (actives, score 2 ou
  -- plus). Lues pour les seules lignes de la page.
  concernees as (
    select pg.cle, e.company_id, max(e.score)::int as score, bool_or(e.objet) as objet
    from page pg
    cross join lateral (
      select m.company_id, m.score, false as objet from public.project_matches m where m.project_id = pg.project_id
      union all
      select d.company_id, null, true from public.offer_drafts d where d.project_id = pg.project_id and d.status <> 'ignore'
      union all
      select x.cid, null, true from public.project_contacts pc cross join unnest(pc.company_ids) as x(cid)
      where pc.project_id = pg.project_id and pc.status <> 'ignore'
      union all
      select t.company_id, null, true from public.project_company_triage t
      where t.project_id = pg.project_id and t.company_id is not null and t.decision = 'garder'
      union all
      -- Une entreprise dont le « plus tard » est revenu (à trier pour ce chantier : a_trier) figure, sans décision.
      select a.company_id, null, false from a_trier a where a.project_id = pg.project_id and a.revenu
      union all
      select q.company_id, null, true from public.quotes q
      where q.project_id = pg.project_id
         or (pg.project_id is null and (q.id = pg.quote_id
           or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    ) e
    group by pg.cle, e.company_id
  ),
  -- Pourquoi une entreprise n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi confirmé sur ce
  -- chantier) ; hors_metier (appel d'offres dont les lots officiels, tous du bâtiment, ne correspondent à aucun de ses
  -- métiers) ; peu_pertinente (score sous 2, ou aucun). decision : la décision du Tri qui vaut pour elle (la sienne, sinon
  -- celle de tout le chantier si elle est pertinente ; non_retenue : chantier gardé par l'ancien chemin pour d'autres
  -- entreprises cochées), geste : de quoi l'annuler. Inchangé (lot 11), sauf l'envoi pas encore confirmé.
  raisons as (
    select c.cle, c.company_id, c.score, c.objet, co.name, co.is_active,
      -- Lot 13 : la décision qui vaut pour elle (tri_decision_de : une ancienne décision pour tout le chantier vaut pour
      -- toutes les entreprises actives, un ancien « garder » pour celles qu'il retenait) ; nulle : rien de décidé pour elle.
      -- 20261115270000 : un « plus tard » échu ne vaut plus (même règle que tri_report_echu) : rien de décidé pour elle.
      case when not ex.echu then dz.decision end as decision,
      case when not ex.echu then dz.geste end as geste,
      case
        when not co.is_active then 'inactive'
        when exists (select 1 from public.offer_drafts d where d.project_id = pg.project_id and d.company_id = c.company_id
                       and d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours')
          then 'deja_envoye'
        when pr.kind = 'appel_offres' and cardinality(pr.lots_cfc) > 0
          and not exists (select 1 from unnest(pr.lots_cfc) as l(code) where left(l.code, 1) <> '2')
          and not exists (
            select 1
            from unnest(pr.lots_cfc) as lot(code)
            cross join unnest(co.cfc_codes) as metier(code)
            cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
            where length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
          ) then 'hors_metier'
        when coalesce(c.score, 0) < 2 then 'peu_pertinente'
      end as non_cochee
    from concernees c
    join public.companies co on co.id = c.company_id
    join page pg on pg.cle = c.cle
    left join public.projects pr on pr.id = pg.project_id
    left join lateral public.tri_decision_de(pg.project_id, c.company_id) dz on true
    cross join lateral (
      select exists (select 1 from a_trier a where a.project_id = pg.project_id and a.company_id = c.company_id and a.revenu) as echu
    ) ex
  ),
  entreprises as (
    select r.cle,
      jsonb_agg(jsonb_build_object(
        'id', r.company_id,
        'score', r.score,
        'pertinence', case r.score when 3 then 'tres_pertinent' when 2 then 'pertinent' when 1 then 'possible' end,
        'active', r.is_active,
        'cochee', r.non_cochee is null,
        'non_cochee', r.non_cochee,
        'objet', r.objet,
        'decision', r.decision,
        'geste', r.geste
      ) order by r.score desc nulls last, r.name, r.company_id) as liste,
      max(r.score) as pertinence_max
    from raisons r
    group by r.cle
  ),
  -- Lot 13 : la note de chaque entreprise active (toutes, choisies ou non : choisie le dit), dans l'ordre des entreprises,
  -- avec sa raison ; lue pour les seuls chantiers de la page.
  notes as (
    select n.project_id,
      jsonb_agg(jsonb_build_object(
        'entreprise', n.company_id,
        'nom_court', n.nom_court,
        'note', n.note,
        'raison', n.raison,
        'hors_zone', n.hors_zone,
        'hors_choix', n.hors_choix,
        'choisie', p_companies is null or n.company_id = any (p_companies)
      ) order by n.ordre) as liste
    from public.notes_des_chantiers(array(select pg.project_id from page pg where pg.project_id is not null)) n
    group by n.project_id
  ),
  -- Les décisions du chantier : la ligne pour tout le chantier (entreprise nulle) d'abord, puis chaque entreprise (nom).
  decisions as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'entreprise', l.company_id,
        'pour_tout_le_chantier', l.company_id is null,
        'decision', l.decision,
        'motif', l.reason,
        'precision', l.note,
        'jusqu_au', l.snooze_until,
        'au_permis', l.snooze_until_permit,
        'cochees', l.cochees,
        'origine', l.origine,
        'geste', l.geste,
        'decide_le', l.decided_at,
        -- 20261115280000 : un « plus tard » revenu : l'entreprise a de nouveau l'avis à trier (a_trier, la vue de Nouveau) ;
        -- pour la ligne de tout le chantier, revenu pour au moins une entreprise sans ligne à elle.
        'revenu', l.decision = 'plus_tard' and exists (
          select 1 from a_trier a
          where a.project_id = l.project_id and a.revenu
            and (a.company_id = l.company_id
              or (l.company_id is null and not exists (select 1 from public.project_company_triage o
                                                       where o.project_id = l.project_id and o.company_id = a.company_id))))
      ) order by l.company_id is not null, co.name, l.company_id) as liste
    from page pg
    join public.project_company_triage l on l.project_id = pg.project_id
    left join public.companies co on co.id = l.company_id
    group by pg.cle
  ),
  -- Les lettres et offres du chantier, une par entreprise (offer_drafts : une au plus par chantier et entreprise), écartées
  -- comprises ; envoi_en_cours : partie sans confirmation (elle ne compte pas comme envoyée).
  brouillons as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', d.id,
        'entreprise', d.company_id,
        'sorte', d.kind,
        'statut', d.status,
        -- 20261115240000 : comment la lettre part (offer_drafts.channel : email, telephone, courrier ; nul : pas choisi).
        'canal', d.channel,
        'envoi_en_cours', d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours',
        'cree_le', d.created_at,
        'envoye_le', d.sent_at
      ) order by co.name, d.company_id, d.created_at, d.id) as liste
    from page pg
    join public.offer_drafts d on d.project_id = pg.project_id
    left join public.companies co on co.id = d.company_id
    group by pg.cle
  ),
  -- 20261117460000 : le montant gagné d'une ligne Signé (HT), pour les entreprises de la ligne : chaque devis gagné (le HT
  -- signé de la version envoyée, sinon le montant noté, sinon le total : le montant du mur), et chaque lettre ou offre
  -- gagnée (partie ou déposée) dont l'entreprise n'a pas de devis gagné sur le chantier (un gain par chantier et par
  -- entreprise, comme won_wall). Nul si aucun montant n'est connu.
  gains as (
    select pg.cle, sum(g.montant) as signe_ht
    from page pg
    cross join lateral (
      select case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version
               then coalesce(q.accepted_net, q.outcome_amount, q.total) else coalesce(q.outcome_amount, q.total) end as montant
      from public.quotes q
      where q.outcome = 'gagne' and q.company_id = any (pg.company_ids)
        and (q.project_id = pg.project_id
          or (pg.project_id is null and (q.id = pg.quote_id
            or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id))))
      union all
      select d.outcome_amount
      from public.offer_drafts d
      where pg.project_id is not null and d.project_id = pg.project_id and d.company_id = any (pg.company_ids)
        and d.outcome = 'gagne' and (d.status = 'envoye' or d.depose_le is not null) and not d.group_member
        and not exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id)
    ) g
    where pg.etape = 'signe'
    group by pg.cle
  ),
  -- Les devis sur plans du chantier (ou du groupe de devis d'une ligne sans projet).
  devis as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', q.id,
        'entreprise', q.company_id,
        'numero', q.number,
        'statut', q.status,
        'issue', q.outcome,
        'envoye_le', q.sent_at,
        'accepte_le', q.accepted_at,
        'total', q.total
      ) order by q.created_at, q.id) as liste
    from page pg
    join public.quotes q on q.project_id = pg.project_id
      or (pg.project_id is null and (q.id = pg.quote_id
        or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    group by pg.cle
  ),
  -- Répartition par note du tri (5 à 0) des lignes Nouveau notées ; un avis pas encore lu par l'IA n'a pas de note : il
  -- est compté à part (sans_note), et le geste en bloc ne le vise jamais.
  par_note as (
    select
      jsonb_object_agg(n::text, (select count(*) from r where r.rang = 1 and r.note_tri = n)) as nouveau,
      jsonb_object_agg(n::text, (select count(*) from r where r.nouveau_du_matin and r.note_tri = n)) as du_matin,
      (select count(*) from r where r.rang = 1 and r.note_tri is null) as sans_note,
      (select count(*) from r where r.nouveau_du_matin and r.note_tri is null) as du_matin_sans_note,
      -- 20261115240000 : les appels d'offres qui finissent dans 7 jours encore Nouveau (la liste fin_proche, lignes Nouveau).
      jsonb_object_agg(n::text, (select count(*) from r where r.fin_proche and r.rang = 1 and r.note_tri = n)) as fin_proche_nouveau,
      (select count(*) from r where r.fin_proche and r.rang = 1 and r.note_tri is null) as fin_proche_nouveau_sans_note,
      -- 20261116200000 : les appels d'offres à décider (liste offres_a_decider), par note et sans note.
      jsonb_object_agg(n::text, (select count(*) from r where 'offres_a_decider' = any (r.listes) and r.note_tri = n)) as a_decider,
      (select count(*) from r where 'offres_a_decider' = any (r.listes) and r.note_tri is null) as a_decider_sans_note
    from unnest(v_notes) n
  )
  select jsonb_build_object(
    -- Pas de nombres pour un seul chantier, ni quand on ne les demande pas (p_chiffres faux).
    'chiffres', case when p_cle is null and p_cles is null and p_chiffres then (
      select jsonb_object_agg(c.k, c.n) from comptes c
      where c.k not in ('nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
        'plus_tard', 'hors_metier', 'clos', 'reserve')
    ) || jsonb_build_object(
      'etapes', (select jsonb_object_agg(c.k, c.n) from comptes c where c.k in ('nouveau', 'garde', 'contacte', 'devis', 'signe')),
      'hors_rail', (select jsonb_object_agg(c.k, c.n) from comptes c
        where c.k in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve')),
      -- Plus de groupes du Tri (lot 13) : toujours 0 et vide, gardés pour les écrans actuels.
      'groupes', 0,
      'groupes_detail', '[]'::jsonb,
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client),
      -- Lot 13 : Nouveau par note du tri, et sans note (pas encore lu par l'IA) : la somme est etapes.nouveau ; de même
      -- pour les arrivés depuis la collecte du matin (somme : nouveaux_du_matin) ; la note minimale appliquée.
      'nouveau_par_note', (select pn.nouveau from par_note pn),
      'nouveaux_du_matin_par_note', (select pn.du_matin from par_note pn),
      'nouveau_sans_note', (select pn.sans_note from par_note pn),
      'nouveaux_du_matin_sans_note', (select pn.du_matin_sans_note from par_note pn),
      -- 20261115240000 : appels d'offres qui finissent dans 7 jours, encore Nouveau, par note et sans note (leur somme : les
      -- lignes Nouveau de la liste fin_proche), pour la pastille.
      'fin_proche_a_decider_par_note', (select pn.fin_proche_nouveau from par_note pn),
      'fin_proche_a_decider_sans_note', (select pn.fin_proche_nouveau_sans_note from par_note pn),
      'offres_a_decider_par_note', (select pn.a_decider from par_note pn),
      'offres_a_decider_sans_note', (select pn.a_decider_sans_note from par_note pn),
      -- 20261115240000 : l'état de la collecte complète de ce matin (faite, arretee, en_erreur, pas_encore), et p_depuis
      -- (nul : « du matin » suit la collecte de ce matin).
      'collecte_du_matin', (select c.etat from public.collecte_du_matin() c),
      'depuis', p_depuis,
      'note_min', v_note_min,
      -- La dernière collecte complète du matin (debut_derniere_collecte) : son instant et son jour à Zurich (« arrivés à la
      -- collecte du 6 novembre »), nuls sans collecte du matin.
      'derniere_collecte', public.debut_derniere_collecte(),
      'derniere_collecte_jour', (public.debut_derniere_collecte() at time zone 'Europe/Zurich')::date
    ) end,
    'jour', v_jour,
    'liste', p_liste,
    'cle', p_cle,
    -- 20261117300000 : les chantiers demandés, et la commune demandée (avec le nombre de ses avis connus).
    'cles', to_jsonb(p_cles),
    'commune', case when p_commune is not null then jsonb_build_object('commune', p_commune, 'canton', p_canton,
      'chantiers', cardinality(v_projets),
      -- 20261117320000 : parmi eux, les avis « termine » (sans ligne du rail), rendus à la fin de la liste sans liste choisie.
      'termines', (select count(*) from public.projects p where p.id = any (v_projets)
                   and not exists (select 1 from r0 where r0.project_id = p.id))) end,
    'note_min', v_note_min,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from page_plus) > p_limite,
    -- 20261115270000 : de quoi reprendre juste après la dernière ligne de la page (p_apres_cle) ; page vide : la clé reçue.
    'suite_cle', coalesce((
      select translate(rtrim(encode(convert_to('v2|' || v_fp || '|' || c.k1 || '|' || c.k2 || '|' || c.k3 || '|' || c.cle, 'UTF8'), 'base64'), '='),
        E'+/\n', '-_')
      from page c order by c.ord desc limit 1), p_apres_cle),
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' - 'encore' - 'k1' - 'k2' - 'k3' || jsonb_build_object(
        'encore_a_trier', pg.encore,
        'encore_a_trier_pour', case when pg.encore then to_jsonb(pg.encore_a_trier_pour) else '[]'::jsonb end,
        'titre_court', public.titre_court(an.summary, pg.commune),
        'lots', case when pg.sorte = 'appel_offres' then public.lots_en_clair(pr.raw) end,
        'logements', public.logements_du_texte(an.summary),
        'entreprises_chantier', coalesce(en.liste, '[]'::jsonb),
        'pertinence_max', en.pertinence_max,
        'notes', coalesce(nt.liste, '[]'::jsonb),
        'decisions', coalesce(de.liste, '[]'::jsonb),
        'brouillons', coalesce(br.liste, '[]'::jsonb),
        'devis', coalesce(dv.liste, '[]'::jsonb),
        -- 20261117420000 : qui a déposé l'avis, tel que la source le dit (rien d'inventé ; nul si l'avis ne le dit pas) :
        -- l'adjudicateur d'un appel d'offres ; le maître d'ouvrage d'une mise à l'enquête, sinon son requérant.
        'deposant', case pr.kind
          when 'appel_offres' then nullif(btrim(pr.contracting_authority), '')
          when 'enquete' then coalesce(nullif(btrim(pr.owner), ''), nullif(btrim(pr.applicant), '')) end,
        'deposant_qualite', case
          when pr.kind = 'appel_offres' and nullif(btrim(pr.contracting_authority), '') is not null then 'adjudicateur'
          when pr.kind = 'enquete' and nullif(btrim(pr.owner), '') is not null then 'maitre_ouvrage'
          when pr.kind = 'enquete' and nullif(btrim(pr.applicant), '') is not null then 'requerant' end,
        -- 20261117460000 : le montant gagné (HT) d'une ligne Signé, devis et lettres ou offres, une fois par entreprise.
        'signe_ht', ga.signe_ht) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join notes nt on nt.project_id = pg.project_id
      left join decisions de on de.cle = pg.cle
      left join brouillons br on br.cle = pg.cle
      left join devis dv on dv.cle = pg.cle
      left join gains ga on ga.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$;

create function public.follow_ups_suivi_termine()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_outcome text;
  v_ecarte boolean;
begin
  if new.draft_id is null or new.status not in ('a_valider', 'envoye') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.draft_id is not distinct from old.draft_id then
    return new;
  end if;
  -- La ligne de l'envoi, verrouillée : un résultat noté en même temps attend la fin de cette écriture, ou est attendu.
  select d.outcome, exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'ecarter')
  into v_outcome, v_ecarte
  from public.offer_drafts d
  where d.id = new.draft_id
  for share;
  if v_outcome in ('gagne', 'perdu') or v_ecarte then
    -- Une réservation qui échoue (rien n'est parti) sur un envoi au suivi terminé : écartée, pas remise à valider.
    if tg_op = 'UPDATE' and old.status = 'envoye' and new.status = 'a_valider' then
      new.status := 'ignore';
      return new;
    end if;
    -- La tâche du matin ne prépare pas de relance pour un chantier écarté : rien n'est écrit, sans erreur.
    if tg_op = 'INSERT' and v_outcome is distinct from 'gagne' and v_outcome is distinct from 'perdu' then
      return null;
    end if;
    perform public.refuser('55000', case v_outcome
      when 'gagne' then 'Ce chantier est signé : il n''y a plus de relance à prévoir.'
      when 'perdu' then 'Ce chantier est perdu : il n''y a plus de relance à prévoir.'
      else 'Ce chantier est écarté : il n''y a plus de relance à prévoir.' end, 409);
  end if;
  return new;
end;
$$;
revoke execute on function public.follow_ups_suivi_termine() from public, anon, authenticated, service_role;
create trigger follow_ups_suivi_termine
  before insert or update of status, draft_id on public.follow_ups
  for each row execute function public.follow_ups_suivi_termine();

create function public.project_company_triage_relances()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.decision = 'ecarter' and (tg_op = 'INSERT' or new.decision is distinct from old.decision) then
    delete from public.follow_ups f
    using public.offer_drafts d
    where f.draft_id = d.id and f.status = 'a_valider' and d.project_id = new.project_id
      and (new.company_id is null or d.company_id = new.company_id)
      and exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'ecarter');
  end if;
  return null;
end;
$$;
revoke execute on function public.project_company_triage_relances() from public, anon, authenticated, service_role;
create trigger project_company_triage_relances
  after insert or update of decision on public.project_company_triage
  for each row execute function public.project_company_triage_relances();
