-- Tri des chantiers : chaque matin, l'équipe garde, écarte ou reporte les projets pertinents du jour, et un projet gardé
-- reçoit UN message commun au nom des entreprises retenues (e-mail, courrier ou appel), envoyé sur un geste explicite.

-- Une décision par projet, partagée par l'équipe : la dernière écriture gagne.
create table public.project_triage (
  project_id uuid primary key references public.projects (id) on delete cascade,
  decision text not null check (decision in ('garder','ecarter','plus_tard')),
  -- Entreprises cochées au moment de garder le projet.
  company_ids uuid[] not null default '{}',
  reason text check (reason in ('trop_petit','trop_loin','pas_notre_metier','deja_attribue','carnet_plein','delai_trop_court','autre')),
  note text check (char_length(note) <= 500),
  snooze_until date,
  -- Report « au permis délivré » (VD) : le projet revient quand la décision CAMAC tombe, même après la fin d'enquête.
  snooze_until_permit boolean not null default false,
  decided_by uuid default auth.uid() references auth.users (id) on delete set null,
  decided_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Ce que l'annulation rend (brouillons mis de côté, message créé ou mis de côté) : « Annuler la décision » reste exacte
  -- depuis la fiche du projet, même après un rechargement.
  undo jsonb,
  check (decision <> 'ecarter' or reason is not null),
  check (decision <> 'plus_tard' or snooze_until is not null or snooze_until_permit)
);

create index project_triage_decision_snooze_idx on public.project_triage (decision, snooze_until);

create trigger project_triage_updated_at before update on public.project_triage
  for each row execute function public.set_updated_at();

-- Le message commun d'un chantier : un seul par projet, signé par une entreprise au nom de toutes les entreprises retenues.
create table public.project_contacts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.projects (id) on delete cascade,
  lead_company_id uuid not null references public.companies (id) on delete cascade,
  company_ids uuid[] not null check (cardinality(company_ids) between 1 and 5),
  -- Null : aucun moyen de joindre le destinataire n'est connu (contact à trouver).
  channel text check (channel in ('email','courrier','telephone')),
  recipient_kind text check (recipient_kind in ('architecte','requerant','proprietaire')),
  recipient_name text,
  recipient_email text,
  recipient_phone text,
  -- Lignes de l'adresse postale séparées par « \n », NPA et localité sur la dernière.
  recipient_address text,
  recipient_source text,
  -- { email_subject, email_body, cover_letter, call_script, missing_info[] }
  content jsonb not null default '{}',
  status text not null default 'preparation' check (status in ('preparation','pret','a_imprimer','envoye','ignore','erreur')),
  error text,
  sent_at timestamptz,
  sent_via text check (sent_via in ('app','messagerie','courrier','telephone')),
  model text,
  input_tokens int,
  output_tokens int,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (lead_company_id = any (company_ids))
);

create index project_contacts_status_idx on public.project_contacts (status);

create trigger project_contacts_updated_at before update on public.project_contacts
  for each row execute function public.set_updated_at();

-- Un envoi groupé écrit une ligne par entreprise ; seule la ligne signataire est suivie, relancée et comptée par bureau.
alter table public.offer_drafts
  add column contact_id uuid references public.project_contacts (id) on delete set null,
  add column group_member boolean not null default false;

create index offer_drafts_contact_id_idx on public.offer_drafts (contact_id) where contact_id is not null;

-- Nouvelle tâche de fond « contact » (rédaction du message commun, avec IA).
alter table public.jobs drop constraint jobs_type_check;
alter table public.jobs
  add constraint jobs_type_check check (type in ('collect','dossier','draft','drafts','daily','followups','architects','digest','estimate','quote','contact'));

-- Comme les autres tables de l'équipe : réservé aux comptes qui ont un profil (is_team_member).
alter table public.project_triage enable row level security;

create policy "Équipe : lecture des décisions de tri" on public.project_triage
  for select to authenticated using ((select public.is_team_member()));
create policy "Équipe : création des décisions de tri" on public.project_triage
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : modification des décisions de tri" on public.project_triage
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "Équipe : suppression des décisions de tri" on public.project_triage
  for delete to authenticated using ((select public.is_team_member()));

alter table public.project_contacts enable row level security;

create policy "Équipe : lecture des messages communs" on public.project_contacts
  for select to authenticated using ((select public.is_team_member()));
create policy "Équipe : création des messages communs" on public.project_contacts
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : modification des messages communs" on public.project_contacts
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "Équipe : suppression des messages communs" on public.project_contacts
  for delete to authenticated using ((select public.is_team_member()));

-- Carnet des architectes : même définition qu'avant (mêmes colonnes, dans le même ordre), mais un message commun envoyé
-- à un bureau compte une seule fois. Les colonnes sont nommées : « a.* » ajouterait email_search_failed_at au milieu.
create or replace view public.architect_overview with (security_invoker = true) as
with relevant as (
  select distinct project_id
  from public.project_matches
  where score >= 2 and published_on >= current_date - 90
),
linked as (
  select
    p.architect_id,
    count(*) as projects_total,
    count(r.project_id) as relevant_90d,
    max(p.published_on) as last_project_on
  from public.projects p
  left join relevant r on r.project_id = p.id
  where p.architect_id is not null
  group by p.architect_id
),
contacts as (
  select
    p.architect_id,
    count(*) filter (where not d.group_member) as drafts_sent,
    count(*) filter (where d.replied_at is not null and not d.group_member) as replies,
    count(*) filter (where d.outcome = 'gagne' and not d.group_member) as won
  from public.offer_drafts d
  join public.projects p on p.id = d.project_id
  where d.status = 'envoye' and p.architect_id is not null
  group by p.architect_id
)
select
  a.id,
  a.name,
  a.name_key,
  a.address,
  a.email,
  a.website,
  a.phone,
  a.email_source_url,
  a.email_confidence,
  a.email_checked_at,
  a.notes,
  a.created_at,
  a.updated_at,
  coalesce(l.projects_total, 0) as projects_total,
  coalesce(l.relevant_90d, 0) as relevant_90d,
  l.last_project_on,
  coalesce(c.drafts_sent, 0) as drafts_sent,
  coalesce(c.replies, 0) as replies,
  coalesce(c.won, 0) as won
from public.architects a
left join linked l on l.architect_id = a.id
left join contacts c on c.architect_id = a.id;

-- Statistiques : même définition qu'avant, plus group_member. Les lignes membres d'un message commun comptent pour leur
-- entreprise seulement : par canton et par source, le message commun compte une fois (sa ligne signataire).
create or replace function public.outcome_stats(p_since timestamptz)
returns table (
  dimension text,
  key text,
  prepared bigint,
  sent bigint,
  replies bigint,
  quotes bigint,
  won bigint,
  lost bigint,
  won_amount numeric
)
language sql stable
as $$
  with items as (
    select
      false as is_plan_quote,
      d.group_member,
      d.company_id,
      p.canton,
      p.source,
      d.created_at,
      d.status = 'envoye' and d.sent_at >= p_since as is_sent,
      d.replied_at,
      d.quoted_at,
      d.outcome,
      d.outcome_amount
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    union all
    -- Devis sur plans : préparé à sa création, envoyé à sent_at ; seuls les devis envoyés au client sont suivis.
    select
      true,
      false,
      q.company_id,
      null,
      'devis_plans',
      q.created_at,
      q.sent_at >= p_since,
      q.replied_at,
      q.quoted_at,
      q.outcome,
      q.outcome_amount
    from public.quotes q
    where q.sent_at is not null
  )
  select
    k.dimension,
    k.key,
    count(*) filter (where i.created_at >= p_since),
    count(*) filter (where i.is_sent),
    count(*) filter (where i.is_sent and i.replied_at is not null),
    count(*) filter (where i.is_sent and i.quoted_at is not null),
    count(*) filter (where i.is_sent and i.outcome = 'gagne'),
    count(*) filter (where i.is_sent and i.outcome = 'perdu'),
    coalesce(sum(i.outcome_amount) filter (where i.is_sent and i.outcome = 'gagne'), 0)
  from items i
  cross join lateral (values ('company', i.company_id::text), ('canton', i.canton), ('source', i.source)) as k (dimension, key)
  -- Seuls les groupes avec au moins un élément préparé ou envoyé sur la période ; pas de canton pour les devis sur plans.
  where (i.created_at >= p_since or i.is_sent)
    and not (i.is_plan_quote and k.dimension = 'canton')
    and not (i.group_member and k.dimension <> 'company')
  group by k.dimension, k.key
  order by k.dimension, k.key
$$;

-- Réservée à l'équipe connectée (droits repris tels quels).
revoke execute on function public.outcome_stats(timestamptz) from public, anon;
grant execute on function public.outcome_stats(timestamptz) to authenticated;

-- Communes et architectes qui répondent le plus : même définition qu'avant, mais un message commun compte une fois
-- (sa ligne signataire).
create or replace function public.outcome_top(p_since timestamptz, p_dimension text, p_limit int)
returns table (key text, replies bigint, won bigint, won_amount numeric)
language sql stable
as $$
  select
    t.key,
    count(*) filter (where d.replied_at is not null),
    count(*) filter (where d.outcome = 'gagne'),
    coalesce(sum(d.outcome_amount) filter (where d.outcome = 'gagne'), 0)
  from public.offer_drafts d
  join public.projects p on p.id = d.project_id
  cross join lateral (
    select nullif(trim(case p_dimension when 'commune' then p.commune when 'architect' then p.architect end), '') as key
  ) t
  where d.status = 'envoye'
    and not d.group_member
    and d.sent_at >= p_since
    and (d.replied_at is not null or d.outcome = 'gagne')
    and t.key is not null
  group by t.key
  order by 3 desc, 2 desc, 1
  limit least(greatest(coalesce(p_limit, 10), 0), 100)
$$;
revoke execute on function public.outcome_top(timestamptz, text, int) from public, anon;
grant execute on function public.outcome_top(timestamptz, text, int) to authenticated;

-- File du tri : une ligne par projet pertinent (au moins une entreprise à 2 ou plus), pas encore trié (ou report échu),
-- sans message commun actif ni envoi, dont la fenêtre est encore utile. Les signaux servent au classement côté serveur.
create view public.triage_candidates with (security_invoker = true) as
with best as (
  select
    project_id,
    max(score) as best_score,
    array_agg(company_id order by score desc) as company_ids,
    count(*) as companies_count
  from public.project_matches
  where score >= 2
  group by project_id
),
zurich as (
  select (now() at time zone 'Europe/Zurich')::date as today
)
select
  p.id as project_id,
  p.kind,
  p.source,
  p.canton,
  p.commune,
  p.published_on,
  p.created_at,
  p.inquiry_end,
  p.offer_deadline,
  w.window_end,
  b.best_score,
  b.company_ids,
  b.companies_count,
  a.size,
  a.work_type,
  ar.email is not null as has_email,
  ar.phone is not null as has_phone,
  -- Adresse de l'avis, sinon celle de la fiche du bureau (NE : l'avis met l'adresse dans le nom), comme resolveRecipient.
  coalesce(coalesce(nullif(trim(p.architect_contact), ''), ar.address) ~ '[1-9][0-9]{3}', false) as has_architect_address,
  -- Neuchâtel écrit un architecte vide ('') quand l'avis n'en nomme pas.
  nullif(trim(p.architect), '') is not null as has_architect_name,
  coalesce(coalesce(p.applicant, p.owner) ~ '[1-9][0-9]{3}' and p.source in ('fr_fo','ne_sitn'), false) as has_applicant_address,
  coalesce(ao.relevant_90d, 0) as architect_relevant_90d,
  coalesce(ao.replies, 0) as architect_replies,
  -- Dernier envoi au même bureau, tous projets confondus, lignes signataires seulement.
  (
    select max(d.sent_at)
    from public.offer_drafts d
    join public.projects p2 on p2.id = d.project_id
    where p2.architect_id = p.architect_id
      and d.status = 'envoye'
      and not d.group_member
  ) as architect_last_sent_at,
  t.decision,
  t.snooze_until,
  t.snooze_until_permit,
  coalesce(
    w.window_end <= z.today + 7
      or p.created_at >= now() - interval '48 hours'
      or t.decision = 'plus_tard',
    false
  ) as due_today
from best b
join public.projects p on p.id = b.project_id
cross join zurich z
cross join lateral (
  select case
    when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date
    else p.inquiry_end
  end as window_end
) w
left join public.project_analyses a on a.project_id = p.id
left join public.architects ar on ar.id = p.architect_id
left join public.project_triage t on t.project_id = p.id
left join public.architect_overview ao on ao.id = p.architect_id
-- Report « au permis » échu : le permis est délivré (décision CAMAC relevée chaque matin).
cross join lateral (
  select coalesce(t.snooze_until_permit and p.decision in ('Accordé','Permis délivré','Réalisé'), false) as permit_due
) s
where (
    t.project_id is null
    or (t.decision = 'plus_tard' and (t.snooze_until <= z.today or s.permit_due))
  )
  and not exists (
    select 1 from public.project_contacts c where c.project_id = p.id and c.status <> 'ignore'
  )
  and not exists (
    select 1 from public.offer_drafts d where d.project_id = p.id and d.status = 'envoye'
  )
  and (
    (p.kind = 'appel_offres' and p.offer_deadline > now())
    or (p.kind = 'enquete' and p.inquiry_end >= z.today)
    or (p.kind = 'enquete' and p.inquiry_end is null and p.published_on >= z.today - 45)
    or s.permit_due
  );

-- Lecture seule pour l'équipe connectée ; rien pour le rôle anon.
revoke all on public.triage_candidates from anon, authenticated;
grant select on public.triage_candidates to authenticated;
