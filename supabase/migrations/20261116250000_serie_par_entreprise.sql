-- Lot 4 « la lettre et l'offre » : le choix d'une série de prix, par chantier et par entreprise (16.11.2026 ; règle du
-- patron : chaque entreprise est une entité à part ; un appel d'offres à plusieurs lots).
--
--   - dossier_series_choix : une série choisie par chantier et par entreprise, avec la date du choix (choisie_le) et qui
--     l'a fait ; écrite par serie_choisir (l'équipe ou le serveur), lue par l'équipe ; reprise des choix existants
--     (dossier_series.choisie) pour chaque entreprise qui prépare une offre sur le chantier ; dossier_series.choisie et
--     choisie_le sont retirés.
--   - lettres_et_offres juge le bordereau pour l'entreprise de la ligne (sa série retenue, « à choisir », « série plus
--     récente après son choix ») ; chiffrage_reserver ne chiffre que la série choisie par l'entreprise ;
--     dossier_series_a_nettoyer épargne une série choisie par une entreprise dont l'offre est en préparation.
--   - offer_drafts.destinataire_corrige_le : la date où le patron a corrigé à la main le destinataire d'une lettre (nom,
--     adresse, e-mail, téléphone, civilité, façon de partir ; effacer l'e-mail compris) ; la tâche du matin qui reporte
--     l'e-mail connu d'un architecte saute ces lettres. Un membre l'écrit dans la même écriture que la correction (toute
--     valeur non nulle) : la base la remplace par son heure, et un membre ne la remet jamais à vide.
--
-- Cette migration part avec le code (serie_choisir, plus de dossier_series.choisie), jamais avant.
-- Donnée écrite : la reprise des choix (0 en local). Défaire : docs/defaire/20261116250000_serie_par_entreprise.sql.

alter table public.dossier_series add constraint dossier_series_id_project_key unique (id, project_id);

create table public.dossier_series_choix (
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  serie_id uuid not null,
  choisie_le timestamptz not null default now(),
  choisie_par uuid references auth.users (id) on delete set null,
  primary key (project_id, company_id),
  -- La série est une série de ce chantier ; supprimée, le choix part avec elle.
  foreign key (serie_id, project_id) references public.dossier_series (id, project_id) on delete cascade
);
create index dossier_series_choix_serie_id_idx on public.dossier_series_choix (serie_id);
alter table public.dossier_series_choix enable row level security;
create policy "Équipe : lecture des choix de série" on public.dossier_series_choix
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.dossier_series_choix from anon;
revoke insert, update, delete, truncate, references, trigger on public.dossier_series_choix from authenticated;

-- Reprise : une série choisie pour tout le chantier devient le choix de chaque entreprise qui y prépare une offre.
insert into public.dossier_series_choix (project_id, company_id, serie_id, choisie_le)
select s.project_id, d.company_id, s.id, coalesce(s.choisie_le, s.deposee_le)
from public.dossier_series s
join public.offer_drafts d on d.project_id = s.project_id and d.kind = 'offre' and d.status <> 'ignore'
where s.choisie
on conflict (project_id, company_id) do nothing;

-- Choisir la série à chiffrer pour une entreprise (p_serie nul : retirer son choix). L'équipe ou le serveur. Refusé pour une
-- offre déposée. Choisir de nouveau la même série pose une nouvelle date (le patron confirme son choix).
create function public.serie_choisir(p_project uuid, p_company uuid, p_serie uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  insert into public.dossier_series_choix as c (project_id, company_id, serie_id, choisie_le, choisie_par)
  values (p_project, p_company, p_serie, v_le, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set serie_id = excluded.serie_id, choisie_le = excluded.choisie_le, choisie_par = excluded.choisie_par;
  return jsonb_build_object('project', p_project, 'company', p_company, 'serie', p_serie, 'choisie_le', v_le);
end;
$$;
revoke execute on function public.serie_choisir(uuid, uuid, uuid) from public, anon;
grant execute on function public.serie_choisir(uuid, uuid, uuid) to authenticated, service_role;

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
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), '')
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$;

CREATE OR REPLACE FUNCTION public.dossier_series_a_nettoyer(p_jours integer DEFAULT 120)
 RETURNS TABLE(id uuid, project_id uuid, path text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select s.id, s.project_id, s.path
  from public.dossier_series s
  where s.deposee_le < now() - make_interval(days => greatest(coalesce(p_jours, 120), 1))
    and not exists (
      select 1 from public.estimates e
      join public.offer_drafts d on d.project_id = e.project_id and d.company_id = e.company_id and d.kind = 'offre'
      join public.projects p on p.id = d.project_id
      where e.serie_id = s.id and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now())
    -- 20261116190000 : ni la série choisie d'une offre en préparation pas encore chiffrée, ni une série d'un appel d'offres
    -- sans délai connu.
    -- 20261116250000 : ni une série choisie par une entreprise dont l'offre est en préparation.
    and not exists (
      select 1 from public.dossier_series_choix c
      join public.offer_drafts d on d.project_id = c.project_id and d.company_id = c.company_id
      join public.projects p on p.id = d.project_id
      where c.serie_id = s.id and d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now())
    and exists (select 1 from public.projects p where p.id = s.project_id and p.offer_deadline is not null)
  order by s.deposee_le, s.id;
$function$;

CREATE OR REPLACE FUNCTION public.chiffrage_reserver(p_project uuid, p_company uuid, p_serie_empreinte text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_e public.estimates;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_serie_empreinte is not null and p_serie_empreinte !~ '^[0-9a-f]{64}$' then
    raise exception 'empreinte de la série : sha256 en hexadécimal' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project) or not exists (select 1 from public.companies c where c.id = p_company) then
    raise exception 'chantier ou entreprise introuvable' using errcode = 'P0002';
  end if;
  perform pg_advisory_xact_lock(7314, hashtext(p_project::text || '/' || p_company::text));
  if exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company
             and d.kind = 'offre' and d.depose_le is not null) then
    return false;
  end if;
  if exists (select 1 from public.projects p where p.id = p_project and p.offer_deadline is not null and p.offer_deadline <= now()) then
    return false;
  end if;
  -- 20261116250000 : l'entreprise a choisi une série : on ne chiffre que celle-là.
  if p_serie_empreinte is not null and exists (
      select 1 from public.dossier_series_choix c join public.dossier_series s on s.id = c.serie_id
      where c.project_id = p_project and c.company_id = p_company and s.empreinte <> p_serie_empreinte) then
    return false;
  end if;
  select * into v_e from public.estimates e where e.project_id = p_project and e.company_id = p_company for update;
  if found and v_e.status = 'processing' and coalesce(v_e.reserve_le, v_e.updated_at) > now() - public.chiffrage_delai() then
    return false;
  end if;
  insert into public.estimates as e (project_id, company_id, status, error, reserve_le, reserve_empreinte, created_by)
  values (p_project, p_company, 'processing', null, now(), p_serie_empreinte, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set status = 'processing', error = null, reserve_le = now(), reserve_empreinte = excluded.reserve_empreinte;
  return true;
end;
$function$;

-- L'ancien choix pour tout le chantier est retiré (son index unique part avec la colonne).
drop trigger dossier_series_choisie_le on public.dossier_series;
drop function public.dossier_series_choisie_le();
alter table public.dossier_series drop column choisie, drop column choisie_le;

-- Le destinataire corrigé à la main : la tâche du matin ne remet jamais une adresse que le patron a retirée.
alter table public.offer_drafts add column destinataire_corrige_le timestamptz;
comment on column public.offer_drafts.destinataire_corrige_le is
  'Le patron a corrigé à la main le destinataire de cette lettre (heure de la base) ; la tâche du matin ne la complète plus.';

create function public.offer_drafts_destinataire_corrige()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Le serveur (clé de service) et les migrations écrivent la valeur telle quelle ; un membre ne pose que l'heure de la base.
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.destinataire_corrige_le is not null then
      new.destinataire_corrige_le := now();
    end if;
    return new;
  end if;
  if new.destinataire_corrige_le is null and old.destinataire_corrige_le is not null then
    raise exception 'La correction du destinataire ne s''efface pas.' using errcode = '42501';
  end if;
  if new.destinataire_corrige_le is distinct from old.destinataire_corrige_le then
    new.destinataire_corrige_le := now();
  end if;
  return new;
end;
$$;
revoke execute on function public.offer_drafts_destinataire_corrige() from public, anon, authenticated, service_role;
create trigger offer_drafts_destinataire_corrige
  before insert or update of destinataire_corrige_le on public.offer_drafts
  for each row execute function public.offer_drafts_destinataire_corrige();
