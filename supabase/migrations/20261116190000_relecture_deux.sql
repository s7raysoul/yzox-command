-- Lot 4 « la lettre et l'offre » : les corrections de la seconde relecture (16.11.2026, 20261116140000 à 170000).
--
--   1. Une offre déposée ne se supprime pas et ne perd pas sa décision : tri_retirer_decision (« Remettre à trier ») et
--      tri_annuler_geste refusent tant que l'offre de la portée est déposée ; un déclencheur refuse de supprimer une offre
--      déposée (la cascade du chantier passe) ; les colonnes du dépôt ne s'écrivent que par offre_deposer et
--      offre_retirer_depot.
--   2. Les passages à compléter se lisent en une seule passe, avec un motif simple (« [ » suivi de 200 caractères sans
--      crochet ni saut de ligne, « ] » ou non), les exceptions retirées ensuite : content_holes, draft_readiness (une
--      passe au lieu de quatre), le rail et day_counts (messages communs).
--   3. Le lien à la carte, règle fermée : jamais dans l'objet ; libre dans la signature ; dans le corps, un libellé nu
--      seulement après une tournure collée au crochet d'une liste courte (voir content_holes) ; content_holes reçoit les
--      noms de l'entreprise (« <nom>, basée à »).
--   4. day_counts compte les trous qui empêchent le départ (holes_depart), comme « prêtes ».
--   5. Rail : une lettre « Personne n'a répondu » (pas_joint) est un rappel à faire, à sa date (liste relances), plus « à
--      relire », comme lettres_et_offres.
--   6. Mineurs : un dépôt plus tard aujourd'hui est refusé ; le chiffrage d'une offre déposée ne laisse passer que la
--      cascade ; dossier_series.path sans « .. » ; un ancien chiffrage repris sans série : « Relancez le chiffrage de ce
--      bordereau. » ; le nettoyage épargne la série choisie d'une offre en préparation et les séries sans délai connu ;
--      deux attestations déposées au même instant : la plus longtemps valable l'emporte, puis l'identifiant.
--   7. Ne comptent pas comme passages : « [ » seul ou « [ ] », « […] », « [...] », « [sic] », un renvoi chiffré, un lien
--      « [texte](adresse) », « [Essai] » ; « [Signature] » est un passage relié à rien.
--   8. Une relance réservée (follow_ups envoye, « Envoi en cours ») n'est pas partie : day_counts ne la compte pas parmi
--      les relances parties ; lettres_et_offres la met dans « Est-elle partie ? » (partie_sorte = 'relance') et pas dans
--      « À relancer ».
--
-- Aucune donnée n'est écrite. Défaire : docs/defaire/20261116190000_relecture_deux.sql.

drop function public.lettres_et_offres(uuid[]);
drop function public.draft_holes(uuid);
drop function public.content_holes(jsonb, text, text);

-- Les passages à compléter d'un contenu (20261116190000 : une seule passe, un motif simple, la règle fermée du lien).
--
-- Un passage : « [ » suivi de 200 caractères au plus, sans crochet ni saut de ligne, fermé ou non par « ] ». Ne comptent
-- pas : « [ » seul ou « [ ] » vide, « […] » et « [...] » (coupure), « [sic] », un renvoi chiffré (« [1] », « [2, 3] »,
-- « [4–6] »), un lien « [texte](adresse) », et « [Essai] » seul (marque des essais). Tout le reste compte.
-- Le libellé : ce que le crochet contient, sans « à compléter » devant ou derrière.
-- Zones : objet (l'objet de l'e-mail, la ligne « Objet : » d'une lettre jusqu'à la formule d'appel), signature (après la
-- dernière formule de politesse, avant un « P.-S. »), corps (ailleurs, et les textes d'une offre).
-- Le lien à la carte (champ_fiche) : jamais dans l'objet. Partout ailleurs, les libellés qui nomment l'entreprise (raison
-- sociale, signataire, fonction du signataire, « … de l'entreprise »). Dans la signature, les libellés nus (téléphone,
-- e-mail, localité, adresse, numéro postal, fonction). Dans le corps, un libellé nu (ou pas de libellé) seulement si les
-- mots collés juste avant le crochet forment l'une de ces tournures : « nous sommes [une …] basé(e)s / établi(e)s /
-- installé(e)s à », « notre entreprise / société est (ou « , ») basée / établie / installée à », en début de phrase
-- « Entreprise / Société / PME [de …] basée à » ou « <nom de l'entreprise>, basée à » (p_noms), « nous joindre / contacter
-- / appeler au », « nous écrire à », « notre téléphone : », « notre e-mail : », « notre adresse : ».
create function public.content_holes(p_content jsonb, p_kind text, p_canal text default null, p_noms text[] default null)
returns table(champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text,
  zone text, bloque text)
language sql
immutable
parallel safe
-- Sans « set search_path » (20261116190000) : avec lui, la requête est préparée à chaque appel (410 lettres : 874 ms au
-- lieu de 159 ms). Sans risque : la fonction s'exécute avec les droits de l'appelant (jamais du propriétaire), et tout ce
-- qu'elle nomme est qualifié (public.content_texts) ou dans pg_catalog, toujours lu en premier.
as $$
  with t as materialized (
    select c.ord_champ, c.champ, c.indice, c.texte,
      -- La position juste après la dernière formule de politesse (0 : aucune).
      case when c.champ in ('email_body', 'cover_letter') then coalesce((
        select (max(x.fin) + 1)::integer from (
          select sum(length(r.m[1]) + length(r.m[2])) over (order by r.o) as fin
          from regexp_matches(c.texte, '(.*?)(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 'gi') with ordinality as r(m, o)
        ) x), 0) else 0 end as fin_politesse,
      case when c.champ = 'cover_letter' and c.texte ~* '^\s*objet\s*:' then least(
          coalesce(nullif(strpos(c.texte, E'\n'), 0), length(c.texte) + 1),
          coalesce(nullif(regexp_instr(c.texte, '\m(madame|monsieur|mesdames|messieurs|bonjour|bonsoir|ch[èe]re?s?)\M[^,\n.]{0,60},', 1, 1, 0, 'i'), 0), length(c.texte) + 1))
        else 0 end as fin_objet
    from public.content_texts(p_content, p_kind, p_canal) c
    where strpos(c.texte, '[') > 0
  ),
  m as (
    select t.*, x.o, x.m[2] as jeton, x.m[3] as suite,
      (sum(length(x.m[1]) + length(x.m[2]) + length(x.m[3])) over (partition by t.ord_champ, t.indice order by x.o) - length(x.m[3]) - length(x.m[2]) + 1)::integer as pos
    from t
    cross join lateral regexp_matches(t.texte, '([^\[]*)(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') with ordinality as x(m, o)
  ),
  q as (
    select m.*, right(m.jeton, 1) = ']' as ferme,
      case when right(m.jeton, 1) = ']' then substr(m.jeton, 2, length(m.jeton) - 2) else substr(m.jeton, 2) end as dedans
    from m
  ),
  trous as (
    select q.*, (row_number() over (partition by q.ord_champ, q.indice order by q.o))::integer as rang
    from q
    where not (q.dedans ~ '^\s*$'
      or (q.ferme and (q.dedans ~ '^\s*(…|\.\.\.)\s*$' or q.dedans ~* '^\s*sic\s*!?\s*$' or q.dedans ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$'
        or q.dedans ~* '^\s*essai\s*$' or q.suite = '(')))
  ),
  lus as materialized (
    select tr.ord_champ, tr.champ, tr.indice, tr.rang, tr.jeton, tr.pos,
      regexp_replace(substr(tr.texte, greatest(1, tr.pos - 60), tr.pos - greatest(1, tr.pos - 60)), '^.*[\n\[\]]', '') as contexte,
      substr(tr.texte, greatest(1, tr.pos - 80), tr.pos - greatest(1, tr.pos - 80)) as avant,
      -- Les mots collés juste avant le crochet (sur la même ligne, depuis le crochet d'avant).
      regexp_replace(substr(tr.texte, greatest(1, tr.pos - 120), tr.pos - greatest(1, tr.pos - 120)), '^.*[\n\[\]]', '') as colle,
      -- La phrase qui mène au crochet, et si son début est sûr (début du texte, fin de phrase ou de ligne).
      regexp_match(substr(tr.texte, greatest(1, tr.pos - 200), tr.pos - greatest(1, tr.pos - 200)), '(^|[.!?]\s+|\n)([^.!?\n]*)$') as ph,
      tr.pos <= 201 as fenetre_au_debut,
      nullif(btrim(regexp_replace(regexp_replace(tr.dedans,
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
  jugés as materialized (
    select l.*,
      -- Le libellé sans accents ni majuscules, pour des comparaisons simples (une expression régulière de moins par libellé :
      -- au-delà de 32 expressions différentes, Postgres les recompile à chaque passage).
      lower(translate(btrim(l.libelle), 'éèêëàâäîïôöûüçÉÈÊËÀÂÄÎÏÔÖÛÜÇ’', 'eeeeaaaiioouucEEEEAAAIIOOUUC''')) as lab,
      case when l.ph is not null and (l.ph[1] <> '' or l.fenetre_au_debut) then l.ph[2] end as phrase,
      -- La tournure collée au crochet, dans le corps : le champ qu'elle annonce.
      case
        when l.zone <> 'corps' then null
        when l.colle ~* '\mnous\s+sommes\s+((une?|des)\s+[^.!?;:,]{1,80}\s+)?(bas[ée]e?s?|[ée]tablie?s?|install[ée]e?s?)\s+à\s*$'
          or l.colle ~* '\mnotre\s+(entreprise|soci[ée]t[ée])(\s*,|\s+est)\s+(bas[ée]e|[ée]tablie|install[ée]e)\s+à\s*$'
          then 'localite'
        when l.colle ~* '\mnous\s+(joindre|contacter|appeler)\s+au\s*$' or l.colle ~* '\mnotre\s+(num[ée]ro\s+de\s+)?t[ée]l[ée]phone\s*:\s*$'
          then 'telephone'
        when l.colle ~* '\mnous\s+[ée]crire\s+à\s*$' or l.colle ~* '\mnotre\s+(adresse\s+)?(e-?mail|courriel)\s*:\s*$'
          then 'email'
        when l.colle ~* '\mnotre\s+adresse\s*:\s*$' then 'adresse'
      end as tournure
    from lus l
  ),
  liés as materialized (
    select j.*,
      coalesce(j.tournure, case when j.zone = 'corps' and j.phrase is not null and (
          j.phrase ~* '^\s*(entreprise|soci[ée]t[ée]|pme)(\s+(de|d[''’])\s*[^.!?,;:]{1,60})?\s*,?\s+(bas[ée]e?s?|[ée]tablie?s?|install[ée]e?s?)\s+à\s*$'
          or exists (select 1 from unnest(coalesce(p_noms, '{}'::text[])) as n(nom)
                     where char_length(btrim(n.nom)) >= 3
                       and lower(left(ltrim(j.phrase), char_length(btrim(n.nom)))) = lower(btrim(n.nom))
                       and substr(ltrim(j.phrase), char_length(btrim(n.nom)) + 1) ~* '^\s*,?\s*(bas[ée]e?s?|[ée]tablie?s?|install[ée]e?s?)\s+à\s*$'))
        then 'localite' end) as annonce
    from jugés j
  )
  select l.champ, l.indice, l.rang,
    (row_number() over (order by l.ord_champ, l.indice nulls first, l.rang))::integer,
    l.jeton, l.libelle, l.contexte,
    case
      when l.zone = 'objet' then null
      -- Les libellés qui nomment l'entreprise : partout hors de l'objet.
      when l.lab in ('raison sociale', 'raison sociale de l''entreprise', 'nom de l''entreprise') then 'raison_sociale'
      when l.lab in ('nom du signataire', 'signataire') then 'signataire'
      when l.lab in ('fonction du signataire', 'titre du signataire') then 'fonction'
      when l.lab = 'telephone de l''entreprise' then 'telephone'
      when l.lab in ('e-mail de l''entreprise', 'email de l''entreprise') then 'email'
      when l.lab = 'localite de l''entreprise' then 'localite'
      when l.lab in ('adresse de l''entreprise', 'adresse postale de l''entreprise', 'localite et adresse de l''entreprise') then 'adresse'
      when l.lab in ('npa de l''entreprise', 'code postal de l''entreprise', 'numero postal de l''entreprise', 'npa et localite de l''entreprise',
                     'code postal et localite de l''entreprise', 'numero postal et localite de l''entreprise') then 'npa_localite'
      -- La signature : les libellés nus.
      when l.zone = 'signature' then case
        when l.lab in ('telephone', 'tel', 'tel.', 'numero de telephone')
          or (l.lab is null and l.contexte ~* '(t[ée]l[ée]phone|t[ée]l\.?)\s*:?\s*$') then 'telephone'
        when l.lab in ('e-mail', 'email', 'adresse e-mail', 'adresse email', 'courriel')
          or (l.lab is null and l.contexte ~* '(e-?mail|courriel)\s*:?\s*$') then 'email'
        when l.lab in ('localite', 'localite de base', 'ville') then 'localite'
        when l.lab in ('adresse', 'adresse postale', 'localite et adresse') then 'adresse'
        when l.lab in ('npa', 'code postal', 'numero postal', 'npa et localite', 'code postal et localite', 'numero postal et localite') then 'npa_localite'
        when l.lab = 'fonction' then 'fonction'
        when l.lab in ('nom de la societe', 'denomination') then 'raison_sociale'
        -- Un crochet sans libellé sous la formule de politesse : la signature entière.
        when l.lab is null and l.avant ~* '(salutations|cordialement)[^\n]{0,40}\n\s*$' then 'signature'
      end
      -- Le corps : la tournure collée au crochet, et un libellé nu de la même famille (ou aucun).
      when l.annonce = 'localite' and (l.lab is null or l.lab in ('localite', 'localite de base', 'ville')) then 'localite'
      when l.annonce = 'telephone' and (l.lab is null or l.lab in ('telephone', 'tel', 'tel.', 'numero de telephone')) then 'telephone'
      when l.annonce = 'email' and (l.lab is null or l.lab in ('e-mail', 'email', 'adresse e-mail', 'adresse email', 'courriel')) then 'email'
      when l.annonce = 'adresse' and (l.lab is null or l.lab in ('adresse', 'adresse postale')) then 'adresse'
    end,
    l.zone,
    case
      when p_kind = 'offre' then case when l.champ = 'questions' then 'questions' else 'dossier' end
      when p_canal = 'telephone' then 'appel'
      when p_canal = 'courrier' or l.champ in ('email_subject', 'email_body') then 'depart'
      else 'impression'
    end
  from liés l
  order by 4;
$$;

revoke execute on function public.content_holes(jsonb, text, text, text[]) from public, anon;
grant execute on function public.content_holes(jsonb, text, text, text[]) to authenticated, service_role;

CREATE FUNCTION public.draft_holes(p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text, bloque text)
 LANGUAGE sql
 STABLE
 -- Sans « set search_path » (20261116190000), comme content_holes : préparée une fois, pas à chaque appel ; droits de
 -- l'appelant, noms qualifiés.
AS $function$
  select d.id, d.company_id, d.project_id, h.champ, h.indice, h.rang, h.ordre, h.jeton, h.libelle, h.contexte, h.champ_fiche, h.zone, h.bloque
  from public.offer_drafts d
  join public.companies co on co.id = d.company_id
  -- 20261116190000 : les noms de l'entreprise (« <nom>, basée à » en tête de phrase).
  cross join lateral public.content_holes(d.content, d.kind, d.channel, array[co.name, co.short_name, co.legal_name]) h
  where d.status in ('brouillon', 'pret')
    -- 20261116100000 : une offre déposée n'a plus de trous à remplir.
    and d.depose_le is null
    and (p_draft is null or d.id = p_draft)
  order by d.id, h.ordre;
$function$;
revoke execute on function public.draft_holes(uuid) from public, anon;
grant execute on function public.draft_holes(uuid) to authenticated, service_role;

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
        (count(*) filter (where (d.kind = 'offre' and p.champ = 'questions') or (d.kind <> 'offre' and d.channel = 'courrier')
          or (d.kind <> 'offre' and d.channel is distinct from 'courrier' and d.channel is distinct from 'telephone' and p.champ in ('email_subject', 'email_body'))))::int as n_placeholders,
        -- Tous : sum(holes) = count(*) de draft_holes().
        count(*)::int as n_holes,
        -- Ceux qui empêchent le départ par le canal choisi (bloque depart, questions ou dossier) ; par téléphone, aucun.
        (count(*) filter (where d.kind = 'offre' or d.channel = 'courrier'
          or (d.channel is distinct from 'telephone' and p.champ in ('email_subject', 'email_body'))))::int as n_holes_depart,
        (count(*) filter (where p.champ = 'cover_letter'))::int as n_holes_lettre
      from (
        select t.champ, x.m from public.content_texts(d.content, d.kind, d.channel) t
        cross join lateral regexp_matches(t.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as x(m)
        where strpos(t.texte, '[') > 0 and not ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*$' or (right(x.m[1], 1) = ']' and ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*essai\s*$' or x.m[2] = '(')))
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

CREATE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text)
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
    -- 20261116190000 : une relance réservée pour l'envoi (« Envoi en cours ») n'est pas partie : « Relance : est-elle partie ? ».
    select 'est_elle_partie', 2, d.id,
      (select min(f.sent_at) from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours'),
      null, true
    from d
    where exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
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
      and not exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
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
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end,
    -- 20261116190000 : « Est-elle partie ? » d'une lettre ou d'une relance.
    case when l.famille = 'est_elle_partie' then
      case when d.kind = 'offre' or (d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') then 'relance' else 'lettre' end end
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
          then case when es.source is null then 'Relancez le chiffrage de ce bordereau.'
            else 'La série de prix chiffrée n''est plus gardée : déposez-la de nouveau et relancez le chiffrage.' end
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

CREATE OR REPLACE FUNCTION public.chantiers_rail_partiel(p_companies uuid[], p_projets uuid[], p_groupe uuid, p_avances boolean, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[], note_tri integer, fin_proche boolean, nouveau_du_matin boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
#variable_conflict use_column
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_delai integer := public.rail_jours_delai_passe();
  -- 20261115240000 : « du matin » ne vaut que pour la collecte complète de ce matin, faite ; p_depuis le remplace (avis
  -- entrés depuis cet instant, quel que soit l'état de la collecte). Nul : aucun avis n'est « du matin ».
  v_collecte timestamptz := coalesce(p_depuis, (select c.debut from public.collecte_du_matin() c where c.etat = 'faite'));
  -- Chantiers lus (nul : tous) ; chantiers dont la file est lue (nul : tous).
  v_projets uuid[];
  v_file uuid[];
begin
  if p_groupe is not null then
    v_projets := '{}';
    v_file := '{}';
  elsif p_projets is not null then
    v_projets := p_projets;
    v_file := p_projets;
  elsif coalesce(p_avances, false) then
    v_file := array(
      select l.project_id from public.project_company_triage l
      union select d.project_id from public.offer_drafts d
      union select pc.project_id from public.project_contacts pc
      union select q.project_id from public.quotes q where q.project_id is not null
      union select p.id from public.projects p
        where public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) >= v_jour - 7
          and case when p.kind = 'appel_offres' then p.offer_deadline <= now()
            else public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) < v_jour end);
  end if;

  return query
  with
  actives as materialized (
    select c.id from public.companies c where c.is_active
  ),
  -- Décisions du Tri (une ligne par chantier et par entreprise, ou pour tout le chantier), lues une fois.
  lignes as materialized (
    select l.project_id, l.company_id, l.decision, l.cochees, l.liasse, l.decided_at from public.project_company_triage l
    where v_projets is null or l.project_id = any (v_projets)
  ),
  -- Nouveau, sans seuil : chaque avis ouvert et chaque entreprise active qui n'en a encore rien décidé (nouveaux_par_entreprise),
  -- lu une fois.
  file as materialized (
    select n.project_id, n.company_id, n.revenu, n.entre_le from public.nouveaux_par_entreprise n
    where v_file is null or n.project_id = any (v_file)
  ),
  -- Note sur 5 de chaque paire de la file (notes_par_entreprise, sans les raisons) : project_id = any descend dans la vue
  -- jusqu'aux seuls avis de la file.
  notes as materialized (
    select n.project_id, n.company_id, n.note
    from public.notes_par_entreprise n
    where n.project_id = any (array(select distinct f.project_id from file f))
  ),
  -- Délai fermé ces 7 derniers jours : un appel d'offres dès son heure limite passée (ce matin compris), une enquête le
  -- lendemain de sa fin suivie (rail_fin_suivie).
  fermes as materialized (
    select p.id, x.fin
    from public.projects p
    cross join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) x
    where x.fin >= v_jour - 7
      and case when p.kind = 'appel_offres' then p.offer_deadline <= now() else x.fin < v_jour end
      and (v_projets is null or p.id = any (v_projets))
  ),
  -- Décisions hors de la file, entreprise par entreprise : la ligne de l'entreprise ; sinon la ligne pour tout le chantier
  -- (ancien Tri, reprise), qui vaut pour chaque entreprise active sans ligne à elle (écarter, plus tard ; un « garder »
  -- seulement pour celles qu'il retenait : tri_decision_de). Une entreprise de la file (Nouveau : rien de décidé pour elle,
  -- ou « plus tard » revenu) n'a pas de paire de décision.
  decisions as materialized (
    select l.project_id, l.company_id, l.decision, l.liasse, l.decided_at
    from lignes l
    where l.company_id is not null
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = l.company_id)
    union all
    select l.project_id, a.id, l.decision, l.liasse, l.decided_at
    from lignes l
    cross join actives a
    where l.company_id is null
      and not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id = a.id)
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = a.id)
      and case
        when l.decision <> 'garder' then true
        when cardinality(l.cochees) > 0 then a.id = any (l.cochees)
        else public.tri_ancien_garde_pour(l.project_id, a.id)
      end
  ),
  a_valider as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'a_valider'
  ),
  readiness as materialized (
    select * from public.draft_readiness(v_jour) r where v_projets is null or r.project_id = any (v_projets)
  ),
  -- Tours de questions des appels d'offres suivis : simap (raw.detail.dates.qnas[].date) et fiche du dossier lu par l'IA
  -- (key_dates dont le libellé parle de questions). prochain : le premier à partir d'aujourd'hui ; passees : des dates sont
  -- connues et toutes sont passées.
  questions as materialized (
    select p.id as project_id,
      min(x.jour) filter (where x.jour >= v_jour) as prochain,
      count(x.jour) > 0 and count(x.jour) filter (where x.jour >= v_jour) = 0 as passees
    from public.projects p
    cross join lateral (
      select public.jour_ou_nul(e.value ->> 'date') as jour
      from jsonb_array_elements(case when jsonb_typeof(p.raw -> 'detail' -> 'dates' -> 'qnas') = 'array'
        then p.raw -> 'detail' -> 'dates' -> 'qnas' else '[]'::jsonb end) e
      union all
      select public.jour_ou_nul(k.value ->> 'date')
      from public.tender_dossiers td
      cross join lateral jsonb_array_elements(case when jsonb_typeof(td.extraction -> 'key_dates') = 'array'
        then td.extraction -> 'key_dates' else '[]'::jsonb end) k
      where td.project_id = p.id and td.status = 'done' and k.value ->> 'label' ~* 'question'
    ) x
    where p.kind = 'appel_offres'
      and p.id in (select f.project_id from file f union select r.project_id from readiness r union select d.project_id from decisions d)
    group by p.id
  ),
  -- Toutes les paires (chantier, entreprise). rang : 1 à 5 sur le rail, 0 hors du rail. hors_ordre : priorité d'un état
  -- hors du rail (le plus petit l'emporte). poids : à rang égal sur le rail, la ligne qui décrit le mieux le chantier.
  paires as (
    -- Nouveau : chaque paire de la file, quelle que soit sa note (0 compris) et quel que soit son délai. Plus de réserve, de
    -- groupe à mettre de côté en bloc ni de lot d'une autre entreprise : la note le dit, le patron décide.
    select
      f.project_id, null::uuid as quote_id, f.company_id,
      1 as rang, null::text as hors, 8 as hors_ordre, 1 as poids,
      case when f.revenu then 'revenu' else 'propose' end as sous_etat,
      null::text as blocage,
      f.entre_le,
      null::date as relance_on, null::text as sent_via, 0 as trous, 0 as prix_manquants,
      false as relire, false as questions, false as attente, false as a_envoyer, false as a_completer, false as relance,
      -- Lettre ou offre ouvrable (brouillon ou message commun pas parti) et ce qui lui manque.
      null::uuid as objet_id, null::text as objet_sorte, false as m_dest, 0 as m_fiche
    from file f

    union all
    -- Décisions du Tri hors de la file, une paire par entreprise (decisions) : gardé, écarté, reporté, mis de côté.
    select
      d.project_id, null, x.cid,
      case when d.decision = 'garder' then 2 else 0 end,
      case
        when d.decision = 'garder' then null
        when d.liasse is not null then 'mis_de_cote'
        when d.decision = 'ecarter' then 'ecarte'
        else 'plus_tard'
      end,
      case when d.liasse is not null then 2 when d.decision = 'ecarter' then 3 else 4 end,
      1,
      case when d.decision = 'garder' then 'a_preparer' else d.decision end,
      -- « Lettre à préparer » seulement sans lettre de l'entreprise (brouillon ou message commun pas parti, ou envoi pas
      -- encore confirmé) : sinon c'est la lettre qui dit ce qui manque (une lettre prête n'a pas de blocage, celui-ci ne doit
      -- pas la recouvrir).
      case when d.decision = 'garder'
        and not exists (select 1 from readiness rd where rd.project_id = d.project_id and rd.company_id = d.company_id)
        and not exists (select 1 from public.offer_drafts od where od.project_id = d.project_id and od.company_id = d.company_id
                          and (od.status = 'envoye' or od.depose_le is not null))
        and not exists (select 1 from public.project_contacts pc where pc.project_id = d.project_id
                          and pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') and d.company_id = any (pc.company_ids))
        then 'lettre_a_preparer' end,
      d.decided_at,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from decisions d
    cross join lateral (select d.company_id) as x(cid)
    -- 20261116140000 : la décision « garder » ne compte plus dès que l'entreprise a un envoi confirmé ou une offre déposée
    -- sur ce chantier : c'est son suivi qui dit l'étape (perdu : hors du rail pour elle seule, liste « perdu »).
    where not (d.decision = 'garder' and exists (
      select 1 from public.offer_drafts od
      where od.project_id = d.project_id and od.company_id = d.company_id
        and ((od.status = 'envoye' and od.send_error is distinct from 'Envoi en cours') or od.depose_le is not null)))

    union all
    -- Brouillons ouverts, hors message commun (le message commun décrit alors le chantier), seulement pour une entreprise
    -- qui a gardé le chantier (decisions : sa ligne, ou la ligne pour tout le chantier qui vaut pour elle). Un brouillon
    -- préparé d'office sans décision ne change plus l'étape : il reste (chantiers_page le montre dans brouillons).
    select
      r.project_id, null, r.company_id, 2, null, 0, 2,
      -- 20261116190000 : « Personne n'a répondu » (pas_joint) : un rappel à faire, à sa date (liste relances), pas à relire.
      case when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then 'a_rappeler'
        when r.letter_ready then 'pret' when r.questions_ready and not coalesce(q.passees, false) then 'questions_pretes' else 'a_completer' end,
      case
        when r.window_closed_on is not null then 'delai_passe'
        when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then null
        when r.kind = 'prise_de_contact' and r.missing_recipient then 'sans_destinataire'
        when r.holes_depart > 0 then 'infos_manquantes'
        when r.fiche_manques > 0 then 'fiche_incomplete'
        when not r.letter_ready then 'texte_vide'
      end,
      od.created_at,
      case when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then od.next_action_on end, null, r.holes_depart, 0,
      r.letter_ready and od.outcome is distinct from 'pas_joint',
      r.kind = 'offre' and r.questions_ready and not coalesce(q.passees, false),
      not r.letter_ready and r.window_closed_on is null and od.outcome is distinct from 'pas_joint',
      false, false,
      od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' and (od.next_action_on is null or od.next_action_on <= v_jour),
      r.draft_id, r.kind, r.kind = 'prise_de_contact' and r.missing_recipient, r.fiche_manques
    from readiness r
    join public.offer_drafts od on od.id = r.draft_id
    left join questions q on q.project_id = r.project_id
    where not r.common_message
      and exists (select 1 from decisions dg where dg.project_id = r.project_id and dg.company_id = r.company_id and dg.decision = 'garder')

    union all
    -- Messages communs : pas encore partis (Gardé), partis (Contacté, seulement pour une entreprise qui n'a aucune ligne
    -- d'envoi sur ce chantier, rattachée au message ou envoyée seule avant lui, que l'envoi du message n'écrase pas : sinon
    -- c'est cette ligne et son suivi qui disent l'étape, perdu compris), écartés.
    select
      pc.project_id, null, x.cid,
      case when pc.status = 'envoye' then 3 when pc.status = 'ignore' then 0 else 2 end,
      case when pc.status = 'ignore' then 'ecarte' end,
      9, 2,
      case pc.status
        when 'preparation' then 'en_redaction'
        when 'pret' then 'pret'
        when 'a_imprimer' then 'a_poster'
        when 'erreur' then 'erreur'
        when 'envoye' then 'parti'
        else 'ecarte'
      end,
      case
        when pc.status = 'preparation' then 'en_redaction'
        when pc.status = 'erreur' then 'erreur_redaction'
        when pc.status in ('pret', 'a_imprimer') and not m.joignable then 'sans_destinataire'
        when pc.status in ('pret', 'a_imprimer') and m.trous > 0 then 'infos_manquantes'
      end,
      case when pc.status = 'envoye' then coalesce(pc.sent_at, pc.updated_at) else pc.created_at end,
      null, case when pc.status = 'envoye' then pc.sent_via end,
      case when pc.status in ('pret', 'a_imprimer') then m.trous else 0 end, 0,
      pc.status in ('pret', 'a_imprimer') and m.joignable and m.trous = 0,
      false,
      pc.status in ('pret', 'a_imprimer') and not (m.joignable and m.trous = 0),
      false, false, false,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then pc.id end,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then 'message_commun' end,
      pc.status in ('pret', 'a_imprimer') and not m.joignable, 0
    from public.project_contacts pc
    cross join lateral unnest(pc.company_ids) as x(cid)
    cross join lateral (
      select
        -- Destinataire joignable par le canal choisi (sans canal : contact à trouver) ; adresse postale avec un NPA.
        coalesce(case pc.channel
          when 'email' then nullif(btrim(pc.recipient_email), '') is not null
          when 'courrier' then nullif(btrim(pc.recipient_name), '') is not null and pc.recipient_address ~ '[1-9][0-9]{3}'
          when 'telephone' then nullif(btrim(pc.recipient_phone), '') is not null
        end, false) as joignable,
        -- Trous des textes que le canal envoie (sentTexts de src/contacts/content.ts), comme day_counts.
        (select coalesce(sum((select count(*) from regexp_matches(t.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as x(m) where not ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*$' or (right(x.m[1], 1) = ']' and ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*essai\s*$' or x.m[2] = '('))))), 0)::int
         from (
           select pc.content ->> 'cover_letter' as texte where pc.channel = 'courrier'
           union all select pc.content ->> 'call_script' where pc.channel = 'telephone'
           union all select pc.content ->> 'email_subject' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
           union all select pc.content ->> 'email_body' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
         ) t
         where t.texte is not null) as trous
    ) m
    where not (pc.status = 'envoye'
      and exists (select 1 from public.offer_drafts od
                  where od.project_id = pc.project_id and od.company_id = x.cid and od.status = 'envoye'
                    and od.send_error is distinct from 'Envoi en cours'))
      and (v_projets is null or pc.project_id = any (v_projets))

    union all
    -- Envois (brouillon seul ou ligne d'un message commun) : le suivi dit l'étape. La relance d'un message commun est sur
    -- sa ligne signataire ; elle vaut pour toutes ses entreprises. Un envoi pas encore confirmé (status « envoye » marqué
    -- « Envoi en cours » par src/offers/send.ts) ne compte pas : l'entreprise reste à l'étape d'avant.
    select
      d.project_id, null, d.company_id,
      case d.outcome when 'gagne' then 5 when 'devis' then 4 when 'perdu' then 0 else 3 end,
      case when d.outcome = 'perdu' then 'perdu' end,
      1, 3,
      case d.outcome
        when 'reponse' then 'reponse'
        when 'visite' then 'visite'
        when 'devis' then 'devis_note'
        when 'gagne' then 'gagne'
        when 'perdu' then 'perdu'
        else 'en_attente'
      end,
      case
        when d.outcome in ('gagne', 'perdu') then null
        when s.relance then 'relance_due'
        when s.relance_on is null then 'relance_a_dater'
      end,
      case
        when d.outcome = 'gagne' then coalesce(d.outcome_updated_at, d.sent_at)
        when d.outcome = 'devis' then coalesce(d.quoted_at, d.outcome_updated_at, d.sent_at)
        when d.outcome = 'perdu' then coalesce(d.outcome_updated_at, d.sent_at)
        else coalesce(d.sent_at, d.updated_at)
      end,
      s.relance_on, coalesce(pc.sent_via, d.sent_via), 0, 0,
      false, false, false, false, false, s.relance, null, null, false, 0
    from public.offer_drafts d
    left join public.project_contacts pc on pc.id = d.contact_id
    left join lateral (
      select l.id, l.next_action_on
      from public.offer_drafts l
      where d.group_member and l.contact_id = d.contact_id and not l.group_member and l.status = 'envoye'
      limit 1
    ) lead on true
    cross join lateral (
      select
        case when d.outcome is null or d.outcome not in ('gagne', 'perdu') then coalesce(d.next_action_on, lead.next_action_on) end as relance_on
    ) r0
    cross join lateral (
      select
        r0.relance_on,
        (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
          and (r0.relance_on <= v_jour
            or exists (select 1 from a_valider v where v.draft_id = d.id or v.draft_id = lead.id)) as relance
    ) s
    where d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- 20261116100000 : offre déposée (offer_drafts.depose_le, offre_deposer) : Devis pour l'entreprise qui l'a déposée, en
    -- attendant la réponse, que son e-mail (les questions à l'adjudicateur) soit parti ou non ; gagnée : Signé ; perdue :
    -- hors du rail. Le suivi (next_action_on) dit la relance. Retirer le dépôt (offre_retirer_depot) la remet où elle
    -- était : cette ligne disparaît, les autres n'ont pas changé.
    select
      d.project_id, null, d.company_id,
      case d.outcome when 'gagne' then 5 when 'perdu' then 0 else 4 end,
      case when d.outcome = 'perdu' then 'perdu' end,
      1, 3,
      case d.outcome when 'gagne' then 'gagne' when 'perdu' then 'perdu' else 'offre_deposee' end,
      case when (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= v_jour then 'relance_due' end,
      case when d.outcome in ('gagne', 'perdu') then coalesce(d.outcome_updated_at, d.depose_le) else d.depose_le end,
      case when d.outcome is null or d.outcome not in ('gagne', 'perdu') then d.next_action_on end,
      d.depose_par, 0, 0,
      false, false, false, false, false,
      (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= v_jour,
      null, null, false, 0
    from public.offer_drafts d
    where d.depose_le is not null
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Envoi pas encore confirmé (« Envoi en cours ») : pas Contacté ; l'envoi est un geste validé par une personne, le
    -- chantier reste donc Gardé (sous-état envoi_en_cours, la lettre à ouvrir), même sans décision du Tri. Il n'est plus
    -- dans la file : ni Nouveau, ni visé par le geste en bloc.
    select d.project_id, null, d.company_id, 2, null, 0, 2, 'envoi_en_cours', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, d.id, d.kind, false, 0
    from public.offer_drafts d
    where d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 10, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, null, null, false, 0
    from public.offer_drafts d
    where d.status = 'ignore'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Devis sur plans : signé, perdu, ou Devis (lecture, à compléter, prêt, envoyé, lu).
    select
      q.project_id, q.id, q.company_id,
      case when g.signe then 5 when q.outcome = 'perdu' then 0 else 4 end,
      case when not g.signe and q.outcome = 'perdu' then 'perdu' end,
      1, 4,
      case
        when g.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then 'lecture'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null then case when g.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end,
      case
        when g.signe or q.outcome = 'perdu' then null
        when q.status = 'processing' then 'lecture_en_cours'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null and g.prix_manquants > 0 then 'prix_manquant'
        when q.sent_at is null then 'devis_non_envoye'
        when g.relance then 'relance_due'
        when q.next_action_on is null then 'relance_a_dater'
      end,
      case
        when g.signe then coalesce(q.accepted_at, q.outcome_updated_at, q.sent_at, q.created_at)
        when q.outcome = 'perdu' then coalesce(q.outcome_updated_at, q.created_at)
        else q.created_at
      end,
      case when not g.signe and q.outcome is distinct from 'perdu' and q.sent_at is not null then q.next_action_on end,
      q.sent_channel,
      0,
      case when g.signe or q.outcome = 'perdu' then 0 else g.prix_manquants end,
      false, false, false,
      g.ouvert_non_envoye and g.prix_manquants = 0,
      g.ouvert_non_envoye and g.prix_manquants > 0,
      g.relance, null, null, false, 0
    from public.quotes q
    cross join lateral (
      select
        coalesce(q.outcome = 'gagne', false)
          or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        -- Prix manquants : postes du devis de base sans prix (les options sont toujours chiffrées), comme quoteTotals.
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants
    ) g0
    cross join lateral (
      select
        g0.signe,
        g0.prix_manquants,
        q.status = 'done' and q.sent_at is null and not g0.signe and q.outcome is distinct from 'perdu' as ouvert_non_envoye,
        not g0.signe and q.sent_at is not null and q.outcome is distinct from 'perdu'
          and (q.next_action_on <= v_jour or exists (select 1 from a_valider v where v.quote_id = q.id)) as relance
    ) g
    where (p_groupe is null and (v_projets is null or q.project_id = any (v_projets)))
      or (p_groupe is not null and q.project_id is null and coalesce(q.group_id, q.id) = p_groupe)

    union all
    -- Fermés ces 7 derniers jours sans décision pour l'entreprise, pour chaque entreprise active (tout avis était Nouveau
    -- pour toutes, quelle que soit sa note) dont rien d'autre ne décrit le chantier : ni décision (la sienne ou l'ancienne
    -- pour tout le chantier qui vaut pour elle : decisions), ni message commun, ni envoi, ni devis à elle. Une lettre
    -- préparée d'office sans décision ne l'empêche pas : le chantier est clos pour elle, la lettre est sur la page du
    -- chantier.
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from fermes f
    join public.projects p on p.id = f.id
    cross join actives x(cid)
    where not exists (select 1 from decisions d where d.project_id = f.id and d.company_id = x.cid)
      and not exists (select 1 from file fi where fi.project_id = f.id and fi.company_id = x.cid)
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore'
                        and x.cid = any (pc.company_ids))
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.company_id = x.cid and d.status = 'envoye')
      and not exists (select 1 from public.quotes q where q.project_id = f.id and q.company_id = x.cid)
  ),
  -- Clé du chantier (le projet, sinon le devis ou son groupe), choix d'entreprises, et entreprises inactives : rien à faire
  -- pour elles (leurs paires Gardé sont ignorées, leurs drapeaux et blocages éteints).
  cles as (
    select
      case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end as cle,
      pa.*,
      pa.company_id is null or exists (select 1 from actives a where a.id = pa.company_id) as actif,
      nt.note
    from paires pa
    left join notes nt on pa.rang = 1 and nt.project_id = pa.project_id and nt.company_id = pa.company_id
    -- Une paire sans entreprise (décision d'un chantier qui n'est plus pertinent) n'est vue qu'avec toutes les entreprises.
    where p_companies is null or pa.company_id = any (p_companies)
  ),
  utiles as (
    select c.* from cles c where c.actif or c.rang not in (1, 2)
  ),
  -- Ordre du rail : l'étape la plus avancée ; hors du rail, l'état le plus fort ; puis la ligne qui décrit le mieux.
  classees as (
    select
      c.*,
      max(c.rang) over w as rang_max,
      -- Étape de chaque entreprise sur ce chantier (la plus avancée de ses paires).
      max(c.rang) over (partition by c.cle, c.company_id) as rang_ent,
      min(case when c.rang = 0 then c.hors_ordre end) over w as hors_min,
      row_number() over o as n,
      first_value(c.company_id) over o as rep
    from utiles c
    window
      w as (partition by c.cle),
      o as (partition by c.cle
            order by c.rang desc, c.actif desc, case when c.rang = 0 then c.hors_ordre end, c.poids desc, c.hors_ordre,
              c.relire desc, c.entre_le, c.company_id)
  ),
  marquees as (
    select
      c.*,
      (c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min) as gagnante,
      ((c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min))
        and c.company_id is not distinct from c.rep as du_rep
    from classees c
  ),
  chantiers as (
    select
      c.cle,
      (array_agg(c.project_id) filter (where c.project_id is not null))[1] as project_id,
      coalesce(
        (array_agg(c.quote_id order by c.n) filter (where c.quote_id is not null and c.du_rep))[1],
        (array_agg(c.quote_id order by c.entre_le desc) filter (where c.quote_id is not null))[1]
      ) as quote_id,
      max(c.rang_max) as rang,
      (array_agg(c.hors) filter (where c.n = 1))[1] as hors,
      (array_agg(c.sous_etat) filter (where c.n = 1))[1] as sous_etat,
      (array_agg(c.blocage order by c.n) filter (where c.du_rep and c.actif and c.blocage is not null))[1] as blocage,
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.gagnante), '{}'::uuid[]) as company_ids,
      min(c.entre_le) filter (where c.gagnante) as entre_le,
      min(c.relance_on) filter (where c.du_rep) as relance_on,
      (array_agg(c.sent_via order by c.n) filter (where c.du_rep and c.sent_via is not null))[1] as sent_via,
      coalesce(sum(c.trous) filter (where c.du_rep), 0)::int as trous,
      coalesce(sum(c.prix_manquants) filter (where c.du_rep), 0)::int as prix_manquants,
      coalesce(bool_or(c.relire and c.actif), false) as a_relire,
      coalesce(bool_or(c.questions and c.actif), false) as questions_a_envoyer,
      coalesce(bool_or(c.attente and c.actif), false) as en_attente_infos,
      coalesce(bool_or(c.a_envoyer and c.actif), false) as devis_a_envoyer,
      coalesce(bool_or(c.a_completer and c.actif), false) as devis_a_completer,
      coalesce(bool_or(c.relance and c.actif), false) as relance_a_faire,
      -- Une lettre ou une offre ouverte (brouillon ou message commun pas parti) d'une entreprise active choisie.
      coalesce(bool_or(c.rang = 2 and c.poids = 2 and c.actif), false) as lettre_ouverte,
      -- Un envoi pas encore confirmé d'une entreprise active choisie : la ligne ne passe jamais en « Délai passé ».
      coalesce(bool_or(c.sous_etat = 'envoi_en_cours' and c.actif), false) as envoi_en_cours,
      -- La lettre ou l'offre à ouvrir : celle de l'entreprise qui décrit la ligne, à son étape (même règle que le blocage) ;
      -- ce qui lui manque vient de la même lettre.
      (array_agg(c.objet_id order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_id,
      (array_agg(c.objet_sorte order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_sorte,
      (array_agg(c.m_dest order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_dest,
      (array_agg(c.m_fiche order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_fiche,
      (array_agg(c.trous order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_texte,
      -- Entreprises actives choisies pour qui le chantier est encore Nouveau alors qu'il est plus loin pour une autre.
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.actif and c.rang_ent = 1 and c.rang_max > 1),
        '{}'::uuid[]) as encore,
      -- Note du tri : la meilleure note parmi les entreprises actives choisies qui n'ont encore rien décidé (Nouveau pour
      -- elles) ; nulle quand toutes ont décidé.
      max(c.note) filter (where c.company_id is not null and c.actif and c.rang = 1 and c.rang_ent = 1) as note_tri
    from marquees c
    group by c.cle
  ),
  details as (
    select
      ch.*,
      p.kind as p_kind, p.canton as p_canton, p.commune as p_commune, p.inquiry_end as p_inquiry_end,
      p.offer_deadline as p_offer_deadline,
      coalesce(p.title, a.summary, p.description, p.nature, q.title) as p_titre,
      coalesce(ar.name, nullif(btrim(p.architect), '')) as p_architecte,
      q.client_name as q_client, q.accept_until as q_accept_until, q.works_start_on as q_works_start_on,
      a.size as p_taille,
      q.number as q_numero,
      -- Devis : statut (mêmes mots que le sous-état d'une ligne Devis), montants enregistrés, prix manquants.
      case
        when q.id is null then null
        when qd.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then 'lecture'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null then case when qd.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end as q_statut,
      coalesce(case when qd.signe_en_ligne then q.accepted_net end, q.outcome_amount, q.total) as q_ht,
      case when qd.signe_en_ligne then q.accepted_gross end as q_ttc,
      qd.prix_manquants as q_prix_manquants,
      mc.nb as mc_nb, mc.depuis as mc_depuis, mc.devis as mc_devis,
      null::text as f_liasse_regle,
      p.created_at as p_created_at,
      qu.prochain as p_questions_on,
      case when p.kind = 'appel_offres' then public.jour_limite(p.offer_deadline) else p.inquiry_end end as fenetre,
      -- Fin suivie (fermeture et « délai passé ») : rail_fin_suivie, jamais affichée comme une fin d'enquête.
      fs.fin as fin_suivie,
      -- Délai fermé : heure limite d'offre passée, fin suivie d'enquête avant aujourd'hui.
      coalesce(case
        when p.kind = 'appel_offres' then p.offer_deadline <= now()
        when p.kind = 'enquete' then fs.fin < v_jour
      end, false) as ferme
    from chantiers ch
    left join public.projects p on p.id = ch.project_id
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    left join public.quotes q on q.id = ch.quote_id
    left join lateral (
      select
        coalesce(q.outcome = 'gagne', false) or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signe_en_ligne,
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants
      where q.id is not null
    ) qd on true
    left join questions qu on qu.project_id = ch.project_id
    -- Messages de clients sans réponse (handled_at nul) sur les devis lus du chantier, entreprises actives choisies.
    left join lateral (
      select count(*)::int as nb, min(qm.created_at) as depuis, (array_agg(q2.id order by qm.created_at, q2.id))[1] as devis
      from public.quotes q2
      join public.quote_messages qm on qm.quote_id = q2.id and qm.handled_at is null
      where q2.status = 'done'
        and (p_companies is null or q2.company_id = any (p_companies))
        and exists (select 1 from actives a where a.id = q2.company_id)
        and case when ch.project_id is not null then q2.project_id = ch.project_id
          else coalesce(q2.group_id, q2.id) = substring(ch.cle from 3)::uuid end
    ) mc on true
    left join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) fs on true
  ),
  -- Gardé dont le délai est passé depuis plus de rail_jours_delai_passe() jours : hors du rail (« délai passé »), plus rien
  -- à y faire. Sauf une enquête sans vraie fin (fin seulement calculée, toutes les enquêtes genevoises) qui a une lettre ou
  -- un message ouvert : draft_readiness et l'envoi d'un message commun la laissent partir, elle reste Gardé (comme dans
  -- « À valider »).
  finales as (
    select
      d.*,
      d.rang = 2 and d.ferme and v_jour - d.fin_suivie > v_delai and (d.fenetre is not null or not d.lettre_ouverte)
        and not d.envoi_en_cours as expire
    from details d
  ),
  sorties as (
    select
      f.cle, f.project_id, f.quote_id,
      case when f.expire then 0 else f.rang end as r_rang,
      case when f.expire then 'delai_passe' when f.rang = 0 then f.hors end as r_hors,
      f.sous_etat,
      case
        when f.expire then null
        -- Gardé sans lettre, délai fermé : délai passé. Un brouillon dont le délai est fermé le dit déjà (draft_readiness
        -- le refuse) ; un message commun, que l'application laisse partir après le délai, garde le sien.
        when f.rang = 2 and f.ferme and not f.a_relire and not f.envoi_en_cours
          and (f.blocage is null or f.blocage = 'lettre_a_preparer') then 'delai_passe'
        else f.blocage
      end as r_blocage,
      f.company_ids, coalesce(f.p_kind, 'devis_plans') as r_sorte, f.p_canton, f.p_commune, f.p_titre, f.p_architecte, f.q_client,
      f.p_inquiry_end, f.p_offer_deadline, f.p_questions_on, f.relance_on, f.sent_via, f.entre_le, f.trous, f.prix_manquants,
      f.f_liasse_regle,
      f.fenetre, f.q_accept_until, f.q_works_start_on,
      case when f.rang = 1 and not f.expire then
        case
          when f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre between v_jour and v_jour + 2 then 'offre_urgente'
          else 'un_par_un'
        end
      end as r_tri,
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre <= v_jour + 2 as r_rendre,
      f.a_relire and not f.expire as r_relire,
      f.questions_a_envoyer and not f.expire as r_questions,
      f.en_attente_infos and not f.expire as r_attente,
      f.devis_a_envoyer as r_envoyer,
      f.devis_a_completer as r_completer,
      f.relance_a_faire as r_relance,
      f.p_taille, f.q_numero, f.q_statut, f.q_ht, f.q_ttc, f.q_prix_manquants,
      f.lettre_id, f.lettre_sorte, f.m_dest, f.m_fiche, f.m_texte, f.mc_nb, f.mc_depuis, f.mc_devis,
      case when f.rang > 1 and not f.expire then f.encore else '{}'::uuid[] end as r_encore,
      -- Note du tri : pour une ligne Nouveau, ou plus loin avec des entreprises encore à trier ; nulle sinon.
      case when not f.expire and (f.rang = 1 or (f.rang > 1 and cardinality(f.encore) > 0)) then f.note_tri end as r_note,
      -- Appel d'offres Nouveau ou Gardé dont le délai d'offre tombe d'ici 7 jours (offre pas partie, délai pas passé).
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now()
        and f.fenetre <= v_jour + 7 as r_fin_proche,
      -- Nouveau arrivé depuis la collecte de ce matin, faite (collecte_du_matin), ou depuis p_depuis : avis créé par elle
      -- ou après.
      not f.expire and f.rang = 1 and v_collecte is not null and f.p_created_at >= v_collecte as r_du_matin
    from finales f
  )
  select
    s.cle,
    s.project_id,
    s.quote_id,
    case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
    s.r_hors,
    s.r_rang,
    s.sous_etat,
    s.r_blocage,
    s.company_ids,
    s.r_sorte,
    s.p_canton,
    s.p_commune,
    s.p_titre,
    s.p_architecte,
    s.q_client,
    e.typ,
    e.jour,
    e.instant,
    s.p_inquiry_end,
    s.p_offer_deadline,
    s.p_questions_on,
    s.relance_on,
    s.sent_via,
    s.entre_le,
    s.trous,
    s.prix_manquants,
    s.f_liasse_regle,
    s.r_tri,
    s.r_rendre,
    s.r_relire,
    s.r_questions,
    s.r_attente,
    s.r_envoyer,
    s.r_completer,
    s.r_relance,
    array_remove(array[
      case when s.r_rendre then 'offres_a_rendre' end,
      case when s.r_tri = 'offre_urgente' then 'offres_a_decider' end,
      case when s.r_tri = 'un_par_un' then 'a_trier' end,
      case when s.r_relire then 'a_relire' end,
      case when s.r_questions then 'questions_a_envoyer' end,
      case when s.r_attente then 'en_attente_infos' end,
      case when s.r_envoyer then 'devis_a_envoyer' end,
      case when s.r_completer then 'devis_a_completer' end,
      case when s.r_relance then 'relances' end,
      case when s.r_rendre and s.r_rang = 2 then 'offres_gardees_a_rendre' end,
      case when coalesce(s.mc_nb, 0) > 0 then 'messages_clients' end,
      case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
      s.r_hors
    ], null),
    -- Offre à rendre déjà gardée (le travail est lancé) ; à rendre et Nouveau : pas encore décidée (offres_a_decider).
    s.r_rendre and s.r_rang = 2,
    -- Appel d'offres : jour et heure (Zurich) du délai d'offre, et la prochaine des deux échéances (questions, puis offre).
    case when s.r_sorte = 'appel_offres' then s.fenetre end,
    case when s.r_sorte = 'appel_offres' then
      case when (s.p_offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then '24:00'
        else to_char(s.p_offer_deadline at time zone 'Europe/Zurich', 'HH24:MI') end
    end,
    case when s.r_sorte = 'appel_offres' and s.r_rang in (1, 2) then
      case
        when s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre) then 'questions'
        when s.p_offer_deadline > now() then 'offre'
      end
    end,
    s.p_taille,
    s.q_numero,
    s.q_statut,
    s.q_ht,
    s.q_ttc,
    s.q_prix_manquants,
    s.lettre_id,
    s.lettre_sorte,
    coalesce(s.m_dest, false),
    coalesce(s.m_fiche, 0),
    coalesce(s.m_texte, 0),
    coalesce(s.mc_nb, 0) > 0,
    coalesce(s.mc_nb, 0),
    s.mc_depuis,
    s.mc_devis,
    -- Encore à trier pour une autre entreprise choisie (jamais avec une seule entreprise choisie) : hors de listes, que
    -- l'écran actuel ne connaît pas ; chantiers_page en fait la liste et le nombre « encore_a_trier ».
    cardinality(s.r_encore) > 0,
    s.r_encore,
    -- Lot 13 : note du tri (0 à 5), appel d'offres qui se termine d'ici 7 jours, arrivé depuis la dernière collecte.
    s.r_note,
    coalesce(s.r_fin_proche, false),
    coalesce(s.r_du_matin, false)
  from sorties s
  -- Prochaine échéance selon l'étape : délai de questions puis d'offre, ou fin d'enquête, avant l'envoi (et hors du rail) ;
  -- relance, puis fin de validité du devis, après ; début des travaux une fois signé.
  left join lateral (
    select x.typ, x.jour, x.instant from (
      select 'questions'::text as typ, s.p_questions_on as jour, null::timestamptz as instant, 1 as o
        where s.r_rang in (1, 2) and s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre)
      union all select 'offre', s.fenetre, s.p_offer_deadline, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'appel_offres' and s.fenetre is not null
      union all select 'fin_enquete', s.fenetre, null, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'enquete' and s.fenetre is not null
      union all select 'relance', s.relance_on, null, 3 where s.r_rang in (3, 4) and s.relance_on is not null
      union all select 'validite', s.q_accept_until, null, 4 where s.r_rang = 4 and s.q_accept_until >= v_jour
      union all select 'fin_enquete', s.fenetre, null, 5 where s.r_rang = 3 and s.r_sorte = 'enquete' and s.fenetre >= v_jour
      union all select 'debut_travaux', s.q_works_start_on, null, 6 where s.r_rang = 5 and s.q_works_start_on is not null
    ) x
    order by x.o
    limit 1
  ) e on true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.day_counts(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with midnight as (
    select p_today::timestamp at time zone 'Europe/Zurich' as at
  ),
  -- Portées : toutes les entreprises (x nul), puis l'entreprise choisie s'il y en a une.
  portees as (
    select null::uuid as x
    union all
    select p_company where p_company is not null
  ),
  -- Décisions du jour, lues une fois pour les deux portées.
  decidees as materialized (
    select t.project_id, t.liasse
    from public.project_triage t, midnight mi
    where t.decided_at >= mi.at
  ),
  -- Celles dont le chantier concerne l'entreprise (score de 2 ou plus) : la correspondance n'est calculée que pour ces
  -- chantiers (project_id = any descend dans project_matches jusqu'aux clés primaires). Vide sans entreprise.
  siens as materialized (
    select distinct m.project_id
    from public.project_matches m
    where p_company is not null and m.company_id = p_company and m.score >= 2
      and m.project_id = any (array(select d.project_id from decidees d))
  ),
  -- La liasse de chaque chantier est classée une fois, et non dans chacun des décomptes qui la lisent.
  file as materialized (
    select c.due_today, c.window_end, c.has_email, c.has_phone, c.has_architect_address, c.has_applicant_address,
      c.liasse_regle, c.company_ids
    from public.triage_classee c
  ),
  triage as (
    select
      po.x,
      count(c.due_today) filter (where c.due_today) as due,
      count(c.due_today) filter (where not c.due_today) as reserve,
      count(c.due_today) filter (where c.due_today and c.window_end between p_today and p_today + 2) as closing_2d,
      count(c.due_today) filter (where c.due_today and c.window_end = p_today) as closing_today,
      count(c.due_today) filter (
        where c.due_today and (c.has_email or c.has_phone or c.has_architect_address or c.has_applicant_address)
      ) as reachable,
      -- Liasses à viser (une réponse proposée) ; les installateurs restent dans la pile, signalés sur leur carte.
      count(c.due_today) filter (where c.liasse_regle in ('autre_metier', 'sans_contact')) as en_liasse,
      count(c.due_today) filter (where c.liasse_regle = 'autre_metier') as autre_metier,
      count(c.due_today) filter (where c.liasse_regle = 'installateur') as installateur,
      count(c.due_today) filter (where c.liasse_regle = 'sans_contact') as sans_contact
    from portees po
    left join file c on po.x is null or po.x = any (c.company_ids)
    group by po.x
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
      count(*) filter (where g.kind = 'part_non_envoyee') as part_non_envoyee,
      count(*) filter (where g.kind = 'devis_pret') as devis_pret,
      count(*) filter (where g.kind = 'offre_gardee') as offre_gardee
    from portees po
    left join gestes g on po.x is null or po.x = any (g.company_ids)
    group by po.x
  ),
  readiness as materialized (
    select * from public.draft_readiness(p_today)
  ),
  drafts as (
    select
      po.x,
      count(r.draft_id) filter (where r.sendable) as sendable,
      count(r.draft_id) filter (where not r.sendable) as blocked,
      count(r.draft_id) filter (where r.letter_ready) as letters_ready,
      count(r.draft_id) filter (where r.questions_ready and not r.letter_ready) as questions_ready,
      -- Trous des lettres qui peuvent encore partir : une fenêtre fermée ou un message commun ne se débloquent pas en
      -- remplissant des trous.
      -- 20261116190000 : les passages qui empêchent le départ (holes_depart), comme « prêtes » : une lettre n'est jamais
      -- comptée à la fois prête et avec trous.
      coalesce(sum(r.holes_depart) filter (where r.window_closed_on is null and not r.common_message), 0) as holes,
      count(r.draft_id) filter (where r.holes_depart > 0 and r.window_closed_on is null and not r.common_message) as with_holes
    from portees po
    left join readiness r on po.x is null or r.company_id = po.x
    group by po.x
  ),
  -- Trous de fiche que la feuille des entreprises remplira (même définition que v3.4), un par trou, avec l'entreprise de sa
  -- lettre : lettres qui peuvent encore partir, champ encore vide sur la fiche, seulement pour une entreprise à qui il
  -- manque l'un des quatre champs (une feuille remplie ne coûte plus rien).
  trous_fiche as materialized (
    select r.draft_id, r.company_id
    from readiness r
    join public.offer_drafts d on d.id = r.draft_id
    join public.companies co on co.id = r.company_id
    cross join lateral public.content_holes(d.content, d.kind, d.channel, array[co.name, co.short_name, co.legal_name]) h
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
  fiche as (
    select po.x, count(t.draft_id) as holes, count(distinct t.draft_id) as drafts
    from portees po
    left join trous_fiche t on po.x is null or t.company_id = po.x
    group by po.x
  ),
  -- Messages communs et trous des textes que leur canal envoie (sentTexts de src/contacts/content.ts) : la lettre pour le
  -- courrier, le script pour le téléphone, sinon l'objet et l'e-mail.
  messages as materialized (
    select c.status, c.sent_at, c.company_ids, ch.trous
    from public.project_contacts c
    cross join lateral (
      select coalesce(sum((select count(*) from regexp_matches(x.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as y(m) where not ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*$' or (right(y.m[1], 1) = ']' and ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*essai\s*$' or y.m[2] = '('))))), 0)::int as trous
      from (
        select c.content ->> 'cover_letter' as texte where c.channel = 'courrier'
        union all select c.content ->> 'call_script' where c.channel = 'telephone'
        union all select c.content ->> 'email_subject' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
        union all select c.content ->> 'email_body' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
      ) x
      where x.texte is not null
    ) ch
  ),
  contacts as (
    select
      po.x,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer')) as ready,
      count(c.status) filter (where c.status = 'a_imprimer') as letters,
      count(c.status) filter (where c.status = 'envoye' and c.sent_at >= m.at) as sent_today,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer') and c.trous = 0) as ready_clean,
      coalesce(sum(c.trous) filter (where c.status in ('pret', 'a_imprimer')), 0) as holes,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer') and c.trous > 0) as with_holes
    from portees po
    cross join midnight m
    left join messages c on po.x is null or po.x = any (c.company_ids)
    group by po.x
  ),
  companies as (
    select
      po.x,
      count(c.id) as active,
      -- Sens de v3.3 : 3 champs.
      count(c.id) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
      ) as incomplete,
      -- Feuille des entreprises : 4 champs.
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
  -- Relances à valider ou parties aujourd'hui, avec les entreprises de leur envoi (message commun compris) ou de leur devis.
  relances as materialized (
    select f.status, f.sent_at,
      case when f.quote_id is not null then array[q.company_id] else coalesce(pc.company_ids, array[d.company_id]) end as company_ids
    from public.follow_ups f
    cross join midnight m
    left join public.quotes q on q.id = f.quote_id
    left join public.offer_drafts d on d.id = f.draft_id
    left join public.project_contacts pc on pc.id = d.contact_id
    -- 20261116190000 : une relance réservée (« Envoi en cours ») n'est pas partie.
    where f.status = 'a_valider' or (f.sent_at >= m.at and f.send_error is distinct from 'Envoi en cours')
  ),
  suivis as (
    select
      po.x,
      count(f.status) filter (where f.status = 'a_valider') as to_validate,
      count(f.status) filter (where f.sent_at >= m.at) as sent_today
    from portees po
    cross join midnight m
    left join relances f on po.x is null or po.x = any (f.company_ids)
    group by po.x
  ),
  decisions as (
    select
      po.x,
      count(d.project_id) as decided_today,
      -- Décisions prises carte par carte (sans visa) : le Mètre et le lot de 20.
      count(d.project_id) filter (where d.liasse is null) as decided_cards_today
    from portees po
    left join decidees d on po.x is null or d.project_id in (select s.project_id from siens s)
    group by po.x
  ),
  envoyes as (
    select po.x, count(q.id) as quotes_sent
    from portees po
    cross join midnight m
    left join public.quotes q on q.sent_at >= m.at and (po.x is null or q.company_id = po.x)
    group by po.x
  ),
  objets as (
    select po.x, jsonb_build_object(
      'triage_due', t.due,
      'triage_reserve', t.reserve,
      'triage_closing_2d', t.closing_2d,
      'triage_reachable', t.reachable,
      'triage_decided_today', de.decided_today,
      'triage_missed_yesterday', public.triage_missed(p_today - 1, p_today - 1, po.x),
      'ready_contacts', c.ready,
      'letters_to_post', c.letters,
      'drafts_sendable', dr.sendable,
      'drafts_blocked', dr.blocked,
      'followups_to_validate', su.to_validate,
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
      'done_quotes_sent', en.quotes_sent,
      'done_followups_sent', su.sent_today,
      'triage_en_liasse', t.en_liasse,
      'triage_liasses', (t.autre_metier > 0)::int + (t.sans_contact > 0)::int,
      'triage_liasse_autre_metier', t.autre_metier,
      'triage_liasse_installateur', t.installateur,
      'triage_liasse_sans_contact', t.sans_contact,
      'triage_decided_cards_today', de.decided_cards_today,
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
    ) as o
    from portees po
    join triage t on t.x is not distinct from po.x
    join gestures g on g.x is not distinct from po.x
    join drafts dr on dr.x is not distinct from po.x
    join fiche fi on fi.x is not distinct from po.x
    join contacts c on c.x is not distinct from po.x
    join companies co on co.x is not distinct from po.x
    join documents doc on doc.x is not distinct from po.x
    join suivis su on su.x is not distinct from po.x
    join decisions de on de.x is not distinct from po.x
    join envoyes en on en.x is not distinct from po.x
  )
  select case
    when p_company is null then (select o.o from objets o where o.x is null)
    else (select o.o from objets o where o.x = p_company) || jsonb_build_object('toutes', (select o.o from objets o where o.x is null))
  end;
$function$;

CREATE OR REPLACE FUNCTION public.tri_retirer_decision(p_projet uuid, p_entreprise uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_w public.project_company_triage;
  v_l public.project_company_triage;
  v_w_vaut boolean;
  v_v35 jsonb := '[]'::jsonb;
  v_retirees jsonb := '[]'::jsonb;
  v_recopiees integer := 0;
  v_rendus integer := 0;
  v_k integer;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_projet is null then
    raise exception 'un chantier' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_projet) then
    raise exception 'chantier introuvable' using errcode = 'P0002';
  end if;
  if p_entreprise is not null then
    if not exists (select 1 from public.companies c where c.id = p_entreprise) then
      raise exception 'entreprise introuvable' using errcode = 'P0002';
    end if;
    if not (select c.is_active from public.companies c where c.id = p_entreprise) then
      raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
    end if;
  end if;

  perform public.tri_verrouiller(array[p_projet]);

  -- 20261116190000 : une offre déposée garde sa décision : « Remettre à trier » attend que le dépôt soit retiré.
  if exists (select 1 from public.offer_drafts d where d.project_id = p_projet and d.depose_le is not null
               and (p_entreprise is null or d.company_id = p_entreprise)) then
    if p_entreprise is null then
      raise exception 'Une offre de ce chantier est déposée : retirez d''abord le dépôt.' using errcode = '55000';
    end if;
    raise exception 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.' using errcode = '55000';
  end if;

  if exists (select 1 from public.offer_drafts d where d.project_id = p_projet and d.status = 'envoye'
               and (p_entreprise is null or d.company_id = p_entreprise))
    or exists (select 1 from public.project_contacts pc where pc.project_id = p_projet and pc.status <> 'ignore'
                 and (p_entreprise is null or p_entreprise = any (pc.company_ids)))
    or exists (select 1 from public.quotes q where q.project_id = p_projet and (p_entreprise is null or q.company_id = p_entreprise)) then
    if p_entreprise is null then
      raise exception 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent.'
        using errcode = '55000';
    end if;
    raise exception 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis pour cette entreprise : sa décision reste.'
      using errcode = '55000';
  end if;

  select * into v_w from public.project_company_triage l where l.project_id = p_projet and l.company_id is null for update;
  v_w_vaut := v_w.id is not null and (p_entreprise is null or case
      when v_w.decision <> 'garder' then true
      when cardinality(v_w.cochees) > 0 then p_entreprise = any (v_w.cochees)
      else public.tri_ancien_garde_pour(p_projet, p_entreprise)
    end);
  -- Les lettres que l'ancien Tri (v3.5) avait mises de côté avec cette décision pour tout le chantier : la liste de son
  -- annulation, tant que la ligne de project_triage est encore celle qu'il a écrite (même heure que la ligne recopiée).
  if v_w_vaut and v_w.origine in ('reprise', 'ancien_tri') then
    select coalesce(jsonb_agg(jsonb_build_object('id', od.id, 'status', e ->> 'status', 'company_id', od.company_id)), '[]'::jsonb)
    into v_v35
    from public.project_triage t
    cross join lateral jsonb_array_elements(case when jsonb_typeof(t.undo -> 'drafts') = 'array' then t.undo -> 'drafts' else '[]'::jsonb end) e
    join public.offer_drafts od on od.id = (e ->> 'id')::uuid
    where t.project_id = p_projet and t.decided_at = v_w.decided_at and e ->> 'status' in ('brouillon', 'pret');
  end if;

  -- Les lignes d'entreprise retirées : la sienne, ou toutes pour tout le chantier.
  for v_l in
    select * from public.project_company_triage l
    where l.project_id = p_projet and l.company_id is not null and (p_entreprise is null or l.company_id = p_entreprise)
    order by l.company_id
    for update
  loop
    perform set_config('erigo.tri_rendre', 'on', true);
    update public.offer_drafts od set status = b.status, updated_at = coalesce(b.updated_at, now())
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status, (e ->> 'updated_at')::timestamptz as updated_at
          from jsonb_array_elements(v_l.brouillons) e) b
    where od.id = b.id and od.status = 'ignore' and b.status in ('brouillon', 'pret');
    get diagnostics v_k = row_count;
    perform set_config('erigo.tri_rendre', 'off', true);
    v_rendus := v_rendus + v_k;
    delete from public.project_company_triage l where l.id = v_l.id;
    v_retirees := v_retirees || jsonb_build_array(jsonb_build_object('entreprise', v_l.company_id, 'decision', v_l.decision,
      'pour_tout_le_chantier', false, 'geste', v_l.geste, 'liasse', v_l.liasse));
  end loop;

  -- La ligne pour tout le chantier, si elle vaut pour l'entreprise (sinon, sa ligne retirée, elle la reprendrait) : retirée,
  -- après une copie pour chaque autre entreprise active pour qui elle vaut ; pour tout le chantier, retirée.
  if v_w_vaut then
    if p_entreprise is not null then
      insert into public.project_company_triage (
        project_id, company_id, decision, reason, note, cochees, snooze_until, snooze_until_permit, liasse, liasse_regle,
        geste, geste_n, origine, avant, brouillons, decided_by, decided_at
      )
      select p_projet, c.id, v_w.decision, v_w.reason, v_w.note, '{}', v_w.snooze_until, v_w.snooze_until_permit,
        v_w.liasse, v_w.liasse_regle, gen_random_uuid(), 1, 'recopie', null,
        coalesce((select jsonb_agg(jsonb_build_object('id', b.value ->> 'id', 'status', b.value ->> 'status') order by b.value ->> 'id')
                  from jsonb_array_elements(v_v35) b where (b.value ->> 'company_id')::uuid = c.id), '[]'::jsonb),
        case when exists (select 1 from auth.users u where u.id = v_w.decided_by) then v_w.decided_by end, v_w.decided_at
      from public.companies c
      where c.is_active and c.id <> p_entreprise
        and not exists (select 1 from public.project_company_triage o where o.project_id = p_projet and o.company_id = c.id)
        and case
          when v_w.decision <> 'garder' then true
          when cardinality(v_w.cochees) > 0 then c.id = any (v_w.cochees)
          else public.tri_ancien_garde_pour(p_projet, c.id)
        end;
      get diagnostics v_recopiees = row_count;
    end if;
    -- Les lettres de la v3.5 de l'entreprise retirée (toutes, pour tout le chantier) reviennent.
    update public.offer_drafts od set status = b.value ->> 'status'
    from jsonb_array_elements(v_v35) b
    where od.id = (b.value ->> 'id')::uuid and od.status = 'ignore'
      and (p_entreprise is null or (b.value ->> 'company_id')::uuid = p_entreprise);
    get diagnostics v_k = row_count;
    v_rendus := v_rendus + v_k;
    delete from public.project_company_triage l where l.id = v_w.id;
    v_retirees := v_retirees || jsonb_build_array(jsonb_build_object('entreprise', p_entreprise, 'decision', v_w.decision,
      'pour_tout_le_chantier', true, 'geste', v_w.geste, 'liasse', v_w.liasse));
  end if;

  if jsonb_array_length(v_retirees) = 0 then
    if p_entreprise is null then
      raise exception 'rien à retirer : aucune décision sur ce chantier' using errcode = 'P0002';
    end if;
    raise exception 'rien à retirer : aucune décision pour cette entreprise sur ce chantier' using errcode = 'P0002';
  end if;

  perform public.tri_resumer(p_projet);

  return jsonb_build_object('projet', p_projet, 'entreprise', p_entreprise, 'retirees', v_retirees,
    'recopiees', v_recopiees, 'brouillons_rendus', v_rendus);
end;
$function$;

CREATE OR REPLACE FUNCTION public.tri_annuler_geste(p_geste uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_projets uuid[];
  v_visas uuid[];
  v_total integer;
  v_p uuid;
  v_l public.project_company_triage;
  v_avant public.project_company_triage;
  v_n integer := 0;
  v_c integer := 0;
  v_rendus integer := 0;
  v_k integer;
  v_est_visa boolean;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  v_est_visa := exists (select 1 from public.triage_visas v where v.id = p_geste);
  -- Les chantiers du geste : ses lignes d'entreprise ; pour un visa, aussi ses lignes « pour tout le chantier » restées sur un
  -- chantier où des entreprises ont décidé seules depuis (l'ancien chemin ne peut plus les effacer).
  select array_agg(distinct x.id order by x.id) into v_projets
  from (
    select l.project_id as id from public.project_company_triage l where l.geste = p_geste and l.origine = 'entreprise'
    union
    -- 20261115260000 : pour un visa, toutes ses lignes « pour tout le chantier », sans condition (le résumé a pu changer
    -- d'heure ou perdre le visa : elles restaient sous le visa sans que rien ne les défasse).
    select l.project_id from public.project_company_triage l
    where v_est_visa and l.company_id is null and l.liasse = p_geste
    union
    -- 20261115220000 : les copies d'une ancienne décision (origine recopie), par leur geste à elles ou, pour un visa, par
    -- leur visa (« Annuler la liasse » les défait avec le reste).
    select l.project_id from public.project_company_triage l
    where l.origine = 'recopie' and (l.geste = p_geste or (v_est_visa and l.liasse = p_geste))
  ) x;
  -- 20261116190000 : rien ne s'annule pour une entreprise dont l'offre est déposée (un geste plus ancien que le dépôt la
  -- ferait repasser en « plus tard » ou à trier).
  if exists (select 1 from public.project_company_triage l
             join public.offer_drafts d on d.project_id = l.project_id and d.depose_le is not null
               and (l.company_id is null or d.company_id = l.company_id)
             where l.geste = p_geste or l.liasse = p_geste) then
    raise exception 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.' using errcode = '55000';
  end if;
  -- 20261116150000 : le « Garder » écrit par le dépôt d'une offre ne s'annule pas comme un geste.
  if exists (select 1 from public.project_company_triage l where l.geste = p_geste and l.origine = 'depot') then
    raise exception 'Cette décision « Garder » vient du dépôt de l''offre : retirez d''abord le dépôt, puis remettez le chantier à trier.'
      using errcode = '55000';
  end if;
  if v_projets is null then
    if exists (select 1 from public.project_company_triage l where l.geste = p_geste) then
      raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
    end if;
    raise exception 'rien à annuler : ce geste est déjà défait ou remplacé' using errcode = 'P0002';
  end if;
  -- Des lignes de l'ancien chemin à ce geste : seulement pour un visa (voir plus haut), jamais pour un geste de tri_decider.
  if exists (select 1 from public.project_company_triage l where l.geste = p_geste and l.origine not in ('entreprise', 'recopie'))
    and not v_est_visa then
    raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
  end if;

  perform public.tri_verrouiller(v_projets);

  -- Relu sous les verrous : les lignes d'entreprise encore à ce geste.
  -- Le visa n'est marqué annulé que par ses lignes du nouveau chemin (une copie annulée seule ne l'annule pas).
  select max(l.geste_n), array_agg(distinct l.liasse) filter (where l.liasse is not null and l.origine = 'entreprise')
  into v_total, v_visas
  from public.project_company_triage l
  where (l.geste = p_geste and l.origine in ('entreprise', 'recopie')) or (v_est_visa and l.liasse = p_geste and l.origine = 'recopie');

  -- Lignes « pour tout le chantier » du visa sur un chantier décidé aussi entreprise par entreprise : retirées (les
  -- entreprises sans ligne à elles redeviennent à trier ; les décisions des autres restent).
  delete from public.project_company_triage l
  where v_est_visa and l.company_id is null and l.liasse = p_geste and l.project_id = any (v_projets);
  get diagnostics v_c = row_count;
  if v_c = 0 and v_total is null then
    raise exception 'rien à annuler : ce geste est déjà défait ou remplacé' using errcode = 'P0002';
  end if;

  for v_l in
    select * from public.project_company_triage l
    where (l.geste = p_geste and l.origine in ('entreprise', 'recopie')) or (v_est_visa and l.liasse = p_geste and l.origine = 'recopie')
    order by l.project_id, l.company_id
    for update
  loop
    -- Lot 13 : le statut et la date de mise à jour d'avant (gardée par le geste ; sans elle, l'heure de l'annulation).
    perform set_config('erigo.tri_rendre', 'on', true);
    update public.offer_drafts od set status = b.status, updated_at = coalesce(b.updated_at, now())
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status, (e ->> 'updated_at')::timestamptz as updated_at
          from jsonb_array_elements(v_l.brouillons) e) b
    where od.id = b.id and od.status = 'ignore' and b.status in ('brouillon', 'pret');
    get diagnostics v_k = row_count;
    perform set_config('erigo.tri_rendre', 'off', true);
    v_rendus := v_rendus + v_k;

    v_avant := case when v_l.avant is not null then jsonb_populate_record(null::public.project_company_triage, v_l.avant) end;
    -- 20261115260000 : un état d'avant sous un visa annulé depuis n'est pas remis (le chantier reste à trier).
    if v_l.avant is null
      or (v_avant.liasse is not null and exists (select 1 from public.triage_visas tv where tv.id = v_avant.liasse and tv.annule_at is not null)) then
      delete from public.project_company_triage l where l.id = v_l.id;
    else
      update public.project_company_triage l set
        decision = v_avant.decision, reason = v_avant.reason, note = v_avant.note, snooze_until = v_avant.snooze_until,
        snooze_until_permit = v_avant.snooze_until_permit, liasse = v_avant.liasse, liasse_regle = v_avant.liasse_regle,
        geste = v_avant.geste, geste_n = v_avant.geste_n, origine = v_avant.origine, avant = v_avant.avant,
        brouillons = v_avant.brouillons,
        -- L'auteur d'avant, seulement si son compte existe encore (sinon vide, comme la clé étrangère le ferait).
        decided_by = case when exists (select 1 from auth.users u where u.id = v_avant.decided_by) then v_avant.decided_by end,
        decided_at = v_avant.decided_at
      where l.id = v_l.id;
    end if;
    v_n := v_n + 1;
  end loop;

  if v_visas is not null or (v_est_visa and v_c > 0) then
    update public.triage_visas v set annule_at = coalesce(v.annule_at, now())
    where v.id = any (coalesce(v_visas, '{}'::uuid[]) || case when v_est_visa and v_c > 0 then array[p_geste] else '{}'::uuid[] end);
  end if;
  foreach v_p in array v_projets loop
    perform public.tri_resumer(v_p);
  end loop;

  return jsonb_build_object('n', v_n + v_c, 'deja', greatest(coalesce(v_total, 0) - v_n, 0), 'brouillons_rendus', v_rendus,
    'chantiers', to_jsonb(v_projets));
end;
$function$;

CREATE OR REPLACE FUNCTION public.offre_deposer(p_draft uuid, p_par text, p_le timestamp with time zone DEFAULT NULL::timestamp with time zone, p_manques jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_d public.offer_drafts;
  v_projet uuid;
  v_le timestamptz := coalesce(p_le, now());
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_prev public.project_company_triage;
  v_garde boolean := false;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_par is null or p_par not in ('simap', 'poste', 'email', 'en_main') then
    raise exception 'dépôt : simap, poste, email ou en_main' using errcode = '22023';
  end if;
  -- 20261116190000 : ni demain ni plus tard aujourd'hui (une minute de marge pour l'horloge de l'appareil).
  if v_le > now() + interval '1 minute' or (v_le at time zone 'Europe/Zurich')::date > v_jour then
    raise exception 'dépôt : pas une date à venir' using errcode = '22023';
  end if;
  if p_manques is not null and jsonb_typeof(p_manques) <> 'object' then
    raise exception 'dépôt : ce qui manquait est un objet' using errcode = '22023';
  end if;
  select d.project_id into v_projet from public.offer_drafts d where d.id = p_draft;
  if not found then
    raise exception 'offre introuvable' using errcode = 'P0002';
  end if;
  perform public.tri_verrouiller(array[v_projet]);
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if v_d.kind <> 'offre' then
    raise exception 'seule une offre se dépose' using errcode = '22023';
  end if;
  if v_d.status = 'ignore' then
    raise exception 'Cette offre a été écartée : reprenez-la avant de la dire déposée.' using errcode = '55000';
  end if;
  if (v_le at time zone 'Europe/Zurich')::date < (v_d.created_at at time zone 'Europe/Zurich')::date then
    raise exception 'dépôt : pas avant le jour où l''offre a été créée' using errcode = '22023';
  end if;

  update public.offer_drafts d
  set depose_le = v_le, depose_par = p_par, depose_manques = coalesce(p_manques, v_d.depose_manques), depose_by = (select auth.uid())
  where d.id = p_draft;

  -- « Garder » pour l'entreprise, si elle est active et ne l'a pas déjà (sa ligne d'avant est gardée dans avant).
  if exists (select 1 from public.companies c where c.id = v_d.company_id and c.is_active)
    and not exists (select 1 from public.tri_decision_de(v_projet, v_d.company_id) t where t.decision = 'garder') then
    select * into v_prev from public.project_company_triage l
    where l.project_id = v_projet and l.company_id = v_d.company_id for update;
    insert into public.project_company_triage as l (
      project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
      geste, geste_n, origine, avant, brouillons, decided_by, decided_at
    )
    values (
      v_projet, v_d.company_id, 'garder', null, null, null, false, null, null, gen_random_uuid(), 1, 'depot',
      case when v_prev.id is not null then to_jsonb(v_prev) || jsonb_build_object('avant', v_prev.avant - 'avant') end,
      '[]'::jsonb, (select auth.uid()), now()
    )
    on conflict (project_id, company_id) do update set
      decision = excluded.decision, reason = excluded.reason, note = excluded.note, snooze_until = excluded.snooze_until,
      snooze_until_permit = excluded.snooze_until_permit, liasse = null, liasse_regle = null, geste = excluded.geste,
      geste_n = excluded.geste_n, origine = excluded.origine, avant = excluded.avant, brouillons = excluded.brouillons,
      decided_by = excluded.decided_by, decided_at = excluded.decided_at;
    perform public.tri_resumer(v_projet);
    v_garde := true;
  end if;

  return jsonb_build_object('draft', p_draft, 'depose_le', v_le, 'depose_par', p_par,
    'depose_manques', coalesce(p_manques, v_d.depose_manques), 'deja', v_d.depose_le is not null, 'garde_ecrite', v_garde);
end;
$function$;

CREATE OR REPLACE FUNCTION public.attestations_de(p_entreprise uuid, p_date date DEFAULT NULL::date)
 RETURNS TABLE(sorte text, libelle text, ordre integer, etat text, document_id uuid, fichier text, chemin text, valable_jusquau date, jours integer, depose_le timestamp with time zone, depose_par uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
                         order by d.created_at desc, d.expires_on desc nulls last, d.id desc) as rang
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
      when m.expires_on is null then 'prete_sans_date'
      when m.expires_on >= j.a_la_date then 'prete'
      else 'a_renouveler'
    end,
    m.id, m.file_name, m.storage_path, m.expires_on, m.expires_on - j.aujourdhui, m.created_at, m.uploaded_by
  from sortes s
  cross join jour j
  left join meilleurs m on (s.doc is null and m.doc_type = s.sorte) or m.id = s.doc
  order by s.ordre, s.libelle, m.id;
$function$;

CREATE OR REPLACE FUNCTION public.attestations_a_renouveler(p_companies uuid[] DEFAULT NULL::uuid[], p_jour date DEFAULT NULL::date)
 RETURNS TABLE(entreprise uuid, nom_court text, sorte text, libelle text, document_id uuid, valable_jusquau date, jours integer, raison text, offre_project_id uuid, offre_remise timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (select coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.is_team_member())
  ),
  offres as (
    select d.company_id, d.project_id, p.offer_deadline
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    join entreprises e on e.id = d.company_id
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now()
      and exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'garder')
  ),
  docs as (
    select d.*, row_number() over (partition by d.company_id, case when d.doc_type = 'autre' then d.id::text else d.doc_type end
                                   order by d.created_at desc, d.expires_on desc nulls last, d.id desc) as rang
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
  left join lateral (
    select o.project_id, o.offer_deadline from offres o
    where o.company_id = m.company_id and (o.offer_deadline at time zone 'Europe/Zurich')::date > m.expires_on
    order by o.offer_deadline, o.project_id
    limit 1
  ) o on true
  where m.rang = 1 and m.expires_on is not null
    and (m.expires_on <= j.j + 30 or o.project_id is not null)
  order by m.expires_on, e.nom_court, m.doc_type;
$function$;

CREATE OR REPLACE FUNCTION public.dossier_series_a_nettoyer(p_jours integer DEFAULT 120)
 RETURNS TABLE(id uuid, project_id uuid, path text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select s.id, s.project_id, s.path
  from public.dossier_series s
  where s.deposee_le < now() - make_interval(days => greatest(coalesce(p_jours, 120), 1))
    and not exists (
      select 1 from public.estimates e
      join public.offer_drafts d on d.project_id = e.project_id and d.company_id = e.company_id and d.kind = 'offre'
      join public.projects p on p.id = d.project_id
      where e.serie_id = s.id and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now())
    -- 20261116190000 : ni la série choisie d'une offre en préparation pas encore chiffrée, ni une série d'un appel d'offres
    -- sans délai connu.
    and not (s.choisie and exists (
      select 1 from public.offer_drafts d join public.projects p on p.id = d.project_id
      where d.project_id = s.project_id and d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now()))
    and exists (select 1 from public.projects p where p.id = s.project_id and p.offer_deadline is not null)
  order by s.deposee_le, s.id;
$function$;

CREATE OR REPLACE FUNCTION public.estimates_offre_deposee()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_p uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
  v_c uuid := case when tg_op = 'DELETE' then old.company_id else new.company_id end;
begin
  if not exists (select 1 from public.offer_drafts d
                 where d.kind = 'offre' and d.depose_le is not null
                   and ((d.project_id = v_p and d.company_id = v_c)
                     or (tg_op = 'UPDATE' and d.project_id = old.project_id and d.company_id = old.company_id))) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  -- 20261116190000 : pour une offre déposée, seules passent la suppression en cascade (chantier ou entreprise supprimés)
  -- et la mise à vide de serie_id ou created_by quand la série ou l'auteur n'existent plus.
  if tg_op = 'DELETE' and (not exists (select 1 from public.projects p where p.id = old.project_id)
                           or not exists (select 1 from public.companies c where c.id = old.company_id)) then
    return old;
  end if;
  if tg_op = 'UPDATE'
    and (to_jsonb(new) - 'serie_id' - 'created_by' - 'updated_at') = (to_jsonb(old) - 'serie_id' - 'created_by' - 'updated_at')
    and (new.serie_id is not distinct from old.serie_id
      or (new.serie_id is null and not exists (select 1 from public.dossier_series s where s.id = old.serie_id)))
    and (new.created_by is not distinct from old.created_by
      or (new.created_by is null and not exists (select 1 from auth.users u where u.id = old.created_by))) then
    return new;
  end if;
  raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000';
end;
$function$;

-- Une offre déposée ne se supprime pas (la suppression en cascade du chantier ou de l'entreprise passe), et son dépôt ne
-- s'écrit que par offre_deposer et offre_retirer_depot (fonctions du propriétaire) : un membre, le serveur ou anon qui
-- écrit directement depose_le, depose_par, depose_manques ou depose_by est refusé.
create function public.offer_drafts_depot_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.depose_le is not null
      and exists (select 1 from public.projects p where p.id = old.project_id)
      and exists (select 1 from public.companies c where c.id = old.company_id) then
      raise exception 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.' using errcode = '55000';
    end if;
    return old;
  end if;
  if current_user in ('authenticated', 'anon', 'service_role')
    and (case when tg_op = 'INSERT' then new.depose_le is not null or new.depose_par is not null or new.depose_manques is not null
                                          or new.depose_by is not null
              else (new.depose_le, new.depose_par, new.depose_manques, new.depose_by)
                   is distinct from (old.depose_le, old.depose_par, old.depose_manques, old.depose_by) end) then
    raise exception 'Le dépôt d''une offre ne s''écrit que par « Offre déposée » ou « Retirer le dépôt ».' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.offer_drafts_depot_garde() from public, anon, authenticated, service_role;
create trigger offer_drafts_depot_garde
  before insert or update or delete on public.offer_drafts
  for each row execute function public.offer_drafts_depot_garde();

-- Un chemin de série sans « . » ni « .. » comme segment, sans « // ».
alter table public.dossier_series add constraint dossier_series_chemin_sur
  check (path !~ '(^|/)\.\.?(/|$)' and strpos(path, '//') = 0);
