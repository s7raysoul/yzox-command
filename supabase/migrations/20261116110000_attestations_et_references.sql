-- Lot 4 « la lettre et l'offre » (décision du patron du 16.11.2026) : les attestations déposées une fois par entreprise et
-- proposées d'office dans chaque offre ; les références de l'entreprise, rangées.
--
--   A. Les attestations vivent déjà dans company_documents (20261029130000 : sorte doc_type, libellé pour « autre »,
--      fichier dans l'espace privé « documents », valable jusqu'au expires_on, déposée le created_at par uploaded_by ;
--      droits de l'équipe, comme les autres réglages d'une entreprise). Rien n'y change. Deux lectures :
--      - attestations_de(entreprise, date) : l'état de chaque sorte à une date (la remise d'une offre, ou aujourd'hui) :
--        prete, a_renouveler (expire avant la date), manque ; les quatre sortes demandées dans chaque offre (avs, impots,
--        rc, registre_commerce) toujours, les autres sortes déposées en plus ;
--      - attestations_a_renouveler(entreprises, jour) : celles à signaler sur l'accueil (la règle : voir la fonction).
--   B. company_references : objet, maître d'ouvrage, lieu, année, volume, contact, ordre d'affichage. Le texte libre de la
--      fiche (companies.reference_projects) reste tel quel.
--
-- Défaire : docs/defaire/20261116110000_attestations_et_references.sql.

-- ---------------------------------------------------------------------------------------------------------------------
-- A. Les attestations

-- Les quatre attestations demandées dans chaque offre, dans l'ordre de la carte de l'entreprise.
create function public.attestations_demandees()
returns table (sorte text, libelle text, ordre integer)
language sql
immutable
parallel safe
set search_path = ''
as $$
  select * from (values
    ('avs', 'Attestation AVS', 1),
    ('impots', 'Attestation des impôts', 2),
    ('rc', 'Assurance RC', 3),
    ('registre_commerce', 'Extrait du registre du commerce', 4)
  ) v(sorte, libelle, ordre)
$$;

-- L'état des attestations d'une entreprise à une date (nulle : aujourd'hui, jour à Zurich). Pour chaque sorte, la
-- meilleure attestation : celle qui vaut le plus longtemps (sans date de validité : sans fin), puis la plus récente ;
-- chaque attestation « autre » compte seule, avec son libellé.
--   prete        : elle vaut encore à la date (sans date, ou valable jusqu'à cette date ou plus tard) ;
--   a_renouveler : elle expire avant la date ;
--   manque       : aucune attestation de cette sorte (seulement pour les quatre sortes demandées).
-- jours : de aujourd'hui à la fin de validité (négatif : expirée). Rien pour qui n'est pas de l'équipe.
create function public.attestations_de(p_entreprise uuid, p_date date default null)
returns table (
  sorte text, libelle text, ordre integer, etat text, document_id uuid, fichier text, chemin text, valable_jusquau date,
  jours integer, depose_le timestamptz, depose_par uuid
)
language sql
stable
set search_path = ''
as $$
  with jour as (
    select (now() at time zone 'Europe/Zurich')::date as aujourdhui,
      coalesce(p_date, (now() at time zone 'Europe/Zurich')::date) as a_la_date
  ),
  entreprise as (
    select c.id from public.companies c where c.id = p_entreprise and (select public.is_team_member())
  ),
  docs as (
    select d.*,
      row_number() over (partition by case when d.doc_type = 'autre' then d.id::text else d.doc_type end
                         order by coalesce(d.expires_on, 'infinity'::date) desc, d.created_at desc, d.id) as rang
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
      when m.expires_on is null or m.expires_on >= j.a_la_date then 'prete'
      else 'a_renouveler'
    end,
    m.id, m.file_name, m.storage_path, m.expires_on, m.expires_on - j.aujourdhui, m.created_at, m.uploaded_by
  from sortes s
  cross join jour j
  left join meilleurs m on (s.doc is null and m.doc_type = s.sorte) or m.id = s.doc
  order by s.ordre, s.libelle, m.id;
$$;

-- Les attestations à signaler sur l'accueil (« l'attestation d'impôts de FS Carrelage expire le 30 novembre »), pour les
-- entreprises actives choisies (nulles : toutes). La règle :
--   - seulement la meilleure attestation de chaque sorte (une attestation remplacée par une plus récente qui vaut plus
--     longtemps n'est plus signalée), et chaque attestation « autre » seule ; une attestation sans date ne l'est jamais ;
--   - signalée quand elle est expirée, quand elle expire dans les 30 jours (comme src/documents/status.ts, SOON_DAYS),
--     ou quand elle expire avant la remise d'une offre que l'entreprise prépare (offre gardée, pas encore déposée, délai
--     de remise encore à venir) : raison « expiree », « dans_30_jours » ou « avant_une_offre » (la première qui vaut).
-- Une attestation demandée qui manque n'est pas signalée ici : elle l'est dans les pièces de chaque offre.
create function public.attestations_a_renouveler(p_companies uuid[] default null, p_jour date default null)
returns table (
  entreprise uuid, nom_court text, sorte text, libelle text, document_id uuid, valable_jusquau date, jours integer,
  raison text, offre_project_id uuid, offre_remise timestamptz
)
language sql
stable
set search_path = ''
as $$
  with jour as (select coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.is_team_member())
  ),
  -- La prochaine remise d'une offre que l'entreprise prépare.
  offres as (
    select distinct on (d.company_id) d.company_id, d.project_id, p.offer_deadline
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    join entreprises e on e.id = d.company_id
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now()
      and exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'garder')
    order by d.company_id, p.offer_deadline, d.project_id
  ),
  docs as (
    select d.*, row_number() over (partition by d.company_id, case when d.doc_type = 'autre' then d.id::text else d.doc_type end
                                   order by coalesce(d.expires_on, 'infinity'::date) desc, d.created_at desc, d.id) as rang
    from public.company_documents d
    join entreprises e on e.id = d.company_id
  )
  select e.id, e.nom_court, m.doc_type,
    coalesce((select a.libelle from public.attestations_demandees() a where a.sorte = m.doc_type), nullif(btrim(m.label), ''),
      case m.doc_type when 'suva' then 'Attestation SUVA' when 'lpp' then 'Attestation LPP' when 'cct' then 'Attestation CCT'
        when 'poursuites' then 'Extrait des poursuites' else 'Autre attestation' end),
    m.id, m.expires_on, m.expires_on - j.j,
    case
      when m.expires_on < j.j then 'expiree'
      when m.expires_on <= j.j + 30 then 'dans_30_jours'
      else 'avant_une_offre'
    end,
    o.project_id, o.offer_deadline
  from docs m
  join entreprises e on e.id = m.company_id
  cross join jour j
  left join offres o on o.company_id = m.company_id
  where m.rang = 1 and m.expires_on is not null
    and (m.expires_on <= j.j + 30 or m.expires_on < (o.offer_deadline at time zone 'Europe/Zurich')::date)
  order by m.expires_on, e.nom_court, m.doc_type;
$$;

revoke execute on function public.attestations_demandees() from public, anon;
revoke execute on function public.attestations_de(uuid, date) from public, anon;
revoke execute on function public.attestations_a_renouveler(uuid[], date) from public, anon;
grant execute on function public.attestations_demandees() to authenticated, service_role;
grant execute on function public.attestations_de(uuid, date) to authenticated, service_role;
grant execute on function public.attestations_a_renouveler(uuid[], date) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- B. Les références de l'entreprise, rangées

create table public.company_references (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies (id) on delete cascade,
  -- « École de l'Exemple », « Rénovation de 24 salles de bains ».
  objet text not null check (char_length(btrim(objet)) between 1 and 300),
  maitre_ouvrage text check (char_length(maitre_ouvrage) <= 200),
  lieu text check (char_length(lieu) <= 120),
  annee integer check (annee between 1950 and 2100),
  -- En mots : « Carrelage 900 m² », « CHF 180 000 ».
  volume text check (char_length(volume) <= 200),
  -- Une personne à appeler, et comment la joindre.
  contact text check (char_length(contact) <= 300),
  -- Ordre d'affichage (le plus petit d'abord), puis la plus récente.
  ordre integer not null default 0,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index company_references_entreprise on public.company_references (company_id, ordre);

create trigger company_references_updated_at before update on public.company_references
  for each row execute function public.set_updated_at();

alter table public.company_references enable row level security;
create policy "Équipe : lecture des références" on public.company_references
  for select to authenticated using ((select public.is_team_member()));
create policy "Équipe : ajout des références" on public.company_references
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : modification des références" on public.company_references
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "Équipe : suppression des références" on public.company_references
  for delete to authenticated using ((select public.is_team_member()));
revoke all on public.company_references from anon;
