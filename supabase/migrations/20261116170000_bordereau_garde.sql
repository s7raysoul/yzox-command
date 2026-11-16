-- Lot 4 « la lettre et l'offre » : le bordereau d'un appel d'offres (16.11.2026, pour src/estimates/remplir.ts). Le
-- fichier rempli doit être exactement celui qui a été chiffré : la série de prix est gardée, avec son empreinte.
--
--   1. dossier_series : les séries de prix gardées d'un appel d'offres (trouvées dans le dossier ou déposées à part), dans
--      l'espace de fichiers « dossiers » (dossier-series/<projet>/<uuid>/<nom>), comme les plans (project_plan_files) :
--      lecture par l'équipe, écriture par le serveur seulement ; une seule choisie par projet ; une empreinte une seule
--      fois par projet ; seuls un .xlsx et un .xlsm peuvent être remplissables. Gardées 120 jours :
--      dossier_series_a_nettoyer() les donne au nettoyage du matin, sauf celle d'un chiffrage dont l'offre est encore en
--      préparation.
--   2. estimates : serie_id (vide si la série est supprimée), source_empreinte, lecture (la lecture entière du classeur,
--      reprise de positions[0].lecture pour les chiffrages existants, sans rien retirer de positions), source (depot ou
--      dossier). Une offre déposée ne voit jamais son chiffrage relancé, remplacé ni supprimé (déclencheur).
--   3. lettres_et_offres : bordereau gagne a_choisir, non_remplissable, aucun_fichier, a_relancer ; bordereau_raison le
--      dit en clair. prix_postes et prix_sans_valeur restent ceux des lignes du chiffrage.
--
-- Rien n'écrit price_items. Donnée écrite : la reprise de la lecture des chiffrages existants (0 en local). Défaire :
-- docs/defaire/20261116170000_bordereau_garde.sql.

create table public.dossier_series (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Dans l'espace « dossiers », que seul le serveur lit : dossier-series/<projet>/<uuid>/<nom>.
  path text not null unique check (char_length(path) between 1 and 1000),
  -- Nom affiché (chemin dans le ZIP compris : « dossier.zip › CFC/serie.xlsx »).
  name text not null check (char_length(name) between 1 and 500),
  empreinte text not null check (empreinte ~ '^[0-9a-f]{64}$'),
  taille bigint not null check (taille >= 0),
  format text not null check (format in ('xlsx', 'xlsm', 'xls', 'csv', 'pdf')),
  postes integer not null default 0 check (postes >= 0),
  feuilles jsonb not null default '[]'::jsonb check (jsonb_typeof(feuilles) = 'array'),
  -- lisible : le fichier a pu être lu (des postes en sortent) ; remplissable : il peut être rempli tel quel (un .xlsx ou un
  -- .xlsm, une seule colonne de prix…) ; raison : pourquoi il ne l'est pas, en clair.
  lisible boolean not null,
  remplissable boolean not null default false,
  raison text check (char_length(raison) between 1 and 500),
  choisie boolean not null default false,
  deposee_par uuid references auth.users (id) on delete set null,
  deposee_le timestamptz not null default now(),
  unique (project_id, empreinte),
  check (path like 'dossier-series/' || project_id::text || '/%/%'),
  check (not remplissable or (format in ('xlsx', 'xlsm') and lisible)),
  check (remplissable or raison is not null)
);

create unique index dossier_series_une_choisie on public.dossier_series (project_id) where choisie;
create index dossier_series_project_id_idx on public.dossier_series (project_id);
create index dossier_series_deposee_le_idx on public.dossier_series (deposee_le);

alter table public.dossier_series enable row level security;
create policy "Équipe : lecture des séries de prix" on public.dossier_series
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.dossier_series from anon;
revoke insert, update, delete, truncate, references, trigger on public.dossier_series from authenticated;

alter table public.estimates
  add column serie_id uuid references public.dossier_series (id) on delete set null,
  add column source_empreinte text check (source_empreinte ~ '^[0-9a-f]{64}$'),
  add column lecture jsonb check (jsonb_typeof(lecture) = 'object'),
  add column source text check (source in ('depot', 'dossier'));
create index estimates_serie_id_idx on public.estimates (serie_id);

-- Le nettoyage du matin (comme cleanupDossierPlans, src/dossiers/plans.ts) : les séries gardées depuis plus de p_jours,
-- sauf celle d'un chiffrage dont l'offre est encore en préparation (pas écartée, pas déposée, remise à venir). Le serveur
-- supprime les lignes et leurs fichiers ; serie_id des chiffrages passe à vide.
create function public.dossier_series_a_nettoyer(p_jours integer default 120)
returns table(id uuid, project_id uuid, path text)
language sql
stable
set search_path = ''
as $$
  select s.id, s.project_id, s.path
  from public.dossier_series s
  where s.deposee_le < now() - make_interval(days => greatest(coalesce(p_jours, 120), 1))
    and not exists (
      select 1 from public.estimates e
      join public.offer_drafts d on d.project_id = e.project_id and d.company_id = e.company_id and d.kind = 'offre'
      join public.projects p on p.id = d.project_id
      where e.serie_id = s.id and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now())
  order by s.deposee_le, s.id;
$$;
revoke execute on function public.dossier_series_a_nettoyer(integer) from public, anon, authenticated;
grant execute on function public.dossier_series_a_nettoyer(integer) to service_role;

-- Reprise : la lecture rangée sur le premier poste (positions[0].lecture, version 1) passe dans sa colonne ; positions ne
-- change pas (le code d'avant la lit encore là). Avant le déclencheur : une offre déjà déposée est reprise aussi.
update public.estimates e
set lecture = e.positions -> 0 -> 'lecture',
  source_empreinte = e.positions -> 0 -> 'lecture' -> 'fichier' ->> 'empreinte'
where e.lecture is null
  and jsonb_typeof(e.positions) = 'array'
  and jsonb_typeof(e.positions -> 0 -> 'lecture') = 'object'
  and e.positions -> 0 -> 'lecture' ->> 'version' = '1'
  and coalesce(e.positions -> 0 -> 'lecture' -> 'fichier' ->> 'empreinte', '') ~ '^[0-9a-f]{64}$';

-- Une offre déposée ne voit jamais son chiffrage relancé : pas de nouveau chiffrage, pas de suppression, et rien ne change
-- que serie_id (qui passe à vide quand la série est supprimée). Une suppression en cascade (projet, entreprise) passe.
create function public.estimates_offre_deposee()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_p uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
  v_c uuid := case when tg_op = 'DELETE' then old.company_id else new.company_id end;
begin
  -- Une action en cascade (projet ou entreprise supprimés, auteur supprimé, série supprimée) passe.
  if pg_trigger_depth() > 1 then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - 'serie_id' - 'updated_at') = (to_jsonb(old) - 'serie_id' - 'updated_at') then
    return new;
  end if;
  if exists (select 1 from public.offer_drafts d
             where d.project_id = v_p and d.company_id = v_c and d.kind = 'offre' and d.depose_le is not null)
    or (tg_op = 'UPDATE' and exists (select 1 from public.offer_drafts d
             where d.project_id = old.project_id and d.company_id = old.company_id and d.kind = 'offre' and d.depose_le is not null)) then
    raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke execute on function public.estimates_offre_deposee() from public, anon, authenticated, service_role;
create trigger estimates_offre_deposee
  before insert or update or delete on public.estimates
  for each row execute function public.estimates_offre_deposee();

drop function public.lettres_et_offres(uuid[]);
CREATE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text)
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
    union all
    -- 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, le chantier
    -- reste gardé ; la date de rappel (next_action_on) est aujourd'hui ou passée, ou pas encore choisie.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.outcome_updated_at, d.updated_at), null, false
    from d
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.outcome = 'pas_joint' and d.garde
      and (d.next_action_on is null or d.next_action_on <= (select j from jour))
  )
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    rd.letter_ready, coalesce(rd.holes_depart, 0), coalesce(rd.missing_recipient, false), coalesce(rd.fiche_manques, 0),
    coalesce(rd.empty_text, false),
    case when rd.draft_id is not null then array_remove(array[
      case when rd.missing_recipient then 'destinataire' end,
      case when rd.empty_text then 'texte' end,
      case when rd.holes_depart > 0 then 'trous' end,
      case when rd.fiche_manques > 0 then 'fiche' end], null) end,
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
    bo.raison
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  -- 20261116170000 : les séries de prix gardées du projet ; la retenue (la choisie, ou la seule) ; celle du chiffrage.
  left join lateral (select count(*)::integer as n from public.dossier_series s where s.project_id = d.project_id and d.kind = 'offre') sn on true
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre' and (s.choisie or sn.n = 1)
    order by s.choisie desc limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- L'état du bordereau, et pourquoi en clair.
  left join lateral (
    select x.etat, x.raison from (
      select case
        when d.kind <> 'offre' then null
        when es.status = 'processing' then 'en_lecture'
        when es.status = 'error' then 'erreur'
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null) then 'a_relancer'
        when es.status = 'done' and se.id is null then 'a_relancer'
        when es.status = 'done' and se.empreinte <> es.source_empreinte then 'a_relancer'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id then 'a_relancer'
        when es.status = 'done' and not se.remplissable then 'non_remplissable'
        when es.status = 'done' then 'chiffre'
        when sn.n >= 2 and sc.id is null then 'a_choisir'
        when sc.id is not null and not sc.remplissable then 'non_remplissable'
        when sn.n = 0 and td.status = 'done' then 'aucun_fichier'
        else 'aucun'
      end as etat,
      case
        when d.kind <> 'offre' then null
        when es.status = 'processing' then 'Le chiffrage est en cours.'
        when es.status = 'error' then coalesce(nullif(btrim(es.error), ''), 'Le chiffrage a échoué : relancez-le.')
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null)
          then 'Chiffrage d''avant la lecture fidèle : relancez-le pour pouvoir remplir le bordereau.'
        when es.status = 'done' and se.id is null
          then 'La série de prix chiffrée n''est plus gardée : déposez-la de nouveau et relancez le chiffrage.'
        when es.status = 'done' and se.empreinte <> es.source_empreinte
          then 'Le fichier gardé n''est pas celui qui a été chiffré : relancez le chiffrage.'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id
          then 'Une autre série de prix a été choisie : relancez le chiffrage sur celle-ci.'
        when es.status = 'done' and not se.remplissable then se.raison
        when es.status = 'done' then null
        when sn.n >= 2 and sc.id is null then format('%s séries de prix dans le dossier : choisissez celle à chiffrer.', sn.n)
        when sc.id is not null and not sc.remplissable then sc.raison
        when sn.n = 0 and td.status = 'done' then 'Le dossier ne contient pas de série de prix : déposez-la à part.'
      end as raison
    ) x
  ) bo on true
  left join lateral (
    select count(*)::integer as n, array_agg(a.sorte order by a.ordre) as sortes
    from public.attestations_de(d.company_id, (d.offer_deadline at time zone 'Europe/Zurich')::date) a
    where l.famille = 'offres_a_preparer' and a.etat in ('manque', 'a_renouveler') and a.sorte in (select s.sorte from public.attestations_demandees() s)
  ) pc on l.famille = 'offres_a_preparer'
  order by l.famille_ordre, 3;
$function$;
revoke execute on function public.lettres_et_offres(uuid[]) from public, anon;
grant execute on function public.lettres_et_offres(uuid[]) to authenticated, service_role;
