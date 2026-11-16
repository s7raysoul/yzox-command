-- Lot 4 « la lettre et l'offre » : l'échec d'un chiffrage et la date du premier export (16.11.2026).
--
--   1. lettres_et_offres : un chiffrage terminé dont le dernier essai a échoué (estimates.error rempli, l'ancien chiffrage
--      reste affiché) a son état à part, dernier_echec : « Le dernier chiffrage a échoué : <raison>. Le chiffrage affiché
--      est celui de « <série> ». » (error porte la raison seule ; un préfixe déjà là n'est pas répété) ; il passe avant les
--      autres cas d'un chiffrage terminé.
--   2. lettre_exportee_remettre(p_draft, p_le) : le serveur seulement (clé de service) remet la date d'origine du premier
--      export d'une lettre remise après un échec de « Remettre à trier » ; un membre ne l'écrit toujours pas.
--
-- Aucune donnée n'est écrite. Défaire : docs/defaire/20261116230000_echec_et_export.sql.

CREATE OR REPLACE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text)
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
      coalesce(case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end, d.sent_at) as urgence,
      case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme
    from d
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and ((d.status in ('brouillon', 'pret') and d.ouverte_messagerie_le is not null and coalesce(d.channel, 'email') = 'email')
        or (d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'))
    union all
    -- 20261116190000 : une relance réservée pour l'envoi (« Envoi en cours ») n'est pas partie : « Relance : est-elle partie ? ».
    select 'est_elle_partie', 2, d.id,
      (select min(f.sent_at) from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours'),
      null, true
    from d
    where exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret'
      and d.outcome is distinct from 'pas_joint'
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and (d.ouverte_messagerie_le is null or coalesce(d.channel, 'email') <> 'email')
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
      and not exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, le chantier
    -- reste gardé ; la date de rappel (next_action_on) est aujourd'hui ou passée, ou pas encore choisie.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.outcome_updated_at, d.updated_at), null, false
    from d
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.outcome = 'pas_joint' and d.garde
      and (d.next_action_on is null or d.next_action_on <= (select j from jour))
  ),
  sortie as (
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    rd.letter_ready, coalesce(rd.holes_depart, 0), coalesce(rd.missing_recipient, false), coalesce(rd.fiche_manques, 0),
    coalesce(rd.empty_text, false),
    case when rd.draft_id is not null then array_remove(array[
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
    case when l.famille = 'a_relancer' then case when d.outcome = 'pas_joint' and d.status in ('brouillon', 'pret') then 'rappel' else 'relance' end end,
    rd.holes_lettre,
    bo.raison,
    -- 20261116180000 : « Appel à préparer » (une lettre par téléphone) ou une lettre à relire.
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end,
    -- 20261116190000 : « Est-elle partie ? » d'une lettre ou d'une relance.
    case when l.famille = 'est_elle_partie' then
      case when d.kind = 'offre' or (d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') then 'relance' else 'lettre' end end,
    null::uuid,
    rd.carte_manques,
    null::text
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  -- 20261116170000 : les séries de prix gardées du projet ; la retenue (la choisie, ou la seule) ; celle du chiffrage.
  -- 20261116210000 : n compte les séries lisibles seulement (t : toutes) ; la retenue : la choisie, sinon la seule lisible,
  -- sinon (aucune lisible) la plus récente, qui dit pourquoi elle ne se remplit pas.
  left join lateral (
    select (count(*) filter (where s.lisible))::integer as n, count(*)::integer as t
    from public.dossier_series s where s.project_id = d.project_id and d.kind = 'offre'
  ) sn on true
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre' and (s.choisie or (sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))
    order by s.choisie desc, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
                     -- 20261116220000 : après le choix de la série chiffrée (choisie_le), sinon après son dépôt.
                     and s2.deposee_le > case when se.choisie then coalesce(se.choisie_le, se.deposee_le) else se.deposee_le end) as plus_recente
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
        -- 20261116230000 : le dernier chiffrage a échoué (son message dans error), l'ancien reste affiché : un état à part.
        when es.status = 'done' and nullif(btrim(es.error), '') is not null then 'dernier_echec'
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null) then 'a_relancer'
        when es.status = 'done' and se.id is null then 'a_relancer'
        when es.status = 'done' and se.empreinte <> es.source_empreinte then 'a_relancer'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id then 'a_relancer'
        when es.status = 'done' and nv.plus_recente then 'a_choisir'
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
        when es.status = 'done' and nv.plus_recente
          then 'Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.'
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
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), '')
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$;


-- Remettre la date du premier export d'une lettre (le serveur seulement : une lettre remise après un échec de « Remettre
-- à trier » garde la date de son vrai premier export) : la plus ancienne des deux, jamais dans le futur ; updated_at ne
-- change pas.
create function public.lettre_exportee_remettre(p_draft uuid, p_le timestamptz)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.offer_drafts;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'réservé au serveur' using errcode = '42501';
  end if;
  if p_le is null or p_le > now() then
    raise exception 'date du premier export : une date passée' using errcode = '22023';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    raise exception 'lettre introuvable' using errcode = 'P0002';
  end if;
  perform set_config('erigo.tri_rendre', 'on', true);
  update public.offer_drafts d set exportee_le = least(coalesce(d.exportee_le, p_le), p_le) where d.id = p_draft;
  perform set_config('erigo.tri_rendre', 'off', true);
  return jsonb_build_object('draft', p_draft, 'exportee_le', least(coalesce(v_d.exportee_le, p_le), p_le));
end;
$$;
revoke execute on function public.lettre_exportee_remettre(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.lettre_exportee_remettre(uuid, timestamptz) to service_role;
