-- L'état des lettres plus léger (20261118200000) : draft_readiness rend les mêmes lignes, au caractère près, avec trois à
-- quatre fois moins de calcul. Elle est lue par day_counts (à chaque page), lettres_et_offres, le rail des chantiers et
-- day_gestures. Mesuré sur une copie de la production (2 680 avis, 488 lettres ; réglages du serveur de production :
-- work_mem 2 184 ko, un processus parallèle, jit coupé) : day_counts 20 192 → 5 774 pages, 72 → 31 ms.
--
-- 1. Le texte de chaque lettre (offer_drafts.content, plus de 2 ko : rangé à part et compressé) était relu et décompressé à
--    chaque accès, une vingtaine de fois par lettre (41 pages par lettre). Il est lu une seule fois, en une copie en mémoire
--    (pour un objet JSON, content || '{}' rend le même objet ; tout autre type reste tel quel).
-- 2. Les passages à compléter se comptaient avec le motif (\[[^\[\]\n]{0,200}\]?)(\(?), dont la borne {0,200} rend le moteur
--    d'expressions régulières cinq fois plus lent. Quand aucune suite de caractères après un crochet ne dépasse 200 (cas de
--    tous les textes sauf 16 en production), le motif sans borne trouve exactement les mêmes passages : il sert alors ;
--    sinon, le motif d'avant, inchangé.
--
-- Même signature, mêmes droits. Défaire : docs/defaire/20261118200000_draft_readiness_leger.sql.

CREATE OR REPLACE FUNCTION public.draft_readiness(p_today date, p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, kind text, missing_recipient boolean, placeholders integer, empty_text boolean, window_closed_on date, common_message boolean, holes integer, fiche_manques integer, questions_ready boolean, letter_ready boolean, sendable boolean, holes_depart integer, holes_lettre integer, carte_manques text[])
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
      -- 20261118200000 : le texte de la lettre lu une seule fois (contenu, une copie en mémoire) : chaque accès à
      -- offer_drafts.content le relisait et le décompressait (environ 20 fois par lettre).
      d.contenu as content,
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
             case when jsonb_typeof(d.contenu -> 'questions') = 'array' then d.contenu -> 'questions' else '[]'::jsonb end) q
           where btrim(q) <> ''),
          '{}'::text[])
        -- 20261115270000 : selon le canal. Courrier : la lettre seule ; téléphone : le texte de l'e-mail (ce qui se dit).
        when d.channel = 'courrier' then array_remove(array[nullif(btrim(d.contenu ->> 'cover_letter'), '')], null)
        when d.channel = 'telephone' then array_remove(array[nullif(btrim(d.contenu ->> 'email_body'), '')], null)
        else array_remove(array[nullif(btrim(d.contenu ->> 'email_subject'), ''), nullif(btrim(d.contenu ->> 'email_body'), '')], null)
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
      else 0 end as n_fiche,
      -- 20261116220000 : ce qui manque à la carte de l'entreprise pour une lettre (prise de contact) par ce canal, dans les mots
      -- de l'écran (manquesPourLeDepart, src/companies/carte-depart.ts) : par la poste, l'adresse (rue, numéro postal et
      -- localité), un téléphone ou un e-mail, le signataire et sa fonction ; par e-mail (ou sans canal), le signataire, sa
      -- fonction, le téléphone et l'e-mail ; par téléphone, rien.
      case
        when d.kind <> 'prise_de_contact' or d.channel = 'telephone' then '{}'::text[]
        when d.channel = 'courrier' then array_remove(array[
          case when ca.rue is null and ca.npa is null then 'l''adresse' when ca.rue is null then 'la rue de l''adresse'
               when ca.npa is null then 'le numéro postal et la localité' end,
          case when coalesce(btrim(co.phone, ' '), '') = '' and coalesce(btrim(co.email, ' '), '') = '' then 'un téléphone ou un e-mail' end,
          case when coalesce(btrim(co.signatory_name, ' '), '') = '' then 'le signataire' end,
          case when coalesce(btrim(co.signatory_role, ' '), '') = '' then 'la fonction du signataire' end], null)
        else array_remove(array[
          case when coalesce(btrim(co.signatory_name, ' '), '') = '' then 'le signataire' end,
          case when coalesce(btrim(co.signatory_role, ' '), '') = '' then 'la fonction du signataire' end,
          case when coalesce(btrim(co.phone, ' '), '') = '' then 'le téléphone' end,
          case when coalesce(btrim(co.email, ' '), '') = '' then 'l''e-mail' end], null)
      end as carte_manques
    from (
      select d0.*,
        case jsonb_typeof(d0.content) when 'object' then d0.content || '{}'::jsonb else d0.content end as contenu
      from public.offer_drafts d0
      where d0.status in ('brouillon', 'pret') and d0.depose_le is null and (p_draft is null or d0.id = p_draft)
      offset 0
    ) d
    join public.projects p on p.id = d.project_id
    join public.companies co on co.id = d.company_id
    -- L'adresse de la carte découpée comme decouperAdresse : la dernière ligne (ou partie après une virgule) « NPA localité »,
    -- le reste est la rue.
    cross join lateral (
      select case when x.l[cardinality(x.l)] ~* '^(CH-)?[1-9][0-9]{3}\s+\S' then nullif(array_to_string(x.l[1:cardinality(x.l) - 1], ', '), '')
                  else nullif(array_to_string(x.l, ', '), '') end as rue,
             case when x.l[cardinality(x.l)] ~* '^(CH-)?[1-9][0-9]{3}\s+\S' then x.l[cardinality(x.l)] end as npa
      from (select coalesce(array(select btrim(p) from regexp_split_to_table(coalesce(co.address, ''), '[\n,]') as p where btrim(p) <> ''), '{}') as l) x
    ) ca
    where d.status in ('brouillon', 'pret')
      -- 20261116100000 : une offre déposée n'a plus rien à faire pour partir.
      and d.depose_le is null
      and (p_draft is null or d.id = p_draft)
  ),
  r as materialized (
    select
      d.*,
      -- 20261116190000 : les passages comptés en une seule passe (même motif et mêmes exceptions que content_holes).
      c.n_placeholders, c.n_holes, c.n_holes_depart, c.n_holes_lettre,
      case when d.kind = 'offre' or d.channel in ('courrier', 'telephone') then cardinality(d.texts) = 0 else cardinality(d.texts) < 2 end as is_empty,
      case
        when d.kind = 'offre' or d.channel = 'courrier' then nullif(btrim(coalesce(d.content ->> 'cover_letter', '')), '') is null
        when d.channel = 'telephone' then nullif(btrim(coalesce(d.content ->> 'email_body', '')), '') is null
        else nullif(btrim(coalesce(d.content ->> 'email_subject', '')), '') is null
          or nullif(btrim(coalesce(d.content ->> 'email_body', '')), '') is null
      end as letter_empty
    from d
    cross join lateral (
      select
        -- Ceux des textes envoyés par e-mail (les questions d'une offre, la lettre par la poste, l'objet et le texte de l'e-mail).
        -- 20261116200000 : 200 passages par texte au plus (comme content_holes ; tout le texte est lu).
        (coalesce(sum(p.n) filter (where (d.kind = 'offre' and p.champ = 'questions') or (d.kind <> 'offre' and d.channel = 'courrier')
          or (d.kind <> 'offre' and d.channel is distinct from 'courrier' and d.channel is distinct from 'telephone' and p.champ in ('email_subject', 'email_body'))), 0))::int as n_placeholders,
        -- Tous : sum(holes) = count(*) de draft_holes().
        coalesce(sum(p.n), 0)::int as n_holes,
        -- Ceux qui empêchent le départ par le canal choisi (bloque depart, questions ou dossier) ; par téléphone, aucun.
        (coalesce(sum(p.n) filter (where d.kind = 'offre' or d.channel = 'courrier'
          or (d.channel is distinct from 'telephone' and p.champ in ('email_subject', 'email_body'))), 0))::int as n_holes_depart,
        (coalesce(sum(p.n) filter (where p.champ = 'cover_letter'), 0))::int as n_holes_lettre
      from (
        select t.champ, least(count(*), 200) as n from public.content_texts(d.content, d.kind, d.channel) t
        -- 20261118200000 : la plus longue suite de caractères après un crochet ; jusqu'à 200, le motif sans borne trouve
        -- exactement les mêmes passages que le motif borné {0,200}, cinq fois plus lent : il ne sert plus qu'aux textes qui ont
        -- une suite plus longue.
        cross join lateral (
          select max(length(y.m[1])) as plus_longue from regexp_matches(t.texte, '\[([^\[\]\n]*)', 'g') as y(m)
        ) lg
        cross join lateral (
          select z.m from regexp_matches(t.texte, '(\[[^\[\]\n]*\]?)(\(?)', 'g') as z(m) where lg.plus_longue <= 200
          union all
          select z.m from regexp_matches(t.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as z(m) where lg.plus_longue > 200
        ) as x(m)
        where strpos(t.texte, '[') > 0 and not ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*$' or (right(x.m[1], 1) = ']' and ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*essai\s*$' or (x.m[2] = '(' and (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter'))))
        group by t.champ, t.indice
      ) p
    ) c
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
        and (r.kind = 'offre' or not r.missing_recipient)
        -- 20261116220000 : la carte de l'entreprise a ce qu'il faut pour l'en-tête et la signature par ce canal.
        and cardinality(r.carte_manques) = 0 as l_ready
    from r
  )
  select
    e.id, e.company_id, e.project_id, e.kind, e.missing_recipient, e.n_placeholders, e.is_empty, e.closed_on, e.common_message,
    e.n_holes, e.n_fiche, e.q_ready, e.l_ready,
    case when e.kind = 'offre' then e.q_ready else e.l_ready end,
    e.n_holes_depart, e.n_holes_lettre, e.carte_manques
  from e;
$function$;
