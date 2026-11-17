-- Lot 4 / ménage : l'e-mail et l'alerte du matin comptent « Vos lettres et offres » comme l'écran (17.11.2026, relecture du
-- ménage). L'e-mail et l'alerte se construisent avec la clé de service ; lettres_et_offres ne rendait rien sans un membre de
-- l'équipe connecté : ils comptaient donc les relances préparées (follow_ups), pas les lignes de la famille « à relancer »
-- (où entrent aussi les lettres dont la date de relance est arrivée sans relance préparée, les rappels « Personne n'a
-- répondu » et les relances par la poste pas prêtes).
--
-- equipe_ou_service() : un membre de l'équipe (is_team_member), ou la clé de service (le rôle service_role). La garde de
-- lettres_et_offres et celle d'attestations_de (qu'elle lit pour les pièces d'une offre) passent par elle : la clé de service
-- voit exactement ce que voit l'équipe. anon n'a pas le droit d'appeler ces lectures ; un compte hors de l'équipe n'y voit
-- toujours rien.
--
-- lettres_et_offres_comptes(p_companies) → table (famille, famille_ordre, nombre, devis) : pour la clé de service seulement,
-- les cinq familles (toutes, même à zéro), chacune avec son nombre de lignes de lettres_et_offres (le même que l'écran) et,
-- parmi elles, les relances de devis (« Relance du devis : est-elle partie ? », partie_sorte = 'relance_devis').
--
-- Le suivi d'une lettre en un seul endroit, lettres_a_suivre(p_companies) → table (draft_id, company_id, famille, …) : la
-- famille « à relancer » et ses trois branches (une lettre ou une relance envoyée, une offre déposée, avec sa date de relance
-- arrivée ou une relance proposée ; un rappel « Personne n'a répondu » ; une relance par la poste pas prête), et la relance par
-- la poste prête (à imprimer, est-elle partie ?), avec ce que la liste en montre. lettres_et_offres en tire ces lignes ; le
-- comptage du jour (lettres_a_relancer_du_jour, 20261117530000) en compte la famille « à relancer » : le même nombre, sans
-- relire toute la liste. Mêmes gardes que lettres_et_offres (equipe_ou_service ; anon n'y a pas droit). La décision du Tri
-- « écarté » n'est plus lue pour chaque lettre, seulement pour celles qui pourraient être à relancer.
--
-- Et une lecture plus solide : le nombre des postes d'un chiffrage (prix_postes, prix_sans_valeur) ne se lit que si
-- estimates.positions est un tableau ; sinon il manque (nul), au lieu de faire échouer toute la liste (et day_counts, qui la lit
-- depuis 20261117530000). Aucune contrainte nouvelle sur estimates.
--
-- Aucune donnée écrite. Défaire : docs/defaire/20261117520000_lettres_et_offres_pour_le_matin.sql.

create function public.equipe_ou_service()
returns boolean
language sql
stable
set search_path = ''
as $$
  -- Droits de l'appelant : current_user est le rôle qui appelle (service_role pour la clé de service).
  select coalesce((select public.is_team_member()), false) or current_user = 'service_role';
$$;
revoke execute on function public.equipe_ou_service() from public, anon;
grant execute on function public.equipe_ou_service() to authenticated, service_role;


-- Le suivi d'une lettre, en un seul endroit : lettres_et_offres en tire la famille « à relancer » (et les relances par la
-- poste prêtes : à imprimer, est-elle partie ?), le comptage du jour (lettres_a_relancer_du_jour, 20261117530000) la famille
-- « à relancer » seule. Les lettres des entreprises actives (de la liste, ou toutes), pour l'équipe ou la clé de service.
-- (offer_drafts.project_id est obligatoire et tenu par une clé étrangère : chaque lettre a son chantier, que lettres_et_offres
-- joint.)
create function public.lettres_a_suivre(p_companies uuid[] default null)
returns table (draft_id uuid, company_id uuid, famille text, famille_ordre integer, urgence timestamp with time zone,
  ouverte_le timestamp with time zone, envoi_non_confirme boolean, rp_id uuid, rp_prete boolean, rp_trous integer,
  rp_sans_dest boolean, rp_numero integer, rp_derniere date)
language sql
stable
set search_path = ''
as $$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.equipe_ou_service())
  ),
  -- 20261117330000 : la relance par la poste en préparation de chaque lettre (une au plus), ses passages à compléter (même
  -- règle que la lettre : relance_postale_trous) et son destinataire (un nom et une adresse avec un NPA). Prête : aucun des
  -- deux ne manque. Une lettre au suivi terminé (gagné, perdu) n'en montre aucune.
  rp as materialized (
    select x.*, x.trous = 0 and not x.sans_dest as prete
    from (
      select r.id, r.draft_id, o.company_id, o.group_member, r.prepare_le, r.imprimee_le,
        -- 20261117340000 : le numéro de la lettre (la première relance est la deuxième lettre) et la date de la dernière
        -- lettre partie (la lettre elle-même, ou la dernière relance postée), pour « Nous vous avons écrit le … ».
        r.rang + 1 as numero,
        greatest(coalesce(o.depart_date_lettre, (o.sent_at at time zone 'Europe/Zurich')::date),
          (select max(r2.date_lettre) from public.relances_postales r2 where r2.draft_id = r.draft_id and r2.statut = 'postee')) as derniere,
        -- Sans crochet, aucun passage : content_holes n'est lu que pour les textes qui en ont.
        case when strpos(coalesce(r.objet, '') || r.texte, '[') = 0 then 0
          else (select count(*) from public.relance_postale_trous(r.id))::integer end as trous,
        (nullif(btrim(coalesce(r.recipient_name, '')), '') is null or coalesce(r.recipient_address, '') !~ '[1-9][0-9]{3}') as sans_dest
      from public.relances_postales r
      join public.offer_drafts o on o.id = r.draft_id
      join entreprises e on e.id = o.company_id
      where r.statut = 'preparation' and (o.outcome is null or o.outcome not in ('gagne', 'perdu'))
    ) x
  ),
  -- À relancer, 1. Envoyée (pas « Envoi en cours ») ou déposée, pas d'un message commun, ni gagnée ni perdue, la date de
  -- relance arrivée ou une relance proposée ; pas de relance réservée pour l'envoi ; une lettre dont la relance par la poste
  -- est en préparation suit sa relance (ci-dessous). 20261117460000 : une offre encore à préparer dont les questions sont
  -- parties et dont la relance est due ou proposée est aussi à relancer.
  envoyees as materialized (
    select o.id, o.company_id, o.project_id,
      coalesce(o.next_action_on::timestamp at time zone 'Europe/Zurich', o.sent_at, o.depose_le) as urgence
    from public.offer_drafts o
    join entreprises e on e.id = o.company_id
    where ((o.status = 'envoye' and o.send_error is distinct from 'Envoi en cours') or o.depose_le is not null)
      and not o.group_member
      and (o.outcome is null or o.outcome not in ('gagne', 'perdu'))
      and (o.next_action_on <= (select j from jour)
        or exists (select 1 from public.follow_ups f where f.draft_id = o.id and f.status = 'a_valider'))
      and not exists (select 1 from public.follow_ups f where f.draft_id = o.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
      and not exists (select 1 from rp where rp.draft_id = o.id)
  ),
  -- À relancer, 2. 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, la
  -- date de rappel est aujourd'hui ou passée, ou pas encore choisie.
  rappels as materialized (
    select o.id, o.company_id, o.project_id,
      coalesce(o.next_action_on::timestamp at time zone 'Europe/Zurich', o.outcome_updated_at, o.updated_at) as urgence
    from public.offer_drafts o
    join entreprises e on e.id = o.company_id
    where o.kind = 'prise_de_contact' and o.status in ('brouillon', 'pret') and o.outcome = 'pas_joint'
      and (o.next_action_on is null or o.next_action_on <= (select j from jour))
  )
  -- La décision du Tri, lue seulement pour ces lettres-là : 20261117460000, un chantier écarté pour l'entreprise n'a plus de
  -- relance ; un rappel n'existe que pour un chantier gardé.
  select x.id, x.company_id, 'a_relancer'::text, 5, x.urgence, null::timestamptz, false, null::uuid,
    null::boolean, null::integer, null::boolean, null::integer, null::date
  from envoyees x
  where not exists (select 1 from public.tri_decision_de(x.project_id, x.company_id) t where t.decision = 'ecarter')
  union all
  select x.id, x.company_id, 'a_relancer', 5, x.urgence, null, false, null, null, null, null, null, null
  from rappels x
  where exists (select 1 from public.tri_decision_de(x.project_id, x.company_id) t where t.decision = 'garder')
  union all
  -- 20261117330000 : la relance par la poste suit trois familles : à relancer (pas prête : passages ou destinataire), à
  -- imprimer (prête, pas imprimée), est-elle partie ? (imprimée, pas encore notée postée). Jamais deux à la fois. Pas pour
  -- une lettre d'un message commun.
  select rp.draft_id, rp.company_id,
    case when not rp.prete then 'a_relancer' when rp.imprimee_le is null then 'lettres_a_imprimer' else 'est_elle_partie' end,
    case when not rp.prete then 5 when rp.imprimee_le is null then 4 else 2 end,
    coalesce(rp.imprimee_le, rp.prepare_le), rp.imprimee_le, rp.imprimee_le is not null, rp.id,
    rp.prete, rp.trous, rp.sans_dest, rp.numero, rp.derniere
  from rp
  where not rp.group_member;
$$;
revoke execute on function public.lettres_a_suivre(uuid[]) from public, anon;
grant execute on function public.lettres_a_suivre(uuid[]) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text, bordereau_telecharge_le timestamp with time zone, bordereau_telecharge_prix integer, relance_postale_id uuid, bordereau_telecharge_perime boolean, relance_postale_numero integer, derniere_lettre_le date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    -- 20261117520000 : l'équipe, ou la clé de service (l'e-mail et l'alerte du matin) : equipe_ou_service.
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.equipe_ou_service())
  ),
  d as materialized (
    select o.*, e.nom_court, p.commune, p.kind as p_kind, p.inquiry_end, p.offer_deadline,
      public.titre_court(an.summary, p.commune) as titre_court,
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'garder') as garde,
      -- 20261117520000 : « écarté pour l'entreprise » ne se lit plus ici : seulement dans lettres_a_suivre.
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
  -- 20261117520000 : le suivi de chaque lettre (à relancer, et les relances par la poste) : lettres_a_suivre, lu une fois.
  suivi as materialized (select * from public.lettres_a_suivre(p_companies)),
  -- La relance par la poste de chaque ligne qui en a une (prête, passages, destinataire, numéro, dernière lettre).
  rp as (
    select s.rp_id as id, s.rp_prete as prete, s.rp_trous as trous, s.rp_sans_dest as sans_dest, s.rp_numero as numero,
      s.rp_derniere as derniere
    from suivi s where s.rp_id is not null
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
    -- 20261117520000 : à relancer aujourd'hui (une lettre ou une relance envoyée, une offre déposée ; un rappel « Personne
    -- n'a répondu » ; une relance par la poste pas prête), et la relance par la poste prête (à imprimer, est-elle partie ?) :
    -- la règle est dans lettres_a_suivre, que lit aussi le comptage du jour.
    select s.famille, s.famille_ordre, s.draft_id, s.urgence, s.ouverte_le, s.envoi_non_confirme, s.rp_id
    from suivi s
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
    -- 20261117520000 : seulement un tableau (rien n'empêche dans la table un positions d'une autre forme : la liste ne casse pas,
    -- le nombre manque).
    case when es.status = 'done' and jsonb_typeof(es.positions) = 'array' then jsonb_array_length(es.positions) end,
    case when es.status = 'done' and jsonb_typeof(es.positions) = 'array' then (select count(*)::integer from jsonb_array_elements(es.positions) x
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

CREATE OR REPLACE FUNCTION public.attestations_de(p_entreprise uuid, p_date date DEFAULT NULL::date)
 RETURNS TABLE(sorte text, libelle text, ordre integer, etat text, document_id uuid, fichier text, chemin text, valable_jusquau date, jours integer, depose_le timestamp with time zone, depose_par uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (
    select (now() at time zone 'Europe/Zurich')::date as aujourdhui,
      coalesce(p_date, (now() at time zone 'Europe/Zurich')::date) as a_la_date
  ),
  entreprise as (
    -- 20261117520000 : l'équipe, ou la clé de service (equipe_ou_service), comme lettres_et_offres qui la lit.
    select c.id from public.companies c where c.id = p_entreprise and (select public.equipe_ou_service())
  ),
  docs as (
    select d.*,
      row_number() over (partition by case when d.doc_type = 'autre' then d.id::text else d.doc_type end
                         order by d.created_at desc, d.expires_on desc nulls last, d.id desc) as rang
    from public.company_documents d
    join entreprise e on e.id = d.company_id
  ),
  meilleurs as (select * from docs where rang = 1),
  sortes as (
    select a.sorte, a.libelle, a.ordre, null::uuid as doc from public.attestations_demandees() a, entreprise
    union all
    select m.doc_type, coalesce(nullif(btrim(m.label), ''), case m.doc_type
        when 'suva' then 'Attestation SUVA' when 'lpp' then 'Attestation LPP' when 'cct' then 'Attestation CCT'
        when 'poursuites' then 'Extrait des poursuites' else 'Autre attestation' end),
      case m.doc_type when 'suva' then 5 when 'lpp' then 6 when 'cct' then 7 when 'poursuites' then 8 else 9 end,
      m.id
    from meilleurs m
    where m.doc_type not in (select a.sorte from public.attestations_demandees() a)
  )
  select s.sorte, s.libelle, s.ordre,
    case
      when m.id is null then 'manque'
      when m.expires_on is null then 'prete_sans_date'
      when m.expires_on >= j.a_la_date then 'prete'
      else 'a_renouveler'
    end,
    m.id, m.file_name, m.storage_path, m.expires_on, m.expires_on - j.aujourdhui, m.created_at, m.uploaded_by
  from sortes s
  cross join jour j
  left join meilleurs m on (s.doc is null and m.doc_type = s.sorte) or m.id = s.doc
  order by s.ordre, s.libelle, m.id;
$function$;

create function public.lettres_et_offres_comptes(p_companies uuid[] default null)
returns table (famille text, famille_ordre integer, nombre integer, devis integer)
language sql
stable
set search_path = ''
as $$
  -- Les mêmes lignes que l'écran (lettres_et_offres), comptées par famille ; les cinq familles, même à zéro.
  with l as (select x.famille, x.partie_sorte from public.lettres_et_offres(p_companies) x)
  select f.famille, f.ordre,
    (select count(*) from l where l.famille = f.famille)::integer,
    (select count(*) from l where l.famille = f.famille and l.partie_sorte = 'relance_devis')::integer
  from (values ('lettres_a_relire', 1), ('est_elle_partie', 2), ('offres_a_preparer', 3), ('lettres_a_imprimer', 4),
               ('a_relancer', 5)) f(famille, ordre)
  order by f.ordre;
$$;
revoke execute on function public.lettres_et_offres_comptes(uuid[]) from public, anon, authenticated;
grant execute on function public.lettres_et_offres_comptes(uuid[]) to service_role;
