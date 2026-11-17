-- Défaire la migration 20261117340000_relecture_lot_4 (lot 4), en une seule transaction : les dix fonctions reprises
-- (lettres_et_offres, serie_choisir, relance_postale_modifier, relance_postale_imprimee, relance_postale_postee,
-- relances_postales_garde, bordereau_telecharge, estimates_updated_at, estimates_bordereau_garde, offer_drafts_updated_at)
-- reprennent leur définition d'avant ; lettre_imprimee, les quatre déclencheurs nouveaux et leurs fonctions sont retirés ;
-- les colonnes nouvelles (offer_drafts.depart_appel, depart_politesse, lettre_imprimee_le, depart_date_lettre ;
-- relances_postales.formule_appel, formule_politesse, annulee_le, annulee_raison ; estimates.version,
-- bordereau_telecharge_version ; dossier_series.company_id) sont retirées ; puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Perdu (le script compte avant) : les formules et dates des lettres parties depuis la migration (elles se réimprimeront
-- avec l'ancienne règle), les impressions notées, les relances annulées d'office (supprimées : l'ancienne table ne connaît
-- pas « annulee »), les versions des chiffrages, et l'entreprise des séries ajoutées depuis une offre (elles redeviennent
-- des séries de tout le chantier, proposées aux autres entreprises). Quand : après avoir remis le code qui n'écrit plus ces
-- colonnes et n'appelle plus lettre_imprimee. Ordre : en premier (avant 20261117330000).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117340000_relecture_lot_4.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117340000_relecture_lot_4.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117340000') then
    raise exception 'une migration plus récente que 20261117340000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117340000') then
    raise exception 'la migration 20261117340000 n''est pas en place : rien à défaire';
  end if;
  raise notice 'lettres parties avec leurs formules : % ; impressions notées : % ; relances annulées d''office (supprimées) : % ; séries d''une entreprise (deviennent de tout le chantier) : %',
    (select count(*) from public.offer_drafts where depart_appel is not null or depart_politesse is not null),
    (select count(*) from public.offer_drafts where lettre_imprimee_le is not null),
    (select count(*) from public.relances_postales where statut = 'annulee'),
    (select count(*) from public.dossier_series where company_id is not null);
end;
$$;

drop trigger offer_drafts_depart_garde on public.offer_drafts;
drop function public.offer_drafts_depart_garde();
drop trigger offer_drafts_relance_garde on public.offer_drafts;
drop function public.offer_drafts_relance_garde();
drop trigger offer_drafts_relance_annulee on public.offer_drafts;
drop function public.offer_drafts_relance_annulee();
drop trigger relances_postales_suppression_garde on public.relances_postales;
drop function public.relances_postales_suppression_garde();
drop function public.lettre_imprimee(uuid);

drop function public.lettres_et_offres(uuid[]);
create function public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text, bordereau_telecharge_le timestamp with time zone, bordereau_telecharge_prix integer, relance_postale_id uuid)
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
  -- 20261117330000 : la relance par la poste en préparation de chaque lettre (une au plus), ses passages à compléter (même
  -- règle que la lettre : relance_postale_trous) et son destinataire (un nom et une adresse avec un NPA). Prête : aucun des
  -- deux ne manque. Une lettre au suivi terminé (gagné, perdu) n'en montre aucune.
  rp as materialized (
    select x.*, x.trous = 0 and not x.sans_dest as prete
    from (
      select r.id, r.draft_id, r.prepare_le, r.imprimee_le,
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
      and not (d.kind = 'offre' and d.depose_le is null and d.offer_deadline > now() and d.garde)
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
    l.rp_id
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
  ) sn on true
  -- 20261116250000 : le choix de l'entreprise de la ligne (dossier_series_choix), pas celui d'une autre entreprise du groupe.
  left join public.dossier_series_choix ch on ch.project_id = d.project_id and ch.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre'
      and (s.id = ch.serie_id or (ch.serie_id is null and ((sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))))
    order by (s.id = ch.serie_id) desc nulls last, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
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
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), ''), null::timestamptz, null::integer, null::uuid
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$

;
revoke execute on function public.lettres_et_offres(uuid[]) from public, anon;
grant execute on function public.lettres_et_offres(uuid[]) to authenticated, service_role;

drop function public.relance_postale_imprimee(uuid, text, text);
create function public.relance_postale_imprimee(p_relance uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_r public.relances_postales;
  v_manque text;
begin
  perform public.relance_postale_equipe();
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    raise exception 'relance introuvable' using errcode = 'P0002';
  end if;
  if v_r.statut = 'preparation' then
    v_manque := public.relance_postale_manque(v_r.id);
    if v_manque is not null then
      raise exception '%', v_manque using errcode = '55000';
    end if;
    update public.relances_postales r set imprimee_le = now(), date_lettre = (now() at time zone 'Europe/Zurich')::date
    where r.id = p_relance
    returning * into v_r;
  end if;
  return jsonb_build_object('id', v_r.id, 'statut', v_r.statut, 'date_lettre', v_r.date_lettre, 'imprimee_le', v_r.imprimee_le);
end;
$function$

;
revoke execute on function public.relance_postale_imprimee(uuid) from public, anon;
grant execute on function public.relance_postale_imprimee(uuid) to authenticated, service_role;

drop function public.bordereau_telecharge(uuid, integer, integer);
create function public.bordereau_telecharge(p_estimate uuid, p_prix integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_e public.estimates;
  v_le timestamptz := now();
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_prix is null or p_prix < 0 then
    raise exception 'bordereau_telecharge : un nombre de prix, 0 ou plus' using errcode = '22023';
  end if;
  select * into v_e from public.estimates e where e.id = p_estimate for update;
  if not found then
    raise exception 'chiffrage introuvable' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.offer_drafts d where d.project_id = v_e.project_id and d.company_id = v_e.company_id
             and d.kind = 'offre' and d.depose_le is not null) then
    raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000';
  end if;
  update public.estimates e set bordereau_telecharge_le = v_le, bordereau_telecharge_prix = p_prix where e.id = p_estimate;
  return jsonb_build_object('estimate', p_estimate, 'telecharge_le', v_le, 'prix', p_prix);
end;
$function$

;
revoke execute on function public.bordereau_telecharge(uuid, integer) from public, anon;
grant execute on function public.bordereau_telecharge(uuid, integer) to authenticated, service_role;

create or replace function public.serie_choisir(p_project uuid, p_company uuid, p_serie uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_le timestamptz := now();
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project)
     or not exists (select 1 from public.companies c where c.id = p_company and c.is_active) then
    raise exception 'chantier ou entreprise introuvable' using errcode = 'P0002';
  end if;
  -- 20261116260000 : le verrou de chiffrage_reserver (même clé, au même endroit : après les vérifications d'existence, avant
  -- toute lecture de l'offre ou du choix) : un choix ne passe plus entre la vérification et la réservation d'un chiffrage.
  perform pg_advisory_xact_lock(7314, hashtext(p_project::text || '/' || p_company::text));
  if exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company
             and d.kind = 'offre' and d.depose_le is not null) then
    raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000';
  end if;
  if p_serie is null then
    delete from public.dossier_series_choix c where c.project_id = p_project and c.company_id = p_company;
    return jsonb_build_object('project', p_project, 'company', p_company, 'serie', null, 'retire', found);
  end if;
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.project_id = p_project) then
    raise exception 'série introuvable pour ce chantier' using errcode = 'P0002';
  end if;
  -- 20261116260000 : seulement une série lisible (comme serieRetenuePour), et pour une entreprise qui a une offre sur ce
  -- chantier (le choix ne sert qu'à son offre). Retirer un choix (p_serie nul, plus haut) reste permis.
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.lisible) then
    raise exception 'cette série ne se lit pas : elle ne peut pas être chiffrée' using errcode = '22023';
  end if;
  if not exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company and d.kind = 'offre') then
    raise exception 'offre introuvable pour cette entreprise sur ce chantier' using errcode = 'P0002';
  end if;
  insert into public.dossier_series_choix as c (project_id, company_id, serie_id, choisie_le, choisie_par)
  values (p_project, p_company, p_serie, v_le, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set serie_id = excluded.serie_id, choisie_le = excluded.choisie_le, choisie_par = excluded.choisie_par;
  return jsonb_build_object('project', p_project, 'company', p_company, 'serie', p_serie, 'choisie_le', v_le);
end;
$function$

;

create or replace function public.relance_postale_modifier(p_relance uuid, p_modifs jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_r public.relances_postales;
  v_n public.relances_postales;
  k text;
begin
  perform public.relance_postale_equipe();
  if p_modifs is null or jsonb_typeof(p_modifs) <> 'object' or exists (
       select 1 from jsonb_each(p_modifs) e
       where e.key not in ('texte', 'objet', 'recipient_civilite', 'recipient_name', 'recipient_address')
          or jsonb_typeof(e.value) not in ('string', 'null')) then
    raise exception 'relance_postale_modifier : texte, objet, recipient_civilite, recipient_name, recipient_address (texte ou null)' using errcode = '22023';
  end if;
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    raise exception 'relance introuvable' using errcode = 'P0002';
  end if;
  if v_r.statut = 'postee' then
    raise exception 'Cette relance est postée : elle ne change plus.' using errcode = '55000';
  end if;
  v_n := v_r;
  foreach k in array array(select jsonb_object_keys(p_modifs)) loop
    case k
      when 'texte' then
        if char_length(btrim(coalesce(p_modifs ->> k, ''))) not between 1 and 20000 then
          raise exception 'relance_postale_modifier : le texte ne se vide pas (20 000 caractères au plus)' using errcode = '22023';
        end if;
        v_n.texte := p_modifs ->> k;
      when 'objet' then
        if char_length(coalesce(p_modifs ->> k, '')) > 300 then
          raise exception 'relance_postale_modifier : un objet de 300 caractères au plus' using errcode = '22023';
        end if;
        v_n.objet := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_civilite' then v_n.recipient_civilite := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_name' then v_n.recipient_name := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_address' then v_n.recipient_address := nullif(btrim(p_modifs ->> k), '');
    end case;
  end loop;
  if (v_n.texte, v_n.objet, v_n.recipient_civilite, v_n.recipient_name, v_n.recipient_address)
     is distinct from (v_r.texte, v_r.objet, v_r.recipient_civilite, v_r.recipient_name, v_r.recipient_address) then
    update public.relances_postales r
    set texte = v_n.texte, objet = v_n.objet, recipient_civilite = v_n.recipient_civilite, recipient_name = v_n.recipient_name,
      recipient_address = v_n.recipient_address, imprimee_le = null
    where r.id = p_relance
    returning * into v_n;
  else
    v_n := v_r;
  end if;
  return jsonb_build_object('id', v_n.id, 'statut', v_n.statut, 'imprimee_le', v_n.imprimee_le);
end;
$function$

;

create or replace function public.relance_postale_postee(p_relance uuid, p_prochaine date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_r public.relances_postales;
  v_manque text;
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_prochaine date;
begin
  perform public.relance_postale_equipe();
  if p_prochaine is not null and p_prochaine not between v_jour + 1 and v_jour + 180 then
    raise exception 'relance_postale_postee : une date de relance entre demain et dans 180 jours' using errcode = '22023';
  end if;
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    raise exception 'relance introuvable' using errcode = 'P0002';
  end if;
  if v_r.statut = 'postee' then
    raise exception 'Cette relance est déjà notée postée.' using errcode = '55000';
  end if;
  v_manque := public.relance_postale_manque(v_r.id);
  if v_manque is not null then
    raise exception '%', v_manque using errcode = '55000';
  end if;
  v_prochaine := coalesce(p_prochaine, v_jour + 10);
  if p_prochaine is null then
    v_prochaine := v_prochaine + case extract(isodow from v_prochaine) when 6 then 2 when 7 then 1 else 0 end;
  end if;
  update public.relances_postales r
  set statut = 'postee', postee_le = now(), postee_par = (select auth.uid()), date_lettre = coalesce(r.date_lettre, v_jour),
    prochaine_relance_le = v_prochaine
  where r.id = p_relance
  returning * into v_r;
  update public.offer_drafts d set next_action_on = v_prochaine where d.id = v_r.draft_id;
  return jsonb_build_object('id', v_r.id, 'postee_le', v_r.postee_le, 'date_lettre', v_r.date_lettre, 'prochaine_relance_le', v_r.prochaine_relance_le);
end;
$function$

;

create or replace function public.relances_postales_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.statut = 'postee' then
    raise exception 'Cette relance est postée : elle ne change plus.' using errcode = '55000';
  end if;
  new.updated_at := now();
  return new;
end;
$function$

;

create or replace function public.estimates_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (new.confirmation, new.bordereau_telecharge_le, new.bordereau_telecharge_prix)
       is distinct from (old.confirmation, old.bordereau_telecharge_le, old.bordereau_telecharge_prix)
    and (to_jsonb(new) - 'confirmation' - 'bordereau_telecharge_le' - 'bordereau_telecharge_prix' - 'updated_at')
      = (to_jsonb(old) - 'confirmation' - 'bordereau_telecharge_le' - 'bordereau_telecharge_prix' - 'updated_at') then
    new.updated_at := old.updated_at;
  else
    new.updated_at := now();
  end if;
  return new;
end;
$function$

;

create or replace function public.estimates_bordereau_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and (new.bordereau_telecharge_le is not null or new.bordereau_telecharge_prix is not null))
       or (tg_op = 'UPDATE' and (new.bordereau_telecharge_le, new.bordereau_telecharge_prix)
                                is distinct from (old.bordereau_telecharge_le, old.bordereau_telecharge_prix))) then
    raise exception 'Le téléchargement du bordereau se note par bordereau_telecharge.' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.lecture, new.serie_id, new.source_empreinte) is distinct from (old.lecture, old.serie_id, old.source_empreinte) then
    new.bordereau_telecharge_le := null;
    new.bordereau_telecharge_prix := null;
  end if;
  return new;
end;
$function$

;

create or replace function public.offer_drafts_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if coalesce(current_setting('erigo.tri_rendre', true), '') <> 'on' then
    new.updated_at := now();
  end if;
  return new;
end;
$function$

;

-- La deuxième lettre : l'ancienne table ne connaît pas « annulee » (ces relances sont supprimées, comptées plus haut).
alter table public.relances_postales disable trigger relances_postales_garde;
delete from public.relances_postales where statut = 'annulee';
alter table public.relances_postales enable trigger relances_postales_garde;
alter table public.relances_postales
  drop constraint relances_postales_postee_check,
  drop constraint relances_postales_statut_check,
  drop column formule_appel,
  drop column formule_politesse,
  drop column annulee_le,
  drop column annulee_raison,
  add constraint relances_postales_statut_check check (statut in ('preparation', 'postee')),
  add constraint relances_postales_postee_check check ((statut = 'postee') = (postee_le is not null)
    and (statut = 'preparation' or (date_lettre is not null and prochaine_relance_le is not null)));

alter table public.offer_drafts
  drop column depart_appel,
  drop column depart_politesse,
  drop column lettre_imprimee_le,
  drop column depart_date_lettre;
alter table public.estimates
  drop column bordereau_telecharge_version,
  drop column version;
drop index public.dossier_series_company_id_idx;
alter table public.dossier_series drop column company_id;

delete from supabase_migrations.schema_migrations where version = '20261117340000';

commit;

notify pgrst, 'reload schema';
