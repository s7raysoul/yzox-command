-- Essais de la migration 20261119100000 (« La lecture de l'accueil ») sur la base locale, sans rien y laisser : tout tourne
-- dans une transaction annulée. Les définitions d'avant (base à 114 migrations, 20261118210000) des objets que la migration
-- redéfinit ou dont elle change ce qu'ils lisent sont recopiées ci-dessous en objets temporaires qui s'appellent entre eux
-- (nouveaux_par_entreprise, draft_readiness, chantiers_rail_partiel, chantiers_page, tour_ensembles, tour_du_jour,
-- lettres_et_offres, day_counts, day_gestures, map_points) : c'est l'essai croisé « tout avant contre tout après ». On compare, au
-- caractère près et ordre compris (le rail, qui n'a pas d'ordre, chantier par chantier) :
--   1. droits et réglages des fonctions nouvelles et des fonctions redéfinies ;
--   2. chaque partie de accueil() à l'appel d'avant qu'elle remplace, pour toutes les entreprises, chacune, deux, une
--      inconnue, une liste vide et un doublon (array[c, c]), avec les réglages de l'accueil et d'autres (p_a_trier, p_limite,
--      p_depuis, p_par_entreprise à faux : par_entreprise nul) ;
--      chantiers_chiffres_par_entreprise() aux nombres d'avant de chaque entreprise (sans note minimale, note 4, depuis) ;
--   3. les fonctions redéfinies à leur définition d'avant (rail, pages et listes, un chantier, plusieurs, une commune,
--      nombres, tour avec ses lignes, lettres, décomptes et gestes du jour, carte, état des lettres, vue Nouveau) ;
--   4. et 5. de même, dans la transaction seulement, avec des décisions sur la plupart des avis (garder, plus tard échu ou à
--      venir, écarter, pour tout le chantier), puis avec une entreprise rendue inactive.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/accueil.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 1. Droits et réglages.
do $$
declare
  f regprocedure;
begin
  foreach f in array array[
    to_regprocedure('public.accueil(uuid[], integer, integer, timestamptz, boolean)'),
    to_regprocedure('public.chantiers_chiffres_par_entreprise(integer, timestamptz)'),
    to_regprocedure('public.chantiers_rail_choix(boolean, uuid[], uuid[], uuid[], uuid, boolean, timestamptz)'),
    to_regprocedure('public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'),
    to_regprocedure('public.tour_ensembles_sur(public.ligne_du_rail[], uuid[], integer)'),
    to_regprocedure('public.tour_du_jour_sur(public.ligne_du_rail[], uuid[], integer, integer, integer, integer)'),
    to_regprocedure('public.draft_readiness_de(date, uuid[])'),
    to_regprocedure('public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean, timestamptz)'),
    to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'),
    to_regprocedure('public.tour_ensembles(uuid[], integer)'),
    to_regprocedure('public.tour_du_jour(uuid[], integer, integer, integer, integer)'),
    to_regprocedure('public.draft_readiness(date, uuid)')] loop
    assert f is not null, 'une fonction de la migration manque';
    assert not has_function_privilege('anon', f, 'execute'), format('anon n''exécute pas %s', f);
    assert has_function_privilege('authenticated', f, 'execute'), format('authenticated exécute %s', f);
    assert has_function_privilege('service_role', f, 'execute'), format('service_role exécute %s', f);
    assert (select not p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = f),
      format('%s : stable, security invoker, search_path vide', f);
  end loop;
  assert (select reloptions = array['security_invoker=true'] from pg_class where oid = 'public.nouveaux_par_entreprise'::regclass),
    'nouveaux_par_entreprise : security_invoker';
  assert has_table_privilege('authenticated', 'public.nouveaux_par_entreprise', 'select')
    and not has_table_privilege('anon', 'public.nouveaux_par_entreprise', 'select'), 'nouveaux_par_entreprise : mêmes droits';
  assert to_regtype('public.ligne_du_rail') is not null, 'le type ligne_du_rail existe';
  assert obj_description('public.rail_fin_suivie(text, timestamptz, date, date, timestamptz)'::regprocedure, 'pg_proc') like '%chantiers_rail_choix%'
    and obj_description('public.jour_limite(timestamptz)'::regprocedure, 'pg_proc') like '%chantiers_rail_choix%',
    'rail_fin_suivie et jour_limite disent où leur règle est recopiée';
end;
$$;

-- Les définitions d'avant, telles quelles, redirigées les unes vers les autres.
create temp view nouveaux_avant as
 WITH zurich AS (
         SELECT ((now() AT TIME ZONE 'Europe/Zurich'::text))::date AS today
        )
 SELECT p.id AS project_id,
    co.id AS company_id,
    p.kind,
    (t.decision IS NOT NULL) AS revenu,
        CASE
            WHEN ((t.decision = 'plus_tard'::text) AND (t.snooze_until IS NOT NULL)) THEN GREATEST(p.created_at, ((t.snooze_until)::timestamp without time zone AT TIME ZONE 'Europe/Zurich'::text))
            ELSE p.created_at
        END AS entre_le,
    p.created_at
   FROM ((((public.projects p
     CROSS JOIN zurich z)
     JOIN public.companies co ON (co.is_active))
     LEFT JOIN LATERAL ( SELECT x.ligne,
            x.decision,
            x.snooze_until,
            x.snooze_until_permit,
            x.liasse_regle,
            x.geste,
            x.pour_tout_le_chantier
           FROM public.tri_decision_de(p.id, co.id) x(ligne, decision, snooze_until, snooze_until_permit, liasse_regle, geste, pour_tout_le_chantier)
          WHERE (p.id IN ( SELECT l.project_id
                   FROM public.project_company_triage l))
         OFFSET 0) t ON (true))
     CROSS JOIN LATERAL ( SELECT COALESCE((t.snooze_until_permit AND (p.decision = ANY (ARRAY['Accordé'::text, 'Permis délivré'::text, 'Réalisé'::text]))), false) AS permit_due) s)
  WHERE (((t.decision IS NULL) OR ((t.decision = 'plus_tard'::text) AND ((t.snooze_until <= z.today) OR s.permit_due))) AND (((p.kind = 'appel_offres'::text) AND (p.offer_deadline > now())) OR ((p.kind = 'enquete'::text) AND (p.inquiry_end >= z.today)) OR ((p.kind = 'enquete'::text) AND (p.inquiry_end IS NULL) AND (p.published_on >= (z.today - 45))) OR s.permit_due OR ((t.decision = 'plus_tard'::text) AND (t.liasse_regle = 'sans_contact'::text) AND (t.snooze_until <= z.today))) AND (NOT (EXISTS ( SELECT 1
           FROM public.offer_drafts od
          WHERE ((od.project_id = p.id) AND (od.company_id = co.id) AND ((od.status = 'envoye'::text) OR (od.depose_le IS NOT NULL)))))) AND (NOT (EXISTS ( SELECT 1
           FROM public.project_contacts pc
          WHERE ((pc.project_id = p.id) AND (pc.status <> 'ignore'::text) AND (co.id = ANY (pc.company_ids)))))) AND (NOT (EXISTS ( SELECT 1
           FROM public.quotes q
          WHERE ((q.project_id = p.id) AND (q.company_id = co.id))))));

create function pg_temp.draft_readiness_avant(p_today date, p_draft uuid DEFAULT NULL::uuid)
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

create function pg_temp.rail_avant(p_companies uuid[], p_projets uuid[], p_groupe uuid, p_avances boolean, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone)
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
  -- 20261118210000 : plus de 150 lettres ouvertes sur des avis qui ont une décision : l'état des lettres en un seul calcul
  -- (moins cher par lettre) ; sinon lettre par lettre. Les deux rendent les mêmes lignes.
  v_beaucoup boolean;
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

  v_beaucoup := (select count(*) > 150 from public.offer_drafts od
                 where od.status in ('brouillon', 'pret') and od.depose_le is null
                   and exists (select 1 from public.project_company_triage l where l.project_id = od.project_id)
                   and (v_projets is null or od.project_id = any (v_projets)));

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
    select n.project_id, n.company_id, n.revenu, n.entre_le from pg_temp.nouveaux_avant n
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
     and (p_companies is null or nt.company_id = any (p_companies))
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
  -- 20261116200000 : les relances réservées (« Envoi en cours ») : pas parties, jamais « à relancer » tant que la marque
  -- est là (lettres_et_offres les met dans « Est-elle partie ? »).
  reservees as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  ),
  -- 20261118210000 : l'état des seules lettres que le rail lit : celles d'une entreprise qui a gardé le chantier (decisions,
  -- « garder » : la branche des brouillons et « lettre à préparer » ne lisent qu'elles), et non de toutes les lettres. Pour
  -- quelques chantiers (v_projets, 20261117555000), seulement les leurs.
  readiness as materialized (
    select r.* from pg_temp.draft_readiness_avant(v_jour) r
    where v_beaucoup and (v_projets is null or r.project_id = any (v_projets))
      and exists (select 1 from decisions dg where dg.project_id = r.project_id and dg.company_id = r.company_id and dg.decision = 'garder')
    union all
    select r.* from public.offer_drafts od
    cross join lateral pg_temp.draft_readiness_avant(v_jour, od.id) r
    where not v_beaucoup and od.status in ('brouillon', 'pret') and od.depose_le is null
      and (v_projets is null or od.project_id = any (v_projets))
      and exists (select 1 from decisions dg where dg.project_id = od.project_id and dg.company_id = od.company_id and dg.decision = 'garder')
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
      pa.*,
      pa.company_id is null or exists (select 1 from actives a where a.id = pa.company_id) as actif
    from paires pa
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
      qd.prix_manquants as q_prix_manquants,
      mc.nb as mc_nb, mc.depuis as mc_depuis, mc.devis as mc_devis,
      null::text as f_liasse_regle,
      p.created_at as p_created_at,
      qu.prochain as p_questions_on,
      -- 20261118210000 : jour_limite et rail_fin_suivie écrites en place (un appel par ligne sinon).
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
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens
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
    left join lateral (select case when p.kind = 'appel_offres' then case when (p.offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then (p.offer_deadline at time zone 'Europe/Zurich')::date - 1 else (p.offer_deadline at time zone 'Europe/Zurich')::date end else coalesce(p.inquiry_end, p.published_on + 45, (p.created_at at time zone 'Europe/Zurich')::date + 45) end as fin) fs on true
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

create function pg_temp.page_avant(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0, p_note_min integer DEFAULT NULL::integer, p_cle text DEFAULT NULL::text, p_chiffres boolean DEFAULT true, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone, p_apres_cle text DEFAULT NULL::text, p_cles text[] DEFAULT NULL::text[], p_commune text DEFAULT NULL::text, p_canton text DEFAULT NULL::text)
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
  r0 as materialized (
    select x.* from pg_temp.rail_avant(p_companies, v_projets, v_groupe, v_avances, p_depuis) x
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
    select n.project_id, n.company_id, n.revenu from pg_temp.nouveaux_avant n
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
  -- 20270101100000 : ajouter au résultat de référence le seul champ nouveau de Devis, recompté sur
  -- l'ancienne liste complète. La comparaison de chaque page garde tous les champs d'origine.
  ) || case when p_liste = 'devis' then jsonb_build_object('offres_deposees',
    (select count(*) from liste where sous_etat = 'offre_deposee')) else '{}'::jsonb end into v_resultat;

  return v_resultat;
end;
$function$;

create function pg_temp.tour_ensembles_avant(p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2)
 RETURNS TABLE(cle text, project_id uuid, listes text[], groupe text, rang bigint, note_tri integer, note_max integer, sans_note boolean, entreprises uuid[], empreinte text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with
  jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  -- Les lignes du rail du choix, à trier ou à décider, d'un chantier (les nombres a_trier et offres_a_decider).
  r as materialized (
    select x.* from pg_temp.rail_avant(p_companies, null, null, false, null) x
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
    select distinct n.project_id from pg_temp.nouveaux_avant n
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
    from pg_temp.nouveaux_avant n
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

create function pg_temp.tour_du_jour_avant(p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 2, p_limite integer DEFAULT 12, p_decalage integer DEFAULT 0, p_limite_mal_notes integer DEFAULT 50)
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
  e as materialized (select * from pg_temp.tour_ensembles_avant(p_companies, p_jours)),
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
    v_page := pg_temp.page_avant(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles);
    -- 20261117500000 : qui a déposé, sur les lignes du tour seulement (deposant_du_projet). 20261117510000 : si une lettre a pu
    -- partir (tour_lettres_a_pu_partir).
    select coalesce(jsonb_agg(public.tour_lettres_a_pu_partir(l.value || public.deposant_du_projet((l.value ->> 'project_id')::uuid), p_companies)
      order by array_position(v_cles, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles);
  end if;
  if p_limite > 0 and coalesce(cardinality(v_cles_mal), 0) > 0 then
    v_page := pg_temp.page_avant(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles_mal);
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

create function pg_temp.lettres_et_offres_avant(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text, bordereau_telecharge_le timestamp with time zone, bordereau_telecharge_prix integer, relance_postale_id uuid, bordereau_telecharge_perime boolean, relance_postale_numero integer, derniere_lettre_le date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    -- 20261117520000 : l'équipe, ou la clé de service (l'e-mail et l'alerte du matin) : equipe_ou_service.
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.equipe_ou_service())
  ),
  d as materialized (
    select o.*, e.nom_court, p.commune, p.kind as p_kind, p.inquiry_end, p.offer_deadline,
      -- 20261118210000 : le titre court se calcule dans sortie, pour les seules lettres rendues (et non pour toutes).
      an.summary as an_summary,
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'garder') as garde,
      -- 20261117520000 : « écarté pour l'entreprise » ne se lit plus ici : seulement dans lettres_a_suivre.
      -- La fin du délai : la remise de l'offre, ou la fin du jour de fin d'enquête (minuit à Zurich, le lendemain).
      case when p.kind = 'appel_offres' then p.offer_deadline
        else (p.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich' end as fin
    from public.offer_drafts o
    join entreprises e on e.id = o.company_id
    join public.projects p on p.id = o.project_id
    left join public.project_analyses an on an.project_id = o.project_id
  ),
  rd as materialized (
    select r.* from pg_temp.draft_readiness_avant((select j from jour)) r where r.company_id in (select id from entreprises)
  ),
  -- 20261117520000 : le suivi de chaque lettre (à relancer, et les relances par la poste) : lettres_a_suivre, lu une fois.
  suivi as materialized (select * from public.lettres_a_suivre(p_companies)),
  -- La relance par la poste de chaque ligne qui en a une (prête, passages, destinataire, numéro, dernière lettre).
  rp as (
    select s.rp_id as id, s.rp_prete as prete, s.rp_trous as trous, s.rp_sans_dest as sans_dest, s.rp_numero as numero,
      s.rp_derniere as derniere
    from suivi s where s.rp_id is not null
  ),
  lignes as (
    -- Est-elle partie ?
    select 'est_elle_partie'::text as famille, 2 as famille_ordre, d.id as draft_id,
      coalesce(case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end, d.sent_at) as urgence,
      case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme, null::uuid as rp_id
    from d
    -- 20261117500000 : la règle en un seul endroit (lettre_peut_etre_partie), que lisent aussi les écarts en bloc.
    where public.lettre_peut_etre_partie(d.kind, d.outcome, d.status, d.channel, d.ouverte_messagerie_le, d.send_error)
    union all
    -- 20261116190000 : une relance réservée pour l'envoi (« Envoi en cours ») n'est pas partie : « Relance : est-elle partie ? ».
    select 'est_elle_partie', 2, d.id,
      (select min(f.sent_at) from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours'),
      null, true, null::uuid
    from d
    where exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret'
      and d.outcome is distinct from 'pas_joint'
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and (d.ouverte_messagerie_le is null or coalesce(d.channel, 'email') <> 'email')
      and not (d.channel = 'courrier' and d.status = 'pret')
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Offres à préparer.
    select 'offres_a_preparer', 3, d.id, d.offer_deadline, null, false, null::uuid
    from d
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
    union all
    -- 20261117520000 : à relancer aujourd'hui (une lettre ou une relance envoyée, une offre déposée ; un rappel « Personne
    -- n'a répondu » ; une relance par la poste pas prête), et la relance par la poste prête (à imprimer, est-elle partie ?) :
    -- la règle est dans lettres_a_suivre, que lit aussi le comptage du jour.
    select s.famille, s.famille_ordre, s.draft_id, s.urgence, s.ouverte_le, s.envoi_non_confirme, s.rp_id
    from suivi s
  ),
  sortie as (
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, public.titre_court(d.an_summary, d.commune), d.kind, d.channel,
    l.urgence,
    -- 20261117330000 : pour une relance par la poste, prête, passages et destinataire sont ceux de la relance.
    case when l.rp_id is not null then rp.prete else rd.letter_ready end,
    case when l.rp_id is not null then rp.trous else coalesce(rd.holes_depart, 0) end,
    case when l.rp_id is not null then rp.sans_dest else coalesce(rd.missing_recipient, false) end,
    case when l.rp_id is not null then 0 else coalesce(rd.fiche_manques, 0) end,
    case when l.rp_id is not null then false else coalesce(rd.empty_text, false) end,
    case when l.rp_id is not null then array_remove(array[
      case when rp.sans_dest then 'destinataire' end,
      case when rp.trous > 0 then 'trous' end], null)
    when rd.draft_id is not null then array_remove(array[
      case when rd.missing_recipient then 'destinataire' end,
      case when rd.empty_text and d.channel is distinct from 'telephone' then 'texte' end,
      case when rd.holes_depart > 0 then 'trous' end,
      case when rd.fiche_manques > 0 then 'fiche' end,
      -- 20261116220000 : « carte de l'entreprise à compléter ».
      case when cardinality(rd.carte_manques) > 0 then 'carte' end], null) end,
    l.ouverte_le, l.envoi_non_confirme,
    case when d.kind = 'offre' then d.offer_deadline end,
    case when d.kind = 'offre' then case td.status when 'done' then 'lu' when 'processing' then 'en_lecture' when 'error' then 'erreur'
      else 'a_deposer' end end,
    bo.etat,
    -- 20261117520000 : seulement un tableau (rien n'empêche dans la table un positions d'une autre forme : la liste ne casse pas,
    -- le nombre manque).
    case when es.status = 'done' and jsonb_typeof(es.positions) = 'array' then jsonb_array_length(es.positions) end,
    case when es.status = 'done' and jsonb_typeof(es.positions) = 'array' then (select count(*)::integer from jsonb_array_elements(es.positions) x
                                       where coalesce(x ->> 'unit_price', '') = '') end,
    pc.n, pc.sortes,
    case when d.kind = 'offre' then d.status = 'envoye' end,
    case when l.famille = 'a_relancer' then d.next_action_on end,
    case when l.famille = 'a_relancer' then exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider') end,
    case when d.status = 'envoye' then d.sent_at end,
    case when d.status = 'envoye' then d.sent_via end,
    d.depose_le, d.outcome,
    case when l.rp_id is not null then 'relance_postale'
      when l.famille = 'a_relancer' then case when d.outcome = 'pas_joint' and d.status in ('brouillon', 'pret') then 'rappel' else 'relance' end end,
    case when l.rp_id is not null then rp.trous else rd.holes_lettre end,
    bo.raison,
    -- 20261116180000 : « Appel à préparer » (une lettre par téléphone) ou une lettre à relire.
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end,
    -- 20261116190000 : « Est-elle partie ? » d'une lettre ou d'une relance.
    case when l.famille = 'est_elle_partie' then
      case when l.rp_id is not null then 'relance_postale'
        when d.kind = 'offre' or (d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') then 'relance' else 'lettre' end end,
    null::uuid,
    rd.carte_manques,
    null::text,
    -- 20261117310000 : le dernier téléchargement du bordereau rempli (« Bordereau téléchargé le … · N prix »).
    case when d.kind = 'offre' then es.bordereau_telecharge_le end,
    case when d.kind = 'offre' then es.bordereau_telecharge_prix end,
    l.rp_id,
    -- 20261117340000 : le dernier fichier téléchargé est d'une version d'avant du chiffrage (un prix changé depuis).
    case when d.kind = 'offre' and es.bordereau_telecharge_le is not null
      then coalesce(es.bordereau_telecharge_version < es.version, false) end,
    rp.numero,
    rp.derniere
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join rp on rp.id = l.rp_id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  -- 20261116170000 : les séries de prix gardées du projet ; la retenue (la choisie, ou la seule) ; celle du chiffrage.
  -- 20261116210000 : n compte les séries lisibles seulement (t : toutes) ; la retenue : la choisie, sinon la seule lisible,
  -- sinon (aucune lisible) la plus récente, qui dit pourquoi elle ne se remplit pas.
  left join lateral (
    select (count(*) filter (where s.lisible))::integer as n, count(*)::integer as t
    from public.dossier_series s where s.project_id = d.project_id and d.kind = 'offre'
      -- 20261117340000 : une série ajoutée depuis l'offre d'une autre entreprise ne compte pas pour celle-ci.
      and (s.company_id is null or s.company_id = d.company_id)
  ) sn on true
  -- 20261116250000 : le choix de l'entreprise de la ligne (dossier_series_choix), pas celui d'une autre entreprise du groupe.
  left join public.dossier_series_choix ch on ch.project_id = d.project_id and ch.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre'
      and (s.company_id is null or s.company_id = d.company_id)
      and (s.id = ch.serie_id or (ch.serie_id is null and ((sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))))
    order by (s.id = ch.serie_id) desc nulls last, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
                     -- 20261117340000 : « plus récente » pour l'entreprise de la ligne seulement.
                     and (s2.company_id is null or s2.company_id = d.company_id)
                     -- 20261116220000 : après le choix de la série chiffrée (choisie_le), sinon après son dépôt.
                     -- 20261116250000 : après le choix de l'entreprise, quand elle a choisi la série chiffrée.
                     and s2.deposee_le > case when ch.serie_id = se.id then ch.choisie_le else se.deposee_le end) as plus_recente
  ) nv on se.id is not null
  -- L'état du bordereau, et pourquoi en clair.
  left join lateral (
    select x.etat, x.raison from (
      select case
        when d.kind <> 'offre' then null
        -- 20261116220000 : un chiffrage en cours depuis plus que le délai de la réservation s'est arrêté en route.
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai() then 'a_relancer'
        when es.status = 'processing' then 'en_lecture'
        when es.status = 'error' then 'erreur'
        -- 20261116240000 : une série lisible plus récente que celle du chiffrage attend (et aucune autre n'a été choisie) :
        -- à choisir, avant l'échec du dernier chiffrage (qui ne cache plus la série plus récente).
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id) then 'a_choisir'
        -- 20261116230000 : le dernier chiffrage a échoué (son message dans error), l'ancien reste affiché : un état à part.
        when es.status = 'done' and nullif(btrim(es.error), '') is not null then 'dernier_echec'
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null) then 'a_relancer'
        when es.status = 'done' and se.id is null then 'a_relancer'
        when es.status = 'done' and se.empreinte <> es.source_empreinte then 'a_relancer'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id then 'a_relancer'
        when es.status = 'done' and not se.remplissable then 'non_remplissable'
        when es.status = 'done' then 'chiffre'
        when sn.n >= 2 and sc.id is null then 'a_choisir'
        when sc.id is not null and not sc.remplissable then 'non_remplissable'
        when sn.t = 0 and td.status = 'done' then 'aucun_fichier'
        else 'aucun'
      end as etat,
      case
        when d.kind <> 'offre' then null
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai()
          then 'Le chiffrage s''est arrêté en route : relancez-le.'
        when es.status = 'processing' then 'Le chiffrage est en cours.'
        when es.status = 'error' then coalesce(nullif(btrim(es.error), ''), 'Le chiffrage a échoué : relancez-le.')
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id)
          then 'Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.'
            || case when nullif(btrim(es.error), '') is not null then ' Le dernier chiffrage a échoué : ' || rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .') || '.' else '' end
        when es.status = 'done' and nullif(btrim(es.error), '') is not null
          -- La raison seule (le préfixe d'une ancienne ligne n'est pas répété), le nom de la série entre guillemets.
          then format('Le dernier chiffrage a échoué : %s. Le chiffrage affiché est celui de %s.',
            rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .'),
            coalesce('« ' || coalesce(se.name, nullif(btrim(es.file_name), '')) || ' »', 'la série d''avant'))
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
        when sn.t = 0 and td.status = 'done' then 'Le dossier ne contient pas de série de prix : déposez-la à part.'
      end as raison
    ) x
  ) bo on true
  left join lateral (
    select count(*)::integer as n, array_agg(a.sorte order by a.ordre) as sortes
    from public.attestations_de(d.company_id, (d.offer_deadline at time zone 'Europe/Zurich')::date) a
    where l.famille = 'offres_a_preparer' and a.etat in ('manque', 'a_renouveler') and a.sorte in (select s.sorte from public.attestations_demandees() s)
  ) pc on l.famille = 'offres_a_preparer'
  )
  select * from sortie
  union all
  -- 20261116200000 : une relance de devis réservée (« Envoi en cours ») n'est pas partie : « Relance du devis : est-elle
  -- partie ? », dans la même famille, après les lettres (partie_sorte = 'relance_devis', quote_id rempli, draft_id vide).
  select 'est_elle_partie', 2,
    ((select count(*) from sortie s where s.famille = 'est_elle_partie') + row_number() over (order by f.sent_at, q.id))::integer,
    null, q.project_id, q.company_id, e.nom_court, p.commune, coalesce(nullif(btrim(q.title), ''), q.number), 'devis', 'email',
    f.sent_at, null, null, null, null, null, null, null, true,
    null, null, null, null, null, null, null, null, null, null, q.sent_at, 'email', null, q.outcome, null, null, null, null,
    -- 20261116220000 : le numéro du devis (« Relance du devis n° 2026-001 : est-elle partie ? »).
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), ''), null::timestamptz, null::integer, null::uuid, null::boolean, null::integer, null::date
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$;

create function pg_temp.day_counts_avant(p_today date, p_company uuid DEFAULT NULL::uuid)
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
    select r.company_id, r.letter_ready, r.questions_ready from pg_temp.draft_readiness_avant(p_today) r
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

create function pg_temp.day_gestures_avant(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, ref text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, amount_ttc numeric, due_on date, event_at timestamp with time zone, company_ids uuid[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with quote_rows as (
    select
      q.id, q.company_id, q.project_id, q.total, q.outcome_amount, q.accepted_at, q.accepted_net, q.accepted_gross,
      q.outcome_updated_at, q.next_action_on, q.last_viewed_at, q.sent_at, q.updated_at, s.signed_online, s.ecart_le,
      -- HT d'un devis : celui accepté en ligne, sinon celui noté dans le suivi, sinon le total du devis.
      case when s.signed_online then coalesce(q.accepted_net, q.outcome_amount, q.total) else coalesce(q.outcome_amount, q.total) end as amount,
      m.last_open,
      g.group_sent_at,
      case
        when m.last_open is not null then 'client'
        when q.outcome = 'gagne' and q.works_start_on is null
          and coalesce(q.accepted_at, q.outcome_updated_at) >= now() - interval '60 days' then 'signe'
        -- 20261117210000 : un envoi réservé pas encore confirmé n'est ni à relancer ni à envoyer (la page du devis le dit).
        when s.suspens then null
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.replied_at is null and not s.a_renvoyer
          and q.last_viewed_at >= now() - interval '48 hours'
          and (q.outcome_updated_at is null or q.outcome_updated_at < q.last_viewed_at) then 'relu'
        when q.sent_at is not null and (q.outcome is null or q.outcome not in ('gagne', 'perdu')) and not s.a_renvoyer
          -- 20261117540000 : la date de relance est arrivée, ou une relance à valider l'attend (même si sa date est plus loin),
          -- comme la liste des chantiers (relance_due) ; un seul geste par devis.
          and (q.next_action_on <= p_today or (s.relance_a_valider and not s.signed_online)) then 'suivi'
        -- 20261117540000 : sans date et sans relance écartée. Une relance écartée sans nouvelle date : le patron a dit non, le
        -- devis attend la réponse du client sans rien réclamer ; une date posée de nouveau en refait un devis daté.
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.next_action_on is null and not s.a_renvoyer
          and not s.relance_ecartee and q.laisse_le is null then 'sans_suite'
        -- 20261117550000 (décision du patron, 18.11.2026 : « me le rappeler une fois ») : 30 jours après le dernier écart par le
        -- patron (jour de Zurich de l'écart + 30 ≤ p_today), toujours envoyé, à l'étape « devis », sans date ni relance à
        -- valider, pas laissé : un rappel, qui reste jusqu'à une réponse (gagné, perdu, une date, « Le laisser »).
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.next_action_on is null and not s.a_renvoyer
          and not s.relance_a_valider and q.laisse_le is null
          and (s.ecart_le at time zone 'Europe/Zurich')::date + 30 <= p_today then 'rappel_devis'
        -- 20261117210000 : envoyé puis modifié, ni signé ni perdu : à renvoyer, comme un devis prêt (rail : « a_renvoyer »).
        when s.a_renvoyer and q.updated_at >= now() - interval '60 days' then 'devis_pret'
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
    cross join lateral (
      select q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signed_online,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens,
        -- 20261117540000 : une relance à valider attend ce devis (préparée par la tâche du matin ou par « Relancer ») ; une
        -- relance proposée a été écartée (« Ne pas relancer »). Un renvoi du devis efface ses relances (src/quotes/send.ts).
        exists (select 1 from public.follow_ups f where f.quote_id = q.id and f.status = 'a_valider') as relance_a_valider,
        -- 20261117550000 : écartée par le patron (follow_ups.ecartee_par), et le moment du dernier écart (ecartee_le).
        exists (select 1 from public.follow_ups f where f.quote_id = q.id and f.status = 'ignore' and f.ecartee_par = 'patron') as relance_ecartee,
        (select max(f.ecartee_le) from public.follow_ups f where f.quote_id = q.id and f.status = 'ignore' and f.ecartee_par = 'patron') as ecart_le,
        q.sent_version is not null and q.version > q.sent_version
          and not (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version)
          and (q.outcome is null or q.outcome not in ('gagne', 'perdu')) as a_renvoyer
    ) s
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
      -- Envoi d'un message commun : les entreprises du message (comme le Suivi filtré) ; sinon la sienne.
      coalesce(pc.company_ids, array[d.company_id]) as company_ids,
      case
        when d.outcome = 'gagne' and d.works_start_on is null and d.outcome_updated_at >= now() - interval '60 days' then 'signe'
        -- 20261117550000 : plus de « suivi » pour une lettre ou une offre : la famille « à relancer » de lettres_et_offres
        -- (lettres_a_suivre, comptée par day_counts.lettres_a_relancer) la dit ; g_suivi ne compte que les devis.
      end as kind
    from public.offer_drafts d
    left join public.project_contacts pc on pc.id = d.contact_id
    -- 20261117440000 : une offre déposée gagnée a aussi son « Signé » (sa relance reste lue ailleurs : lettres_et_offres).
    where (d.status = 'envoye' or d.depose_le is not null) and not d.group_member
  ),
  -- Brouillons qui peuvent partir : leur projet est déjà dans « Relisez N brouillons prêts à partir ».
  -- 20261117555000 : seulement les lettres des chantiers gardés à l'ancien Tri (les seuls que kept regarde).
  ready as materialized (
    select distinct r.project_id
    from public.offer_drafts od
    cross join lateral pg_temp.draft_readiness_avant(p_today, od.id) r
    where r.sendable
      and od.project_id in (select t.project_id from public.project_triage t where t.decision = 'garder')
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
      -- 20261117550000 : un sujet, un seul compte. Une offre déposée dit déjà ce chantier (« Signé » si gagnée ; sinon « à
      -- relancer » le jour venu, et la liste des chantiers à l'étape « devis ») : plus d'« offre gardée » en plus. (Une offre
      -- seulement commencée garde son « offre gardée » : « Offres à préparer » ne la montre pas toujours, par exemple quand le
      -- brouillon est celui d'une entreprise qui n'a pas gardé le chantier.)
      and not exists (select 1 from public.offer_drafts d where d.project_id = t.project_id and d.kind = 'offre' and d.depose_le is not null)
  ),
  lignes as (
    select
      r.kind,
      'devis'::text as ref,
      r.id,
      r.company_id,
      r.project_id,
      case r.kind
        when 'signe' then case when r.signed_online then coalesce(r.accepted_net, r.outcome_amount) else r.outcome_amount end
        when 'part_non_envoyee' then r.total
        when 'devis_pret' then r.total
        else r.amount
      end as amount_ht,
      case when r.kind = 'signe' and r.signed_online then r.accepted_gross end as amount_ttc,
      case when r.kind in ('relu', 'suivi') then r.next_action_on end as due_on,
      case r.kind
        when 'client' then r.last_open
        when 'signe' then coalesce(r.accepted_at, r.outcome_updated_at)
        when 'relu' then r.last_viewed_at
        -- 20261117540000 : suivi pour une relance à valider, sans date : depuis l'envoi.
        when 'suivi' then coalesce(r.next_action_on::timestamp at time zone 'Europe/Zurich', r.sent_at)
        when 'sans_suite' then r.sent_at
        -- 20261117550000 : le rappel d'un mois : depuis l'écart.
        when 'rappel_devis' then r.ecart_le
        when 'devis_pret' then r.updated_at
        else r.group_sent_at
      end as event_at,
      array[r.company_id] as company_ids
    from quote_rows r
    where r.kind is not null
    union all
    select
      d.kind, 'envoi'::text, d.id, d.company_id, d.project_id, d.outcome_amount, null::numeric,
      case when d.kind = 'suivi' then d.next_action_on end,
      case d.kind when 'signe' then d.outcome_updated_at else d.next_action_on::timestamp at time zone 'Europe/Zurich' end,
      d.company_ids
    from draft_rows d
    where d.kind is not null
      and not exists (select 1 from quote_rows r where r.kind = d.kind and d.kind <> 'signe' and r.project_id = d.project_id)
      -- 20261117440000 : « Signé » : un par chantier et par entreprise ; un devis gagné de la même entreprise le porte.
      and not (d.kind = 'signe' and exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id))
    union all
    select
      'offre_gardee', 'projet'::text, k.project_id, coalesce(k.draft_company, k.company_ids[1]), k.project_id, null::numeric, null::numeric,
      (k.offer_deadline at time zone 'Europe/Zurich')::date,
      coalesce(k.offer_deadline, k.decided_at),
      -- Gardée pour ces entreprises, plus celle du brouillon commencé (que le bouton ouvre).
      array_remove(k.company_ids || k.draft_company, null)
    from kept k
  )
  select l.kind, l.ref, l.id, l.company_id, l.project_id, l.amount_ht, l.amount_ttc, l.due_on, l.event_at, l.company_ids
  from lignes l
  where p_company is null or p_company = any (l.company_ids);
$function$;


create function pg_temp.map_points_avant(p_since date, p_companies uuid[], p_canton text DEFAULT NULL::text, p_kind text DEFAULT NULL::text, p_note_min integer DEFAULT NULL::integer, p_liste text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, lat double precision, lon double precision, commune text, canton text, kind text, note integer, etape text, hors_rail text, fin date)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_listes constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve',
    'encore_a_trier', 'fin_proche', 'nouveaux_du_matin'];
  v_projets uuid[];
begin
  if p_since is null then
    raise exception 'map_points : une date de départ' using errcode = '22023';
  end if;
  if p_note_min is not null and p_note_min not between 0 and 5 then
    raise exception 'map_points : note minimale de 0 à 5' using errcode = '22023';
  end if;
  if p_liste is not null and not (p_liste = any (v_listes)) then
    raise exception 'map_points : liste inconnue « % »', p_liste using errcode = '22023';
  end if;
  -- 20261117320000 : un tableau vide, c'est aucune entreprise : aucun point (null : toutes).
  if p_companies is not null and cardinality(p_companies) = 0 then
    return;
  end if;
  v_projets := array(
    select p.id from public.projects p
    where p.lat is not null and p.published_on >= p_since
      and (p_canton is null or p.canton = p_canton)
      and (p_kind is null or p.kind = p_kind));
  return query
  with
  -- L'étape de chaque chantier pour les entreprises choisies (la même ligne que les listes).
  rail as materialized (
    select x.project_id, x.etape, x.hors_rail, x.listes, x.encore_a_trier, x.fin_proche, x.nouveau_du_matin
    from pg_temp.rail_avant(p_companies, v_projets, null, false) x
    where x.project_id is not null and x.cle like 'p:%'
  ),
  -- La meilleure note sur 5 parmi les entreprises choisies (notes_par_entreprise : entreprises actives).
  notes as materialized (
    select n.project_id, max(n.note)::integer as note
    from public.notes_par_entreprise n
    where n.project_id = any (v_projets) and (p_companies is null or n.company_id = any (p_companies))
    group by n.project_id
  )
  select p.id, p.lat, p.lon, nullif(btrim(p.commune), ''), p.canton, p.kind, nt.note, rl.etape, rl.hors_rail,
    case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end
  from public.projects p
  left join notes nt on nt.project_id = p.id
  left join rail rl on rl.project_id = p.id
  where p.id = any (v_projets)
    -- Un chantier pas encore lu par l'IA (sans note) reste, comme dans les listes. 20261117320000 : la note minimale ne
    -- vaut, comme dans les listes, que pour un chantier Nouveau (ou sans étape) : gardé, contacté, en devis ou signé, il
    -- reste quelle que soit sa note.
    and (p_note_min is null or nt.note is null or nt.note >= p_note_min or coalesce(rl.etape, 'nouveau') <> 'nouveau')
    and (p_liste is null or coalesce(case p_liste
      when 'encore_a_trier' then rl.encore_a_trier
      when 'fin_proche' then rl.fin_proche
      when 'nouveaux_du_matin' then rl.nouveau_du_matin
      else p_liste = any (rl.listes) end, false))
  order by p.published_on desc, p.id;
end;
$function$;

create temp table t_choix on commit drop as
  select 'toutes' as nom, null::uuid[] as ids
  union all select 'une ' || c.id, array[c.id] from public.companies c
  union all select 'deux', (select array_agg(id order by id) from (select id from public.companies where is_active order by id limit 2) x)
  union all select 'inconnue', array['00000000-0000-4000-8000-000000000000'::uuid]
  union all select 'vide', '{}'::uuid[]
  union all select 'doublon', (select array[id, id] from public.companies where is_active order by id limit 1);
create temp table t_ecarts (cas text, quoi text, choix text) on commit drop;

create function pg_temp.comparer(p_cas text) returns void language plpgsql as $f$
declare
  c record;
  l text;
  j date := (now() at time zone 'Europe/Zurich')::date;
  dep timestamptz := date_trunc('day', now()) - interval '1 day';
  rv record;
  a jsonb;
  e uuid;
  attendu jsonb;
  n integer;
  cles text[];
begin
  -- La vue Nouveau, l'état des lettres.
  insert into t_ecarts select p_cas, 'nouveaux_par_entreprise', 'toutes' where exists (
    (select * from public.nouveaux_par_entreprise except all select * from pg_temp.nouveaux_avant)
    union all (select * from pg_temp.nouveaux_avant except all select * from public.nouveaux_par_entreprise));
  insert into t_ecarts select p_cas, 'nouveaux_par_entreprise 40 avis', 'toutes' where exists (
    (select * from public.nouveaux_par_entreprise where project_id = any (array(select id from public.projects order by md5(id::text) limit 40))
     except all select * from pg_temp.nouveaux_avant where project_id = any (array(select id from public.projects order by md5(id::text) limit 40)))
    union all (select * from pg_temp.nouveaux_avant where project_id = any (array(select id from public.projects order by md5(id::text) limit 40))
     except all select * from public.nouveaux_par_entreprise where project_id = any (array(select id from public.projects order by md5(id::text) limit 40))));
  -- draft_readiness n'a pas d'ordre (ses lecteurs, comparés plus bas, ne le lisent pas) : une ligne par lettre.
  insert into t_ecarts select p_cas, 'draft_readiness', 'toutes' where exists (
    select 1 from (select x.draft_id, row_to_json(x.*)::text t from public.draft_readiness(j) x) a
    full join (select x.draft_id, row_to_json(x.*)::text t from pg_temp.draft_readiness_avant(j) x) b on b.draft_id = a.draft_id
    where a.t is distinct from b.t);
  insert into t_ecarts select p_cas, 'draft_readiness une lettre', d.id::text from public.offer_drafts d
  where exists ((select * from public.draft_readiness(j, d.id) except all select * from pg_temp.draft_readiness_avant(j, d.id))
                union all (select * from pg_temp.draft_readiness_avant(j, d.id) except all select * from public.draft_readiness(j, d.id)));
  cles := array(select 'p:' || x.id from (select pr.id from public.projects pr
    where exists (select 1 from public.offer_drafts od where od.project_id = pr.id)
       or exists (select 1 from public.project_company_triage t where t.project_id = pr.id)
    order by md5(pr.id::text) limit 40) x);

  for c in select * from t_choix loop
    -- Une seule entreprise, doublons ôtés : ses décomptes et gestes du jour ; sinon toutes.
    e := (select case when count(distinct x) = 1 and count(*) = count(x) then min(x::text)::uuid end from unnest(c.ids) x);
    -- 2. accueil, partie par partie, avec les réglages de l'accueil, puis d'autres.
    for rv in select * from (values (8, 500, null::timestamptz, true), (3, 20, dep, true), (8, 500, null, false)) as v(a_trier, limite, depuis, par) loop
      a := public.accueil(c.ids, rv.a_trier, rv.limite, rv.depuis, rv.par);
      attendu := pg_temp.page_avant(c.ids, 'a_trier', rv.a_trier, 0, p_depuis => rv.depuis);
      insert into t_ecarts select p_cas, 'accueil a_trier ' || rv.a_trier, c.nom where a -> 'a_trier' is distinct from attendu;
      foreach l in array array['offres_a_decider', 'garde', 'contacte', 'devis', 'signe'] loop
        n := case l when 'offres_a_decider' then (attendu -> 'chiffres' ->> 'offres_a_decider')::integer
               else (attendu -> 'chiffres' -> 'etapes' ->> l)::integer end;
        insert into t_ecarts select p_cas, 'accueil liste ' || l || ' ' || rv.limite, c.nom
        where (a -> 'listes' -> l) is distinct from
          (case when n > 0 then pg_temp.page_avant(c.ids, l, rv.limite, 0, p_chiffres => false, p_depuis => rv.depuis) else 'null'::jsonb end)
          or not (a -> 'listes') ? l;
      end loop;
      insert into t_ecarts select p_cas, 'accueil tour', c.nom where a -> 'tour' is distinct from pg_temp.tour_du_jour_avant(c.ids, 2, 0, 0, 50);
      insert into t_ecarts select p_cas, 'accueil par_entreprise', c.nom
      where a -> 'par_entreprise' is distinct from case when c.ids is null and rv.par then
        (select coalesce(jsonb_object_agg(co.id::text, pg_temp.page_avant(array[co.id], null, 0, 0, null, null, true, rv.depuis) -> 'chiffres'), '{}'::jsonb)
         from public.companies co where co.is_active) else 'null'::jsonb end;
      insert into t_ecarts select p_cas, 'accueil lettres_et_offres', c.nom
      where a -> 'lettres_et_offres' is distinct from
        (select coalesce(jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality), '[]'::jsonb) from pg_temp.lettres_et_offres_avant(c.ids) with ordinality as x);
      insert into t_ecarts select p_cas, 'accueil day_counts', c.nom where a -> 'day_counts' is distinct from pg_temp.day_counts_avant(j, e);
      insert into t_ecarts select p_cas, 'accueil day_gestures', c.nom
      where a -> 'day_gestures' is distinct from
        (select coalesce(jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality), '[]'::jsonb) from pg_temp.day_gestures_avant(j, e) with ordinality as x);
      insert into t_ecarts select p_cas, 'accueil attestations', c.nom
      where a -> 'attestations_a_renouveler' is distinct from
        (select coalesce(jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality), '[]'::jsonb) from public.attestations_a_renouveler(c.ids) with ordinality as x);
      insert into t_ecarts select p_cas, 'accueil jour', c.nom where a ->> 'jour' is distinct from j::text;
      insert into t_ecarts select p_cas, 'accueil clés', c.nom where (select array_agg(k order by k) from jsonb_object_keys(a) k)
        is distinct from array['a_trier', 'attestations_a_renouveler', 'day_counts', 'day_gestures', 'jour', 'lettres_et_offres', 'listes', 'par_entreprise', 'tour'];
    end loop;

    -- 3. Les fonctions redéfinies, à leur définition d'avant.
    insert into t_ecarts select p_cas, x.quoi, c.nom from (values
      ('rail', (select jsonb_object_agg(r.cle, to_jsonb(r)) from public.chantiers_rail_partiel(c.ids, null, null, false) r),
        (select jsonb_object_agg(r.cle, to_jsonb(r)) from pg_temp.rail_avant(c.ids, null, null, false) r)),
      ('rail avancés', (select jsonb_object_agg(r.cle, to_jsonb(r)) from public.chantiers_rail_partiel(c.ids, null, null, true) r),
        (select jsonb_object_agg(r.cle, to_jsonb(r)) from pg_temp.rail_avant(c.ids, null, null, true) r)),
      ('rail chantiers', (select jsonb_object_agg(r.cle, to_jsonb(r)) from public.chantiers_rail_partiel(c.ids, array(select substring(k from 3)::uuid from unnest(cles) k), null, false) r),
        (select jsonb_object_agg(r.cle, to_jsonb(r)) from pg_temp.rail_avant(c.ids, array(select substring(k from 3)::uuid from unnest(cles) k), null, false) r)),
      ('page tout', public.chantiers_page(c.ids, null, 500, 0), pg_temp.page_avant(c.ids, null, 500, 0)),
      ('page 30', public.chantiers_page(c.ids, p_limite => 30), pg_temp.page_avant(c.ids, p_limite => 30)),
      ('page nouveau note 4', public.chantiers_page(c.ids, 'nouveau', 300, 0, 4), pg_temp.page_avant(c.ids, 'nouveau', 300, 0, 4)),
      ('page fin_proche depuis', public.chantiers_page(c.ids, 'fin_proche', 100, 0, p_depuis => dep), pg_temp.page_avant(c.ids, 'fin_proche', 100, 0, p_depuis => dep)),
      ('chiffres', public.chantiers_chiffres(c.ids), pg_temp.page_avant(c.ids, null, 0, 0, null, null, true, null) -> 'chiffres'),
      ('chiffres note 4 depuis', public.chantiers_chiffres(c.ids, 4, dep), pg_temp.page_avant(c.ids, null, 0, 0, 4, null, true, dep) -> 'chiffres'),
      ('page cles', public.chantiers_page(c.ids, p_cles => cles, p_chiffres => false), pg_temp.page_avant(c.ids, p_cles => cles, p_chiffres => false)),
      ('page commune', public.chantiers_page(c.ids, p_commune => 'Lausanne', p_canton => 'VD', p_chiffres => false),
        pg_temp.page_avant(c.ids, p_commune => 'Lausanne', p_canton => 'VD', p_chiffres => false)),
      ('tour 2/12/0/50', public.tour_du_jour(c.ids, 2, 12, 0, 50), pg_temp.tour_du_jour_avant(c.ids, 2, 12, 0, 50)),
      ('tour 7/48/12/0', public.tour_du_jour(c.ids, 7, 48, 12, 0), pg_temp.tour_du_jour_avant(c.ids, 7, 48, 12, 0)),
      ('lettres_et_offres', (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from public.lettres_et_offres(c.ids) with ordinality as x),
        (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from pg_temp.lettres_et_offres_avant(c.ids) with ordinality as x)),
      ('day_counts', public.day_counts(j, e), pg_temp.day_counts_avant(j, e)),
      ('map_points', (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from public.map_points(j - 60, c.ids) with ordinality as x),
        (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from pg_temp.map_points_avant(j - 60, c.ids) with ordinality as x)),
      ('map_points note 4 garde', (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from public.map_points(j - 60, c.ids, p_note_min => 4, p_liste => 'garde') with ordinality as x),
        (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from pg_temp.map_points_avant(j - 60, c.ids, p_note_min => 4, p_liste => 'garde') with ordinality as x)),
      ('day_gestures', (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from public.day_gestures(j, e) with ordinality as x),
        (select jsonb_agg(to_jsonb(x) - 'ordinality' order by x.ordinality) from pg_temp.day_gestures_avant(j, e) with ordinality as x))
    ) as x(quoi, apres, avant)
    where x.apres is distinct from x.avant;
    if c.nom in ('toutes', 'deux') or c.nom = (select 'une ' || min(id::text) from public.companies) then
      foreach l in array array['offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
        'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients', 'nouveau', 'garde',
        'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'clos', 'encore_a_trier',
        'fin_proche', 'nouveaux_du_matin'] loop
        insert into t_ecarts select p_cas, 'page ' || l, c.nom
        where public.chantiers_page(c.ids, l, 100, 0, p_chiffres => false) is distinct from pg_temp.page_avant(c.ids, l, 100, 0, p_chiffres => false);
      end loop;
      foreach l in array cles[1:12] loop
        insert into t_ecarts select p_cas, 'page ' || l, c.nom
        where public.chantiers_page(c.ids, p_cle => l, p_chiffres => false) is distinct from pg_temp.page_avant(c.ids, p_cle => l, p_chiffres => false);
      end loop;
    end if;
  end loop;

  -- Les nombres de chaque entreprise en une lecture.
  for rv in select * from (values (null::integer, null::timestamptz), (4, null), (null, dep)) as v(note_min, depuis) loop
    insert into t_ecarts select p_cas, 'chantiers_chiffres_par_entreprise ' || coalesce(rv.note_min::text, '') || ' ' || coalesce(rv.depuis::text, ''), 'toutes'
    where public.chantiers_chiffres_par_entreprise(rv.note_min, rv.depuis) is distinct from
      (select coalesce(jsonb_object_agg(co.id::text, pg_temp.page_avant(array[co.id], null, 0, 0, rv.note_min, null, true, rv.depuis) -> 'chiffres'), '{}'::jsonb)
       from public.companies co where co.is_active);
  end loop;
end;
$f$;

-- 2. et 3. La base telle quelle.
select pg_temp.comparer('base') \g /dev/null

-- 4. Des décisions sur la plupart des avis, dans cette transaction seulement : pour chaque entreprise active et chaque avis
-- encore sans décision, sept sur dix ; écarter, garder ou plus tard (échu ou à venir) ; et pour tout le chantier (reprise)
-- sur vingt autres : écarter, plus tard échu, garder, garder pour une entreprise cochée.
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, reason, geste, origine)
select x.pid, x.cid,
  case when x.h < 55 then 'ecarter' when x.h < 80 then 'garder' else 'plus_tard' end,
  case when x.h >= 80 then case when x.h % 2 = 0 then current_date - 2 else current_date + 15 end end,
  case when x.h < 55 then 'trop_loin' end, gen_random_uuid(), 'entreprise'
from (select p.id as pid, c.id as cid, abs(hashtext(p.id::text || c.id::text)) % 100 as h
      from public.projects p cross join public.companies c
      where c.is_active and abs(hashtext(p.id::text)) % 100 < 70
        and not exists (select 1 from public.project_company_triage t where t.project_id = p.id)) x;
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, reason, cochees, geste, origine)
select x.id, null,
  case x.n % 4 when 0 then 'ecarter' when 1 then 'plus_tard' else 'garder' end,
  case when x.n % 4 = 1 then current_date - 1 end,
  case when x.n % 4 = 0 then 'trop_loin' end,
  case when x.n % 4 = 3 then array[(select c.id from public.companies c where c.is_active order by c.id limit 1)] else '{}'::uuid[] end,
  gen_random_uuid(), 'reprise'
from (select p.id, row_number() over (order by md5(p.id::text)) as n from public.projects p
      where not exists (select 1 from public.project_company_triage t where t.project_id = p.id)
      order by md5(p.id::text) limit 20) x;
select pg_temp.comparer('décisions') \g /dev/null

-- 5. Une entreprise rendue inactive, dans cette transaction seulement.
update public.companies set is_active = false where id = (select id from public.companies where is_active order by id desc limit 1);
select pg_temp.comparer('une inactive') \g /dev/null

do $$
declare
  faux text;
begin
  select string_agg(cas || ' : ' || quoi || ' (' || choix || ')', ', ') into faux from t_ecarts;
  assert faux is null, format('les lectures diffèrent de leurs définitions d''avant : %s', left(faux, 1500));
  assert (select count(*) from jsonb_object_keys(public.accueil() -> 'par_entreprise')) = (select count(*) from public.companies where is_active),
    'par_entreprise : une clé par entreprise active';
  -- L'essai a porté sur quelque chose : des lignes Nouveau et Gardé (les décisions de l'essai 4).
  assert exists (select 1 from public.chantiers_rail_partiel(null, null, null, false) r where r.etape = 'garde')
    and exists (select 1 from public.chantiers_rail_partiel(null, null, null, false) r where r.etape = 'nouveau'),
    'des lignes Nouveau et Gardé';
end;
$$;

select 'accueil : tous les essais passent';
rollback;
