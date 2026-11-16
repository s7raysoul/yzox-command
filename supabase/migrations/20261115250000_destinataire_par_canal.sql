-- Le destinataire d'une lettre selon son canal (demande du développeur, lettres par la poste). Depuis 20261115230000, une
-- lettre (offer_drafts) peut partir par e-mail, par courrier ou par téléphone ; draft_readiness ne regardait que l'adresse
-- e-mail : une lettre par courrier ou par téléphone y était « sans destinataire », et tout ce qui la lit le comptait
-- incomplet (le rail : blocage sans_destinataire, manque_destinataire, en attente d'informations, à relire ; day_counts et
-- day_gestures : drafts_sendable, drafts_blocked et ce qui en découle).
--
-- Une lettre a un destinataire quand son canal a de quoi partir : email, recipient_email ; courrier, recipient_name et
-- recipient_address avec un NPA (la même règle que pour un message commun, « joignable » dans chantiers_rail) ; telephone,
-- recipient_phone. Sans canal (lettres d'avant, offres) : la règle d'avant, inchangée (recipient_email).
--
-- draft_readiness est remplacée à signature et colonnes égales ; seule l'expression de missing_recipient change. Le rail,
-- day_counts et day_gestures la lisent : ils suivent sans changer. Aucune donnée n'est réécrite ; une lettre sans canal
-- garde exactement son état.
--
-- Défaire : docs/defaire/20261115250000_destinataire_par_canal.sql (avant 20261115240000).

CREATE OR REPLACE FUNCTION public.draft_readiness(p_today date, p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, kind text, missing_recipient boolean, placeholders integer, empty_text boolean, window_closed_on date, common_message boolean, holes integer, fiche_manques integer, questions_ready boolean, letter_ready boolean, sendable boolean)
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
$function$;
