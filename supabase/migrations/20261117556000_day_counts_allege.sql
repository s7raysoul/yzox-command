-- day_counts ne calcule plus que ce qui est lu (20261117556000). Les nombres du jour (la pastille de l'icône, « Aussi à
-- faire » sur Aujourd'hui, l'alerte et le mot du matin) ne changent pas : les 17 clés que la v4 lit rendent exactement les
-- mêmes valeurs. Les 27 autres partent, avec tout le calcul qui ne servait qu'à elles. Aucune donnée touchée ; même
-- signature, mêmes droits (public.day_counts(date, uuid), jsonb ; l'équipe et la clé de service).
--
-- Gardées (17, et « toutes » avec une entreprise : 18) : g_client, g_signe, g_relu, g_suivi, g_sans_suite,
-- g_part_non_envoyee, g_devis_pret, g_offre_gardee, g_rappel_devis, lettres_a_relancer, drafts_letters_ready,
-- drafts_questions_ready, documents_expiring, contacts_ready_clean, companies_sheet_incomplete, ready_contacts,
-- letters_to_post.
--
-- Retirées (27), vérifiées clé par clé par le développeur sur la v4 (refonte-v4 46be6e24) :
--   - plus lues : triage_due, triage_en_liasse, triage_liasses, triage_decided_cards_today, triage_closing_today,
--     triage_reserve, triage_closing_2d, triage_missed_yesterday, triage_reachable, triage_decided_today,
--     triage_liasse_autre_metier, triage_liasse_installateur, triage_liasse_sans_contact, drafts_sendable, drafts_blocked,
--     drafts_holes, drafts_with_holes, contacts_holes, companies_active, companies_incomplete, done_contacts_sent,
--     done_quotes_sent, done_followups_sent ;
--   - plus montrées (quatre lignes de code retirées dans le même lot) : contacts_with_holes, profile_holes,
--     profile_holes_drafts, followups_to_validate.
-- L'application tolère une clé absente (elle vaut 0 ; lettres_a_relancer absente : pas de ligne).
--
-- Le calcul qui part avec elles : la file de l'ancien Tri (triage_classee, triage_candidates, project_matches,
-- architect_overview), les décisions du jour (project_triage, project_matches pour l'entreprise), les trous de fiche
-- (content_holes sur tous les brouillons), les relances à valider et envoyées, les devis envoyés, triage_missed, et la somme
-- des trous des lettres. Reste : day_gestures (les gestes g_*), draft_readiness (lettres et questions prêtes),
-- lettres_a_relancer_du_jour, les messages communs, les attestations, les fiches des entreprises.
--
-- Défaire : docs/defaire/20261117556000_day_counts_allege.sql (remet la définition de 20261117550000, les 44 clés).

CREATE OR REPLACE FUNCTION public.day_counts(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  -- Portées : toutes les entreprises (x nul), puis l'entreprise choisie s'il y en a une.
  with portees as (
    select null::uuid as x
    union all
    select p_company where p_company is not null
  ),
  gestes as materialized (
    select g.kind, g.company_ids from public.day_gestures(p_today) g
  ),
  gestures as (
    select
      po.x,
      count(*) filter (where g.kind = 'client') as client,
      count(*) filter (where g.kind = 'signe') as signe,
      count(*) filter (where g.kind = 'relu') as relu,
      count(*) filter (where g.kind = 'suivi') as suivi,
      count(*) filter (where g.kind = 'sans_suite') as sans_suite,
      count(*) filter (where g.kind = 'rappel_devis') as rappel_devis,
      count(*) filter (where g.kind = 'part_non_envoyee') as part_non_envoyee,
      count(*) filter (where g.kind = 'devis_pret') as devis_pret,
      count(*) filter (where g.kind = 'offre_gardee') as offre_gardee
    from portees po
    left join gestes g on po.x is null or po.x = any (g.company_ids)
    group by po.x
  ),
  -- Lettres et questions prêtes à partir (l'état de chaque lettre, draft_readiness).
  readiness as materialized (
    select r.company_id, r.letter_ready, r.questions_ready from public.draft_readiness(p_today) r
  ),
  drafts as (
    select
      po.x,
      count(*) filter (where r.letter_ready) as letters_ready,
      count(*) filter (where r.questions_ready and not r.letter_ready) as questions_ready
    from portees po
    left join readiness r on po.x is null or r.company_id = po.x
    group by po.x
  ),
  -- Messages communs prêts et trous des textes que leur canal envoie (sentTexts de src/contacts/content.ts) : la lettre pour
  -- le courrier, le script pour le téléphone, sinon l'objet et l'e-mail.
  messages as materialized (
    select c.status, c.company_ids, ch.trous
    from public.project_contacts c
    cross join lateral (
      select coalesce(sum((select least(count(*), 200) from regexp_matches(x.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as y(m) where not ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*$' or (right(y.m[1], 1) = ']' and ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*essai\s*$' or (y.m[2] = '(' and (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter')))))), 0)::int as trous
      from (
        select c.content ->> 'cover_letter' as texte where c.channel = 'courrier'
        union all select c.content ->> 'call_script' where c.channel = 'telephone'
        union all select c.content ->> 'email_subject' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
        union all select c.content ->> 'email_body' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
      ) x
      where x.texte is not null
    ) ch
    where c.status in ('pret', 'a_imprimer')
  ),
  contacts as (
    select
      po.x,
      count(c.status) as ready,
      count(c.status) filter (where c.status = 'a_imprimer') as letters,
      count(c.status) filter (where c.trous = 0) as ready_clean
    from portees po
    left join messages c on po.x is null or po.x = any (c.company_ids)
    group by po.x
  ),
  -- Feuille des entreprises : 4 champs.
  companies as (
    select
      po.x,
      count(c.id) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
          or coalesce(trim(c.base_locality), '') = ''
      ) as sheet_incomplete
    from portees po
    left join public.companies c on c.is_active and (po.x is null or c.id = po.x)
    group by po.x
  ),
  -- Même règle que src/documents/expiring.ts : un document remplacé par un plus récent du même type n'est plus signalé.
  documents as (
    select po.x, count(d.id) as expiring
    from portees po
    left join public.company_documents d
      on (po.x is null or d.company_id = po.x)
      and d.expires_on <= p_today + 30
      and (
        d.doc_type = 'autre'
        or not exists (
          select 1
          from public.company_documents n
          where n.company_id = d.company_id and n.doc_type = d.doc_type and n.expires_on > d.expires_on
        )
      )
    group by po.x
  ),
  -- 20261117530000 : la famille « à relancer » de « Vos lettres et offres » : une seule lecture (lettres_a_relancer_du_jour),
  -- null si elle a échoué.
  lar as materialized (
    select public.lettres_a_relancer_du_jour(p_company) as j
  ),
  a_relancer as (
    select po.x, case when po.x is null then (lar.j ->> 'toutes')::integer else (lar.j ->> 'entreprise')::integer end as n
    from portees po cross join lar
  ),
  objets as (
    select po.x, jsonb_build_object(
      'ready_contacts', c.ready,
      'letters_to_post', c.letters,
      'documents_expiring', doc.expiring,
      'g_client', g.client,
      'g_signe', g.signe,
      'g_relu', g.relu,
      'g_suivi', g.suivi,
      'g_sans_suite', g.sans_suite,
      -- 20261117550000 : le rappel d'un mois d'un devis après « Ne pas relancer ».
      'g_rappel_devis', g.rappel_devis,
      'g_part_non_envoyee', g.part_non_envoyee,
      'g_devis_pret', g.devis_pret,
      'g_offre_gardee', g.offre_gardee,
      'drafts_letters_ready', dr.letters_ready,
      'drafts_questions_ready', dr.questions_ready,
      'companies_sheet_incomplete', co.sheet_incomplete,
      'contacts_ready_clean', c.ready_clean,
      'lettres_a_relancer', ar.n
    ) as o
    from portees po
    join gestures g on g.x is not distinct from po.x
    join drafts dr on dr.x is not distinct from po.x
    join contacts c on c.x is not distinct from po.x
    join companies co on co.x is not distinct from po.x
    join documents doc on doc.x is not distinct from po.x
    join a_relancer ar on ar.x is not distinct from po.x
  )
  select case
    when p_company is null then (select o.o from objets o where o.x is null)
    else (select o.o from objets o where o.x = p_company) || jsonb_build_object('toutes', (select o.o from objets o where o.x is null))
  end;
$function$;
