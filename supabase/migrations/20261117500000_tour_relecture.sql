-- Lot 6 « Faire le tour », relecture de 20261117470000 (17.11.2026) : trois points du relecteur.
--
-- 1. « Annuler » de l'écart groupé n'est plus tout ou rien. tri_annuler_gestes défait chaque geste par tri_annuler_geste ;
--    un geste qui n'a plus rien à défaire (déjà annulé ailleurs, ou toutes ses lignes reprises depuis : le refus P0002
--    « rien à annuler ») compte comme déjà défait, et l'on continue avec les autres. Tout autre refus arrête tout et rien
--    n'est défait : un droit (42501), une offre déposée depuis (55000 : défaire ferait mentir le dépôt), une décision de
--    l'ancien Tri (22023). Rend aussi deja (lignes déjà défaites ou reprises), gestes_annules et gestes_deja (« 4 écarts
--    annulés, 1 l'était déjà »).
-- 2. Une lettre qui a pu partir n'est jamais écartée en bloc (décision du patron du 17.11.2026). Deux règles, la seconde
--    s'appuyant sur la première :
--      lettre_peut_etre_partie : la règle de « Est-elle partie ? » de lettres_et_offres (une lettre ouverte dans la
--        messagerie pour un e-mail sans être notée partie, ou dont l'envoi n'est pas confirmé), lue par lettres_et_offres
--        (même résultat qu'avant : une lettre imprimée a son propre parcours, « à imprimer », « C'est posté ») ;
--      lettre_a_pu_partir : peut-être partie, ou imprimée (lettre_imprimee_le), ou exportée en Word (exportee_le) : elle a
--        pu être postée. Lue par tri_cibles_sous_note (l'écart sous une note, son compte et son empreinte :
--        tri_compter_sous_note, tri_ecarter_sous_note) et tour_ensembles (la carte groupée du tour, son nombre et son
--        empreinte : tour_du_jour, tri_ecarter_mal_notes). Un tel chantier sort de ces ensembles et reste à décider un par un
--        (dans le tour : une carte, avec les bons).
-- 3. Qui a déposé ne transite plus que par le tour. chantiers_page ne rend plus deposant ni deposant_qualite (dans aucune
--    liste) ; tour_du_jour les ajoute à ses lignes (les bons et la carte groupée), par deposant_du_projet (la règle de
--    20261117420000, inchangée).
-- 4. La fenêtre du tour passe à 2 jours (décision du patron du 17.11.2026 : « ce qui ferme d'ici après-demain ») : le défaut de
--    p_jours de tour_du_jour et tour_ensembles devient 2 (tri_ecarter_mal_notes n'a pas de défaut : le code passe la même
--    valeur que pour la lecture, TOUR_JOURS_DEFAUT). Aujourd'hui, demain et après-demain (Zurich) : le jour limite d'un appel
--    d'offres (jour_limite : un délai à minuit compte pour la veille), le jour de fin d'une enquête. « Se termine bientôt »
--    (fin_proche, 7 jours) ne change pas.
--
-- Aucune donnée écrite. Défaire : docs/defaire/20261117500000_tour_relecture.sql.

create function public.lettre_peut_etre_partie(
  p_kind text, p_outcome text, p_status text, p_channel text, p_ouverte_le timestamptz, p_send_error text
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- « Est-elle partie ? » (lettres_et_offres) : une lettre ouverte dans la messagerie (e-mail) sans avoir été notée partie,
  -- ou dont l'envoi n'est pas confirmé ; pas une lettre « personne n'a répondu » (pas_joint).
  select coalesce(p_kind = 'prise_de_contact' and p_outcome is distinct from 'pas_joint'
    and ((p_status in ('brouillon', 'pret') and p_ouverte_le is not null and coalesce(p_channel, 'email') = 'email')
      or (p_status = 'envoye' and p_send_error is not distinct from 'Envoi en cours')), false);
$$;
revoke execute on function public.lettre_peut_etre_partie(text, text, text, text, timestamptz, text) from public, anon;
grant execute on function public.lettre_peut_etre_partie(text, text, text, text, timestamptz, text) to authenticated, service_role;

create function public.lettre_a_pu_partir(
  p_kind text, p_outcome text, p_status text, p_channel text, p_ouverte_le timestamptz, p_send_error text,
  p_imprimee_le timestamptz, p_exportee_le timestamptz
)
returns boolean
language sql
immutable
set search_path = ''
as $$
  -- Pour l'écart en bloc : peut-être partie (« Est-elle partie ? »), ou imprimée, ou exportée en Word (elle a pu être postée).
  select public.lettre_peut_etre_partie(p_kind, p_outcome, p_status, p_channel, p_ouverte_le, p_send_error)
    or p_imprimee_le is not null or p_exportee_le is not null;
$$;
revoke execute on function public.lettre_a_pu_partir(text, text, text, text, timestamptz, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.lettre_a_pu_partir(text, text, text, text, timestamptz, text, timestamptz, timestamptz) to authenticated, service_role;

create function public.deposant_du_projet(p_project uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  -- Qui a déposé l'avis, tel que la source le dit (20261117420000 ; rien d'inventé, nul si l'avis ne le dit pas) :
  -- l'adjudicateur d'un appel d'offres ; le maître d'ouvrage d'une mise à l'enquête, sinon son requérant.
  select coalesce((
    select jsonb_build_object(
      'deposant', case pr.kind
        when 'appel_offres' then nullif(btrim(pr.contracting_authority), '')
        when 'enquete' then coalesce(nullif(btrim(pr.owner), ''), nullif(btrim(pr.applicant), '')) end,
      'deposant_qualite', case
        when pr.kind = 'appel_offres' and nullif(btrim(pr.contracting_authority), '') is not null then 'adjudicateur'
        when pr.kind = 'enquete' and nullif(btrim(pr.owner), '') is not null then 'maitre_ouvrage'
        when pr.kind = 'enquete' and nullif(btrim(pr.applicant), '') is not null then 'requerant' end)
    from public.projects pr where pr.id = p_project), jsonb_build_object('deposant', null, 'deposant_qualite', null));
$$;
revoke execute on function public.deposant_du_projet(uuid) from public, anon;
grant execute on function public.deposant_du_projet(uuid) to authenticated, service_role;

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
    -- 20261117500000 : la règle en un seul endroit (lettre_peut_etre_partie), que lisent aussi les écarts en bloc.
    where public.lettre_peut_etre_partie(d.kind, d.outcome, d.status, d.channel, d.ouverte_messagerie_le, d.send_error)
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

CREATE OR REPLACE FUNCTION public.tri_cibles_sous_note(p_entreprise uuid, p_note integer)
 RETURNS TABLE(project_id uuid, note integer, brouillons uuid[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select n.project_id, n.note::int,
    coalesce((select array_agg(od.id order by od.id) from public.offer_drafts od
              where od.project_id = n.project_id and od.company_id = p_entreprise and od.status in ('brouillon', 'pret')),
      '{}'::uuid[])
  from public.notes_par_entreprise n
  where n.company_id = p_entreprise
    and n.project_id = any (array(select f.project_id from public.nouveaux_par_entreprise f where f.company_id = p_entreprise))
    and n.note < p_note
    -- 20261117500000 : un chantier dont une lettre de l'entreprise a pu partir (peut-être partie, imprimée ou exportée en
    -- Word : lettre_a_pu_partir) ne s'écarte jamais en bloc : il reste à décider un par un.
    and not exists (select 1 from public.offer_drafts od where od.project_id = n.project_id and od.company_id = p_entreprise
                    and public.lettre_a_pu_partir(od.kind, od.outcome, od.status, od.channel, od.ouverte_messagerie_le, od.send_error, od.lettre_imprimee_le, od.exportee_le));
$function$;

CREATE OR REPLACE FUNCTION public.tour_ensembles(p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2)
 RETURNS TABLE(cle text, project_id uuid, listes text[], groupe text, rang bigint, note_tri integer, note_max integer, sans_note boolean, entreprises uuid[], empreinte text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with
  jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  -- Les lignes du rail du choix, à trier ou à décider, d'un chantier (les nombres a_trier et offres_a_decider).
  r as materialized (
    select x.* from public.chantiers_rail_partiel(p_companies, null, null, false, null) x
    where x.project_id is not null and ('a_trier' = any (x.listes) or 'offres_a_decider' = any (x.listes))
  ),
  -- Qui ferment d'ici p_jours (un appel d'offres à décider presse toujours).
  presses as materialized (
    select r.* from r cross join jour
    where 'offres_a_decider' = any (r.listes)
       or (case r.sorte when 'appel_offres' then r.delai_offre_jour when 'enquete' then r.inquiry_end end) between jour.j and jour.j + p_jours
  ),
  -- Encore à décider pour le choix (la règle de Nouveau), entreprise par entreprise, avec sa note.
  -- Encore à décider pour le choix (la règle de Nouveau, nouveaux_par_entreprise), pour tous les pressés.
  decide as materialized (
    select distinct n.project_id from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select p.project_id from presses p))
      and (p_companies is null or n.company_id = any (p_companies))
  ),
  -- Les candidats à la carte groupée : la meilleure note du choix (note_tri) est de 2 ou moins. Une note de 3 ou plus, ou
  -- aucune note (pas encore lu par l'IA), fait un bon sans autre lecture.
  candidats as materialized (
    select p.project_id from presses p where p.note_tri <= 2
  ),
  -- Leurs notes, entreprise par entreprise (project_id = any descend dans la vue, comme dans le rail ; une jointure non).
  notes as materialized (
    select x.project_id, x.company_id, x.note from public.notes_par_entreprise x
    where x.project_id = any (array(select c.project_id from candidats c))
  ),
  pour as materialized (
    select n.project_id, n.company_id, max(np.note) as note
    from public.nouveaux_par_entreprise n
    left join notes np on np.project_id = n.project_id and np.company_id = n.company_id
    where n.project_id = any (array(select c.project_id from candidats c))
      and (p_companies is null or n.company_id = any (p_companies))
    group by n.project_id, n.company_id
  ),
  par_chantier as materialized (
    select p.project_id,
      max(p.note) as note_max,
      bool_or(p.note is null) as non_juge,
      -- 20261117500000 : une lettre d'une entreprise du choix qui a pu partir (lettre_a_pu_partir) : le chantier ne va jamais
      -- dans la carte groupée (il reste une carte, à décider un par un).
      bool_or(exists (select 1 from public.offer_drafts od where od.project_id = p.project_id and od.company_id = p.company_id
                      and public.lettre_a_pu_partir(od.kind, od.outcome, od.status, od.channel, od.ouverte_messagerie_le, od.send_error, od.lettre_imprimee_le, od.exportee_le))) as peut_etre_partie,
      array_agg(p.company_id order by p.company_id) as entreprises,
      -- Ce que le geste écrirait : l'entreprise, sa note, ses lettres et offres pas parties (l'empreinte).
      string_agg(p.company_id::text || '=' || coalesce(p.note::text, '') || '=' || coalesce((
        select string_agg(od.id::text, ',' order by od.id) from public.offer_drafts od
        where od.project_id = p.project_id and od.company_id = p.company_id and od.status in ('brouillon', 'pret') and od.depose_le is null), ''),
        ';' order by p.company_id) as part
    from pour p
    group by p.project_id
  ),
  a_decider as (
    select d.*, coalesce(pc.note_max, d.note_tri) as note_max, pc.entreprises, pc.part,
      case when d.note_tri <= 2 and pc.note_max <= 2 and not pc.non_juge and not pc.peut_etre_partie then 'mal_note' else 'bon' end as groupe
    from presses d
    left join par_chantier pc on pc.project_id = d.project_id
    where d.project_id in (select x.project_id from decide x)
  ),
  ordre as (
    select d.cle, row_number() over (order by o.jour nulls last, coalesce(-d.note_tri, 1), o.k2, d.cle) as rang
    from a_decider d
    cross join lateral (
      select
        case d.sorte when 'appel_offres' then d.delai_offre_jour when 'enquete' then d.inquiry_end end as jour,
        coalesce(extract(epoch from case d.sorte
          when 'appel_offres' then d.offer_deadline
          when 'enquete' then (d.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
        end), 'Infinity'::numeric) as k2
    ) o
  )
  select r.cle, r.project_id, r.listes, d.groupe, o.rang, r.note_tri, d.note_max, r.note_tri is null, d.entreprises,
    case when d.groupe = 'mal_note' then d.project_id::text || ':' || d.part end
  from r
  left join a_decider d on d.cle = r.cle
  left join ordre o on o.cle = r.cle;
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
        -- 20261117500000 : qui a déposé (deposant, deposant_qualite) n'est plus dans les listes : seul le tour l'affiche
        -- (tour_du_jour, deposant_du_projet).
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

CREATE OR REPLACE FUNCTION public.tour_du_jour(p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2, p_limite integer DEFAULT 12, p_decalage integer DEFAULT 0, p_limite_mal_notes integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_bons integer;
  v_mal integer;
  v_sans_note integer;
  v_a_trier integer;
  v_offres integer;
  v_empreinte text;
  v_cles text[];
  v_cles_mal text[];
  v_page jsonb;
  v_lignes jsonb := '[]'::jsonb;
  v_lignes_mal jsonb := '[]'::jsonb;
begin
  if p_jours is null or p_jours not between 0 and 60 then
    raise exception 'tour_du_jour : de 0 à 60 jours' using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 100 then
    raise exception 'tour_du_jour : de 0 à 100 lignes' using errcode = '22023';
  end if;
  if p_limite_mal_notes is null or p_limite_mal_notes not between 0 and 100 then
    raise exception 'tour_du_jour : de 0 à 100 lignes mal notées' using errcode = '22023';
  end if;
  if p_decalage is null or p_decalage not between 0 and 10000 then
    raise exception 'tour_du_jour : un décalage de 0 à 10 000' using errcode = '22023';
  end if;

  with
  e as materialized (select * from public.tour_ensembles(p_companies, p_jours)),
  o as (
    select e.cle, e.groupe, e.sans_note, e.empreinte, row_number() over (partition by e.groupe order by e.rang) as n
    from e where e.groupe is not null
  )
  select
    (select count(*) from o where o.groupe = 'bon')::integer,
    (select count(*) from o where o.groupe = 'mal_note')::integer,
    (select count(*) from o where o.groupe = 'bon' and o.sans_note)::integer,
    (select count(*) from e where 'a_trier' = any (e.listes))::integer,
    (select count(*) from e where 'offres_a_decider' = any (e.listes))::integer,
    (select public.tour_empreinte(coalesce(array_agg(o.empreinte), '{}')) from o where o.groupe = 'mal_note'),
    (select array_agg(o.cle order by o.n) from o where o.groupe = 'bon' and o.n > p_decalage and o.n <= p_decalage + p_limite),
    (select array_agg(o.cle order by o.n) from o where o.groupe = 'mal_note' and o.n <= p_limite_mal_notes)
  into v_bons, v_mal, v_sans_note, v_a_trier, v_offres, v_empreinte, v_cles, v_cles_mal;

  -- Les champs de chantiers_page (cent clés au plus par lecture), pour les seules clés montrées ; remis dans l'ordre du tour.
  if p_limite > 0 and coalesce(cardinality(v_cles), 0) > 0 then
    v_page := public.chantiers_page(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles);
    -- 20261117500000 : qui a déposé, sur les lignes du tour seulement (deposant_du_projet).
    select coalesce(jsonb_agg(l.value || public.deposant_du_projet((l.value ->> 'project_id')::uuid)
      order by array_position(v_cles, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles);
  end if;
  if p_limite > 0 and coalesce(cardinality(v_cles_mal), 0) > 0 then
    v_page := public.chantiers_page(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles_mal);
    -- 20261117500000 : qui a déposé, sur les lignes du tour seulement (deposant_du_projet).
    select coalesce(jsonb_agg(l.value || public.deposant_du_projet((l.value ->> 'project_id')::uuid)
      order by array_position(v_cles_mal, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes_mal
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles_mal);
  end if;

  return jsonb_build_object(
    'jour', v_jour,
    'total', v_bons,
    'lignes', v_lignes,
    'decalage', p_decalage,
    'suite', greatest(v_bons - p_decalage - jsonb_array_length(v_lignes), 0),
    'sans_note', v_sans_note,
    'presses', v_bons + v_mal,
    'a_trier', v_a_trier,
    'offres_a_decider', v_offres,
    'mal_notes', jsonb_build_object('total', v_mal, 'lignes', v_lignes_mal, 'empreinte', v_empreinte));
end;
$function$;

CREATE OR REPLACE FUNCTION public.tri_annuler_gestes(p_gestes uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_g uuid;
  v_r jsonb;
  v_n integer := 0;
  v_rendus integer := 0;
  v_chantiers jsonb := '[]'::jsonb;
  v_deja integer := 0;
  v_gestes_annules integer := 0;
  v_gestes_deja integer := 0;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_gestes is null or cardinality(p_gestes) not between 1 and 50 then
    raise exception 'tri_annuler_gestes : de 1 à 50 gestes' using errcode = '22023';
  end if;
  for v_g in select distinct g from unnest(p_gestes) g where g is not null order by 1 loop
    -- 20261117500000 : un geste déjà défait (ou dont toutes les lignes ont été reprises depuis) compte comme « déjà défait » et
    -- l'on continue avec les autres ; tout autre refus (droits, offre déposée depuis, décision de l'ancien Tri) arrête tout.
    begin
      v_r := public.tri_annuler_geste(v_g);
    exception when sqlstate 'PGRST' then
      if (sqlerrm::jsonb ->> 'code') is distinct from 'P0002' then raise; end if;
      v_gestes_deja := v_gestes_deja + 1;
      continue;
    end;
    if coalesce((v_r ->> 'n')::integer, 0) > 0 then v_gestes_annules := v_gestes_annules + 1; else v_gestes_deja := v_gestes_deja + 1; end if;
    v_deja := v_deja + coalesce((v_r ->> 'deja')::integer, 0);
    v_n := v_n + coalesce((v_r ->> 'n')::integer, 0);
    v_rendus := v_rendus + coalesce((v_r ->> 'brouillons_rendus')::integer, 0);
    v_chantiers := v_chantiers || coalesce(v_r -> 'chantiers', '[]'::jsonb);
  end loop;
  return jsonb_build_object('n', v_n, 'deja', v_deja, 'gestes_annules', v_gestes_annules, 'gestes_deja', v_gestes_deja,
    'brouillons_rendus', v_rendus,
    'chantiers', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from jsonb_array_elements(v_chantiers) x));
end;
$function$;
