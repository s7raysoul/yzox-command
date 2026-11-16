-- Lot 4 « la lettre et l'offre » (décision du patron du 16.11.2026) : la carte « Vos lettres et offres » de l'accueil,
-- par familles, chacune avec son nombre (variante 1 de la maquette). Une seule lecture, lettres_et_offres : chaque ligne
-- porte sa famille ; le nombre d'une famille est le nombre de ses lignes (même lecture, même règle).
--
-- Les familles (une lettre ou une offre n'est que dans une seule), pour les entreprises actives choisies (nulles : toutes) :
--   est_elle_partie    : une lettre (prise de contact) pas encore partie, ouverte dans la messagerie
--                        (ouverte_messagerie_le), ou dont l'envoi depuis l'application n'est pas confirmé (« Envoi en
--                        cours ») : « Oui, elle est partie » à répondre. La plus ancienne d'abord.
--   lettres_a_imprimer : une lettre par la poste (channel courrier) mise au courrier à poster (status pret), pas ouverte
--                        dans la messagerie, délai encore ouvert, chantier gardé pour l'entreprise. Fin d'enquête la plus
--                        proche d'abord.
--   lettres_a_relire   : toute autre lettre pas encore partie (brouillon ou prête : draft_readiness), délai encore
--                        ouvert, hors message commun, chantier gardé pour l'entreprise. Fin d'enquête la plus proche
--                        d'abord ; ce qui manque : trous, destinataire, fiche, texte.
--   offres_a_preparer  : une offre (appel d'offres) pas déposée (depose_le nul), pas écartée, délai de remise à venir,
--                        chantier gardé pour l'entreprise, que ses questions soient parties ou non. Remise la plus proche
--                        d'abord ; ce qui reste : le dossier, les prix sans valeur du bordereau (estimates), les pièces
--                        (attestations demandées qui manquent ou expirent avant la remise).
--   a_relancer         : une lettre ou une offre partie (status envoye, envoi confirmé) ou une offre déposée, sans
--                        résultat (ni gagné ni perdu), dont la date de relance est aujourd'hui ou passée, ou qui a une
--                        relance proposée à valider (follow_ups a_valider) ; pas une offre encore à préparer, pas une
--                        ligne d'un ancien message commun (group_member : la relance est sur le message). La plus
--                        ancienne date d'abord.
-- Les anciens messages communs (project_contacts) ne sont pas dans ces familles.
--
-- Défaire : docs/defaire/20261116120000_lettres_et_offres.sql.

create function public.lettres_et_offres(p_companies uuid[] default null)
returns table (
  famille text, famille_ordre integer, rang integer,
  draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text,
  urgence timestamptz,
  -- Lettres : ce qui manque.
  prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[],
  -- Est-elle partie ?
  ouverte_le timestamptz, envoi_non_confirme boolean,
  -- Offres : le délai de remise et ce qui reste.
  remise timestamptz, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer,
  pieces text[], questions_parties boolean,
  -- À relancer.
  relance_le date, relance_proposee boolean, envoye_le timestamptz, envoye_par text, depose_le timestamptz, resultat text
)
language sql
stable
set search_path = ''
as $$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.is_team_member())
  ),
  d as materialized (
    select o.*, e.nom_court, p.commune, p.kind as p_kind, p.inquiry_end, p.offer_deadline,
      public.titre_court(an.summary, p.commune) as titre_court,
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'garder') as garde,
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
  lignes as (
    -- Est-elle partie ?
    select 'est_elle_partie'::text as famille, 2 as famille_ordre, d.id as draft_id,
      coalesce(d.ouverte_messagerie_le, d.sent_at) as urgence, d.ouverte_messagerie_le as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme
    from d
    where d.kind = 'prise_de_contact'
      and ((d.status in ('brouillon', 'pret') and d.ouverte_messagerie_le is not null)
        or (d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'))
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret' and d.ouverte_messagerie_le is null
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.ouverte_messagerie_le is null
      and not (d.channel = 'courrier' and d.status = 'pret')
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Offres à préparer.
    select 'offres_a_preparer', 3, d.id, d.offer_deadline, null, false
    from d
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
    union all
    -- À relancer aujourd'hui.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.sent_at, d.depose_le), null, false
    from d
    where ((d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') or d.depose_le is not null)
      and not d.group_member
      and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
      and (d.next_action_on <= (select j from jour)
        or exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider'))
      and not (d.kind = 'offre' and d.depose_le is null and d.offer_deadline > now() and d.garde)
  )
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    rd.letter_ready, coalesce(rd.holes, 0), coalesce(rd.missing_recipient, false), coalesce(rd.fiche_manques, 0),
    coalesce(rd.empty_text, false),
    case when rd.draft_id is not null then array_remove(array[
      case when rd.missing_recipient then 'destinataire' end,
      case when rd.empty_text then 'texte' end,
      case when rd.holes > 0 then 'trous' end,
      case when rd.fiche_manques > 0 then 'fiche' end], null) end,
    l.ouverte_le, l.envoi_non_confirme,
    case when d.kind = 'offre' then d.offer_deadline end,
    case when d.kind = 'offre' then case td.status when 'done' then 'lu' when 'processing' then 'en_lecture' when 'error' then 'erreur'
      else 'a_deposer' end end,
    case when d.kind = 'offre' then case es.status when 'done' then 'chiffre' when 'processing' then 'en_lecture'
      when 'error' then 'erreur' else 'aucun' end end,
    case when es.status = 'done' then jsonb_array_length(es.positions) end,
    case when es.status = 'done' then (select count(*)::integer from jsonb_array_elements(es.positions) x
                                       where coalesce(x ->> 'unit_price', '') = '') end,
    pc.n, pc.sortes,
    case when d.kind = 'offre' then d.status = 'envoye' end,
    case when l.famille = 'a_relancer' then d.next_action_on end,
    case when l.famille = 'a_relancer' then exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider') end,
    case when d.status = 'envoye' then d.sent_at end,
    case when d.status = 'envoye' then d.sent_via end,
    d.depose_le, d.outcome
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select count(*)::integer as n, array_agg(a.sorte order by a.ordre) as sortes
    from public.attestations_de(d.company_id, (d.offer_deadline at time zone 'Europe/Zurich')::date) a
    where l.famille = 'offres_a_preparer' and a.etat <> 'prete' and a.sorte in (select s.sorte from public.attestations_demandees() s)
  ) pc on l.famille = 'offres_a_preparer'
  order by l.famille_ordre, 3;
$$;

revoke execute on function public.lettres_et_offres(uuid[]) from public, anon;
grant execute on function public.lettres_et_offres(uuid[]) to authenticated, service_role;
