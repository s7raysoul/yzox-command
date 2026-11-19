-- La lecture de l'accueil (20261119100000) : l'écran Aujourd'hui lit tout en une seule lecture (public.accueil), où le rail
-- des chantiers est calculé une seule fois ; les nombres de chaque entreprise en une lecture
-- (public.chantiers_chiffres_par_entreprise) ; et la vue Nouveau lit les décisions par jointures. Les fonctions d'avant
-- restent en place (d'autres écrans, le récapitulatif du matin et l'alerte les appellent) et rendent les mêmes réponses,
-- au caractère près (essai : supabase/tests/accueil.sql).
--
-- 1. public.ligne_du_rail : le type d'une ligne du rail (les 60 colonnes de chantiers_rail_partiel), pour passer un rail
--    déjà calculé d'une fonction à l'autre.
-- 2. draft_readiness_de(jour, lettres) : l'état d'une liste de lettres en un calcul (la définition de draft_readiness, qui
--    la lit désormais) ; le rail la lit une fois pour les seules lettres qu'il regarde.
-- 3. nouveaux_par_entreprise : la décision qui vaut pour chaque paire, par jointures et non paire par paire (avec beaucoup
--    de décisions, la recherche paire par paire coûtait une page lue par paire décidée), en trois parts sans recouvrement
--    que la base sait compter (sans décision ; « plus tard » de l'entreprise ; « plus tard » pour tout le chantier).
-- 4. chantiers_rail_choix : le calcul du rail pour plusieurs choix d'entreprises d'un coup (le choix principal, puis une
--    entreprise par choix) ; tout jusqu'aux paires est fait une fois, le reste par choix ; les détails d'un avis et d'un devis
--    sont lus une fois ; les décisions et la file comparées par tables de hachage. chantiers_rail_partiel la lit.
-- 5. chantiers_page_sur, tour_ensembles_sur, tour_du_jour_sur : les définitions de chantiers_page, tour_ensembles et
--    tour_du_jour, qui savent partir d'un rail déjà calculé ; les trois fonctions d'avant les lisent (même signature).
-- 6. accueil(p_companies, p_a_trier, p_limite, p_depuis, p_par_entreprise) et chantiers_chiffres_par_entreprise(p_note_min, p_depuis) : la
--    forme exacte de leur réponse est dite en tête de chacune.
--
-- Mêmes signatures et mêmes droits pour tout ce qui existait ; les fonctions nouvelles : security invoker, search_path
-- vide, stables, exécutées par authenticated et service_role seulement. Aucune table, aucune donnée touchée ; aucune note
-- touchée (pas de recalcul). Défaire : docs/defaire/20261119100000_lecture_de_l_accueil.sql.

-- Une vue et des fonctions lues par les écrans sont remplacées : attendre un verrou cinq secondes au plus, puis renoncer
-- (rien n'est changé) plutôt que de bloquer les lectures.
set local lock_timeout = '5s';

create type public.ligne_du_rail as (cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[], note_tri integer, fin_proche boolean, nouveau_du_matin boolean);
create function public.draft_readiness_de(p_today date, p_drafts uuid[])
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, kind text, missing_recipient boolean, placeholders integer, empty_text boolean, window_closed_on date, common_message boolean, holes integer, fiche_manques integer, questions_ready boolean, letter_ready boolean, sendable boolean, holes_depart integer, holes_lettre integer, carte_manques text[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  -- 20261119100000 : l'état d'une liste de lettres (p_drafts ; nul : toutes les lettres ouvertes), la définition de
  -- draft_readiness (qui la lit) ; le rail la lit une fois pour les seules lettres qu'il regarde.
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
      where d0.status in ('brouillon', 'pret') and d0.depose_le is null and (p_drafts is null or d0.id = any (p_drafts))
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
      and (p_drafts is null or d.id = any (p_drafts))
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

CREATE OR REPLACE FUNCTION public.draft_readiness(p_today date, p_draft uuid DEFAULT NULL::uuid)
 RETURNS TABLE(draft_id uuid, company_id uuid, project_id uuid, kind text, missing_recipient boolean, placeholders integer, empty_text boolean, window_closed_on date, common_message boolean, holes integer, fiche_manques integer, questions_ready boolean, letter_ready boolean, sendable boolean, holes_depart integer, holes_lettre integer, carte_manques text[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  -- 20261119100000 : la définition est dans draft_readiness_de (une liste de lettres) ; une lettre, ou toutes (nul).
  select * from public.draft_readiness_de(p_today, case when p_draft is not null then array[p_draft] end);
$function$;
create or replace view public.nouveaux_par_entreprise with (security_invoker = true) as
 WITH zurich AS (
         SELECT ((now() AT TIME ZONE 'Europe/Zurich'::text))::date AS today
        ), paires AS (
         -- 20261119100000 : la décision qui vaut pour chaque paire (avis, entreprise active), la règle de tri_decision_de, lue
         -- par jointures et non paire par paire : la ligne de l'entreprise ; sinon la ligne pour tout le chantier, quand elle
         -- vaut pour elle (écarter, plus tard ; un « garder » pour les entreprises cochées, ou que l'ancien Tri retenait :
         -- tri_ancien_garde_pour). Nouveau ne garde que les paires sans décision et les « plus tard » ; ils sont lus en trois
         -- parts sans recouvrement, que la base sait compter (son plan en dépend).
         -- 1. Aucune décision ne vaut pour la paire.
         SELECT p.id AS project_id,
            co.id AS company_id,
            NULL::text AS decision,
            NULL::date AS snooze_until,
            NULL::boolean AS snooze_until_permit,
            NULL::text AS liasse_regle
           FROM (public.projects p
             JOIN public.companies co ON (co.is_active))
          WHERE ((NOT (EXISTS ( SELECT 1
                   FROM public.project_company_triage t1
                  WHERE ((t1.project_id = p.id) AND (t1.company_id = co.id))))) AND (NOT (EXISTS ( SELECT 1
                   FROM public.project_company_triage t0
                  WHERE ((t0.project_id = p.id) AND (t0.company_id IS NULL) AND
                        CASE
                            WHEN (t0.decision <> 'garder'::text) THEN true
                            WHEN (cardinality(t0.cochees) > 0) THEN (co.id = ANY (t0.cochees))
                            ELSE public.tri_ancien_garde_pour(p.id, co.id)
                        END)))))
        UNION ALL
         -- 2. « Plus tard », la ligne de l'entreprise.
         SELECT t1.project_id,
            t1.company_id,
            t1.decision,
            t1.snooze_until,
            t1.snooze_until_permit,
            t1.liasse_regle
           FROM (public.project_company_triage t1
             JOIN public.companies co ON (((co.id = t1.company_id) AND co.is_active)))
          WHERE (t1.decision = 'plus_tard'::text)
        UNION ALL
         -- 3. « Plus tard » pour tout le chantier, pour une entreprise active sans ligne à elle.
         SELECT t0.project_id,
            co.id AS company_id,
            t0.decision,
            t0.snooze_until,
            t0.snooze_until_permit,
            t0.liasse_regle
           FROM (public.project_company_triage t0
             JOIN public.companies co ON (co.is_active))
          WHERE ((t0.company_id IS NULL) AND (t0.decision = 'plus_tard'::text) AND (NOT (EXISTS ( SELECT 1
                   FROM public.project_company_triage t1
                  WHERE ((t1.project_id = t0.project_id) AND (t1.company_id = co.id))))))
        )
 SELECT t.project_id,
    t.company_id,
    p.kind,
    (t.decision IS NOT NULL) AS revenu,
        CASE
            WHEN ((t.decision = 'plus_tard'::text) AND (t.snooze_until IS NOT NULL)) THEN GREATEST(p.created_at, ((t.snooze_until)::timestamp without time zone AT TIME ZONE 'Europe/Zurich'::text))
            ELSE p.created_at
        END AS entre_le,
    p.created_at
   FROM (((paires t
     JOIN public.projects p ON ((p.id = t.project_id)))
     CROSS JOIN zurich z)
     CROSS JOIN LATERAL ( SELECT COALESCE((t.snooze_until_permit AND (p.decision = ANY (ARRAY['Accordé'::text, 'Permis délivré'::text, 'Réalisé'::text]))), false) AS permit_due) s)
  WHERE (((t.decision IS NULL) OR ((t.decision = 'plus_tard'::text) AND ((t.snooze_until <= z.today) OR s.permit_due))) AND (((p.kind = 'appel_offres'::text) AND (p.offer_deadline > now())) OR ((p.kind = 'enquete'::text) AND (p.inquiry_end >= z.today)) OR ((p.kind = 'enquete'::text) AND (p.inquiry_end IS NULL) AND (p.published_on >= (z.today - 45))) OR s.permit_due OR ((t.decision = 'plus_tard'::text) AND (t.liasse_regle = 'sans_contact'::text) AND (t.snooze_until <= z.today))) AND (NOT (EXISTS ( SELECT 1
           FROM public.offer_drafts od
          WHERE ((od.project_id = t.project_id) AND (od.company_id = t.company_id) AND ((od.status = 'envoye'::text) OR (od.depose_le IS NOT NULL)))))) AND (NOT (EXISTS ( SELECT 1
           FROM public.project_contacts pc
          WHERE ((pc.project_id = t.project_id) AND (pc.status <> 'ignore'::text) AND (t.company_id = ANY (pc.company_ids)))))) AND (NOT (EXISTS ( SELECT 1
           FROM public.quotes q
          WHERE ((q.project_id = t.project_id) AND (q.company_id = t.company_id))))));
create function public.chantiers_rail_choix(p_principal boolean, p_companies uuid[], p_par_entreprise uuid[], p_projets uuid[], p_groupe uuid, p_avances boolean, p_depuis timestamp with time zone default null)
 RETURNS TABLE(choix integer, ligne public.ligne_du_rail)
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
  -- 20261119100000 : les choix d'entreprises lus en un seul calcul : 0, le choix principal (p_companies ; nul : toutes),
  -- seulement si p_principal ; puis 1, 2… : une entreprise de p_par_entreprise chacun, dans son ordre. Tout ce qui suit
  -- jusqu'aux paires ne dépend pas du choix ; les clés, les classements, les chantiers et leurs détails sont faits par choix.
  les_choix as materialized (
    select 0 as n, p_companies as ids where p_principal
    union all
    select u.o::integer, array[u.e] from unnest(p_par_entreprise) with ordinality as u(e, o)
  ),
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
  -- 20261117557000 : chaque paire de la file avec sa note, lue dans la table des notes (notes_des_paires, par la vue
  -- notes_par_entreprise), par sa clé primaire, seulement pour les entreprises choisies (cles ne garde que leurs paires).
  -- Remplace la table de clés jsonb de 20261117555000 (reconstruite à chaque appel, environ 1 Mo pour 10 000 avis ouverts).
  file_note as materialized (
    select f.project_id, f.company_id, f.revenu, f.entre_le, nt.note
    from file f
    left join public.notes_par_entreprise nt
      on nt.project_id = f.project_id and nt.company_id = f.company_id
     -- 20261119100000 : la note de chaque paire, quel que soit le choix (cles ne garde que les paires de chaque choix).
  ),
  -- Délai fermé ces 7 derniers jours : un appel d'offres dès son heure limite passée (ce matin compris), une enquête le
  -- lendemain de sa fin suivie (rail_fin_suivie).
  -- 20261118210000 : la sorte et le délai de l'avis gardés ici (la branche des fermés ne relit plus projects par paire).
  fermes as materialized (
    select p.id, x.fin, p.kind, p.offer_deadline
    from public.projects p
    -- 20261118210000 : rail_fin_suivie écrite en place (la fonction, avec son search_path, n'est pas mise en ligne par le
    -- planificateur : un appel par avis).
    cross join lateral (select case when p.kind = 'appel_offres' then case when (p.offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then (p.offer_deadline at time zone 'Europe/Zurich')::date - 1 else (p.offer_deadline at time zone 'Europe/Zurich')::date end else coalesce(p.inquiry_end, p.published_on + 45, (p.created_at at time zone 'Europe/Zurich')::date + 45) end as fin) x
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
      -- 20261119100000 : anti-jointures (not exists) que la base fait par table de hachage, et qui restent bonnes quand la
      -- liste ne tient plus en mémoire (un not in relirait alors toute la liste pour chaque ligne).
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = l.company_id)
    union all
    select l.project_id, a.id, l.decision, l.liasse, l.decided_at
    from lignes l
    cross join actives a
    where l.company_id is null
      -- La ligne de l'entreprise, lue dans la table par son index (lignes ne garde que les avis de v_projets, comme l).
      and not exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.company_id = a.id)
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
  -- 20261116200000 : les relances réservées (« Envoi en cours ») : pas parties, jamais « à relancer » tant que la marque
  -- est là (lettres_et_offres les met dans « Est-elle partie ? »).
  reservees as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  ),
  -- 20261118210000 : l'état des seules lettres que le rail lit : celles d'une entreprise qui a gardé le chantier (decisions,
  -- « garder » : la branche des brouillons et « lettre à préparer » ne lisent qu'elles), et non de toutes les lettres. Pour
  -- quelques chantiers (v_projets, 20261117555000), seulement les leurs.
  readiness as materialized (
    -- 20261119100000 : l'état des seules lettres que le rail lit (lettre ouverte d'une entreprise qui a gardé le chantier,
    -- pour quelques chantiers : seulement les leurs), lu en un seul calcul pour cette liste de lettres (draft_readiness_de).
    select r.* from public.draft_readiness_de(v_jour, array(
      select od.id from public.offer_drafts od
      where od.status in ('brouillon', 'pret') and od.depose_le is null
        -- Pas de filtre sur v_projets ici : les décisions ne portent déjà que sur v_projets (lignes).
        and exists (select 1 from decisions dg where dg.project_id = od.project_id and dg.company_id = od.company_id and dg.decision = 'garder'))) r
  ),
  -- 20261118210000 : les chantiers qui ont une lettre ouverte (brouillon ou prête, pas déposée) : ceux que draft_readiness
  -- rendait, pour les tours de questions.
  lettres_ouvertes as materialized (
    select distinct od.project_id from public.offer_drafts od
    where od.status in ('brouillon', 'pret') and od.depose_le is null
      and (v_projets is null or od.project_id = any (v_projets))
  ),
  -- Tours de questions des appels d'offres suivis : simap (raw.detail.dates.qnas[].date) et fiche du dossier lu par l'IA
  -- (key_dates dont le libellé parle de questions). prochain : le premier à partir d'aujourd'hui ; passees : des dates sont
  -- connues et toutes sont passées.
  questions as materialized (
    select p.id as project_id,
      min(x.jour) filter (where x.jour >= v_jour) as prochain,
      count(x.jour) > 0 and count(x.jour) filter (where x.jour >= v_jour) = 0 as passees
    from public.projects p
    -- 20261118210000 : les tours de questions de l'avis lus une fois dans raw (gros, rangé à part : chaque accès le relisait).
    cross join lateral (select p.raw #> '{detail,dates,qnas}' as qnas offset 0) rq
    cross join lateral (
      select public.jour_ou_nul(e.value ->> 'date') as jour
      from jsonb_array_elements(case when jsonb_typeof(rq.qnas) = 'array' then rq.qnas else '[]'::jsonb end) e
      union all
      select public.jour_ou_nul(k.value ->> 'date')
      from public.tender_dossiers td
      cross join lateral jsonb_array_elements(case when jsonb_typeof(td.extraction -> 'key_dates') = 'array'
        then td.extraction -> 'key_dates' else '[]'::jsonb end) k
      where td.project_id = p.id and td.status = 'done' and k.value ->> 'label' ~* 'question'
    ) x
    where p.kind = 'appel_offres'
      and p.id in (select f.project_id from file f union select lo.project_id from lettres_ouvertes lo union select d.project_id from decisions d)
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
      null::uuid as objet_id, null::text as objet_sorte, false as m_dest, 0 as m_fiche,
      -- 20261117555000, 20261117557000 : la note de la paire, lue une fois dans file_note.
      f.note
    from file_note f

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
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0, null::integer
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
        -- 20261116220000 : la carte de l'entreprise (offre : sa fiche ; lettre : l'en-tête et la signature).
        when r.fiche_manques > 0 or cardinality(r.carte_manques) > 0 then 'fiche_incomplete'
        when not r.letter_ready then 'texte_vide'
      end,
      od.created_at,
      case when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then od.next_action_on end, null, r.holes_depart, 0,
      r.letter_ready and od.outcome is distinct from 'pas_joint',
      r.kind = 'offre' and r.questions_ready and not coalesce(q.passees, false),
      not r.letter_ready and r.window_closed_on is null and od.outcome is distinct from 'pas_joint',
      false, false,
      od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' and (od.next_action_on is null or od.next_action_on <= v_jour),
      r.draft_id, r.kind, r.kind = 'prise_de_contact' and r.missing_recipient, r.fiche_manques, null::integer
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
      pc.status in ('pret', 'a_imprimer') and not m.joignable, 0, null::integer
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
        (select coalesce(sum((select least(count(*), 200) from regexp_matches(t.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as x(m) where not ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*$' or (right(x.m[1], 1) = ']' and ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*essai\s*$' or (x.m[2] = '(' and (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter')))))), 0)::int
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
        -- 20261117540000 : une relance proposée écartée par le patron (« Ne pas relancer ») et pas de nouvelle date : rien à
        -- dater. Une relance écartée d'office après un envoi raté (follow_ups_suivi_termine : le suivi était terminé ou le
        -- chantier écarté) garde le message de l'échec (send_error) : elle ne compte pas, la lettre rouverte se redemande.
        when s.relance_on is null and not s.ecarte and not d.group_member
          -- 20261117550000 : écartée par le patron (ecartee_par), plus seulement « sans message d'échec ».
          and not exists (select 1 from public.follow_ups f where f.status = 'ignore' and f.ecartee_par = 'patron'
                          and (f.draft_id = d.id or f.draft_id = lead.id))
          then 'relance_a_dater'
      end,
      case
        when d.outcome = 'gagne' then coalesce(d.outcome_updated_at, d.sent_at)
        when d.outcome = 'devis' then coalesce(d.quoted_at, d.outcome_updated_at, d.sent_at)
        when d.outcome = 'perdu' then coalesce(d.outcome_updated_at, d.sent_at)
        else coalesce(d.sent_at, d.updated_at)
      end,
      s.relance_on, coalesce(pc.sent_via, d.sent_via), 0, 0,
      false, false, false, false, false, s.relance, null, null, false, 0, null::integer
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
        -- 20261117550000 : la relance d'un message commun est celle de la lettre signataire : la ligne d'une entreprise membre
        -- n'a ni date de relance, ni « Relance due », ni « Pas de date de relance » (lettres_a_suivre la compte chez la
        -- signataire seule).
        case when d.group_member then null
          when d.outcome is null or d.outcome not in ('gagne', 'perdu') then coalesce(d.next_action_on, lead.next_action_on) end as relance_on,
        -- 20261117550000 : un chantier écarté pour l'entreprise n'a plus de relance (20261117460000) : ni « Relance due », ni
        -- « Pas de date de relance ».
        exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'ecarter') as ecarte
    ) r0
    cross join lateral (
      select
        r0.relance_on,
        r0.ecarte,
        (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and not r0.ecarte and not d.group_member
          and (r0.relance_on <= v_jour
            or exists (select 1 from a_valider v where v.draft_id = d.id or v.draft_id = lead.id))
          and not exists (select 1 from reservees rv where rv.draft_id = d.id or rv.draft_id = lead.id) as relance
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
      null, null, false, 0, null::integer
    from public.offer_drafts d
    where d.depose_le is not null
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Envoi pas encore confirmé (« Envoi en cours ») : pas Contacté ; l'envoi est un geste validé par une personne, le
    -- chantier reste donc Gardé (sous-état envoi_en_cours, la lettre à ouvrir), même sans décision du Tri. Il n'est plus
    -- dans la file : ni Nouveau, ni visé par le geste en bloc.
    select d.project_id, null, d.company_id, 2, null, 0, 2, 'envoi_en_cours', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, d.id, d.kind, false, 0, null::integer
    from public.offer_drafts d
    where d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 10, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, null, null, false, 0, null::integer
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
        -- 20261117510000 : description vide, aucune lecture n'a eu lieu : les plans se préparent (ou leur préparation a échoué).
        when q.status = 'processing' then case when public.devis_en_preparation(q.description) then 'preparation' else 'lecture' end
        when q.status = 'error' then case when public.devis_en_preparation(q.description) then 'erreur_preparation' else 'erreur_lecture' end
        -- 20261117210000 : un envoi par e-mail réservé, pas encore confirmé ; un devis envoyé puis modifié (à renvoyer).
        when g.suspens then 'envoi_en_suspens'
        when q.sent_at is null then case when g.prix_manquants > 0 then 'a_completer' else 'pret' end
        when g.a_renvoyer then 'a_renvoyer'
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end,
      case
        when g.signe or q.outcome = 'perdu' then null
        when q.status = 'processing' then case when public.devis_en_preparation(q.description) then 'preparation_en_cours' else 'lecture_en_cours' end
        when q.status = 'error' then case when public.devis_en_preparation(q.description) then 'erreur_preparation' else 'erreur_lecture' end
        when g.suspens then null
        when (q.sent_at is null or g.a_renvoyer) and g.prix_manquants > 0 then 'prix_manquant'
        when q.sent_at is null or g.a_renvoyer then 'devis_non_envoye'
        -- 20261117410000 : une question attend : ni « relance due » ni « relance à dater » (répondre d'abord).
        when g.question and q.sent_at is not null then null
        when g.relance then 'relance_due'
        -- 20261117540000 : une relance proposée écartée (« Ne pas relancer ») et pas de nouvelle date : rien à dater.
        -- 20261117550000 : écartée par le patron ; un devis « laissé » ne réclame plus rien.
        when q.next_action_on is null and q.laisse_le is null
          and not exists (select 1 from public.follow_ups f where f.quote_id = q.id and f.status = 'ignore' and f.ecartee_par = 'patron') then 'relance_a_dater'
      end,
      case
        when g.signe then coalesce(q.accepted_at, q.outcome_updated_at, q.sent_at, q.created_at)
        when q.outcome = 'perdu' then coalesce(q.outcome_updated_at, q.created_at)
        else q.created_at
      end,
      case when not g.signe and q.outcome is distinct from 'perdu' and q.sent_at is not null and not g.a_renvoyer and not g.suspens then q.next_action_on end,
      q.sent_channel,
      0,
      case when g.signe or q.outcome = 'perdu' then 0 else g.prix_manquants end,
      false, false, false,
      g.ouvert_non_envoye and g.prix_manquants = 0,
      g.ouvert_non_envoye and g.prix_manquants > 0,
      g.relance, null, null, false, 0, null::integer
    from public.quotes q
    cross join lateral (
      select
        coalesce(q.outcome = 'gagne', false)
          or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        -- Prix manquants : postes du devis de base sans prix (les options sont toujours chiffrées), comme quoteTotals.
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens,
        -- 20261117410000 : une question du client attend sa réponse (devis_question_en_attente, la règle en un seul endroit).
        public.devis_question_en_attente(q.id) as question
    ) g0
    cross join lateral (
      select
        g0.signe,
        g0.prix_manquants,
        g0.suspens,
        g0.question,
        -- 20261117210000 : envoyé puis modifié (pas signé, pas perdu, pas en suspens) : à renvoyer, « à finir ».
        q.status = 'done' and not g0.signe and q.outcome is distinct from 'perdu' and not g0.suspens
          and q.sent_version is not null and q.version > q.sent_version as a_renvoyer,
        q.status = 'done' and not g0.signe and q.outcome is distinct from 'perdu' and not g0.suspens
          and (q.sent_at is null or (q.sent_version is not null and q.version > q.sent_version)) as ouvert_non_envoye,
        not g0.signe and q.sent_at is not null and q.outcome is distinct from 'perdu' and not g0.suspens
          and not (q.sent_version is not null and q.version > q.sent_version)
          and (q.next_action_on <= v_jour or exists (select 1 from a_valider v where v.quote_id = q.id))
          and not exists (select 1 from reservees rv where rv.quote_id = q.id)
          -- 20261117410000 : une question attend : on répond d'abord, on ne relance pas.
          and not g0.question as relance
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
      case when f.kind = 'appel_offres' then f.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0, null::integer
    from fermes f
    cross join actives x(cid)
    -- 20261119100000 : anti-jointures (not exists), bonnes aussi quand les décisions ne tiennent plus en mémoire.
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
      -- 20261118210000 : la clé comparée octet par octet (collate "C") dans les tris et regroupements qui suivent : même ordre
      -- que l'ordre par défaut pour ces clés ('p:' ou 'q:' puis un uuid en minuscules), plusieurs fois moins cher.
      (case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end) collate "C" as cle,
      lc.n as choix,
      pa.*,
      pa.company_id is null or exists (select 1 from actives a where a.id = pa.company_id) as actif
    from paires pa
    -- Une paire sans entreprise (décision d'un chantier qui n'est plus pertinent) n'est vue qu'avec toutes les entreprises.
    join les_choix lc on lc.ids is null or pa.company_id = any (lc.ids)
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
      max(c.rang) over (partition by c.choix, c.cle, c.company_id) as rang_ent,
      min(case when c.rang = 0 then c.hors_ordre end) over w as hors_min,
      row_number() over o as n,
      first_value(c.company_id) over o as rep
    from utiles c
    window
      w as (partition by c.choix, c.cle),
      o as (partition by c.choix, c.cle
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
      c.choix,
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
    group by c.choix, c.cle
  ),
  -- 20261119100000 : ce que la ligne lit de son avis et de son devis, lu une fois par avis et par devis (et non une fois par
  -- choix d'entreprises), puis rattaché à chaque chantier.
  infos_avis as materialized (
    select
      p.id as project_id,
      p.kind as p_kind, p.canton as p_canton, p.commune as p_commune, p.inquiry_end as p_inquiry_end,
      p.offer_deadline as p_offer_deadline,
      p.title as p_title, a.summary as a_summary, p.description as p_description, p.nature as p_nature,
      coalesce(ar.name, nullif(btrim(p.architect), '')) as p_architecte,
      a.size as p_taille,
      p.created_at as p_created_at,
      qu.prochain as p_questions_on,
      -- 20261118210000 : jour_limite et rail_fin_suivie écrites en place (un appel par ligne sinon) ; la même règle que ces deux
      -- fonctions, à changer avec elles.
      case when p.kind = 'appel_offres' then case when (p.offer_deadline at time zone 'Europe/Zurich')::time = time '00:00'
        then (p.offer_deadline at time zone 'Europe/Zurich')::date - 1 else (p.offer_deadline at time zone 'Europe/Zurich')::date end
        else p.inquiry_end end as fenetre,
      -- Fin suivie (fermeture et « délai passé ») : rail_fin_suivie, jamais affichée comme une fin d'enquête.
      fs.fin as fin_suivie,
      -- Délai fermé : heure limite d'offre passée, fin suivie d'enquête avant aujourd'hui.
      coalesce(case
        when p.kind = 'appel_offres' then p.offer_deadline <= now()
        when p.kind = 'enquete' then fs.fin < v_jour
      end, false) as ferme
    from (select distinct ch.project_id from chantiers ch where ch.project_id is not null) u
    join public.projects p on p.id = u.project_id
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    left join questions qu on qu.project_id = p.id
    cross join lateral (select case when p.kind = 'appel_offres' then case when (p.offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then (p.offer_deadline at time zone 'Europe/Zurich')::date - 1 else (p.offer_deadline at time zone 'Europe/Zurich')::date end else coalesce(p.inquiry_end, p.published_on + 45, (p.created_at at time zone 'Europe/Zurich')::date + 45) end as fin) fs
  ),
  infos_devis as materialized (
    select
      q.id as quote_id,
      q.title as q_title,
      q.client_name as q_client, q.accept_until as q_accept_until, q.works_start_on as q_works_start_on,
      q.number as q_numero,
      -- Devis : statut (mêmes mots que le sous-état d'une ligne Devis), montants enregistrés, prix manquants.
      case
        when qd.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then case when public.devis_en_preparation(q.description) then 'preparation' else 'lecture' end
        when q.status = 'error' then case when public.devis_en_preparation(q.description) then 'erreur_preparation' else 'erreur_lecture' end
        when qd.suspens then 'envoi_en_suspens'
        when q.sent_at is null then case when qd.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.sent_version is not null and q.version > q.sent_version then 'a_renvoyer'
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end as q_statut,
      coalesce(case when qd.signe_en_ligne then q.accepted_net end, q.outcome_amount, q.total) as q_ht,
      case when qd.signe_en_ligne then q.accepted_gross end as q_ttc,
      qd.prix_manquants as q_prix_manquants
    from (select distinct ch.quote_id from chantiers ch where ch.quote_id is not null) u
    join public.quotes q on q.id = u.quote_id
    cross join lateral (
      select
        coalesce(q.outcome = 'gagne', false) or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signe_en_ligne,
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens
    ) qd
  ),
  -- Messages de clients sans réponse (handled_at nul) sur les devis lus, des entreprises actives, lus une fois ; puis, par
  -- chantier et par choix, ceux de ses devis (le chantier ; sans chantier, le devis ou son groupe) et des entreprises choisies.
  messages as materialized (
    select q2.project_id, coalesce(q2.group_id, q2.id) as groupe, q2.company_id, q2.id as quote_id, qm.created_at
    from public.quotes q2
    join public.quote_messages qm on qm.quote_id = q2.id and qm.handled_at is null
    where q2.status = 'done'
      and exists (select 1 from actives a where a.id = q2.company_id)
  ),
  messages_par as (
    select x.choix, x.cle, count(*)::int as nb, min(x.created_at) as depuis,
      (array_agg(x.quote_id order by x.created_at, x.quote_id))[1] as devis
    from (
      select ch.choix, ch.cle, m.company_id, m.quote_id, m.created_at
      from chantiers ch join messages m on m.project_id = ch.project_id
      union all
      select ch.choix, ch.cle, m.company_id, m.quote_id, m.created_at
      from chantiers ch join messages m on m.groupe = substring(ch.cle from 3)::uuid
      where ch.project_id is null
    ) x
    join les_choix lc on lc.n = x.choix
    where lc.ids is null or x.company_id = any (lc.ids)
    group by x.choix, x.cle
  ),
  details as (
    select
      ch.*,
      ia.p_kind, ia.p_canton, ia.p_commune, ia.p_inquiry_end, ia.p_offer_deadline,
      coalesce(ia.p_title, ia.a_summary, ia.p_description, ia.p_nature, idv.q_title) as p_titre,
      ia.p_architecte,
      idv.q_client, idv.q_accept_until, idv.q_works_start_on,
      ia.p_taille,
      idv.q_numero,
      idv.q_statut,
      idv.q_ht,
      idv.q_ttc,
      idv.q_prix_manquants,
      coalesce(mc.nb, 0) as mc_nb, mc.depuis as mc_depuis, mc.devis as mc_devis,
      null::text as f_liasse_regle,
      ia.p_created_at,
      ia.p_questions_on,
      ia.fenetre,
      ia.fin_suivie,
      coalesce(ia.ferme, false) as ferme
    from chantiers ch
    left join infos_avis ia on ia.project_id = ch.project_id
    left join infos_devis idv on idv.quote_id = ch.quote_id
    left join messages_par mc on mc.choix = ch.choix and mc.cle = ch.cle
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
      f.choix, f.cle, f.project_id, f.quote_id,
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
    s.choix,
    row(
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
    )::public.ligne_du_rail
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
CREATE OR REPLACE FUNCTION public.chantiers_rail_partiel(p_companies uuid[], p_projets uuid[], p_groupe uuid, p_avances boolean, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[], note_tri integer, fin_proche boolean, nouveau_du_matin boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
  -- 20261119100000 : le rail d'un choix d'entreprises, lu dans chantiers_rail_choix (le calcul, qui sait aussi lire plusieurs
  -- choix d'un coup : la lecture de l'accueil et les nombres par entreprise).
  select (x.ligne).* from public.chantiers_rail_choix(true, p_companies, null, p_projets, p_groupe, p_avances, p_depuis) x;
$function$;
create function public.chantiers_page_sur(p_rail public.ligne_du_rail[], p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0, p_note_min integer DEFAULT NULL::integer, p_cle text DEFAULT NULL::text, p_chiffres boolean DEFAULT true, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone, p_apres_cle text DEFAULT NULL::text, p_cles text[] DEFAULT NULL::text[], p_commune text DEFAULT NULL::text, p_canton text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare
  v_cles constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve',
    -- Hors de listes (colonnes du rail) : plus loin pour une entreprise, encore à trier pour une autre ; appel d'offres
    -- qui se termine d'ici 7 jours ; Nouveau arrivé depuis la dernière collecte.
    'encore_a_trier', 'fin_proche', 'nouveaux_du_matin'];
  v_notes constant int[] := array[5, 4, 3, 2, 1, 0];
  -- Listes qui ne contiennent jamais une ligne seulement Nouveau.
  v_avancees constant text[] := array[
    'a_relire', 'questions_a_envoyer', 'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances',
    'offres_gardees_a_rendre', 'messages_clients', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve', 'encore_a_trier'];
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_projets uuid[];
  v_groupe uuid;
  v_avances boolean := false;
  v_note_min integer := p_note_min;
  v_resultat jsonb;
  -- 20261115270000 : la place d'ordre d'où reprendre (p_apres_cle, clé opaque lue en quatre parts).
  v_suite text[];
  v_k1 integer;
  v_k2 numeric;
  v_k3 numeric;
  v_k4 text;
  -- 20261115280000 : l'empreinte de la liste, des entreprises et des filtres, portée par la clé de suite.
  v_fp text;
begin
  if p_liste is not null and not (p_liste = any (v_cles)) then
    raise exception 'chantiers_page : liste inconnue « % »', p_liste using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 500 then
    raise exception 'chantiers_page : de 0 à 500 lignes par page' using errcode = '22023';
  end if;
  if p_apres is null or p_apres < 0 then
    raise exception 'chantiers_page : position de départ négative' using errcode = '22023';
  end if;
  if p_note_min is not null and p_note_min not between 0 and 5 then
    raise exception 'chantiers_page : note minimale de 0 à 5' using errcode = '22023';
  end if;
  if p_cle is not null and (p_liste is not null or p_cle !~ '^[pq]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'chantiers_page : un chantier (p:… ou q:…) sans liste' using errcode = '22023';
  end if;
  -- 20261117300000 : plusieurs chantiers d'un coup (p_cles : 1 à 100 clés p:…), seuls.
  if p_cles is not null and (p_cle is not null or p_liste is not null or p_apres_cle is not null
      or p_commune is not null or p_canton is not null or cardinality(p_cles) not between 1 and 100
      or exists (select 1 from unnest(p_cles) k
                 where k is null or k !~ '^p:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
    raise exception 'chantiers_page : de 1 à 100 chantiers (p:…), sans chantier seul, liste, suite ni commune' using errcode = '22023';
  end if;
  -- 20261117300000 : la liste d'une commune (p_commune et p_canton ensemble), sans chantier seul.
  if (p_commune is null) <> (p_canton is null)
     or (p_commune is not null and (p_cle is not null or public.commune_cle(p_commune) is null)) then
    raise exception 'chantiers_page : une commune et son canton, ensemble, sans chantier seul' using errcode = '22023';
  end if;
  v_fp := left(md5(coalesce(p_liste, '') || '|'
    || coalesce((select string_agg(distinct x::text, ',' order by x::text) from unnest(p_companies) as x), case when p_companies is null then '*' else '' end)
    || '|' || coalesce(p_note_min::text, '') || '|' || coalesce(extract(epoch from p_depuis)::text, '')
    -- 20261117300000 : la commune entre dans l'empreinte (rien ne change sans commune : les clés d'avant restent bonnes).
    || case when p_commune is not null then '|c:' || p_canton || ':' || public.commune_cle(p_commune) else '' end), 12);
  if p_apres_cle is not null then
    if p_cle is not null or p_apres <> 0 then
      raise exception 'chantiers_page : une clé de suite, sans chantier ni position' using errcode = '22023';
    end if;
    -- 20261115280000 : lecture et conversions dans le même bloc (une clé forgée rend 22023, jamais 22003).
    begin
      v_suite := regexp_match(convert_from(decode(translate(p_apres_cle, '-_', '+/')
        || repeat('=', (4 - length(p_apres_cle) % 4) % 4), 'base64'), 'UTF8'),
        '^v2\|([0-9a-f]{12})\|(-?[0-9]+)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|([pq]:[0-9a-f-]{36})$');
      v_k1 := v_suite[2]::integer;
      v_k2 := v_suite[3]::numeric;
      v_k3 := v_suite[4]::numeric;
      v_k4 := v_suite[5];
    exception when others then
      v_suite := null;
    end;
    if v_suite is null then
      raise exception 'chantiers_page : clé de suite illisible' using errcode = '22023';
    end if;
    if v_suite[1] <> v_fp then
      raise exception 'chantiers_page : clé de suite d''une autre liste (liste, entreprises ou filtres différents)' using errcode = '22023';
    end if;
  end if;
  if p_chiffres is null then
    raise exception 'chantiers_page : chiffres vrai ou faux' using errcode = '22023';
  end if;
  if p_cle like 'p:%' then
    v_projets := array[substring(p_cle from 3)::uuid];
    v_note_min := null;
  elsif p_cle like 'q:%' then
    v_groupe := substring(p_cle from 3)::uuid;
    v_note_min := null;
  elsif p_cles is not null then
    v_projets := array(select distinct substring(k from 3)::uuid from unnest(p_cles) k);
    v_note_min := null;
  elsif p_commune is not null then
    -- Même canton, même clé de commune (commune_cle : « Carouge (GE) » et « Carouge » se rejoignent).
    v_projets := array(select p.id from public.projects p
                       where p.canton = p_canton and public.commune_cle(p.commune) = public.commune_cle(p_commune));
  elsif not p_chiffres and p_liste = any (v_avancees) then
    v_avances := true;
  end if;

  with
  -- Les lignes du choix, sans les Nouveau notés sous p_note_min ; « encore à trier » éteint sous elle.
  -- 20261117320000 : les lignes du rail, lues une fois avant tout filtre (une commune y cherche ses avis sans ligne).
  -- 20261119100000 : p_rail, le rail du choix déjà lu (chantiers_rail_partiel(p_companies, nul, nul, faux, p_depuis), toutes
  -- ses lignes) : l'accueil lit une fois le rail et en tire plusieurs pages ; nul : le rail est lu ici, comme avant.
  r0 as materialized (
    select x.* from public.chantiers_rail_partiel(p_companies, v_projets, v_groupe, v_avances, p_depuis) x
    where p_rail is null
    union all
    select x.* from unnest(p_rail) x
    where p_rail is not null
  ),
  r as materialized (
    select x.*,
      x.encore_a_trier and (v_note_min is null or x.note_tri is null or x.note_tri >= v_note_min) as encore
    from r0 x
    -- Un avis pas encore lu par l'IA (sans note) reste visible, compté dans nouveau_sans_note.
    where (v_note_min is null or x.rang <> 1 or x.note_tri is null or x.note_tri >= v_note_min)
      -- 20261117300000 : plusieurs chantiers ou une commune : seulement leurs lignes (pas un devis sans chantier).
      and (p_cles is null and p_commune is null or x.project_id = any (v_projets))
  ),
  -- 20261118210000 : chaque nombre compté en un seul passage sur les lignes (une ligne par clé, chaque liste une fois par
  -- ligne), et non un passage par nombre (28).
  comptes as (
    select k.k, coalesce(c.n, 0::bigint) as n
    from unnest(v_cles) k
    left join (
      select x.k, count(*) as n
      from r
      cross join lateral (
        select distinct l.k from unnest(r.listes) as l(k)
        where l.k is not null and l.k not in ('encore_a_trier', 'fin_proche', 'nouveaux_du_matin')
        union all select 'encore_a_trier' where r.encore
        union all select 'fin_proche' where r.fin_proche
        union all select 'nouveaux_du_matin' where r.nouveau_du_matin
      ) x
      group by x.k
    ) c on c.k = k.k
  ),
  liste as (
    select r.* from r
    where case
      when p_cle is not null then r.cle = p_cle
      when p_cles is not null then r.cle = any (p_cles)
      -- 20261117300000 : une commune sans liste : tous ses chantiers, sur le rail ou hors du rail.
      when p_liste is null and p_commune is not null then r.etape is not null or r.hors_rail is not null
      when p_liste is null then r.etape is not null
      when p_liste = 'encore_a_trier' then r.encore
      when p_liste = 'fin_proche' then r.fin_proche
      when p_liste = 'nouveaux_du_matin' then r.nouveau_du_matin
      else p_liste = any (r.listes)
    end
    union all
    -- 20261117320000 : une commune sans liste montre tout : un avis de la commune qui n'a aucune ligne (fermé depuis plus
    -- de 7 jours sans rien de décidé ni d'envoyé, ni de devis) y figure, hors du rail, état « termine », sans liste ;
    -- les mêmes champs qu'une ligne du rail (titre, architecte, échéance, fin suivie comme une ligne « clos »).
    select 'p:' || p.id, p.id, null::uuid, null::text, 'termine'::text, 0, 'termine'::text, null::text, '{}'::uuid[],
      p.kind, p.canton, p.commune, coalesce(p.title, a.summary, p.description, p.nature),
      coalesce(ar.name, nullif(btrim(p.architect), '')), null::text,
      case when fx.fenetre is not null then case when p.kind = 'appel_offres' then 'offre' else 'fin_enquete' end end,
      fx.fenetre, case when p.kind = 'appel_offres' and fx.fenetre is not null then p.offer_deadline end,
      p.inquiry_end, p.offer_deadline, null::date, null::date, null::text,
      case when p.kind = 'appel_offres' then p.offer_deadline
        else public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at)::timestamp at time zone 'Europe/Zurich' end,
      0, 0, null::text, null::text, false, false, false, false, false, false, false, '{}'::text[], false,
      case when p.kind = 'appel_offres' then fx.fenetre end,
      case when p.kind = 'appel_offres' then
        case when (p.offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then '24:00'
          else to_char(p.offer_deadline at time zone 'Europe/Zurich', 'HH24:MI') end
      end,
      null::text, a.size, null::text, null::text, null::numeric, null::numeric, null::integer, null::uuid, null::text,
      false, 0, 0, false, 0, null::timestamptz, null::uuid, false, '{}'::uuid[], null::integer, false, false,
      false
    from public.projects p
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    cross join lateral (
      select case when p.kind = 'appel_offres' then public.jour_limite(p.offer_deadline) else p.inquiry_end end as fenetre
    ) fx
    where p_commune is not null and p_liste is null and p.id = any (v_projets)
      and not exists (select 1 from r0 where r0.project_id = p.id)
  ),
  -- 20261115240000 : après la note, la vraie échéance de l'avis, la plus proche d'abord, à la même échelle de temps :
  -- l'heure limite de l'offre d'un appel d'offres, la fin de la journée de fin d'enquête (minuit à Zurich, le lendemain)
  -- d'une enquête ; sans échéance (enquête sans fin publiée, devis sans projet) en dernier ; puis l'entrée la plus récente,
  -- puis la clé (unique : ordre total, la pagination ne saute ni ne répète aucune ligne). echeance_* (la prochaine
  -- échéance, questions comprises) ne sert plus à l'ordre.
  -- 20261115270000 : le même ordre en quatre parts sans nul (k1 : la note, la plus haute d'abord, sans note en dernier ; k2 :
  -- l'échéance en secondes, sans échéance en dernier ; k3 : l'entrée, la plus récente d'abord ; puis la clé), pour reprendre
  -- une liste à une place d'ordre (p_apres_cle), même si la ligne de cette place n'y est plus.
  choix as (
    select l.*, o.k1, o.k2, o.k3, row_number() over (order by o.k1, o.k2, o.k3, l.cle) as ord
    from liste l
    cross join lateral (
      -- 20261117320000 : un avis « termine » après tous les autres (k1 = 2), le plus récemment fermé d'abord.
      select case when l.hors_rail = 'termine' then 2 else coalesce(-l.note_tri, 1) end as k1,
        case when l.hors_rail = 'termine' then coalesce(-extract(epoch from l.entre_le), 'Infinity'::numeric)
        else coalesce(extract(epoch from case l.sorte
          when 'appel_offres' then l.offer_deadline
          when 'enquete' then (l.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
        end), 'Infinity'::numeric) end as k2,
        coalesce(-extract(epoch from l.entre_le), 'Infinity'::numeric) as k3
    ) o
  ),
  -- La page et une ligne de plus (qui dit s'il y a une suite) : choix n'est lu qu'une fois.
  page_plus as (
    select c.* from choix c
    where case when p_apres_cle is null then c.ord > p_apres and c.ord <= p_apres + p_limite + 1
      else (c.k1, c.k2, c.k3, c.cle) > (v_k1, v_k2, v_k3, v_k4) end
    order by c.ord
    limit p_limite + 1
  ),
  page as (
    select c.* from page_plus c order by c.ord limit p_limite
  ),
  -- 20261115280000 : la règle unique (tri_a_trier) : les entreprises qui ont chaque chantier de la page à trier
  -- (nouveaux_par_entreprise, lue une fois), revenu : avec un « plus tard » revenu.
  a_trier as materialized (
    select n.project_id, n.company_id, n.revenu from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select pg.project_id from page pg where pg.project_id is not null))
  ),
  -- Toutes les entreprises que le chantier concerne, quel que soit le choix d'entreprises (une décision vaut pour tout le
  -- chantier) : celles que l'analyse juge pertinentes (score 1 à 3, entreprises actives), plus celles qui y ont un brouillon,
  -- un message commun, un devis ou une décision « garder » à elle. cochee : celles que le Tri coche par défaut (actives, score 2 ou
  -- plus). Lues pour les seules lignes de la page.
  concernees as (
    select pg.cle, e.company_id, max(e.score)::int as score, bool_or(e.objet) as objet
    from page pg
    cross join lateral (
      select m.company_id, m.score, false as objet from public.project_matches m where m.project_id = pg.project_id
      union all
      select d.company_id, null, true from public.offer_drafts d where d.project_id = pg.project_id and d.status <> 'ignore'
      union all
      select x.cid, null, true from public.project_contacts pc cross join unnest(pc.company_ids) as x(cid)
      where pc.project_id = pg.project_id and pc.status <> 'ignore'
      union all
      select t.company_id, null, true from public.project_company_triage t
      where t.project_id = pg.project_id and t.company_id is not null and t.decision = 'garder'
      union all
      -- Une entreprise dont le « plus tard » est revenu (à trier pour ce chantier : a_trier) figure, sans décision.
      select a.company_id, null, false from a_trier a where a.project_id = pg.project_id and a.revenu
      union all
      select q.company_id, null, true from public.quotes q
      where q.project_id = pg.project_id
         or (pg.project_id is null and (q.id = pg.quote_id
           or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    ) e
    group by pg.cle, e.company_id
  ),
  -- Pourquoi une entreprise n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi confirmé sur ce
  -- chantier) ; hors_metier (appel d'offres dont les lots officiels, tous du bâtiment, ne correspondent à aucun de ses
  -- métiers) ; peu_pertinente (score sous 2, ou aucun). decision : la décision du Tri qui vaut pour elle (la sienne, sinon
  -- celle de tout le chantier si elle est pertinente ; non_retenue : chantier gardé par l'ancien chemin pour d'autres
  -- entreprises cochées), geste : de quoi l'annuler. Inchangé (lot 11), sauf l'envoi pas encore confirmé.
  raisons as (
    select c.cle, c.company_id, c.score, c.objet, co.name, co.is_active,
      -- Lot 13 : la décision qui vaut pour elle (tri_decision_de : une ancienne décision pour tout le chantier vaut pour
      -- toutes les entreprises actives, un ancien « garder » pour celles qu'il retenait) ; nulle : rien de décidé pour elle.
      -- 20261115270000 : un « plus tard » échu ne vaut plus (même règle que tri_report_echu) : rien de décidé pour elle.
      case when not ex.echu then dz.decision end as decision,
      case when not ex.echu then dz.geste end as geste,
      case
        when not co.is_active then 'inactive'
        when exists (select 1 from public.offer_drafts d where d.project_id = pg.project_id and d.company_id = c.company_id
                       and d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours')
          then 'deja_envoye'
        when pr.kind = 'appel_offres' and cardinality(pr.lots_cfc) > 0
          and not exists (select 1 from unnest(pr.lots_cfc) as l(code) where left(l.code, 1) <> '2')
          and not exists (
            select 1
            from unnest(pr.lots_cfc) as lot(code)
            cross join unnest(co.cfc_codes) as metier(code)
            cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
            where length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
          ) then 'hors_metier'
        when coalesce(c.score, 0) < 2 then 'peu_pertinente'
      end as non_cochee
    from concernees c
    join public.companies co on co.id = c.company_id
    join page pg on pg.cle = c.cle
    left join public.projects pr on pr.id = pg.project_id
    left join lateral public.tri_decision_de(pg.project_id, c.company_id) dz on true
    cross join lateral (
      select exists (select 1 from a_trier a where a.project_id = pg.project_id and a.company_id = c.company_id and a.revenu) as echu
    ) ex
  ),
  entreprises as (
    select r.cle,
      jsonb_agg(jsonb_build_object(
        'id', r.company_id,
        'score', r.score,
        'pertinence', case r.score when 3 then 'tres_pertinent' when 2 then 'pertinent' when 1 then 'possible' end,
        'active', r.is_active,
        'cochee', r.non_cochee is null,
        'non_cochee', r.non_cochee,
        'objet', r.objet,
        'decision', r.decision,
        'geste', r.geste
      ) order by r.score desc nulls last, r.name, r.company_id) as liste,
      max(r.score) as pertinence_max
    from raisons r
    group by r.cle
  ),
  -- Lot 13 : la note de chaque entreprise active (toutes, choisies ou non : choisie le dit), dans l'ordre des entreprises,
  -- avec sa raison ; lue pour les seuls chantiers de la page.
  notes as (
    select n.project_id,
      jsonb_agg(jsonb_build_object(
        'entreprise', n.company_id,
        'nom_court', n.nom_court,
        'note', n.note,
        'raison', n.raison,
        'hors_zone', n.hors_zone,
        'hors_choix', n.hors_choix,
        'choisie', p_companies is null or n.company_id = any (p_companies)
      ) order by n.ordre) as liste
    from public.notes_des_chantiers(array(select pg.project_id from page pg where pg.project_id is not null)) n
    group by n.project_id
  ),
  -- Les décisions du chantier : la ligne pour tout le chantier (entreprise nulle) d'abord, puis chaque entreprise (nom).
  decisions as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'entreprise', l.company_id,
        'pour_tout_le_chantier', l.company_id is null,
        'decision', l.decision,
        'motif', l.reason,
        'precision', l.note,
        'jusqu_au', l.snooze_until,
        'au_permis', l.snooze_until_permit,
        'cochees', l.cochees,
        'origine', l.origine,
        'geste', l.geste,
        'decide_le', l.decided_at,
        -- 20261115280000 : un « plus tard » revenu : l'entreprise a de nouveau l'avis à trier (a_trier, la vue de Nouveau) ;
        -- pour la ligne de tout le chantier, revenu pour au moins une entreprise sans ligne à elle.
        'revenu', l.decision = 'plus_tard' and exists (
          select 1 from a_trier a
          where a.project_id = l.project_id and a.revenu
            and (a.company_id = l.company_id
              or (l.company_id is null and not exists (select 1 from public.project_company_triage o
                                                       where o.project_id = l.project_id and o.company_id = a.company_id))))
      ) order by l.company_id is not null, co.name, l.company_id) as liste
    from page pg
    join public.project_company_triage l on l.project_id = pg.project_id
    left join public.companies co on co.id = l.company_id
    group by pg.cle
  ),
  -- Les lettres et offres du chantier, une par entreprise (offer_drafts : une au plus par chantier et entreprise), écartées
  -- comprises ; envoi_en_cours : partie sans confirmation (elle ne compte pas comme envoyée).
  brouillons as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', d.id,
        'entreprise', d.company_id,
        'sorte', d.kind,
        'statut', d.status,
        -- 20261115240000 : comment la lettre part (offer_drafts.channel : email, telephone, courrier ; nul : pas choisi).
        'canal', d.channel,
        'envoi_en_cours', d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours',
        'cree_le', d.created_at,
        'envoye_le', d.sent_at
      ) order by co.name, d.company_id, d.created_at, d.id) as liste
    from page pg
    join public.offer_drafts d on d.project_id = pg.project_id
    left join public.companies co on co.id = d.company_id
    group by pg.cle
  ),
  -- 20261117460000 : le montant gagné d'une ligne Signé (HT), pour les entreprises de la ligne : chaque devis gagné (le HT
  -- signé de la version envoyée, sinon le montant noté, sinon le total : le montant du mur), et chaque lettre ou offre
  -- gagnée (partie ou déposée) dont l'entreprise n'a pas de devis gagné sur le chantier (un gain par chantier et par
  -- entreprise, comme won_wall). Nul si aucun montant n'est connu.
  gains as (
    select pg.cle, sum(g.montant) as signe_ht
    from page pg
    cross join lateral (
      select case when q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version
               then coalesce(q.accepted_net, q.outcome_amount, q.total) else coalesce(q.outcome_amount, q.total) end as montant
      from public.quotes q
      where q.outcome = 'gagne' and q.company_id = any (pg.company_ids)
        and (q.project_id = pg.project_id
          or (pg.project_id is null and (q.id = pg.quote_id
            or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id))))
      union all
      select d.outcome_amount
      from public.offer_drafts d
      where pg.project_id is not null and d.project_id = pg.project_id and d.company_id = any (pg.company_ids)
        and d.outcome = 'gagne' and (d.status = 'envoye' or d.depose_le is not null) and not d.group_member
        and not exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id)
    ) g
    where pg.etape = 'signe'
    group by pg.cle
  ),
  -- Les devis sur plans du chantier (ou du groupe de devis d'une ligne sans projet).
  devis as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', q.id,
        'entreprise', q.company_id,
        'numero', q.number,
        'statut', q.status,
        'issue', q.outcome,
        'envoye_le', q.sent_at,
        'accepte_le', q.accepted_at,
        'total', q.total
      ) order by q.created_at, q.id) as liste
    from page pg
    join public.quotes q on q.project_id = pg.project_id
      or (pg.project_id is null and (q.id = pg.quote_id
        or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    group by pg.cle
  ),
  -- Répartition par note du tri (5 à 0) des lignes Nouveau notées ; un avis pas encore lu par l'IA n'a pas de note : il
  -- est compté à part (sans_note), et le geste en bloc ne le vise jamais.
  -- 20261118210000 : les nombres par note comptés en un seul passage (par_note_n), et non un passage par note et par nombre.
  par_note_n as (
    select r.note_tri,
      count(*) filter (where r.rang = 1) as nouveau,
      count(*) filter (where r.nouveau_du_matin) as du_matin,
      count(*) filter (where r.fin_proche and r.rang = 1) as fin_proche_nouveau,
      count(*) filter (where 'offres_a_decider' = any (r.listes)) as a_decider
    from r
    group by r.note_tri
  ),
  par_note as (
    select
      jsonb_object_agg(n::text, coalesce((select x.nouveau from par_note_n x where x.note_tri = n), 0::bigint)) as nouveau,
      jsonb_object_agg(n::text, coalesce((select x.du_matin from par_note_n x where x.note_tri = n), 0::bigint)) as du_matin,
      coalesce((select x.nouveau from par_note_n x where x.note_tri is null), 0::bigint) as sans_note,
      coalesce((select x.du_matin from par_note_n x where x.note_tri is null), 0::bigint) as du_matin_sans_note,
      -- 20261115240000 : les appels d'offres qui finissent dans 7 jours encore Nouveau (la liste fin_proche, lignes Nouveau).
      jsonb_object_agg(n::text, coalesce((select x.fin_proche_nouveau from par_note_n x where x.note_tri = n), 0::bigint)) as fin_proche_nouveau,
      coalesce((select x.fin_proche_nouveau from par_note_n x where x.note_tri is null), 0::bigint) as fin_proche_nouveau_sans_note,
      -- 20261116200000 : les appels d'offres à décider (liste offres_a_decider), par note et sans note.
      jsonb_object_agg(n::text, coalesce((select x.a_decider from par_note_n x where x.note_tri = n), 0::bigint)) as a_decider,
      coalesce((select x.a_decider from par_note_n x where x.note_tri is null), 0::bigint) as a_decider_sans_note
    from unnest(v_notes) n
  )
  select jsonb_build_object(
    -- Pas de nombres pour un seul chantier, ni quand on ne les demande pas (p_chiffres faux).
    'chiffres', case when p_cle is null and p_cles is null and p_chiffres then (
      select jsonb_object_agg(c.k, c.n) from comptes c
      where c.k not in ('nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
        'plus_tard', 'hors_metier', 'clos', 'reserve')
    ) || jsonb_build_object(
      'etapes', (select jsonb_object_agg(c.k, c.n) from comptes c where c.k in ('nouveau', 'garde', 'contacte', 'devis', 'signe')),
      'hors_rail', (select jsonb_object_agg(c.k, c.n) from comptes c
        where c.k in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve')),
      -- Plus de groupes du Tri (lot 13) : toujours 0 et vide, gardés pour les écrans actuels.
      'groupes', 0,
      'groupes_detail', '[]'::jsonb,
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client),
      -- Lot 13 : Nouveau par note du tri, et sans note (pas encore lu par l'IA) : la somme est etapes.nouveau ; de même
      -- pour les arrivés depuis la collecte du matin (somme : nouveaux_du_matin) ; la note minimale appliquée.
      'nouveau_par_note', (select pn.nouveau from par_note pn),
      'nouveaux_du_matin_par_note', (select pn.du_matin from par_note pn),
      'nouveau_sans_note', (select pn.sans_note from par_note pn),
      'nouveaux_du_matin_sans_note', (select pn.du_matin_sans_note from par_note pn),
      -- 20261115240000 : appels d'offres qui finissent dans 7 jours, encore Nouveau, par note et sans note (leur somme : les
      -- lignes Nouveau de la liste fin_proche), pour la pastille.
      'fin_proche_a_decider_par_note', (select pn.fin_proche_nouveau from par_note pn),
      'fin_proche_a_decider_sans_note', (select pn.fin_proche_nouveau_sans_note from par_note pn),
      'offres_a_decider_par_note', (select pn.a_decider from par_note pn),
      'offres_a_decider_sans_note', (select pn.a_decider_sans_note from par_note pn),
      -- 20261115240000 : l'état de la collecte complète de ce matin (faite, arretee, en_erreur, pas_encore), et p_depuis
      -- (nul : « du matin » suit la collecte de ce matin).
      'collecte_du_matin', (select c.etat from public.collecte_du_matin() c),
      'depuis', p_depuis,
      'note_min', v_note_min,
      -- La dernière collecte complète du matin (debut_derniere_collecte) : son instant et son jour à Zurich (« arrivés à la
      -- collecte du 6 novembre »), nuls sans collecte du matin.
      'derniere_collecte', public.debut_derniere_collecte(),
      'derniere_collecte_jour', (public.debut_derniere_collecte() at time zone 'Europe/Zurich')::date
    ) end,
    'jour', v_jour,
    'liste', p_liste,
    'cle', p_cle,
    -- 20261117300000 : les chantiers demandés, et la commune demandée (avec le nombre de ses avis connus).
    'cles', to_jsonb(p_cles),
    'commune', case when p_commune is not null then jsonb_build_object('commune', p_commune, 'canton', p_canton,
      'chantiers', cardinality(v_projets),
      -- 20261117320000 : parmi eux, les avis « termine » (sans ligne du rail), rendus à la fin de la liste sans liste choisie.
      'termines', (select count(*) from public.projects p where p.id = any (v_projets)
                   and not exists (select 1 from r0 where r0.project_id = p.id))) end,
    'note_min', v_note_min,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from page_plus) > p_limite,
    -- 20261115270000 : de quoi reprendre juste après la dernière ligne de la page (p_apres_cle) ; page vide : la clé reçue.
    'suite_cle', coalesce((
      select translate(rtrim(encode(convert_to('v2|' || v_fp || '|' || c.k1 || '|' || c.k2 || '|' || c.k3 || '|' || c.cle, 'UTF8'), 'base64'), '='),
        E'+/\n', '-_')
      from page c order by c.ord desc limit 1), p_apres_cle),
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' - 'encore' - 'k1' - 'k2' - 'k3' || jsonb_build_object(
        'encore_a_trier', pg.encore,
        'encore_a_trier_pour', case when pg.encore then to_jsonb(pg.encore_a_trier_pour) else '[]'::jsonb end,
        'titre_court', public.titre_court(an.summary, pg.commune),
        'lots', case when pg.sorte = 'appel_offres' then public.lots_en_clair(pr.raw) end,
        'logements', public.logements_du_texte(an.summary),
        'entreprises_chantier', coalesce(en.liste, '[]'::jsonb),
        'pertinence_max', en.pertinence_max,
        'notes', coalesce(nt.liste, '[]'::jsonb),
        'decisions', coalesce(de.liste, '[]'::jsonb),
        'brouillons', coalesce(br.liste, '[]'::jsonb),
        'devis', coalesce(dv.liste, '[]'::jsonb),
        -- 20261117500000 : qui a déposé (deposant, deposant_qualite) n'est plus dans les listes : seul le tour l'affiche
        -- (tour_du_jour, deposant_du_projet).
        -- 20261117460000 : le montant gagné (HT) d'une ligne Signé, devis et lettres ou offres, une fois par entreprise.
        'signe_ht', ga.signe_ht) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join notes nt on nt.project_id = pg.project_id
      left join decisions de on de.cle = pg.cle
      left join brouillons br on br.cle = pg.cle
      left join devis dv on dv.cle = pg.cle
      left join gains ga on ga.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$;

CREATE OR REPLACE FUNCTION public.chantiers_page(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0, p_note_min integer DEFAULT NULL::integer, p_cle text DEFAULT NULL::text, p_chiffres boolean DEFAULT true, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone, p_apres_cle text DEFAULT NULL::text, p_cles text[] DEFAULT NULL::text[], p_commune text DEFAULT NULL::text, p_canton text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
  -- 20261119100000 : la définition est dans chantiers_page_sur (qui sait aussi partir d'un rail déjà lu).
  select public.chantiers_page_sur(null, p_companies, p_liste, p_limite, p_apres, p_note_min, p_cle, p_chiffres, p_depuis, p_apres_cle, p_cles, p_commune, p_canton);
$function$;

create function public.tour_ensembles_sur(p_rail public.ligne_du_rail[], p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2)
 RETURNS TABLE(cle text, project_id uuid, listes text[], groupe text, rang bigint, note_tri integer, note_max integer, sans_note boolean, entreprises uuid[], empreinte text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with
  jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  -- Les lignes du rail du choix, à trier ou à décider, d'un chantier (les nombres a_trier et offres_a_decider).
  r as materialized (
    -- 20261119100000 : p_rail, le rail du choix déjà lu (toutes ses lignes) ; nul : lu ici, comme avant.
    select x.* from (
      select y.* from public.chantiers_rail_partiel(p_companies, null, null, false, null) y where p_rail is null
      union all
      select y.* from unnest(p_rail) y where p_rail is not null
    ) x
    where x.project_id is not null and ('a_trier' = any (x.listes) or 'offres_a_decider' = any (x.listes))
  ),
  -- Qui ferment d'ici p_jours (un appel d'offres à décider presse toujours).
  presses as materialized (
    select r.* from r cross join jour
    where 'offres_a_decider' = any (r.listes)
       or (case r.sorte when 'appel_offres' then r.delai_offre_jour when 'enquete' then r.inquiry_end end) between jour.j and jour.j + p_jours
  ),
  -- Encore à décider pour le choix (la règle de Nouveau), entreprise par entreprise, avec sa note.
  -- Encore à décider pour le choix (la règle de Nouveau, nouveaux_par_entreprise), pour tous les pressés.
  decide as materialized (
    select distinct n.project_id from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select p.project_id from presses p))
      and (p_companies is null or n.company_id = any (p_companies))
  ),
  -- Les candidats à la carte groupée : la meilleure note du choix (note_tri) est de 2 ou moins. Une note de 3 ou plus, ou
  -- aucune note (pas encore lu par l'IA), fait un bon sans autre lecture.
  candidats as materialized (
    select p.project_id from presses p where p.note_tri <= 2
  ),
  -- Leurs notes, entreprise par entreprise (project_id = any descend dans la vue, comme dans le rail ; une jointure non).
  notes as materialized (
    select x.project_id, x.company_id, x.note from public.notes_par_entreprise x
    where x.project_id = any (array(select c.project_id from candidats c))
  ),
  pour as materialized (
    select n.project_id, n.company_id, max(np.note) as note
    from public.nouveaux_par_entreprise n
    left join notes np on np.project_id = n.project_id and np.company_id = n.company_id
    where n.project_id = any (array(select c.project_id from candidats c))
      and (p_companies is null or n.company_id = any (p_companies))
    group by n.project_id, n.company_id
  ),
  par_chantier as materialized (
    select p.project_id,
      max(p.note) as note_max,
      bool_or(p.note is null) as non_juge,
      -- 20261117500000 : une lettre d'une entreprise du choix qui a pu partir : le chantier ne va jamais dans la carte groupée
      -- (il reste une carte, à décider un par un). 20261117510000 : la règle de la paire, lettre_a_pu_partir_du_chantier (la
      -- même que rendent les lignes du tour).
      bool_or(public.lettre_a_pu_partir_du_chantier(p.project_id, p.company_id)) as peut_etre_partie,
      array_agg(p.company_id order by p.company_id) as entreprises,
      -- Ce que le geste écrirait : l'entreprise, sa note, ses lettres et offres pas parties (l'empreinte).
      string_agg(p.company_id::text || '=' || coalesce(p.note::text, '') || '=' || coalesce((
        select string_agg(od.id::text, ',' order by od.id) from public.offer_drafts od
        where od.project_id = p.project_id and od.company_id = p.company_id and od.status in ('brouillon', 'pret') and od.depose_le is null), ''),
        ';' order by p.company_id) as part
    from pour p
    group by p.project_id
  ),
  a_decider as (
    select d.*, coalesce(pc.note_max, d.note_tri) as note_max, pc.entreprises, pc.part,
      case when d.note_tri <= 2 and pc.note_max <= 2 and not pc.non_juge and not pc.peut_etre_partie then 'mal_note' else 'bon' end as groupe
    from presses d
    left join par_chantier pc on pc.project_id = d.project_id
    where d.project_id in (select x.project_id from decide x)
  ),
  ordre as (
    select d.cle, row_number() over (order by o.jour nulls last, coalesce(-d.note_tri, 1), o.k2, d.cle) as rang
    from a_decider d
    cross join lateral (
      select
        case d.sorte when 'appel_offres' then d.delai_offre_jour when 'enquete' then d.inquiry_end end as jour,
        coalesce(extract(epoch from case d.sorte
          when 'appel_offres' then d.offer_deadline
          when 'enquete' then (d.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
        end), 'Infinity'::numeric) as k2
    ) o
  )
  select r.cle, r.project_id, r.listes, d.groupe, o.rang, r.note_tri, d.note_max, r.note_tri is null, d.entreprises,
    case when d.groupe = 'mal_note' then d.project_id::text || ':' || d.part end
  from r
  left join a_decider d on d.cle = r.cle
  left join ordre o on o.cle = r.cle;
$function$;

CREATE OR REPLACE FUNCTION public.tour_ensembles(p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2)
 RETURNS TABLE(cle text, project_id uuid, listes text[], groupe text, rang bigint, note_tri integer, note_max integer, sans_note boolean, entreprises uuid[], empreinte text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  -- 20261119100000 : la définition est dans tour_ensembles_sur (qui sait aussi partir d'un rail déjà lu).
  select * from public.tour_ensembles_sur(null, p_companies, p_jours);
$function$;

create function public.tour_du_jour_sur(p_rail public.ligne_du_rail[], p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2, p_limite integer DEFAULT 12, p_decalage integer DEFAULT 0, p_limite_mal_notes integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_bons integer;
  v_mal integer;
  v_sans_note integer;
  v_a_trier integer;
  v_offres integer;
  v_empreinte text;
  v_cles text[];
  v_cles_mal text[];
  v_page jsonb;
  v_lignes jsonb := '[]'::jsonb;
  v_lignes_mal jsonb := '[]'::jsonb;
begin
  if p_jours is null or p_jours not between 0 and 60 then
    raise exception 'tour_du_jour : de 0 à 60 jours' using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 100 then
    raise exception 'tour_du_jour : de 0 à 100 lignes' using errcode = '22023';
  end if;
  if p_limite_mal_notes is null or p_limite_mal_notes not between 0 and 100 then
    raise exception 'tour_du_jour : de 0 à 100 lignes mal notées' using errcode = '22023';
  end if;
  if p_decalage is null or p_decalage not between 0 and 10000 then
    raise exception 'tour_du_jour : un décalage de 0 à 10 000' using errcode = '22023';
  end if;

  with
  e as materialized (select * from public.tour_ensembles_sur(p_rail, p_companies, p_jours)),
  o as (
    select e.cle, e.groupe, e.sans_note, e.empreinte, row_number() over (partition by e.groupe order by e.rang) as n
    from e where e.groupe is not null
  )
  select
    (select count(*) from o where o.groupe = 'bon')::integer,
    (select count(*) from o where o.groupe = 'mal_note')::integer,
    (select count(*) from o where o.groupe = 'bon' and o.sans_note)::integer,
    (select count(*) from e where 'a_trier' = any (e.listes))::integer,
    (select count(*) from e where 'offres_a_decider' = any (e.listes))::integer,
    (select public.tour_empreinte(coalesce(array_agg(o.empreinte), '{}')) from o where o.groupe = 'mal_note'),
    (select array_agg(o.cle order by o.n) from o where o.groupe = 'bon' and o.n > p_decalage and o.n <= p_decalage + p_limite),
    (select array_agg(o.cle order by o.n) from o where o.groupe = 'mal_note' and o.n <= p_limite_mal_notes)
  into v_bons, v_mal, v_sans_note, v_a_trier, v_offres, v_empreinte, v_cles, v_cles_mal;

  -- Les champs de chantiers_page (cent clés au plus par lecture), pour les seules clés montrées ; remis dans l'ordre du tour.
  if p_limite > 0 and coalesce(cardinality(v_cles), 0) > 0 then
    v_page := public.chantiers_page(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles);
    -- 20261117500000 : qui a déposé, sur les lignes du tour seulement (deposant_du_projet). 20261117510000 : si une lettre a pu
    -- partir (tour_lettres_a_pu_partir).
    select coalesce(jsonb_agg(public.tour_lettres_a_pu_partir(l.value || public.deposant_du_projet((l.value ->> 'project_id')::uuid), p_companies)
      order by array_position(v_cles, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles);
  end if;
  if p_limite > 0 and coalesce(cardinality(v_cles_mal), 0) > 0 then
    v_page := public.chantiers_page(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles_mal);
    -- 20261117500000 : qui a déposé, sur les lignes du tour seulement (deposant_du_projet). 20261117510000 : si une lettre a pu
    -- partir (tour_lettres_a_pu_partir).
    select coalesce(jsonb_agg(public.tour_lettres_a_pu_partir(l.value || public.deposant_du_projet((l.value ->> 'project_id')::uuid), p_companies)
      order by array_position(v_cles_mal, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes_mal
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles_mal);
  end if;

  return jsonb_build_object(
    'jour', v_jour,
    'total', v_bons,
    'lignes', v_lignes,
    'decalage', p_decalage,
    'suite', greatest(v_bons - p_decalage - jsonb_array_length(v_lignes), 0),
    'sans_note', v_sans_note,
    'presses', v_bons + v_mal,
    'a_trier', v_a_trier,
    'offres_a_decider', v_offres,
    'mal_notes', jsonb_build_object('total', v_mal, 'lignes', v_lignes_mal, 'empreinte', v_empreinte));
end;
$function$;

CREATE OR REPLACE FUNCTION public.tour_du_jour(p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2, p_limite integer DEFAULT 12, p_decalage integer DEFAULT 0, p_limite_mal_notes integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  -- 20261119100000 : la définition est dans tour_du_jour_sur (qui sait aussi partir d'un rail déjà lu).
  select public.tour_du_jour_sur(null, p_companies, p_jours, p_limite, p_decalage, p_limite_mal_notes);
$function$;
create function public.accueil(p_companies uuid[] default null, p_a_trier integer default 8, p_limite integer default 500,
  p_depuis timestamp with time zone default null, p_par_entreprise boolean default true)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
-- 20261119100000 : tout ce que l'écran Aujourd'hui lisait en plusieurs appels, en une lecture : le rail des chantiers est
-- calculé une seule fois (pour le choix p_companies, et pour chaque entreprise active quand p_companies est nul), puis chaque
-- partie en est tirée par les mêmes fonctions que les appels d'avant (chantiers_page_sur, tour_du_jour_sur). Chaque clé rend
-- exactement ce que rendait l'appel qu'elle remplace (essai : supabase/tests/accueil.sql) :
--   jour               date (AAAA-MM-JJ), le jour de Zurich du calcul.
--   a_trier            jsonb : chantiers_page(p_companies, 'a_trier', p_a_trier, 0, p_depuis => p_depuis), nombres compris
--                      (a_trier -> 'chiffres' = chantiers_chiffres(p_companies, null, p_depuis)).
--   listes             jsonb : { offres_a_decider, garde, contacte, devis, signe } : chacune
--                      chantiers_page(p_companies, liste, p_limite, 0, p_chiffres => false, p_depuis => p_depuis), ou null
--                      quand les nombres de a_trier la disent vide (offres_a_decider ; etapes.garde… : la règle de
--                      lireAujourdhui, « une liste vide n'est pas lue »).
--   tour               jsonb : tour_du_jour(p_companies, 2, 0, 0, 50) (les nombres du bouton, aucune ligne).
--   par_entreprise     jsonb : { "<id de l'entreprise>": chantiers_chiffres(array[id], null, p_depuis), … } pour chaque
--                      entreprise active, quand p_companies est nul et p_par_entreprise vrai ; null sinon. À faux, rien
--                      n'est calculé pour lui (le rail n'est fait que pour le choix demandé) : la rangée se lit alors à
--                      part, par chantiers_chiffres_par_entreprise.
--   lettres_et_offres  jsonb (tableau) : les lignes de lettres_et_offres(p_companies), dans leur ordre, une ligne = un objet
--                      (mêmes noms de colonnes que la réponse de l'appel).
--   day_counts         jsonb : day_counts(jour, e), e = la seule entreprise de p_companies, doublons ôtés (nul : toutes,
--                      ou plusieurs).
--   day_gestures       jsonb (tableau) : les lignes de day_gestures(jour, e), dans leur ordre.
--   attestations_a_renouveler  jsonb (tableau) : les lignes de attestations_a_renouveler(p_companies), dans leur ordre.
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  -- Une seule entreprise choisie (un doublon array[c, c] compte pour une) : les décomptes et gestes du jour sont les siens.
  v_entreprise uuid := (select case when count(distinct x) = 1 and count(*) = count(x) then min(x::text)::uuid end
                        from unnest(p_companies) x);
  v_actives uuid[];
  v_n integer;
  v_rail public.ligne_du_rail[];
  v_l text;
  v_a_trier jsonb;
  v_c jsonb;
  v_listes jsonb := '{}'::jsonb;
  v_tour jsonb;
  v_par jsonb;
begin
  if p_companies is null and coalesce(p_par_entreprise, true) then
    v_actives := array(select c.id from public.companies c where c.is_active order by c.id);
    v_par := '{}'::jsonb;
  end if;

  for v_n, v_rail in
    with r as materialized (
      select x.choix, x.ligne from public.chantiers_rail_choix(true, p_companies, v_actives, null, null, false, p_depuis) x
    ),
    choix as (
      select 0 as n
      union all
      select g from generate_series(1, coalesce(cardinality(v_actives), 0)) g
    )
    select ch.n, coalesce(array_agg(r.ligne) filter (where r.choix is not null), '{}'::public.ligne_du_rail[])
    from choix ch left join r on r.choix = ch.n
    group by ch.n
    order by ch.n
  loop
    if v_n = 0 then
      v_a_trier := public.chantiers_page_sur(v_rail, p_companies, 'a_trier', p_a_trier, 0, null, null, true, p_depuis);
      v_c := v_a_trier -> 'chiffres';
      foreach v_l in array array['offres_a_decider', 'garde', 'contacte', 'devis', 'signe'] loop
        v_listes := v_listes || jsonb_build_object(v_l,
          case when coalesce(case v_l when 'offres_a_decider' then (v_c ->> 'offres_a_decider')::integer
                                     else (v_c -> 'etapes' ->> v_l)::integer end, 0) > 0
            then public.chantiers_page_sur(v_rail, p_companies, v_l, p_limite, 0, null, null, false, p_depuis) end);
      end loop;
      v_tour := public.tour_du_jour_sur(v_rail, p_companies, 2, 0, 0, 50);
    else
      v_par := v_par || jsonb_build_object(v_actives[v_n]::text,
        public.chantiers_page_sur(v_rail, array[v_actives[v_n]], null, 0, 0, null, null, true, p_depuis) -> 'chiffres');
    end if;
  end loop;

  return jsonb_build_object(
    'jour', v_jour,
    'a_trier', v_a_trier,
    'listes', v_listes,
    'tour', v_tour,
    'par_entreprise', v_par,
    'lettres_et_offres', (select coalesce(jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality), '[]'::jsonb)
                          from public.lettres_et_offres(p_companies) with ordinality as x),
    'day_counts', public.day_counts(v_jour, v_entreprise),
    'day_gestures', (select coalesce(jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality), '[]'::jsonb)
                     from public.day_gestures(v_jour, v_entreprise) with ordinality as x),
    'attestations_a_renouveler', (select coalesce(jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality), '[]'::jsonb)
                                  from public.attestations_a_renouveler(p_companies) with ordinality as x));
end;
$function$;

create function public.chantiers_chiffres_par_entreprise(p_note_min integer default null, p_depuis timestamp with time zone default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
-- 20261119100000 : les nombres de chaque entreprise active en une lecture : { "<id de l'entreprise>":
-- chantiers_chiffres(array[id], p_note_min, p_depuis), … } (le rail calculé une fois pour toutes les entreprises, puis les
-- nombres de chacune tirés par chantiers_page_sur, la définition de chantiers_chiffres). Aucune entreprise active : {}.
declare
  v_actives uuid[] := array(select c.id from public.companies c where c.is_active order by c.id);
  v_n integer;
  v_rail public.ligne_du_rail[];
  v_par jsonb := '{}'::jsonb;
begin
  for v_n, v_rail in
    with r as materialized (
      select x.choix, x.ligne from public.chantiers_rail_choix(false, null, v_actives, null, null, false, p_depuis) x
    )
    select g, coalesce(array_agg(r.ligne) filter (where r.choix is not null), '{}'::public.ligne_du_rail[])
    from generate_series(1, cardinality(v_actives)) g left join r on r.choix = g
    group by g
    order by g
  loop
    v_par := v_par || jsonb_build_object(v_actives[v_n]::text,
      public.chantiers_page_sur(v_rail, array[v_actives[v_n]], null, 0, 0, p_note_min, null, true, p_depuis) -> 'chiffres');
  end loop;
  return v_par;
end;
$function$;
revoke execute on function public.draft_readiness_de(date, uuid[]) from public, anon;
grant execute on function public.draft_readiness_de(date, uuid[]) to authenticated, service_role;
revoke execute on function public.chantiers_rail_choix(boolean, uuid[], uuid[], uuid[], uuid, boolean, timestamptz) from public, anon;
grant execute on function public.chantiers_rail_choix(boolean, uuid[], uuid[], uuid[], uuid, boolean, timestamptz) to authenticated, service_role;
revoke execute on function public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text) from public, anon;
grant execute on function public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text) to authenticated, service_role;
revoke execute on function public.tour_ensembles_sur(public.ligne_du_rail[], uuid[], integer) from public, anon;
grant execute on function public.tour_ensembles_sur(public.ligne_du_rail[], uuid[], integer) to authenticated, service_role;
revoke execute on function public.tour_du_jour_sur(public.ligne_du_rail[], uuid[], integer, integer, integer, integer) from public, anon;
grant execute on function public.tour_du_jour_sur(public.ligne_du_rail[], uuid[], integer, integer, integer, integer) to authenticated, service_role;
revoke execute on function public.accueil(uuid[], integer, integer, timestamptz, boolean) from public, anon;
grant execute on function public.accueil(uuid[], integer, integer, timestamptz, boolean) to authenticated, service_role;
revoke execute on function public.chantiers_chiffres_par_entreprise(integer, timestamptz) from public, anon;
grant execute on function public.chantiers_chiffres_par_entreprise(integer, timestamptz) to authenticated, service_role;

comment on function public.rail_fin_suivie(text, timestamp with time zone, date, date, timestamp with time zone) is
  'Fin suivie d''un avis (fermeture et délai passé). Règle recopiée en place dans chantiers_rail_choix (fermes, infos_avis) : changer les deux ensemble.';
comment on function public.jour_limite(timestamp with time zone) is
  'Jour limite d''une heure de remise (minuit : la veille). Règle recopiée en place dans chantiers_rail_choix (fermes, infos_avis) : changer les deux ensemble.';
