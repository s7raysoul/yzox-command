-- Défaire la migration 20261107100000_pour_quelle_entreprise (v3.5), en une seule transaction : retour exact aux cinq
-- fonctions de v3.4 (day_counts, day_gestures, day_stakes, triage_missed, project_overview, relevées par
-- pg_get_functiondef avant la migration) et à leurs droits, puis retrait de la migration de
-- supabase_migrations.schema_migrations.
--
-- Quand : seulement APRÈS avoir republié le code de v3.4 (docs/deploiement.md, « Défaire ») ; dans l'autre ordre, le code
-- de v3.5 envoie p_company à des signatures qui n'existent plus (PGRST202) et l'accueil tombe en erreur.
--
-- Comment : en ligne, le fichier entier dans SQL Editor de Supabase, en une seule exécution ; ou par psql, arrêté à la
-- première erreur :
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261107100000_pour_quelle_entreprise.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261107100000_pour_quelle_entreprise.sql
--
-- Aucune méta-commande psql : SQL Editor envoie tout le texte au serveur, qui les refuse. Le fichier est hors de
-- supabase/migrations, que db push lirait. Une erreur annule tout ; passé une deuxième fois, il s'arrête au premier drop et
-- ne change rien.

begin;

drop function public.day_counts(date, uuid);
drop function public.day_gestures(date, uuid);
drop function public.day_stakes(date, uuid);
drop function public.triage_missed(date, date, uuid);

-- triage_missed (v3.4)
CREATE OR REPLACE FUNCTION public.triage_missed(p_from date, p_to date)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$

;

-- day_gestures (v3.4)
CREATE OR REPLACE FUNCTION public.day_gestures(p_today date)
 RETURNS TABLE(kind text, ref text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, amount_ttc numeric, due_on date, event_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$

;

-- day_counts (v3.4)
CREATE OR REPLACE FUNCTION public.day_counts(p_today date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$

;

-- day_stakes (v3.4)
CREATE OR REPLACE FUNCTION public.day_stakes(p_today date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$

;

-- project_overview (v3.4)
CREATE OR REPLACE FUNCTION public.project_overview(p_today date, p_view text DEFAULT 'pertinents'::text, p_company uuid DEFAULT NULL::uuid, p_canton text DEFAULT NULL::text, p_kind text DEFAULT NULL::text, p_commune text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_limit integer DEFAULT 30, p_etat text DEFAULT NULL::text, p_registre boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
$function$

;

revoke execute on function public.triage_missed(date, date) from public, anon;
revoke execute on function public.day_gestures(date) from public, anon;
revoke execute on function public.day_counts(date) from public, anon;
revoke execute on function public.day_stakes(date) from public, anon;
revoke execute on function public.project_overview(date, text, uuid, text, text, text, text, integer, text, boolean) from public, anon;
grant execute on function public.triage_missed(date, date) to authenticated, service_role;
grant execute on function public.day_gestures(date) to authenticated, service_role;
grant execute on function public.day_counts(date) to authenticated, service_role;
grant execute on function public.day_stakes(date) to authenticated, service_role;
grant execute on function public.project_overview(date, text, uuid, text, text, text, text, integer, text, boolean) to authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261107100000';

commit;
