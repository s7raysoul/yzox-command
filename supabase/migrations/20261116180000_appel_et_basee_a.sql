-- Lot 4 « la lettre et l'offre » : l'appel et « basée à » (16.11.2026, essais du designer à l'écran).
--
--   1. Une lettre par téléphone : rien d'écrit ne part (le patron lit l'aide-mémoire et appelle). Ses passages restent
--      listés (bloque = 'appel'), mais holes_depart et placeholders valent 0 ; elle est prête avec le téléphone du
--      destinataire, l'enquête ouverte et sans message commun (ce que vérifie noterAppel), son texte vide ou non.
--      lettres_et_offres : relire_sorte (« appel » : Appel à préparer, ou « lettre ») pour la famille lettres_a_relire ; une
--      lettre par téléphone sans texte ne dit plus « texte » dans manque.
--   2. « basée à » (établie, installée) ne relie le trou à la localité de l'entreprise qu'en tête de phrase (« Entreprise
--      de carrelage basée à », « Basée à ») ou après « nous sommes » ; « L'entreprise générale basée à », « Votre
--      entreprise basée à », « Une entreprise concurrente basée à » : sans lien.
--
-- Aucune donnée n'est écrite. Défaire : docs/defaire/20261116180000_appel_et_basee_a.sql.

CREATE OR REPLACE FUNCTION public.content_holes(p_content jsonb, p_kind text, p_canal text DEFAULT NULL::text)
 RETURNS TABLE(champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text, bloque text)
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  with trous as materialized (
    select t.ord_champ, t.champ, t.indice, t.texte, g.n::integer as rang,
      regexp_instr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', 1, g.n, 0, 'i') as pos,
      regexp_substr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', 1, g.n, 'i') as jeton,
      -- La fin de la dernière formule de politesse (0 : aucune).
      case when regexp_count(t.texte, '(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 1, 'i') > 0
        then regexp_instr(t.texte, '(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 1,
               regexp_count(t.texte, '(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 1, 'i'), 1, 'i')
        else 0 end as fin_politesse,
      -- La fin de la ligne d'objet d'une lettre : la fin de sa première ligne, ou la formule d'appel si elle vient avant.
      case when t.champ = 'cover_letter' and t.texte ~* '^\s*objet\s*:' then least(
          coalesce(nullif(strpos(t.texte, E'\n'), 0), length(t.texte) + 1),
          coalesce(nullif(regexp_instr(t.texte, '\m(madame|monsieur|mesdames|messieurs|bonjour|bonsoir|ch[èe]re?s?)\M[^,\n.]{0,60},', 1, 1, 0, 'i'), 0), length(t.texte) + 1))
        else 0 end as fin_objet
    from public.content_texts(p_content, p_kind, p_canal) t
    cross join lateral generate_series(1, regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', 1, 'i')) as g(n)
  ),
  lus as materialized (
    select tr.ord_champ, tr.champ, tr.indice, tr.rang, tr.jeton,
      regexp_replace(substr(tr.texte, greatest(1, tr.pos - 60), tr.pos - greatest(1, tr.pos - 60)), '^.*[\n\[\]]', '') as contexte,
      substr(tr.texte, greatest(1, tr.pos - 80), tr.pos - greatest(1, tr.pos - 80)) as avant,
      -- La phrase qui mène au trou (depuis la dernière fin de phrase ou de ligne, sur 160 caractères au plus), sans les
      -- autres trous (le libellé d'un trou voisin, « téléphone de l'entreprise », n'est pas un signe).
      regexp_replace(regexp_replace(substr(tr.texte, greatest(1, tr.pos - 160), tr.pos - greatest(1, tr.pos - 160)), '^.*([.!?]\s|\n)', ''),
        '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', '…', 'gi') as phrase,
      -- regexp_match avec 'i' (substring … from est sensible à la casse : « [À COMPLÉTER : téléphone] » perdrait son libellé)
      -- 20261116160000 : le libellé est ce que le crochet contient, sans « à compléter » (devant, ou derrière : « [e-mail à
      -- compléter] », « [Nom, fonction, téléphone – à compléter] »).
      nullif(btrim(regexp_replace(regexp_replace(regexp_replace(tr.jeton, '^\[|\]$', '', 'g'),
        '^\s*[àaÀA]\s+compl[éeÉE]ter\s*:?', '', 'i'), '\s*[-–—:,(]?\s*[àaÀA]\s+compl[éeÉE]ter\s*\)?\s*$', '', 'i')), '') as libelle,
      case
        when tr.champ = 'email_subject' then 'objet'
        when tr.champ = 'cover_letter' and tr.fin_objet > 0 and tr.pos < tr.fin_objet then 'objet'
        when tr.champ in ('email_body', 'cover_letter') and tr.fin_politesse > 0 and tr.pos > tr.fin_politesse
          and not exists (select 1 where regexp_instr(tr.texte, '(^|\n)\s*p\.?\s*-?\s*s\.?\s*[:.\-–]', tr.fin_politesse, 1, 0, 'i') between 1 and tr.pos)
          then 'signature'
        else 'corps'
      end as zone
    from trous tr
  ),
  -- libre : la signature, ou le corps quand la phrase dit l'entreprise.
  jugés as (
    select l.*,
      l.zone = 'signature' or (l.zone = 'corps' and l.phrase ~* (
        -- 20261116180000 : « basée à » ne parle de l'entreprise qu'en tête de phrase (« Entreprise de carrelage basée à »,
        -- « Basée à ») ou après « nous sommes » ; « L'entreprise générale basée à », « Votre entreprise basée à » : non.
        '^\s*(entreprise|soci[ée]t[ée]|atelier|bureau)\M[^.!?]{0,80}\m(bas[ée]e?s?|[ée]tablie?s?|install[ée]e?s?)\s+à'
        || '|^\s*(bas[ée]e?s?|[ée]tablie?s?|install[ée]e?s?)\s+à'
        || '|\mnous\s+sommes\M[^.!?]{0,80}\m(bas[ée]e?s?|[ée]tablie?s?|install[ée]e?s?)\s+à'
        || '|\mnotre\s+(entreprise|soci[ée]t[ée]|bureau|atelier|adresse|num[ée]ro|t[ée]l[ée]phone|e-?mail|courriel|si[èe]ge|direction)\M'
        || '|\mnos\s+(coordonn[ée]es|bureaux|locaux)\M'
        || '|\mnous\s+(joindre|contacter|[ée]crire|atteindre|appeler|trouver)\M'
        || '|\m(contactez|[ée]crivez|appelez|joignez)-nous\M'
        || '|\mpouvons\s+[êe]tre\s+(joint|atteint|contact[ée])e?s?\M|\msommes\s+(joignables|atteignables)\M'
        -- 20261116160000 : « Nous restons (volontiers) à votre disposition … au […] ».
        || '|\mnous\s+(restons|sommes|tenons|demeurons)\M[^.]{0,30}\m[àa]\s+votre\s+disposition\M'
        || '|\mde\s+l[''’]entreprise\M')) as libre
    from lus l
  )
  select l.champ, l.indice, l.rang,
    (row_number() over (order by l.ord_champ, l.indice nulls first, l.rang))::integer,
    l.jeton, l.libelle, l.contexte,
    case
      when l.zone = 'objet' then null
      when l.champ in ('email_body', 'cover_letter') and (
          l.libelle ~* '^signature$'
          or l.libelle ~* '(signataire|interlocuteur).*(coordonn|t[ée]l[ée]phone|e-?mail|fonction)'
          or (l.libelle is null and l.avant ~* '(salutations|cordialement)[^\n]{0,40}\n\s*$'))
        then 'signature'
      when l.libelle ~* '^t[ée]l[ée]phone de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(t[ée]l[ée]phone|t[ée]l\.?|num[ée]ro de t[ée]l[ée]phone)$')
        or (l.libre and l.libelle is null and l.contexte ~* '((joindre|atteindre|appeler)\s+au|t[ée]l[ée]phone\s*:?|t[ée]l\.\s*:?)\s*$')
        then 'telephone'
      when l.libelle ~* '^e-?mail de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(e-?mail|adresse e-?mail|courriel)$')
        or (l.libre and l.libelle is null and l.contexte !~* '(situ[ée]e?s?|sise?s?)\s+à\s+l[''’]adresse\s*$'
            and (l.contexte ~* '(e-?mail|courriel)\s*(à|:)?\s*$' or l.contexte ~* 'l[''’]adresse\s*$'))
        then 'email'
      when l.libelle ~* '^localit[ée] de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(localit[ée]|localit[ée] de base|ville)$')
        or (l.libre and l.libelle is null and l.contexte ~* '(bas[ée]e?s?|[ée]tablie?s?)\s+à\s*$')
        then 'localite'
      when l.libelle ~* '^(nom du signataire|signataire)$'
        or (l.libre and l.libelle is null and l.contexte ~* 'signataire\s*:?\s*$')
        then 'signataire'
      when l.libelle ~* '^(raison sociale|raison sociale de l[''’]entreprise|nom de l[''’]entreprise)$'
        or (l.zone = 'signature' and l.libelle ~* '^(nom de la soci[ée]t[ée]|d[ée]nomination)$')
        then 'raison_sociale'
      when l.libelle ~* '^(adresse de l[''’]entreprise|adresse postale de l[''’]entreprise|localit[ée] et adresse de l[''’]entreprise)$'
        or (l.libre and l.libelle ~* '^(adresse|adresse postale|localit[ée] et adresse)$')
        then 'adresse'
      when l.libelle ~* '^(npa|code postal|num[ée]ro postal|npa et localit[ée]|code postal et localit[ée]|num[ée]ro postal et localit[ée]) de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(npa|code postal|num[ée]ro postal|npa et localit[ée]|code postal et localit[ée]|num[ée]ro postal et localit[ée])$')
        then 'npa_localite'
      when l.libelle ~* '^(fonction du signataire|titre du signataire)$'
        or (l.libre and l.libelle ~* '^fonction$')
        then 'fonction'
    end,
    l.zone,
    -- 20261116160000 : ce que le passage empêche. Prise de contact : depart (ce qui part par le canal choisi : l'objet et
    -- le texte de l'e-mail, ou la lettre par la poste, ou le texte d'un appel), impression (la lettre Word d'une lettre
    -- qui part par e-mail). Offre : questions (l'e-mail des questions, et le dossier), dossier (le Word de l'offre).
    case
      when p_kind = 'offre' then case when l.champ = 'questions' then 'questions' else 'dossier' end
      -- 20261116180000 : par téléphone, rien d'écrit ne part : le texte aide l'appel, il ne le retient pas.
      when p_canal = 'telephone' then 'appel'
      when p_canal = 'courrier' or l.champ in ('email_subject', 'email_body') then 'depart'
      else 'impression'
    end
  from jugés l
  order by 4;
$function$;

CREATE OR REPLACE FUNCTION public.draft_readiness(p_today date, p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, kind text, missing_recipient boolean, placeholders integer, empty_text boolean, window_closed_on date, common_message boolean, holes integer, fiche_manques integer, questions_ready boolean, letter_ready boolean, sendable boolean, holes_depart integer, holes_lettre integer)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with d as materialized (
    select
      d.id,
      d.company_id,
      d.project_id,
      d.kind,
      d.content,
      d.channel,
      -- 20261115250000 : le destinataire selon le canal de la lettre (20261115230000), comme pour un message commun
      -- (joignable, chantiers_rail) : e-mail, l'adresse e-mail ; courrier, un nom et une adresse postale avec un NPA ;
      -- téléphone, un numéro. Sans canal (lettres d'avant, offres) : l'adresse e-mail, comme avant.
      case d.channel
        when 'courrier' then nullif(btrim(coalesce(d.recipient_name, '')), '') is null
          or coalesce(d.recipient_address, '') !~ '[1-9][0-9]{3}'
        when 'telephone' then nullif(btrim(coalesce(d.recipient_phone, '')), '') is null
        else nullif(btrim(coalesce(d.recipient_email, '')), '') is null
      end as missing_recipient,
      -- Textes qui partent par e-mail (src/offers/emails.ts) : les questions d'une offre, l'objet et le texte d'une prise de contact.
      case
        when d.kind = 'offre' then coalesce(
          (select array_agg(q) from jsonb_array_elements_text(
             case when jsonb_typeof(d.content -> 'questions') = 'array' then d.content -> 'questions' else '[]'::jsonb end) q
           where btrim(q) <> ''),
          '{}'::text[])
        -- 20261115270000 : selon le canal. Courrier : la lettre seule ; téléphone : le texte de l'e-mail (ce qui se dit).
        when d.channel = 'courrier' then array_remove(array[nullif(btrim(d.content ->> 'cover_letter'), '')], null)
        when d.channel = 'telephone' then array_remove(array[nullif(btrim(d.content ->> 'email_body'), '')], null)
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
      -- 20261116100000 : une offre déposée n'a plus rien à faire pour partir.
      and d.depose_le is null
      and (p_draft is null or d.id = p_draft)
  ),
  r as materialized (
    select
      d.*,
      -- Capitales accentuées écrites en toutes lettres : la reconnaissance ne dépend pas de la collation de la base.
      -- 20261116160000 : tout crochet qui reste (même motif que content_holes).
      (select coalesce(sum(regexp_count(t, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', 1, 'i')), 0)::int from unnest(d.texts) t where d.channel is distinct from 'telephone') as n_placeholders,
      case when d.kind = 'offre' or d.channel in ('courrier', 'telephone') then cardinality(d.texts) = 0 else cardinality(d.texts) < 2 end as is_empty,
      -- Trous de tout ce qui sort (mêmes textes que content_holes) : sum(holes) = count(*) de draft_holes().
      (select coalesce(sum(regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', 1, 'i')), 0)::int
         from public.content_texts(d.content, d.kind, d.channel) t) as n_holes,
      -- 20261116160000 : ceux qui empêchent le départ par le canal choisi (bloque depart, questions ou dossier de
      -- content_holes) : une prise de contact par e-mail ou sans canal, l'objet et le texte de l'e-mail (la lettre Word ne
      -- bloque que l'impression) ; une offre, tous.
      (select coalesce(sum(regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', 1, 'i')), 0)::int
         from public.content_texts(d.content, d.kind, d.channel) t
         -- 20261116180000 : par téléphone, rien.
         where d.kind = 'offre' or d.channel = 'courrier'
           or (d.channel is distinct from 'telephone' and t.champ in ('email_subject', 'email_body'))) as n_holes_depart,
      -- Ceux de la lettre (lettre Word d'une prise de contact, lettre d'accompagnement d'une offre).
      (select coalesce(sum(regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?|\[(?!\s*(?:essai|sic|\d+(?:\s*[,;–-]\s*\d+)*)\s*\])[^\[\]\n]{0,200}\]', 1, 'i')), 0)::int
         from public.content_texts(d.content, d.kind, d.channel) t where t.champ = 'cover_letter') as n_holes_lettre,
      case
        when d.kind = 'offre' or d.channel = 'courrier' then nullif(btrim(coalesce(d.content ->> 'cover_letter', '')), '') is null
        when d.channel = 'telephone' then nullif(btrim(coalesce(d.content ->> 'email_body', '')), '') is null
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
      -- 20261116180000 : un appel est prêt avec le téléphone du destinataire, l'enquête ouverte et sans message commun (comme
      -- noterAppel) : son texte, vide ou à compléter, ne le retient pas.
      r.n_holes_depart = 0 and r.n_fiche = 0 and (not r.letter_empty or r.channel = 'telephone') and r.closed_on is null and not r.common_message
        and (r.kind = 'offre' or not r.missing_recipient) as l_ready
    from r
  )
  select
    e.id, e.company_id, e.project_id, e.kind, e.missing_recipient, e.n_placeholders, e.is_empty, e.closed_on, e.common_message,
    e.n_holes, e.n_fiche, e.q_ready, e.l_ready,
    case when e.kind = 'offre' then e.q_ready else e.l_ready end,
    e.n_holes_depart, e.n_holes_lettre
  from e;
$function$;

drop function public.lettres_et_offres(uuid[]);
CREATE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text)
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
      case when rd.empty_text and d.channel is distinct from 'telephone' then 'texte' end,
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
    bo.raison,
    -- 20261116180000 : « Appel à préparer » (une lettre par téléphone) ou une lettre à relire.
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end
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
