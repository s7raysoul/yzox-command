-- Plan du jour et Vitrine vraie : date de début des travaux, lieu des travaux d'un devis, messages des clients traités,
-- sceau et couleur de l'entreprise, signature d'avance du patron, et les fonctions qui classent les choses à faire du jour.

-- Devis : téléphone du client (bouton « Appeler »), début des travaux, lieu géocodé d'après l'adresse du client.
-- Les colonnes site_* sont écrites par la clé de service seulement (géocodage au serveur) ; un devis lié à un projet lit
-- la position du projet, jamais recopiée.
alter table public.quotes
  add column client_phone text check (client_phone is null or char_length(client_phone) between 3 and 40),
  add column works_start_on date,
  add column site_lat double precision,
  add column site_lon double precision,
  add column site_label text check (site_label is null or char_length(site_label) <= 200),
  -- Dernier essai de géocodage (réussi ou non) : un échec n'est pas retenté à chaque envoi.
  add column site_located_at timestamptz,
  add column show_site boolean not null default true,
  add constraint quotes_site_pair check ((site_lat is null) = (site_lon is null)),
  add constraint quotes_site_in_switzerland check (site_lat is null or (site_lat between 45.7 and 47.9 and site_lon between 5.9 and 10.6));

-- Droits de mise à jour par colonne : l'équipe ne modifie pas la position (site_*) d'un devis existant, seulement ces trois champs.
grant update (client_phone, works_start_on, show_site) on public.quotes to authenticated;

create index quotes_works_start_on_idx on public.quotes (works_start_on) where works_start_on is not null;

-- Envoi d'offre gagné : même date de début des travaux (la règle « Équipe : modification des brouillons » la couvre).
alter table public.offer_drafts add column works_start_on date;

create index offer_drafts_works_start_on_idx on public.offer_drafts (works_start_on) where works_start_on is not null;

-- Message du client traité (« Marquer comme répondu ») : il quitte le plan du jour. Seules ces deux colonnes sont modifiables.
alter table public.quote_messages
  add column handled_at timestamptz,
  add column handled_by uuid references public.profiles (id) on delete set null;

grant update (handled_at, handled_by) on public.quote_messages to authenticated;

create policy "Équipe : marquer un message traité" on public.quote_messages
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));

create index quote_messages_open_idx on public.quote_messages (quote_id, created_at desc) where handled_at is null;

-- Sceau et couleur de l'entreprise sur l'espace client. Vide : lettres calculées d'après le nom, encre neutre.
alter table public.companies
  add column mark_letters text check (mark_letters is null or mark_letters ~ '^[A-Z0-9ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜ]{1,4}$'),
  add column brand_color text check (brand_color is null or brand_color ~ '^#[0-9A-F]{6}$');

-- Comme is_team_member : évaluée avec les droits du propriétaire, pour que les règles d'accès puissent lire le rôle.
create function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated, service_role;

-- Signature manuscrite du signataire de l'entreprise (une par entreprise), posée d'avance sur les devis envoyés.
-- L'équipe la voit ; seuls les administrateurs l'enregistrent, la remplacent ou la suppriment.
create table public.company_signatures (
  company_id uuid primary key references public.companies (id) on delete cascade,
  png bytea not null check (octet_length(png) between 1 and 204800),
  -- Nom du signataire au moment du tracé : si la fiche change de signataire, la signature n'est plus utilisée.
  signer_name text not null check (char_length(signer_name) between 2 and 120),
  presign_quotes boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

alter table public.company_signatures enable row level security;
revoke all on public.company_signatures from anon;

create policy "Équipe : lecture des signatures" on public.company_signatures
  for select to authenticated using ((select public.is_team_member()));
create policy "Administrateurs : ajout d'une signature" on public.company_signatures
  for insert to authenticated with check ((select public.is_team_member()) and (select public.is_admin()));
create policy "Administrateurs : modification d'une signature" on public.company_signatures
  for update to authenticated
  using ((select public.is_team_member()) and (select public.is_admin()))
  with check ((select public.is_team_member()) and (select public.is_admin()));
create policy "Administrateurs : suppression d'une signature" on public.company_signatures
  for delete to authenticated using ((select public.is_team_member()) and (select public.is_admin()));

-- Signature d'avance figée à l'envoi, avec le PDF envoyé : la page du client garde celle-ci, même si la signature de
-- l'entreprise est retracée ou supprimée ensuite. Serveur seulement, comme le reste de la table.
alter table public.quote_sent_pdfs
  add column presign_png bytea check (presign_png is null or octet_length(presign_png) between 1 and 204800),
  add column presign_name text check (presign_name is null or char_length(presign_name) between 2 and 120),
  add column presign_role text check (presign_role is null or char_length(presign_role) <= 120),
  add column presign_at timestamptz,
  add constraint quote_sent_pdfs_presign_complete
    check ((presign_png is null) = (presign_name is null) and (presign_png is null) = (presign_at is null));

-- Chantiers pertinents dont la fenêtre s'est fermée entre deux jours sans aucune décision, sans message commun et sans
-- envoi : « Hier, 3 chantiers pertinents ont fermé sans décision. » Même fin de fenêtre que la vue triage_candidates.
create function public.triage_missed(p_from date, p_to date)
returns integer
language sql
stable
security invoker
set search_path = ''
as $$
  -- Projets fermés d'abord, puis la correspondance projet par projet (lateral) : la vue project_matches n'est pas
  -- calculée en entier (3 ms au lieu de 40 ms, appelée par day_counts à chaque page).
  with closed as materialized (
    select p.id
    from public.projects p
    where case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end
      between p_from and p_to
  )
  select count(*)::int
  from closed c
  cross join lateral (select 1 from public.project_matches m where m.project_id = c.id and m.score >= 2 limit 1) m
  where not exists (select 1 from public.project_triage t where t.project_id = c.id)
    and not exists (select 1 from public.project_contacts pc where pc.project_id = c.id and pc.status <> 'ignore')
    and not exists (select 1 from public.offer_drafts d where d.project_id = c.id and d.status = 'envoye');
$$;

revoke execute on function public.triage_missed(date, date) from public, anon;
grant execute on function public.triage_missed(date, date) to authenticated, service_role;

-- Choses à faire une par une (devis prêts, envois signataires) : une ligne au plus par devis ou par envoi, la première
-- règle vérifiée l'emporte. Un envoi cède la place à un devis du même projet qui a la même chose à faire.
create function public.day_gestures(p_today date)
returns table (
  kind text,
  ref text,
  id uuid,
  company_id uuid,
  project_id uuid,
  amount_ht numeric,
  amount_ttc numeric,
  due_on date,
  event_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  with quote_rows as (
    select
      q.id,
      q.company_id,
      q.project_id,
      q.total,
      q.outcome_amount,
      q.accepted_at,
      q.accepted_gross,
      q.outcome_updated_at,
      q.next_action_on,
      q.last_viewed_at,
      q.sent_at,
      m.last_open,
      g.group_sent_at,
      case
        when m.last_open is not null then 'client'
        when q.outcome = 'gagne' and q.works_start_on is null
          and coalesce(q.accepted_at, q.outcome_updated_at) >= now() - interval '60 days' then 'signe'
        when q.sent_at is not null and q.outcome = 'devis' and q.accepted_at is null and q.replied_at is null
          and q.last_viewed_at >= now() - interval '48 hours'
          and (q.outcome_updated_at is null or q.outcome_updated_at < q.last_viewed_at) then 'relu'
        when q.sent_at is not null and (q.outcome is null or q.outcome not in ('gagne', 'perdu'))
          and q.next_action_on <= p_today then 'suivi'
        when q.sent_at is not null and q.outcome = 'devis' and q.accepted_at is null and q.next_action_on is null then 'sans_suite'
        when q.sent_at is null and g.group_sent_at is not null and (q.outcome is null or q.outcome <> 'perdu') then 'part_non_envoyee'
      end as kind
    from public.quotes q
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
      d.id,
      d.company_id,
      d.project_id,
      d.outcome_amount,
      d.outcome_updated_at,
      d.next_action_on,
      case
        when d.outcome = 'gagne' and d.works_start_on is null and d.outcome_updated_at >= now() - interval '60 days' then 'signe'
        when (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= p_today then 'suivi'
      end as kind
    from public.offer_drafts d
    where d.status = 'envoye' and not d.group_member
  )
  select
    r.kind,
    'devis'::text,
    r.id,
    r.company_id,
    r.project_id,
    case r.kind
      when 'signe' then r.outcome_amount
      when 'part_non_envoyee' then r.total
      else coalesce(r.outcome_amount, r.total)
    end,
    case when r.kind = 'signe' and r.accepted_at is not null then r.accepted_gross end,
    case when r.kind in ('relu', 'suivi') then r.next_action_on end,
    case r.kind
      when 'client' then r.last_open
      when 'signe' then coalesce(r.accepted_at, r.outcome_updated_at)
      when 'relu' then r.last_viewed_at
      when 'suivi' then r.next_action_on::timestamp at time zone 'Europe/Zurich'
      when 'sans_suite' then r.sent_at
      else r.group_sent_at
    end
  from quote_rows r
  where r.kind is not null
  union all
  select
    d.kind,
    'envoi'::text,
    d.id,
    d.company_id,
    d.project_id,
    d.outcome_amount,
    null::numeric,
    case when d.kind = 'suivi' then d.next_action_on end,
    case d.kind
      when 'signe' then d.outcome_updated_at
      else d.next_action_on::timestamp at time zone 'Europe/Zurich'
    end
  from draft_rows d
  where d.kind is not null
    and not exists (select 1 from quote_rows r where r.kind = d.kind and r.project_id = d.project_id);
$$;

revoke execute on function public.day_gestures(date) from public, anon;
grant execute on function public.day_gestures(date) to authenticated, service_role;

-- Tous les décomptes du jour en un aller-retour (pastilles du menu, icône de l'application, accueil, alerte du matin) :
-- la file du tri n'est lue qu'une fois. « Aujourd'hui » et « minuit » sont ceux de Zurich, p_today est passé par l'appelant.
create function public.day_counts(p_today date)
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
      count(*) filter (where g.kind = 'part_non_envoyee') as part_non_envoyee
    from public.day_gestures(p_today) g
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
    'drafts_with_recipient', (
      select count(*) from public.offer_drafts d where d.status in ('brouillon', 'pret') and d.recipient_email is not null
    ),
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
    'done_contacts_sent', c.sent_today,
    'done_quotes_sent', (select count(*) from public.quotes q where q.sent_at >= m.at),
    'done_followups_sent', (select count(*) from public.follow_ups f where f.sent_at >= m.at)
  )
  from triage t, gestures g, contacts c, companies co, documents doc, midnight m;
$$;

revoke execute on function public.day_counts(date) from public, anon;
grant execute on function public.day_counts(date) to authenticated, service_role;

-- Ce qui est en jeu, en CHF HT : devis et envois à signer, devis relus cette semaine, affaires gagnées ce mois (heure de
-- Zurich). Un projet qui a un devis envoyé (ou gagné) n'est pas compté une seconde fois par son envoi d'offre.
create function public.day_stakes(p_today date)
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
  quote_sign as (
    select coalesce(q.outcome_amount, q.total, 0) as amount, q.last_viewed_at
    from public.quotes q
    where q.sent_at is not null
      and q.outcome = 'devis'
      and q.accepted_at is null
      and (q.accept_until is null or q.accept_until >= p_today)
  ),
  draft_sign as (
    select coalesce(d.outcome_amount, 0) as amount
    from public.offer_drafts d
    where d.status = 'envoye'
      and not d.group_member
      and d.outcome = 'devis'
      and not exists (select 1 from public.quotes q where q.project_id = d.project_id and q.sent_at is not null)
  ),
  quote_won as (
    select q.project_id, coalesce(q.outcome_amount, q.total, 0) as amount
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
    where d.status = 'envoye'
      and not d.group_member
      and d.outcome = 'gagne'
      and d.outcome_updated_at >= mo.starts_at
      and d.outcome_updated_at < mo.ends_at
      and not exists (select 1 from quote_won w where w.project_id = d.project_id)
  )
  select jsonb_build_object(
    'to_sign', (
      select jsonb_build_object('amount', coalesce(sum(s.amount), 0), 'count', count(*))
      from (select amount from quote_sign union all select amount from draft_sign) s
    ),
    'read_week', (
      select jsonb_build_object('amount', coalesce(sum(r.amount), 0), 'count', count(*))
      from quote_sign r
      where r.last_viewed_at >= now() - interval '7 days'
    ),
    'won_month', (
      select jsonb_build_object('amount', coalesce(sum(w.amount), 0), 'count', count(*))
      from (select amount from quote_won union all select amount from draft_won) w
    )
  );
$$;

revoke execute on function public.day_stakes(date) from public, anon;
grant execute on function public.day_stakes(date) to authenticated, service_role;
