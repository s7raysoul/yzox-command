-- Mise en couleur (v3.4) : lots CFC officiels en colonne, visas groupés du Tri (liasses), file classée par liasse, trous
-- « [à compléter] » des textes qui sortent, états honnêtes des brouillons (questions prêtes, lettre prête), 17 décomptes
-- nouveaux au plan du jour et registre de Projets.
--
-- Compatibilité avec le code déjà en ligne (les migrations passent avant le code, docs/deploiement.md) : les 25 clés de
-- day_counts de v3.3 gardent leur définition ; draft_readiness garde ses 9 premières colonnes (nom, ordre, sens) et ajoute
-- les siennes avant sendable, qui reste la dernière ; project_overview garde ses paramètres et les clés de sa réponse, et
-- n'ajoute que des paramètres facultatifs et des clés. Un seul sens change, voulu (rien n'est prêt s'il reste un trou) :
-- sendable, donc drafts_sendable et drafts_blocked, refuse une prise de contact dont la lettre courrier a encore un trou,
-- même si son e-mail est complet. Fichier non rejouable : une correction passe par le script qui défait la migration.

-- ---------------------------------------------------------------------------------------------------------------------
-- Lots CFC officiels en colonne

-- Lots CFC officiels d'un appel d'offres (simap : raw.detail.procurement.bkpCodes[].code), dans l'ordre publié, découpés comme
-- digitCodes de src/agenda/lots.ts : « 271/283.2 » donne 271 et 283.2, points de bord retirés, codes de moins de 2 chiffres
-- écartés. Lue par la vue triage_classee (liasse « Lot d'un autre métier ») ; colonne calculée, jamais écrite par l'application.
create function public.lots_cfc_of(p_raw jsonb)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(array_agg(t.code order by e.o1, s.o2), '{}'::text[])
  from jsonb_array_elements(
    case when jsonb_typeof(p_raw -> 'detail' -> 'procurement' -> 'bkpCodes') = 'array'
      then p_raw -> 'detail' -> 'procurement' -> 'bkpCodes' else '[]'::jsonb end
  ) with ordinality as e(item, o1)
  cross join lateral regexp_split_to_table(coalesce(e.item ->> 'code', ''), '[^0-9.]+') with ordinality as s(part, o2)
  cross join lateral (select btrim(s.part, '.') as code) as t
  where length(regexp_replace(t.code, '\D', '', 'g')) >= 2;
$$;

alter table public.projects add column lots_cfc text[] generated always as (public.lots_cfc_of(raw)) stored;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le visa groupé : triage_visas et project_triage

-- Visas groupés du Tri : un par geste « Écarter les 2 » ou « Plus tard pour les 76 ». Jamais supprimés : « Annuler la
-- liasse » pose annule_at. n : chantiers visés par le geste (le registre montre aussi ceux qui le sont encore).
create table public.triage_visas (
  id uuid primary key default gen_random_uuid(),
  regle text not null check (regle in ('autre_metier', 'sans_contact')),
  n integer not null check (n > 0),
  decided_at timestamptz not null default now(),
  decided_by uuid references auth.users (id) on delete set null,
  annule_at timestamptz
);
alter table public.triage_visas enable row level security;
create policy "Équipe : lecture des visas du tri" on public.triage_visas
  for select to authenticated using ((select public.is_team_member()));
create policy "Équipe : création des visas du tri" on public.triage_visas
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : modification des visas du tri" on public.triage_visas
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
revoke all on public.triage_visas from anon;
create index triage_visas_decided_at_idx on public.triage_visas (decided_at);

-- Visa d'une décision : nuls pour une décision prise carte par carte (writeDecision les remet à nul, et le déclencheur
-- project_triage_sort_du_visa aussi pour un code qui les ignore). La clé étrangère est différée : decide_liasse écrit les
-- décisions, puis le visa seulement s'il a visé au moins un chantier.
alter table public.project_triage
  add column liasse uuid references public.triage_visas (id) deferrable initially deferred,
  add column liasse_regle text check (liasse_regle in ('autre_metier', 'sans_contact')),
  add constraint project_triage_liasse_complete check ((liasse is null) = (liasse_regle is null));

create index project_triage_liasse_idx on public.project_triage (liasse) where liasse is not null;
-- triage_decided_today et triage_decided_cards_today sont lus à chaque page (day_counts) : environ 80 décisions de plus
-- par jour avec les visas.
create index project_triage_decided_at_idx on public.project_triage (decided_at);

-- Une décision réécrite (nouvelle heure de décision) sort de son visa, quel que soit le code qui l'écrit : le Tri de v3.3,
-- encore en ligne pendant la mise à jour ou republié ensuite, ne connaît pas ces colonnes. Une restauration qui rend elle-même
-- un visa (restoreDecision) le garde. Une date de report changée seule ne touche pas au visa.
create function public.project_triage_sort_du_visa()
returns trigger
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if new.decided_at is distinct from old.decided_at and new.liasse is not distinct from old.liasse then
    new.liasse := null;
    new.liasse_regle := null;
  end if;
  return new;
end;
$$;

create trigger project_triage_sort_du_visa before update of decided_at on public.project_triage
  for each row execute function public.project_triage_sort_du_visa();

-- ---------------------------------------------------------------------------------------------------------------------
-- File du tri : le retour à la date de repli

-- File du tri : une ligne par projet pertinent (au moins une entreprise à 2 ou plus), pas encore trié (ou report échu),
-- sans message commun actif ni envoi, dont la fenêtre est encore utile. Les signaux servent au classement côté serveur.
-- Mêmes colonnes, dans le même ordre ; une seule condition de plus (report « sans personne à joindre » visé en liasse).
create or replace view public.triage_candidates with (security_invoker = true) as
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
    -- v3.4 : un report « sans personne à joindre » visé en liasse revient à sa date de repli (fin d'enquête + 60 jours),
    -- même fenêtre close et même si le permis n'est jamais relevé (Neuchâtel, ou suivi des permis arrêté).
    or (t.decision = 'plus_tard' and t.liasse_regle = 'sans_contact' and t.snooze_until <= z.today)
  );

-- ---------------------------------------------------------------------------------------------------------------------
-- File classée : les liasses dans le même aller-retour que la file

-- File du tri avec la liasse de chaque chantier du jour non décidé (première règle vérifiée) :
--   (aucune)     : un chantier déjà travaillé (brouillon brouillon ou prêt) va toujours dans la pile ;
--   autre_metier : appel d'offres dont tous les lots CFC officiels sont du groupe 2 (bâtiment) et dont aucun ne correspond à
--                  un métier des entreprises concernées (même correspondance que lotOwnership, src/agenda/lots.ts : chiffres
--                  seuls, l'un commence par l'autre, 2 au moins). Un lot d'un autre groupe (3 : équipements d'exploitation,
--                  où Marin code 322, 324 et 325 sa ferblanterie et sa couverture) n'est pas jugé : pile ;
--   installateur : l'auteur publié est une entreprise du bâtiment ou de l'énergie (aucune réponse proposée ; le Tri le
--                  laisse dans la pile et le signale sur la carte) ;
--   sans_contact : enquête sans auteur, adresse, e-mail ni téléphone publiés.
-- Lue par day_counts (pastilles) et par le Tri : la file n'est lue qu'une fois par requête.
create view public.triage_classee with (security_invoker = true) as
select
  c.*,
  p.architect,
  p.lots_cfc,
  case
    when not coalesce(c.due_today, false) or c.decision is not null then null
    when exists (
      select 1 from public.offer_drafts od where od.project_id = c.project_id and od.status in ('brouillon', 'pret')
    ) then null
    when c.kind = 'appel_offres' and cardinality(p.lots_cfc) > 0
      and not exists (select 1 from unnest(p.lots_cfc) as l(code) where left(l.code, 1) <> '2')
      and not exists (
        select 1
        from unnest(p.lots_cfc) as lot(code)
        cross join unnest(c.company_ids) as cid(id)
        join public.companies co on co.id = cid.id
        cross join unnest(co.cfc_codes) as metier(code)
        cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
        where length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
      ) then 'autre_metier'
    when p.architect ~* '(clima|chauffage|sanitaire|charpente|couverture|ferblant|[eé]nergie|groupe e( |$)|sun energy|construction bois|installat)'
      then 'installateur'
    when c.kind = 'enquete'
      and not (c.has_email or c.has_phone or c.has_architect_address or c.has_applicant_address or c.has_architect_name)
      then 'sans_contact'
  end as liasse_regle
from public.triage_candidates c
join public.projects p on p.id = c.project_id;

revoke all on public.triage_classee from anon, authenticated;
grant select on public.triage_classee to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Les trous : content_texts, content_holes et draft_holes

-- Textes qui sortent de l'entreprise pour une sorte de brouillon (src/offers/emails.ts et docx.ts) :
--   offre            : lettre, organisation, références, pièces à joindre (item), questions (le Word ; l'objet n'est que le
--                      titre interne du fichier, le texte de l'e-mail ne part jamais) ;
--   prise_de_contact : objet, e-mail, lettre (courrier).
-- Les notes internes, missing_info, follow_up et les notes des pièces ne partent jamais. Un texte par ligne, dans l'ordre de
-- lecture. Seule liste des champs : content_holes et draft_readiness la lisent, et src/offers/holes.ts (CHAMPS_SORTANTS)
-- la recopie, test à l'appui.
create function public.content_texts(p_content jsonb, p_kind text)
returns table (ord_champ integer, champ text, indice integer, texte text)
language sql
immutable
parallel safe
set search_path = ''
as $$
  select f.ord, f.key, null::integer, p_content ->> f.key
  from (values (1, 'email_subject'), (2, 'email_body'), (3, 'cover_letter'), (4, 'approach'), (5, 'references_intro')) as f(ord, key)
  where jsonb_typeof(p_content -> f.key) = 'string'
    and f.key = any (case when p_kind = 'offre' then array['cover_letter', 'approach', 'references_intro']
                          else array['email_subject', 'email_body', 'cover_letter'] end)
  union all
  select 6, 'documents_checklist', (e.ord - 1)::integer, e.value ->> 'item'
  from jsonb_array_elements(case when p_kind = 'offre' and jsonb_typeof(p_content -> 'documents_checklist') = 'array'
    then p_content -> 'documents_checklist' else '[]'::jsonb end) with ordinality as e(value, ord)
  where jsonb_typeof(e.value -> 'item') = 'string'
  union all
  select 7, 'questions', (e.ord - 1)::integer, e.value #>> '{}'
  from jsonb_array_elements(case when p_kind = 'offre' and jsonb_typeof(p_content -> 'questions') = 'array'
    then p_content -> 'questions' else '[]'::jsonb end) with ordinality as e(value, ord)
  where jsonb_typeof(e.value) = 'string';
$$;

-- Trous « [à compléter] » des textes qui sortent : un par jeton, dans l'ordre de lecture. Le contexte (60 caractères avant le
-- jeton, coupés au dernier saut de ligne ou crochet) est pris par position : même résultat que l'expression à groupe de
-- contexte (61 trous sur 61 identiques le 2 nov.), 1,4 à 1,9 ms au lieu de 12 à 19 ms pour les 10 brouillons.
-- champ_fiche : trou qu'une valeur de la fiche d'entreprise peut remplir (prérempli, jamais remplacé sans le geste) ; signature :
-- formule de signature écrite par l'IA en fin d'e-mail ou de lettre, que l'envoi ajoute déjà (emails.ts, docx.ts) : elle se
-- retire, elle ne se remplit pas. Les deux étapes sont matérialisées : en ligne, chaque mention de pos, libelle ou contexte
-- dans le classement referait sa recherche (3 ms au lieu de 11 pour les 60 trous du 3 nov.).
create function public.content_holes(p_content jsonb, p_kind text)
returns table (champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text)
language sql
immutable
parallel safe
set search_path = ''
as $$
  with trous as materialized (
    select t.ord_champ, t.champ, t.indice, t.texte, g.n::integer as rang,
      regexp_instr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, g.n, 0, 'i') as pos,
      regexp_substr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, g.n, 'i') as jeton
    from public.content_texts(p_content, p_kind) t
    cross join lateral generate_series(1, regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')) as g(n)
  ),
  lus as materialized (
    select tr.ord_champ, tr.champ, tr.indice, tr.rang, tr.jeton,
      regexp_replace(substr(tr.texte, greatest(1, tr.pos - 60), tr.pos - greatest(1, tr.pos - 60)), '^.*[\n\[\]]', '') as contexte,
      substr(tr.texte, greatest(1, tr.pos - 80), tr.pos - greatest(1, tr.pos - 80)) as avant,
      -- regexp_match avec 'i' (substring … from est sensible à la casse : « [À COMPLÉTER : téléphone] » perdrait son libellé)
      nullif(btrim((regexp_match(tr.jeton, '^\[\s*[àaÀA]\s+compl[éeÉE]ter\s*:?\s*([^\]\n]*)', 'i'))[1]), '') as libelle
    from trous tr
  )
  select l.champ, l.indice, l.rang,
    (row_number() over (order by l.ord_champ, l.indice nulls first, l.rang))::integer,
    l.jeton, l.libelle, l.contexte,
    case
      when l.champ in ('email_body', 'cover_letter') and (
          l.libelle ~* '^signature$'
          or l.libelle ~* '(signataire|interlocuteur).*(coordonn|t[ée]l[ée]phone|e-?mail|fonction)'
          or (l.libelle is null and l.avant ~* '(salutations|cordialement)[^\n]{0,40}\n\s*$'))
        then 'signature'
      when l.libelle ~* '^(t[ée]l[ée]phone|t[ée]l\.?|num[ée]ro de t[ée]l[ée]phone)$'
        or (l.libelle is null and l.contexte ~* '((joindre|atteindre|appeler)\s+au|t[ée]l[ée]phone\s*:?|t[ée]l\.\s*:?)\s*$')
        then 'telephone'
      when l.libelle ~* '^(e-?mail|adresse e-?mail|courriel)$'
        or (l.libelle is null and l.contexte ~* '((e-?mail|courriel)\s*(à|:)?|l[''’]adresse)\s*$')
        then 'email'
      when l.libelle ~* '^(localit[ée]|localit[ée] de base)$'
        or (l.libelle is null and l.contexte ~* 'bas[ée]e?s?\s+à\s*$')
        then 'localite'
      when l.libelle ~* '^(nom du signataire|signataire)$'
        or (l.libelle is null and l.contexte ~* 'signataire\s*:?\s*$')
        then 'signataire'
    end
  from lus l
  order by 4;
$$;

-- Trous des brouillons ouverts (brouillon ou prêt), un brouillon (p_draft) ou tous : la seule source de la liste des trous,
-- de « Vos réponses rempliront {n} trous dans {m} lettres » et du mode « trou par trou ».
create function public.draft_holes(p_draft uuid default null)
returns table (draft_id uuid, company_id uuid, project_id uuid, champ text, indice integer, rang integer, ordre integer,
  jeton text, libelle text, contexte text, champ_fiche text)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.id, d.company_id, d.project_id, h.champ, h.indice, h.rang, h.ordre, h.jeton, h.libelle, h.contexte, h.champ_fiche
  from public.offer_drafts d
  cross join lateral public.content_holes(d.content, d.kind) h
  where d.status in ('brouillon', 'pret')
    and (p_draft is null or d.id = p_draft)
  order by d.id, h.ordre;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- draft_readiness : questions prêtes, lettre prête

-- Le type de retour change (4 colonnes avant sendable) : create or replace ne peut pas ajouter de colonnes. Les 9 premières
-- colonnes de v3.3 gardent leur nom, leur ordre et leur sens ; sendable reste la dernière (la 14e) et, pour une prise de
-- contact, exige aussi une lettre courrier sans trou. day_gestures et day_counts (corps en chaîne, sans dépendance
-- enregistrée) lisent la nouvelle fonction.
drop function public.draft_readiness(date, uuid);

-- Brouillons ouverts et ce qui les bloque. Trois états, calculés ici et nulle part ailleurs :
--   questions_ready : une offre dont les questions à l'adjudicateur peuvent partir (destinataire, questions sans
--                     « [à compléter] », fenêtre ouverte, aucun message commun) : la définition de v3.3 ;
--   letter_ready    : 0 trou dans ce qui sort (content_texts), lettre non vide, fenêtre ouverte, aucun message commun ; une
--                     prise de contact exige un destinataire ; une offre exige une fiche complète, car le Word écrit
--                     « [à compléter] » pour chaque renseignement vide du soumissionnaire (docx.ts, bidder.ts) ;
--   sendable        : ce que l'application laisse partir maintenant : les questions d'une offre, la lettre d'une prise de
--                     contact. Lu par l'envoi (sendSavedDraft) et par « Oui, il est parti » (markDraftSent).
-- fiche_manques : renseignements vides du tableau « Renseignements sur le soumissionnaire » du Word (offre), exactement les
-- null de bidderInfo ; 0 pour une prise de contact. d et r sont matérialisés : chaque décompte (textes, trous, message
-- commun) est fait une fois par brouillon, et non à chaque état qui le lit.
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
  holes integer,
  fiche_manques integer,
  questions_ready boolean,
  letter_ready boolean,
  sendable boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with d as materialized (
    select
      d.id,
      d.company_id,
      d.project_id,
      d.kind,
      d.content,
      nullif(btrim(coalesce(d.recipient_email, '')), '') is null as missing_recipient,
      -- Textes qui partent par e-mail (src/offers/emails.ts) : les questions d'une offre, l'objet et le texte d'une prise de contact.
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
      ) as common_message,
      -- Renseignements du soumissionnaire que le Word d'une offre écrirait « [à compléter] » (bidderInfo, docx.ts).
      case when d.kind = 'offre' then
          (co.uid_number is null)::int + (co.address is null)::int + (co.phone is null)::int + (co.email is null)::int
        + (co.website is null)::int + (co.contact_name is null)::int
        + (co.signatory_name is null and co.signatory_role is null)::int
        + (co.employees_count is null)::int + (co.founded_year is null)::int + (co.insurance_rc is null)::int
        + (co.certifications is null)::int
      else 0 end as n_fiche
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    join public.companies co on co.id = d.company_id
    where d.status in ('brouillon', 'pret')
      and (p_draft is null or d.id = p_draft)
  ),
  r as materialized (
    select
      d.*,
      -- Capitales accentuées écrites en toutes lettres : la reconnaissance ne dépend pas de la collation de la base.
      (select count(*)::int from unnest(d.texts) t cross join lateral regexp_matches(t, '\[\s*[àaÀA]\s+compl[éeÉE]ter', 'gi') m) as n_placeholders,
      case when d.kind = 'offre' then cardinality(d.texts) = 0 else cardinality(d.texts) < 2 end as is_empty,
      -- Trous de tout ce qui sort (mêmes textes que content_holes) : sum(holes) = count(*) de draft_holes().
      (select coalesce(sum(regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')), 0)::int
         from public.content_texts(d.content, d.kind) t) as n_holes,
      case
        when d.kind = 'offre' then nullif(btrim(coalesce(d.content ->> 'cover_letter', '')), '') is null
        else nullif(btrim(coalesce(d.content ->> 'email_subject', '')), '') is null
          or nullif(btrim(coalesce(d.content ->> 'email_body', '')), '') is null
      end as letter_empty
    from d
  ),
  e as (
    select
      r.*,
      r.kind = 'offre' and not r.missing_recipient and r.n_placeholders = 0 and not r.is_empty
        and r.closed_on is null and not r.common_message as q_ready,
      -- Le Word d'une offre n'a pas de destinataire : seule la prise de contact l'exige pour sa lettre.
      r.n_holes = 0 and r.n_fiche = 0 and not r.letter_empty and r.closed_on is null and not r.common_message
        and (r.kind = 'offre' or not r.missing_recipient) as l_ready
    from r
  )
  select
    e.id, e.company_id, e.project_id, e.kind, e.missing_recipient, e.n_placeholders, e.is_empty, e.closed_on, e.common_message,
    e.n_holes, e.n_fiche, e.q_ready, e.l_ready,
    case when e.kind = 'offre' then e.q_ready else e.l_ready end
  from e;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Tous les décomptes du jour en un aller-retour (pastilles du menu, icône de l'application, accueil, alerte du matin) :
-- la file du tri n'est lue qu'une fois, avec ses liasses (triage_classee), et draft_readiness une fois. « Aujourd'hui » et
-- « minuit » sont ceux de Zurich, p_today est passé par l'appelant. Les 25 clés de v3.3 gardent leur définition ; les 17
-- suivantes portent les nouveaux sens (liasses, cartes du jour, lettres et questions prêtes, trous, feuille des entreprises).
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
  -- La liasse de chaque chantier est classée une fois, et non dans chacun des quatre décomptes qui la lisent.
  file as materialized (
    select c.due_today, c.window_end, c.has_email, c.has_phone, c.has_architect_address, c.has_applicant_address, c.liasse_regle
    from public.triage_classee c
  ),
  triage as (
    select
      count(*) filter (where c.due_today) as due,
      count(*) filter (where not c.due_today) as reserve,
      count(*) filter (where c.due_today and c.window_end between p_today and p_today + 2) as closing_2d,
      count(*) filter (where c.due_today and c.window_end = p_today) as closing_today,
      count(*) filter (
        where c.due_today and (c.has_email or c.has_phone or c.has_architect_address or c.has_applicant_address)
      ) as reachable,
      -- Liasses à viser (une réponse proposée) ; les installateurs restent dans la pile, signalés sur leur carte.
      count(*) filter (where c.liasse_regle in ('autre_metier', 'sans_contact')) as en_liasse,
      count(*) filter (where c.liasse_regle = 'autre_metier') as autre_metier,
      count(*) filter (where c.liasse_regle = 'installateur') as installateur,
      count(*) filter (where c.liasse_regle = 'sans_contact') as sans_contact
    from file c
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
  readiness as materialized (
    select * from public.draft_readiness(p_today)
  ),
  drafts as (
    select
      count(*) filter (where r.sendable) as sendable,
      count(*) filter (where not r.sendable) as blocked,
      count(*) filter (where r.letter_ready) as letters_ready,
      count(*) filter (where r.questions_ready and not r.letter_ready) as questions_ready,
      -- Trous des lettres qui peuvent encore partir : une fenêtre fermée ou un message commun ne se débloquent pas en
      -- remplissant des trous.
      coalesce(sum(r.holes) filter (where r.window_closed_on is null and not r.common_message), 0) as holes,
      count(*) filter (where r.holes > 0 and r.window_closed_on is null and not r.common_message) as with_holes
    from readiness r
  ),
  -- Trous de fiche que la feuille des entreprises remplira : lettres qui peuvent encore partir, champ encore vide sur la fiche.
  -- Mêmes trous que draft_holes(), cherchés seulement dans ces lettres, et seulement pour une entreprise à qui il manque l'un
  -- des quatre champs (sinon aucun cas ci-dessous n'est vrai) : une feuille remplie ne coûte plus rien.
  fiche as (
    select count(*) as holes, count(distinct r.draft_id) as drafts
    from readiness r
    join public.offer_drafts d on d.id = r.draft_id
    join public.companies co on co.id = r.company_id
    cross join lateral public.content_holes(d.content, d.kind) h
    where r.window_closed_on is null
      and not r.common_message
      and (nullif(btrim(coalesce(co.phone, '')), '') is null or nullif(btrim(coalesce(co.email, '')), '') is null
        or nullif(btrim(coalesce(co.base_locality, '')), '') is null or nullif(btrim(coalesce(co.signatory_name, '')), '') is null)
      and case h.champ_fiche
        when 'telephone' then nullif(btrim(coalesce(co.phone, '')), '') is null
        when 'email' then nullif(btrim(coalesce(co.email, '')), '') is null
        when 'localite' then nullif(btrim(coalesce(co.base_locality, '')), '') is null
        when 'signataire' then nullif(btrim(coalesce(co.signatory_name, '')), '') is null
        when 'signature' then nullif(btrim(coalesce(co.signatory_name, '')), '') is null
          and nullif(btrim(coalesce(co.signature, '')), '') is null
        else false
      end
  ),
  contacts as (
    select
      count(*) filter (where c.status in ('pret', 'a_imprimer')) as ready,
      count(*) filter (where c.status = 'a_imprimer') as letters,
      count(*) filter (where c.status = 'envoye' and c.sent_at >= m.at) as sent_today,
      count(*) filter (where c.status in ('pret', 'a_imprimer') and ch.trous = 0) as ready_clean,
      coalesce(sum(ch.trous) filter (where c.status in ('pret', 'a_imprimer')), 0) as holes,
      count(*) filter (where c.status in ('pret', 'a_imprimer') and ch.trous > 0) as with_holes
    from public.project_contacts c
    cross join midnight m
    -- Trous des textes que ce canal envoie (sentTexts de src/contacts/content.ts) : courrier → lettre ; téléphone → script ;
    -- sinon objet et e-mail.
    cross join lateral (
      select coalesce(sum(regexp_count(x.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')), 0)::int as trous
      from (
        select c.content ->> 'cover_letter' as texte where c.channel = 'courrier'
        union all select c.content ->> 'call_script' where c.channel = 'telephone'
        union all select c.content ->> 'email_subject' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
        union all select c.content ->> 'email_body' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
      ) x
      where x.texte is not null
    ) ch
  ),
  companies as (
    select
      count(*) as active,
      -- Sens de v3.3 : 3 champs.
      count(*) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
      ) as incomplete,
      -- Feuille des entreprises : 4 champs.
      count(*) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
          or coalesce(trim(c.base_locality), '') = ''
      ) as sheet_incomplete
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
    'done_followups_sent', (select count(*) from public.follow_ups f where f.sent_at >= m.at),
    'triage_en_liasse', t.en_liasse,
    'triage_liasses', (t.autre_metier > 0)::int + (t.sans_contact > 0)::int,
    'triage_liasse_autre_metier', t.autre_metier,
    'triage_liasse_installateur', t.installateur,
    'triage_liasse_sans_contact', t.sans_contact,
    -- Décisions prises carte par carte (sans visa) : le Mètre et le lot de 20.
    'triage_decided_cards_today', (select count(*) from public.project_triage pt where pt.decided_at >= m.at and pt.liasse is null),
    'triage_closing_today', t.closing_today,
    'drafts_letters_ready', dr.letters_ready,
    'drafts_questions_ready', dr.questions_ready,
    'drafts_holes', dr.holes,
    'drafts_with_holes', dr.with_holes,
    'profile_holes', fi.holes,
    'profile_holes_drafts', fi.drafts,
    'companies_sheet_incomplete', co.sheet_incomplete,
    'contacts_ready_clean', c.ready_clean,
    'contacts_holes', c.holes,
    'contacts_with_holes', c.with_holes
  )
  from triage t, gestures g, drafts dr, contacts c, companies co, documents doc, midnight m, fiche fi;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Visa d'une liasse du Tri (« Écarter les 2 », « Plus tard pour les 76 ») : les chantiers donnés qui sont encore dans cette
-- liasse (non décidés, du jour, sans brouillon ouvert) reçoivent la même décision, le même visa (liasse) et leur annulation
-- (undo, même forme que l'annulation carte par carte de tri/actions.ts). Jamais de « Garder » en liasse ; « installateur » n'a
-- pas de réponse proposée. Un chantier décidé ou sorti de la liasse entre-temps est laissé tel quel (on conflict do nothing,
-- ou absent de triage_classee) et compté dans ignores. Le visa n'est écrit que s'il a visé au moins un chantier (clé
-- étrangère différée).
create function public.decide_liasse(p_regle text, p_project_ids uuid[], p_today date)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_liasse uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_n integer;
begin
  if p_regle is null or p_regle not in ('autre_metier', 'sans_contact') then
    raise exception 'liasse sans réponse proposée : %', coalesce(p_regle, 'nulle') using errcode = '22023';
  end if;
  if coalesce(cardinality(p_project_ids), 0) = 0 or cardinality(p_project_ids) > 300 then
    raise exception 'de 1 à 300 chantiers par visa' using errcode = '22023';
  end if;

  insert into public.project_triage (
    project_id, decision, company_ids, reason, note, snooze_until, snooze_until_permit,
    decided_by, decided_at, undo, liasse, liasse_regle
  )
  select
    c.project_id,
    case p_regle when 'autre_metier' then 'ecarter' else 'plus_tard' end,
    coalesce(c.company_ids, '{}'::uuid[]),
    case p_regle when 'autre_metier' then 'pas_notre_metier' end,
    null,
    -- Report « sans personne à joindre » : au permis délivré (Vaud, seul canton dont le permis est relevé) et au plus tard
    -- 60 jours après la fin d'enquête (jour du visa sans fin connue).
    case p_regle when 'sans_contact' then coalesce(c.inquiry_end, p_today) + 60 end,
    p_regle = 'sans_contact' and c.source = 'vd_camac',
    (select auth.uid()),
    v_at,
    jsonb_build_object(
      'projectId', c.project_id, 'previous', null, 'previousUndo', null, 'drafts', '[]'::jsonb,
      'createdContactId', null, 'shelvedContact', null, 'writtenAt', to_jsonb(v_at)
    ),
    v_liasse,
    p_regle
  from public.triage_classee c
  where c.liasse_regle = p_regle
    and c.project_id = any (p_project_ids)
  on conflict (project_id) do nothing;
  get diagnostics v_n = row_count;

  if v_n > 0 then
    insert into public.triage_visas (id, regle, n, decided_at, decided_by)
    values (v_liasse, p_regle, v_n, v_at, (select auth.uid()));
  end if;

  return jsonb_build_object(
    'liasse', case when v_n > 0 then v_liasse end,
    'n', v_n,
    'ignores', (select count(distinct x) from unnest(p_project_ids) x) - v_n,
    'decided_at', v_at
  );
end;
$$;

-- « Annuler la liasse » (registre de Projets) : retire les décisions du visa encore intactes (même visa, même heure de
-- décision ; une décision retriée carte par carte a perdu son visa, une décision rendue par « Annuler » après un retri l'a
-- retrouvé avec son heure d'origine). deja : chantiers du visa déjà retriés ou annulés un par un. Le visa reste, marqué annulé.
create function public.undo_liasse(p_liasse uuid)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  v_visa public.triage_visas;
  v_n integer;
begin
  select * into v_visa from public.triage_visas v where v.id = p_liasse for update;
  if not found then
    raise exception 'visa introuvable' using errcode = 'P0002';
  end if;

  delete from public.project_triage t
  where t.liasse = p_liasse
    and t.decided_at = v_visa.decided_at;
  get diagnostics v_n = row_count;

  update public.triage_visas set annule_at = coalesce(annule_at, now()) where id = p_liasse;

  return jsonb_build_object('n', v_n, 'deja', v_visa.n - v_n);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Projets : décomptes des quatre vues du cartouche et la page de la liste, en un aller-retour (lus aussi par la palette),
-- plus le registre : état de chaque projet (à trier, gardé, plus tard, écarté, fermé sans décision) et visas du jour.
-- Deux paramètres facultatifs en dernier : un second project_overview à côté de l'ancien rendrait l'appel ambigu, et le
-- code de v3.3, qui nomme ses arguments, appelle la nouvelle sans changement.
drop function public.project_overview(date, text, uuid, text, text, text, text, integer);

create function public.project_overview(
  p_today date,
  p_view text default 'pertinents',
  p_company uuid default null,
  p_canton text default null,
  p_kind text default null,
  p_commune text default null,
  p_q text default null,
  p_limit integer default 30,
  p_etat text default null,
  p_registre boolean default false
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
  ),
  -- La file n'est relue que pour le registre (onglets d'état de /projets) : la recherche de la palette ⌘K, qui appelle aussi
  -- cette fonction à chaque frappe, ne la paie pas (37 à 39 ms).
  file as materialized (
    select tc.project_id from public.triage_candidates tc
  ),
  etats as (
    select
      c.*,
      t.decision, t.reason, t.note, t.snooze_until, t.snooze_until_permit, t.decided_at, t.decided_by, t.liasse, t.liasse_regle,
      case
        when not (p_registre or p_etat is not null) then null
        when exists (select 1 from file f where f.project_id = c.id) then 'a_trier'
        when t.decision = 'garder' then 'gardes'
        when t.decision = 'plus_tard' then 'plus_tard'
        when t.decision = 'ecarter' then 'ecartes'
        -- Même définition que triage_missed, sur les 7 derniers jours.
        when t.project_id is null and c.relevant and c.window_end between p_today - 7 and p_today - 1
          and not exists (select 1 from public.project_contacts pc where pc.project_id = c.id and pc.status <> 'ignore')
          and not exists (select 1 from public.offer_drafts od where od.project_id = c.id and od.status = 'envoye')
          then 'fermes_sans_decision'
      end as etat
    from chosen c
    left join public.project_triage t on t.project_id = c.id
  ),
  retenus as (
    select e.* from etats e where p_etat is null or e.etat = p_etat
  )
  select jsonb_build_object(
    'counts', (select jsonb_build_object(
      'pertinents', count(*) filter (where relevant), 'ferment', count(*) filter (where closing),
      'nouveaux', count(*) filter (where fresh), 'tous', count(*)) from flagged),
    'counts_etat', case when p_registre or p_etat is not null then (select jsonb_build_object(
      'a_trier', count(*) filter (where etat = 'a_trier'),
      'gardes', count(*) filter (where etat = 'gardes'),
      'plus_tard', count(*) filter (where etat = 'plus_tard'),
      'ecartes', count(*) filter (where etat = 'ecartes'),
      'fermes_sans_decision', count(*) filter (where etat = 'fermes_sans_decision')) from etats) end,
    -- Visas du jour non annulés, avec les chantiers qui le sont encore (sans la limite de la liste).
    'visas_du_jour', case when p_registre then coalesce((
      select jsonb_agg(jsonb_build_object(
        'liasse', v.id, 'regle', v.regle, 'n', v.n,
        'restants', (select count(*) from public.project_triage t where t.liasse = v.id and t.decided_at = v.decided_at),
        'decided_at', v.decided_at, 'decided_by', v.decided_by) order by v.decided_at desc)
      from public.triage_visas v
      where v.decided_at >= (p_today::timestamp at time zone 'Europe/Zurich') and v.annule_at is null
    ), '[]'::jsonb) else '[]'::jsonb end,
    'total', (select count(*) from retenus),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'best_score', r.best_score, 'window_end', r.window_end,
        'decision', r.decision, 'reason', r.reason, 'note', r.note, 'snooze_until', r.snooze_until,
        'snooze_until_permit', r.snooze_until_permit, 'decided_at', r.decided_at, 'decided_by', r.decided_by,
        'liasse', r.liasse, 'liasse_regle', r.liasse_regle) order by r.ord)
      from (
        select r.*, row_number() over (
          order by
            case when p_etat in ('gardes', 'plus_tard', 'ecartes') then r.decided_at end desc nulls last,
            case when p_etat = 'fermes_sans_decision' then r.window_end end desc nulls last,
            case when p_etat = 'a_trier' or p_view = 'ferment' then r.window_end end asc nulls last,
            -- Avec une entreprise : ses communes prioritaires d'abord, puis par date (comme la page de v3.2).
            case when p_company is not null then r.priority end desc nulls last,
            r.published_on desc nulls last, r.created_at desc, r.id) as ord
        from retenus r
      ) r
      where r.ord <= least(greatest(p_limit, 1), 300)
    ), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Droits : l'équipe connectée et le serveur (clé de service) ; rien pour anon. lots_cfc_of est évaluée par le rôle qui
-- écrit un projet (la collecte) ; content_texts et content_holes sont lues par les fonctions security invoker de l'appelant.
-- La fonction du déclencheur ne s'appelle pas directement : le déclencheur la lance sans droit d'exécution (comme
-- quotes_sent_channel).

revoke execute on function public.project_triage_sort_du_visa() from public, anon, authenticated;
revoke execute on function public.lots_cfc_of(jsonb) from public, anon;
revoke execute on function public.content_texts(jsonb, text) from public, anon;
revoke execute on function public.content_holes(jsonb, text) from public, anon;
revoke execute on function public.draft_holes(uuid) from public, anon;
revoke execute on function public.draft_readiness(date, uuid) from public, anon;
revoke execute on function public.day_counts(date) from public, anon;
revoke execute on function public.decide_liasse(text, uuid[], date) from public, anon;
revoke execute on function public.undo_liasse(uuid) from public, anon;
revoke execute on function public.project_overview(date, text, uuid, text, text, text, text, integer, text, boolean) from public, anon;
grant execute on function public.lots_cfc_of(jsonb) to authenticated, service_role;
grant execute on function public.content_texts(jsonb, text) to authenticated, service_role;
grant execute on function public.content_holes(jsonb, text) to authenticated, service_role;
grant execute on function public.draft_holes(uuid) to authenticated, service_role;
grant execute on function public.draft_readiness(date, uuid) to authenticated, service_role;
grant execute on function public.day_counts(date) to authenticated, service_role;
grant execute on function public.decide_liasse(text, uuid[], date) to authenticated, service_role;
grant execute on function public.undo_liasse(uuid) to authenticated, service_role;
grant execute on function public.project_overview(date, text, uuid, text, text, text, text, integer, text, boolean) to authenticated, service_role;
