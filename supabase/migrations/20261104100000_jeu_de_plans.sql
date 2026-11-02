-- Le Jeu de plans : canal d'envoi et HT accepté des devis, cache des faits publics d'un lieu, une seule définition des
-- brouillons qui peuvent partir, deux nouvelles choses à faire au plan du jour (devis prêt, offre gardée), « À signer »
-- limité aux devis signables en ligne, et les lectures du mur de l'année, de la fiche du lieu, de la palette, de Projets
-- et de la Carte.

-- ---------------------------------------------------------------------------------------------------------------------
-- Devis : canal du dernier envoi et HT accepté figé

-- Canal du dernier envoi d'un devis : e-mail parti de l'application, lien de signature partagé par le patron (WhatsApp,
-- SMS), ou devis remis en main propre (sans lien : le client ne peut pas le signer en ligne).
alter table public.quotes
  add column sent_channel text check (sent_channel is null or sent_channel in ('email', 'lien', 'main_propre')),
  -- HT accepté en ligne, figé à la signature : outcome_amount reçoit le même montant, mais le Suivi peut le changer ensuite.
  add column accepted_net numeric check (accepted_net is null or accepted_net >= 0);

-- Rattrapage, sans déplacer updated_at (date du devis prêt, lue par la règle « devis_pret »).
alter table public.quotes disable trigger quotes_updated_at;
update public.quotes
set sent_channel = case
    when sent_message_id is not null then 'email'
    when accept_token_hash is not null then 'lien'
    else 'main_propre'
  end
where sent_at is not null;
-- accept_quote_signed pose le HT accepté dans outcome_amount ; un montant changé depuis dans le Suivi ne peut pas être distingué.
update public.quotes set accepted_net = outcome_amount where accepted_at is not null;
alter table public.quotes enable trigger quotes_updated_at;

-- Compatibilité avec le code déjà déployé pendant la mise à jour, et lignes insérées déjà envoyées (données factices,
-- importation) : un envoi écrit sans canal reçoit celui que ses colonnes indiquent (nouvel identifiant de message : e-mail ;
-- nouveau jeton : lien ; sinon remis en main propre). À l'insertion, OLD n'est jamais lu (branche à part).
create function public.quotes_sent_channel()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.sent_at is not null and new.sent_channel is null then
      new.sent_channel := case
        when new.sent_message_id is not null then 'email'
        when new.accept_token_hash is not null then 'lien'
        else 'main_propre'
      end;
    end if;
  elsif new.sent_at is not null and new.sent_at is distinct from old.sent_at and new.sent_channel is not distinct from old.sent_channel then
    new.sent_channel := case
      when new.sent_message_id is not null and new.sent_message_id is distinct from old.sent_message_id then 'email'
      when new.accept_token_hash is not null and new.accept_token_hash is distinct from old.accept_token_hash then 'lien'
      else 'main_propre'
    end;
  end if;
  return new;
end;
$$;

create trigger quotes_sent_channel before insert or update of sent_at on public.quotes
  for each row execute function public.quotes_sent_channel();

-- Invariant, posé après le rattrapage : aucun devis envoyé sans canal.
alter table public.quotes add constraint quotes_sent_channel_present check (sent_at is null or sent_channel is not null);

-- Signature en ligne (accept_quote_signed change accepted_version et pose outcome_amount = HT accepté dans la même requête) :
-- le HT accepté est figé, sans toucher à la fonction d'acceptation.
create function public.quotes_freeze_accepted_net()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.accepted_at is not null and new.accepted_version is distinct from old.accepted_version then
    new.accepted_net := new.outcome_amount;
  end if;
  return new;
end;
$$;

create trigger quotes_freeze_accepted_net before update of accepted_version on public.quotes
  for each row execute function public.quotes_freeze_accepted_net();

revoke execute on function public.quotes_sent_channel() from public, anon, authenticated;
revoke execute on function public.quotes_freeze_accepted_net() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Faits publics du lieu d'un projet, lus une fois par fiche ouverte (après la réponse) et gardés 90 jours : géométrie de la
-- parcelle (mensuration officielle) et bâtiment du registre fédéral (RegBL). Aucune donnée de personne : ni propriétaire,
-- ni requérant, ni adresse.
create table public.project_places (
  project_id uuid primary key references public.projects (id) on delete cascade,
  -- Point lu (coordonnées du projet au moment de la lecture) : si la collecte les corrige, le cache est relu (placeIsStale).
  lv95_east double precision not null,
  lv95_north double precision not null,
  -- { number, egrid, canton, rings: [[[est, nord], …], …] (MN95, 0,1 m), point: "publie" | "batiment" }
  parcel jsonb check (parcel is null or (jsonb_typeof(parcel) = 'object' and octet_length(parcel::text) <= 100000)),
  -- { egid, egrid, lparz, gkat, gbauj, gbaup, gastw, ganzwhg, gwaerzh1, genh1, gwaerdath1, gwaerzw1, genw1, gwaerdatw1, distance_m }
  building jsonb check (building is null or jsonb_typeof(building) = 'object'),
  -- ok : parcelle et bâtiment ; partiel : l'un des deux ; vide : rien au point ; erreur : service injoignable (réessayé le lendemain).
  status text not null check (status in ('ok', 'partiel', 'vide', 'erreur')),
  errors text[] not null default '{}' check (cardinality(errors) <= 5),
  fetched_at timestamptz not null default now()
);

alter table public.project_places enable row level security;
-- Lecture seule pour l'équipe : les droits par défaut de Supabase (INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES,
-- TRIGGER) sont tous retirés, puis seule la lecture est rendue. Écrite par le serveur seulement (clé de service).
revoke all on public.project_places from anon, authenticated;
grant select on public.project_places to authenticated;

create policy "Équipe : lecture des lieux" on public.project_places
  for select to authenticated using ((select public.is_team_member()));

-- Voisinage d'un projet (place_nearby) : recherche par boîte autour des coordonnées MN95.
create index projects_lv95_idx on public.projects (lv95_east, lv95_north) where lv95_east is not null;

-- ---------------------------------------------------------------------------------------------------------------------
-- Brouillons ouverts (brouillon ou prêt) et ce qui les bloque. Un brouillon peut partir s'il a un destinataire, si le texte
-- qui partirait existe et ne contient aucun « [à compléter] », si la fenêtre du chantier n'est pas fermée, et si aucun
-- message commun ne couvre déjà cette entreprise sur ce chantier (le serveur refuserait l'envoi). Lue par day_counts
-- (pastille, accueil, plateau du Tri), par À valider, et, pour un seul brouillon (p_draft), par l'envoi (sendSavedDraft) et
-- par « Oui, il est parti » (markDraftSent) : une action ou un ancien onglet ne fait jamais partir un brouillon bloqué.
create function public.draft_readiness(p_today date, p_draft uuid default null)
returns table (
  draft_id uuid,
  company_id uuid,
  project_id uuid,
  kind text,
  missing_recipient boolean,
  placeholders integer,
  empty_text boolean,
  window_closed_on date,
  common_message boolean,
  sendable boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with d as (
    select
      d.id,
      d.company_id,
      d.project_id,
      d.kind,
      nullif(btrim(coalesce(d.recipient_email, '')), '') is null as missing_recipient,
      -- Textes qui partiraient (src/offers/emails.ts) : les questions d'une offre, l'objet et le texte d'une prise de contact.
      case
        when d.kind = 'offre' then coalesce(
          (select array_agg(q) from jsonb_array_elements_text(
             case when jsonb_typeof(d.content -> 'questions') = 'array' then d.content -> 'questions' else '[]'::jsonb end) q
           where btrim(q) <> ''),
          '{}'::text[])
        else array_remove(array[nullif(btrim(d.content ->> 'email_subject'), ''), nullif(btrim(d.content ->> 'email_body'), '')], null)
      end as texts,
      -- Même fin de fenêtre que la vue triage_candidates ; un délai d'offre se juge à l'instant près.
      case
        when p.kind = 'appel_offres' and p.offer_deadline < now() then (p.offer_deadline at time zone 'Europe/Zurich')::date
        when p.kind = 'enquete' and p.inquiry_end < p_today then p.inquiry_end
      end as closed_on,
      exists (
        select 1
        from public.project_contacts pc
        where pc.project_id = d.project_id
          and pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur')
          and d.company_id = any (pc.company_ids)
      ) as common_message
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    where d.status in ('brouillon', 'pret')
      and (p_draft is null or d.id = p_draft)
  ),
  r as (
    select
      d.*,
      -- Capitales accentuées écrites en toutes lettres : la reconnaissance ne dépend pas de la collation de la base.
      (select count(*)::int from unnest(d.texts) t cross join lateral regexp_matches(t, '\[\s*[àaÀA]\s+compl[éeÉE]ter', 'gi') m) as n_placeholders,
      case when d.kind = 'offre' then cardinality(d.texts) = 0 else cardinality(d.texts) < 2 end as is_empty
    from d
  )
  select
    r.id, r.company_id, r.project_id, r.kind, r.missing_recipient, r.n_placeholders, r.is_empty, r.closed_on, r.common_message,
    not r.missing_recipient and r.n_placeholders = 0 and not r.is_empty and r.closed_on is null and not r.common_message
  from r;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Choses à faire une par une (devis prêts, envois signataires, offres gardées au Tri) : une ligne au plus par devis, par
-- envoi ou par projet, la première règle vérifiée l'emporte. Un envoi cède la place à un devis du même projet qui a la même
-- chose à faire.
create or replace function public.day_gestures(p_today date)
returns table (kind text, ref text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, amount_ttc numeric, due_on date, event_at timestamptz)
language sql
stable
security invoker
set search_path = ''
as $$
  with quote_rows as (
    select
      q.id, q.company_id, q.project_id, q.total, q.outcome_amount, q.accepted_at, q.accepted_net, q.accepted_gross,
      q.outcome_updated_at, q.next_action_on, q.last_viewed_at, q.sent_at, q.updated_at, s.signed_online,
      -- HT d'un devis : celui accepté en ligne, sinon celui noté dans le suivi, sinon le total du devis.
      case when s.signed_online then coalesce(q.accepted_net, q.outcome_amount, q.total) else coalesce(q.outcome_amount, q.total) end as amount,
      m.last_open,
      g.group_sent_at,
      case
        when m.last_open is not null then 'client'
        when q.outcome = 'gagne' and q.works_start_on is null
          and coalesce(q.accepted_at, q.outcome_updated_at) >= now() - interval '60 days' then 'signe'
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.replied_at is null
          and q.last_viewed_at >= now() - interval '48 hours'
          and (q.outcome_updated_at is null or q.outcome_updated_at < q.last_viewed_at) then 'relu'
        when q.sent_at is not null and (q.outcome is null or q.outcome not in ('gagne', 'perdu'))
          and q.next_action_on <= p_today then 'suivi'
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.next_action_on is null then 'sans_suite'
        when q.sent_at is null and g.group_sent_at is not null and (q.outcome is null or q.outcome <> 'perdu') then 'part_non_envoyee'
        -- Devis prêt (lu par l'IA ou saisi), jamais envoyé, ni gagné ni perdu, préparé ou modifié depuis 60 jours au plus, dont
        -- aucune autre part du groupe n'est jamais partie (même perdue : la part restante d'un groupe refusé n'est pas signalée).
        -- « Ne pas l'envoyer » le classe « perdu » : il sort de la règle.
        when q.sent_at is null and (q.outcome is null or q.outcome not in ('gagne', 'perdu'))
          and q.updated_at >= now() - interval '60 days'
          and not exists (
            select 1 from public.quotes o where o.group_id = q.group_id and o.id <> q.id and o.sent_at is not null
          ) then 'devis_pret'
      end as kind
    from public.quotes q
    -- Signé en ligne : la signature porte sur la dernière version envoyée. Un devis signé, rouvert puis renvoyé dans une
    -- nouvelle version attend une nouvelle signature : son HT est celui du suivi, plus l'ancien HT accepté.
    cross join lateral (select q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signed_online) s
    left join lateral (
      select max(qm.created_at) as last_open
      from public.quote_messages qm
      where qm.quote_id = q.id and qm.handled_at is null
    ) m on true
    -- Devis groupé : les autres parts envoyées et pas perdues. Une part jamais envoyée ne reçoit pas de résultat : elle
    -- n'est plus signalée quand le client a refusé tout ce qu'il a reçu du groupe.
    left join lateral (
      select max(o.sent_at) as group_sent_at
      from public.quotes o
      where o.group_id = q.group_id and o.id <> q.id and o.sent_at is not null and o.outcome is distinct from 'perdu'
    ) g on true
    where q.status = 'done'
  ),
  draft_rows as (
    select
      d.id, d.company_id, d.project_id, d.outcome_amount, d.outcome_updated_at, d.next_action_on,
      case
        when d.outcome = 'gagne' and d.works_start_on is null and d.outcome_updated_at >= now() - interval '60 days' then 'signe'
        when (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= p_today then 'suivi'
      end as kind
    from public.offer_drafts d
    where d.status = 'envoye' and not d.group_member
  ),
  -- Brouillons qui peuvent partir : leur projet est déjà dans « Relisez N brouillons prêts à partir ».
  ready as materialized (
    select distinct r.project_id from public.draft_readiness(p_today) r where r.sendable
  ),
  -- Appels d'offres gardés au Tri dont l'offre n'est pas partie, délai à venir (même règle que « Appels d'offres retenus »
  -- du Tri, src/app/(app)/tri/load.ts), sans devis sur plans envoyé pour ce projet ni brouillon qui peut partir.
  kept as (
    select t.project_id, t.company_ids, t.decided_at, p.offer_deadline, od.company_id as draft_company
    from public.project_triage t
    join public.projects p on p.id = t.project_id
    -- Brouillon commencé (le plus récent) : la chose à faire l'ouvre au lieu d'en préparer un autre.
    left join lateral (
      select d.company_id
      from public.offer_drafts d
      where d.project_id = t.project_id and d.status in ('brouillon', 'pret')
      order by d.updated_at desc
      limit 1
    ) od on true
    where t.decision = 'garder'
      and p.kind = 'appel_offres'
      and (p.offer_deadline is null or p.offer_deadline > now())
      and not exists (select 1 from public.offer_drafts d where d.project_id = t.project_id and d.status = 'envoye')
      and not exists (select 1 from public.quotes q where q.project_id = t.project_id and q.sent_at is not null)
      and not exists (select 1 from ready r where r.project_id = t.project_id)
  )
  select
    r.kind,
    'devis'::text,
    r.id,
    r.company_id,
    r.project_id,
    case r.kind
      when 'signe' then case when r.signed_online then coalesce(r.accepted_net, r.outcome_amount) else r.outcome_amount end
      when 'part_non_envoyee' then r.total
      when 'devis_pret' then r.total
      else r.amount
    end,
    case when r.kind = 'signe' and r.signed_online then r.accepted_gross end,
    case when r.kind in ('relu', 'suivi') then r.next_action_on end,
    case r.kind
      when 'client' then r.last_open
      when 'signe' then coalesce(r.accepted_at, r.outcome_updated_at)
      when 'relu' then r.last_viewed_at
      when 'suivi' then r.next_action_on::timestamp at time zone 'Europe/Zurich'
      when 'sans_suite' then r.sent_at
      when 'devis_pret' then r.updated_at
      else r.group_sent_at
    end
  from quote_rows r
  where r.kind is not null
  union all
  select
    d.kind, 'envoi'::text, d.id, d.company_id, d.project_id, d.outcome_amount, null::numeric,
    case when d.kind = 'suivi' then d.next_action_on end,
    case d.kind when 'signe' then d.outcome_updated_at else d.next_action_on::timestamp at time zone 'Europe/Zurich' end
  from draft_rows d
  where d.kind is not null
    and not exists (select 1 from quote_rows r where r.kind = d.kind and r.project_id = d.project_id)
  union all
  select
    'offre_gardee', 'projet'::text, k.project_id, coalesce(k.draft_company, k.company_ids[1]), k.project_id, null::numeric, null::numeric,
    (k.offer_deadline at time zone 'Europe/Zurich')::date,
    coalesce(k.offer_deadline, k.decided_at)
  from kept k;
$$;

revoke execute on function public.day_gestures(date) from public, anon;
grant execute on function public.day_gestures(date) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Tous les décomptes du jour en un aller-retour (pastilles du menu, icône de l'application, accueil, alerte du matin) :
-- la file du tri n'est lue qu'une fois. « Aujourd'hui » et « minuit » sont ceux de Zurich, p_today est passé par l'appelant.
-- Brouillons : ceux qui peuvent partir et ceux qui sont bloqués, selon draft_readiness (la clé drafts_with_recipient
-- disparaît : le code déjà déployé lit une clé absente comme 0).
create or replace function public.day_counts(p_today date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with midnight as (
    select p_today::timestamp at time zone 'Europe/Zurich' as at
  ),
  triage as (
    select
      count(*) filter (where c.due_today) as due,
      count(*) filter (where not c.due_today) as reserve,
      count(*) filter (where c.due_today and c.window_end between p_today and p_today + 2) as closing_2d,
      count(*) filter (
        where c.due_today and (c.has_email or c.has_phone or c.has_architect_address or c.has_applicant_address)
      ) as reachable
    from public.triage_candidates c
  ),
  gestures as (
    select
      count(*) filter (where g.kind = 'client') as client,
      count(*) filter (where g.kind = 'signe') as signe,
      count(*) filter (where g.kind = 'relu') as relu,
      count(*) filter (where g.kind = 'suivi') as suivi,
      count(*) filter (where g.kind = 'sans_suite') as sans_suite,
      count(*) filter (where g.kind = 'part_non_envoyee') as part_non_envoyee,
      count(*) filter (where g.kind = 'devis_pret') as devis_pret,
      count(*) filter (where g.kind = 'offre_gardee') as offre_gardee
    from public.day_gestures(p_today) g
  ),
  drafts as (
    select count(*) filter (where r.sendable) as sendable, count(*) filter (where not r.sendable) as blocked
    from public.draft_readiness(p_today) r
  ),
  contacts as (
    select
      count(*) filter (where c.status in ('pret', 'a_imprimer')) as ready,
      count(*) filter (where c.status = 'a_imprimer') as letters,
      count(*) filter (where c.status = 'envoye' and c.sent_at >= m.at) as sent_today
    from public.project_contacts c
    cross join midnight m
  ),
  companies as (
    select
      count(*) as active,
      count(*) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
      ) as incomplete
    from public.companies c
    where c.is_active
  ),
  -- Même règle que src/documents/expiring.ts : un document remplacé par un plus récent du même type n'est plus signalé.
  documents as (
    select count(*) as expiring
    from public.company_documents d
    where d.expires_on <= p_today + 30
      and (
        d.doc_type = 'autre'
        or not exists (
          select 1
          from public.company_documents n
          where n.company_id = d.company_id and n.doc_type = d.doc_type and n.expires_on > d.expires_on
        )
      )
  )
  select jsonb_build_object(
    'triage_due', t.due,
    'triage_reserve', t.reserve,
    'triage_closing_2d', t.closing_2d,
    'triage_reachable', t.reachable,
    'triage_decided_today', (select count(*) from public.project_triage pt where pt.decided_at >= m.at),
    'triage_missed_yesterday', public.triage_missed(p_today - 1, p_today - 1),
    'ready_contacts', c.ready,
    'letters_to_post', c.letters,
    'drafts_sendable', dr.sendable,
    'drafts_blocked', dr.blocked,
    'followups_to_validate', (select count(*) from public.follow_ups f where f.status = 'a_valider'),
    'companies_active', co.active,
    'companies_incomplete', co.incomplete,
    'documents_expiring', doc.expiring,
    'g_client', g.client,
    'g_signe', g.signe,
    'g_relu', g.relu,
    'g_suivi', g.suivi,
    'g_sans_suite', g.sans_suite,
    'g_part_non_envoyee', g.part_non_envoyee,
    'g_devis_pret', g.devis_pret,
    'g_offre_gardee', g.offre_gardee,
    'done_contacts_sent', c.sent_today,
    'done_quotes_sent', (select count(*) from public.quotes q where q.sent_at >= m.at),
    'done_followups_sent', (select count(*) from public.follow_ups f where f.sent_at >= m.at)
  )
  from triage t, gestures g, drafts dr, contacts c, companies co, documents doc, midnight m;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Ce qui est en jeu, en CHF HT : devis à signer en ligne, devis relus cette semaine, affaires gagnées ce mois (heure de
-- Zurich), devis remis en main propre qui attendent. Un devis signé en ligne (signature de la dernière version envoyée)
-- compte avec son HT accepté.
create or replace function public.day_stakes(p_today date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with period as (
    select
      (p_today - (extract(day from p_today)::int - 1))::timestamp at time zone 'Europe/Zurich' as starts_at,
      ((p_today - (extract(day from p_today)::int - 1)) + interval '1 month')::date::timestamp at time zone 'Europe/Zurich' as ends_at
  ),
  -- À signer : seulement les devis que le client peut signer en ligne, mêmes conditions que la page du client (usableQuote)
  -- et accept_quote_signed : envoyés par e-mail ou par un lien, jeton en place, version envoyée non modifiée depuis, fin de
  -- validité connue et à venir, signature absente ou d'une version précédente (devis rouvert puis renvoyé). Ni un devis remis
  -- en main propre, ni un envoi d'offre noté « Devis » dans le Suivi.
  quote_sign as (
    select q.id, coalesce(q.outcome_amount, q.total, 0) as amount, q.last_viewed_at
    from public.quotes q
    where q.sent_at is not null
      and q.sent_channel in ('email', 'lien')
      and q.accept_token_hash is not null
      and q.sent_version = q.version
      and q.outcome = 'devis'
      and (q.accepted_at is null or q.accepted_version is distinct from q.sent_version)
      and q.accept_until >= p_today
  ),
  -- Devis remis en main propre qui attendent une réponse : ils ne sont pas « à signer » (pas de lien), mais la case le dit
  -- (« 1 devis remis en main propre »), pour ne pas écrire « Aucun devis en attente » au-dessus d'un devis qui attend.
  quote_handed as (
    select q.id
    from public.quotes q
    where q.sent_at is not null
      and q.sent_channel = 'main_propre'
      and q.outcome = 'devis'
      and (q.accepted_at is null or q.accepted_version is distinct from q.sent_version)
  ),
  quote_won as (
    select
      q.project_id,
      -- HT accepté seulement si la signature porte sur la dernière version envoyée (comme day_gestures).
      case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version then coalesce(q.accepted_net, q.outcome_amount, q.total, 0)
        else coalesce(q.outcome_amount, q.total, 0) end as amount
    from public.quotes q
    cross join period mo
    where q.outcome = 'gagne'
      and coalesce(q.accepted_at, q.outcome_updated_at) >= mo.starts_at
      and coalesce(q.accepted_at, q.outcome_updated_at) < mo.ends_at
  ),
  draft_won as (
    select coalesce(d.outcome_amount, 0) as amount
    from public.offer_drafts d
    cross join period mo
    where d.status = 'envoye' and not d.group_member and d.outcome = 'gagne'
      and d.outcome_updated_at >= mo.starts_at and d.outcome_updated_at < mo.ends_at
      and not exists (select 1 from quote_won w where w.project_id = d.project_id)
  )
  select jsonb_build_object(
    -- quote_id : le devis quand la case n'en compte qu'un (lien direct vers sa feuille du Suivi), sinon null.
    'to_sign', (
      select jsonb_build_object('amount', coalesce(sum(s.amount), 0), 'count', count(*),
        'quote_id', case when count(*) = 1 then (array_agg(s.id))[1] end)
      from quote_sign s
    ),
    'read_week', (
      select jsonb_build_object('amount', coalesce(sum(r.amount), 0), 'count', count(*),
        'quote_id', case when count(*) = 1 then (array_agg(r.id))[1] end)
      from quote_sign r
      where r.last_viewed_at >= now() - interval '7 days'
    ),
    'won_month', (
      select jsonb_build_object('amount', coalesce(sum(w.amount), 0), 'count', count(*))
      from (select amount from quote_won union all select amount from draft_won) w
    ),
    'handed', (
      select jsonb_build_object('count', count(*), 'quote_id', case when count(*) = 1 then (array_agg(h.id))[1] end)
      from quote_handed h
    )
  );
$$;

revoke execute on function public.day_stakes(date) from public, anon;
grant execute on function public.day_stakes(date) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- Affaires gagnées d'une année (heure de Zurich), comptées comme day_stakes : un devis à sa signature (sinon au résultat
-- noté), avec son HT accepté ; un envoi d'offre gagné, sauf si un devis gagné du même projet compte déjà.
create function public.won_wall(p_year integer)
returns table (month integer, kind text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, signed boolean, won_at timestamptz, title text)
language sql
stable
security invoker
set search_path = ''
as $$
  with period as (
    select make_date(p_year, 1, 1)::timestamp at time zone 'Europe/Zurich' as starts_at,
           make_date(p_year + 1, 1, 1)::timestamp at time zone 'Europe/Zurich' as ends_at
  ),
  quote_won as (
    select
      'devis'::text as kind, q.id, q.company_id, q.project_id,
      -- HT accepté seulement si la signature porte sur la dernière version envoyée (comme day_stakes).
      case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version then coalesce(q.accepted_net, q.outcome_amount, q.total, 0)
        else coalesce(q.outcome_amount, q.total, 0) end as amount_ht,
      q.accepted_at is not null as signed,
      coalesce(q.accepted_at, q.outcome_updated_at) as won_at,
      coalesce(q.accepted_title, q.title) as title
    from public.quotes q
    cross join period pe
    where q.outcome = 'gagne'
      and coalesce(q.accepted_at, q.outcome_updated_at) >= pe.starts_at
      and coalesce(q.accepted_at, q.outcome_updated_at) < pe.ends_at
  ),
  draft_won as (
    select
      'envoi'::text, d.id, d.company_id, d.project_id, coalesce(d.outcome_amount, 0), false, d.outcome_updated_at,
      -- Même titre que projectHeading : titre officiel, sinon résumé de l'IA, sinon texte de l'avis.
      coalesce(p.title, a.summary, p.description, p.nature, 'Projet')
    from public.offer_drafts d
    cross join period pe
    join public.projects p on p.id = d.project_id
    left join public.project_analyses a on a.project_id = p.id
    where d.status = 'envoye' and not d.group_member and d.outcome = 'gagne'
      and d.outcome_updated_at >= pe.starts_at and d.outcome_updated_at < pe.ends_at
      and not exists (select 1 from quote_won w where w.project_id = d.project_id)
  )
  select extract(month from (w.won_at at time zone 'Europe/Zurich'))::int, w.*
  from (select * from quote_won union all select * from draft_won) w
  order by w.won_at, w.id;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- « Autour, ce mois-ci » de la fiche du lieu : dossiers voisins publiés depuis 30 jours, et dossiers au même point.
create function public.place_nearby(p_project uuid, p_today date)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with here as (
    select p.id, p.lv95_east as e, p.lv95_north as n
    from public.projects p
    where p.id = p_project and p.lv95_east is not null
  ),
  near as (
    select q.id, q.published_on, sqrt(power(q.lv95_east - h.e, 2) + power(q.lv95_north - h.n, 2)) as d
    from here h
    join public.projects q
      on q.id <> h.id and q.lv95_east between h.e - 1000 and h.e + 1000 and q.lv95_north between h.n - 1000 and h.n + 1000
  )
  select case when not exists (select 1 from here) then null else jsonb_build_object(
    -- Publiés depuis 30 jours, à 1 km au plus ; « pertinents » : au moins une entreprise à 2 ou plus.
    'within_1km', count(*) filter (where n.d <= 1000 and n.published_on >= p_today - 30),
    'relevant_1km', count(*) filter (where n.d <= 1000 and n.published_on >= p_today - 30
      and exists (select 1 from public.project_matches m where m.project_id = n.id and m.score >= 2)),
    -- Dossiers au même point (15 m), toutes dates : un renvoi puis un nouveau dépôt, une démolition puis une reconstruction.
    'same_spot', coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'published_on', n.published_on)
      order by n.published_on desc nulls last) filter (where n.d <= 15), '[]'::jsonb)
  ) end
  from near n;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Communes de la palette : nombre de projets et de projets pertinents par commune dont un mot commence par le terme.
create function public.search_communes(p_term text, p_limit integer default 5)
returns table (commune text, canton text, projects integer, relevant integer)
language sql
stable
security invoker
set search_path = ''
as $$
  with t as (
    -- Clé du terme réduite aux lettres, chiffres et espaces : « % », « _ » et « \ » saisis ne sont jamais des jokers.
    select nullif(btrim(regexp_replace(public.commune_key(p_term), '[^a-z0-9 ]', ' ', 'g')), '') as k
  ),
  hits as (
    -- Début d'un mot du nom (« gen » trouve Genève et Genthod, pas Düdingen), sans accents ni casse (commune_key).
    select p.id, p.canton, btrim(p.commune) as name, public.commune_key(p.commune) as key
    from public.projects p
    cross join t
    where t.k is not null
      and (' ' || public.commune_key(p.commune)) like '% ' || t.k || '%'
  )
  -- Graphie la plus fréquente (« Veyrier », 28 fois, plutôt que « veyrier », 1 fois) ; pertinents comptés seulement pour
  -- les projets de la commune, sans agréger toute la vue project_matches à chaque frappe.
  select
    mode() within group (order by h.name),
    h.canton,
    count(*)::int,
    count(*) filter (where exists (
      select 1 from public.project_matches m where m.project_id = h.id and m.score >= 2
    ))::int
  from hits h
  group by h.key, h.canton
  order by count(*) desc, 1
  limit least(greatest(p_limit, 1), 10);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Projets : décomptes des quatre vues du cartouche et la page de la liste, en un aller-retour (lus aussi par la palette).
create function public.project_overview(
  p_today date,
  p_view text default 'pertinents',
  p_company uuid default null,
  p_canton text default null,
  p_kind text default null,
  p_commune text default null,
  p_q text default null,
  p_limit integer default 30
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with scores as materialized (
    -- priority : commune prioritaire de l'entreprise choisie (même classement que la page de v3.2).
    select m.project_id, max(m.score)::int as best_score, bool_or(m.priority) as priority
    from public.project_matches m
    where p_company is null or m.company_id = p_company
    group by m.project_id
  ),
  term as (
    -- Recherche : « % » et « _ » saisis sont pris au pied de la lettre.
    select case when nullif(btrim(p_q), '') is null then null
      else '%' || replace(replace(replace(btrim(p_q), '\', '\\'), '%', '\%'), '_', '\_') || '%' end as pattern
  ),
  base as (
    select
      p.id, p.published_on, p.created_at, s.best_score, coalesce(s.priority, false) as priority,
      case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end as window_end
    from public.projects p
    cross join term t
    left join scores s on s.project_id = p.id
    where (p_canton is null or p.canton = p_canton)
      and (p_kind is null or p.kind = p_kind)
      and (p_commune is null or public.commune_key(p.commune) = public.commune_key(p_commune))
      -- Avec une entreprise : seulement ses projets, au moins « possibles ».
      and (p_company is null or s.best_score >= 1)
      and (t.pattern is null
        or p.title ilike t.pattern or p.description ilike t.pattern or p.commune ilike t.pattern or p.source_ref ilike t.pattern
        or p.raw -> 'search' ->> 'projectNumber' ilike t.pattern or p.raw ->> 'NO_FAO' ilike t.pattern
        -- Le titre affiché est souvent le résumé de l'IA : on y cherche aussi.
        or exists (select 1 from public.project_analyses a where a.project_id = p.id and a.summary ilike t.pattern))
  ),
  flagged as (
    select b.*,
      b.best_score >= 2 as relevant,
      b.best_score >= 2 and b.window_end between p_today and p_today + 7 as closing,
      b.best_score >= 2 and b.created_at >= p_today::timestamp at time zone 'Europe/Zurich' as fresh
    from base b
  ),
  chosen as (
    select f.*
    from flagged f
    where case p_view when 'tous' then true when 'ferment' then f.closing when 'nouveaux' then f.fresh else f.relevant end
  )
  select jsonb_build_object(
    'counts', (select jsonb_build_object(
      'pertinents', count(*) filter (where relevant), 'ferment', count(*) filter (where closing),
      'nouveaux', count(*) filter (where fresh), 'tous', count(*)) from flagged),
    'total', (select count(*) from chosen),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'best_score', c.best_score, 'window_end', c.window_end) order by c.ord)
      from (
        select c.*, row_number() over (
          order by case when p_view = 'ferment' then c.window_end end asc nulls last,
            -- Avec une entreprise : ses communes prioritaires d'abord, puis par date (comme la page de v3.2).
            case when p_company is not null then c.priority end desc nulls last,
            c.published_on desc nulls last, c.created_at desc, c.id) as ord
        from chosen c
      ) c
      where c.ord <= least(greatest(p_limit, 1), 300)
    ), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Carte : les points de la période en un aller-retour, avec le meilleur score (de l'entreprise choisie, sinon de toutes)
-- et la fin de la fenêtre.
create function public.map_points(
  p_since date,
  p_company uuid default null,
  p_min_score integer default 2,
  p_canton text default null,
  p_kind text default null,
  p_limit integer default 3000
)
returns table (id uuid, heading text, commune text, canton text, kind text, lat double precision, lon double precision, score integer, window_end date)
language sql
stable
security invoker
set search_path = ''
as $$
  with scores as materialized (
    select m.project_id, max(m.score)::int as score
    from public.project_matches m
    where p_company is null or m.company_id = p_company
    group by m.project_id
  )
  select
    p.id,
    left(regexp_replace(coalesce(p.title, a.summary, p.description, p.nature, 'Projet'), '\s+', ' ', 'g'), 120),
    btrim(p.commune), p.canton, p.kind, p.lat, p.lon, s.score,
    case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end
  from public.projects p
  left join scores s on s.project_id = p.id
  left join public.project_analyses a on a.project_id = p.id
  where p.lat is not null
    and p.published_on >= p_since
    and (p_canton is null or p.canton = p_canton)
    and (p_kind is null or p.kind = p_kind)
    and (p_company is null or coalesce(s.score, 0) >= p_min_score)
  order by p.published_on desc, p.id
  limit least(greatest(p_limit, 1), 3000);
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Droits des nouvelles fonctions (day_gestures et day_stakes sont redonnés juste après leur remplacement).

revoke execute on function public.draft_readiness(date, uuid) from public, anon;
revoke execute on function public.won_wall(integer) from public, anon;
revoke execute on function public.place_nearby(uuid, date) from public, anon;
revoke execute on function public.search_communes(text, integer) from public, anon;
revoke execute on function public.project_overview(date, text, uuid, text, text, text, text, integer) from public, anon;
revoke execute on function public.map_points(date, uuid, integer, text, text, integer) from public, anon;
grant execute on function public.draft_readiness(date, uuid) to authenticated, service_role;
grant execute on function public.won_wall(integer) to authenticated, service_role;
grant execute on function public.place_nearby(uuid, date) to authenticated, service_role;
grant execute on function public.search_communes(text, integer) to authenticated, service_role;
grant execute on function public.project_overview(date, text, uuid, text, text, text, text, integer) to authenticated, service_role;
grant execute on function public.map_points(date, uuid, integer, text, text, integer) to authenticated, service_role;
-- day_counts : redonnés après create or replace, comme day_gestures et day_stakes.
revoke execute on function public.day_counts(date) from public, anon;
grant execute on function public.day_counts(date) to authenticated, service_role;
