-- Essai de la migration 20261115150000 (une décision par entreprise) : l'ancienne et la nouvelle version du rail et de la
-- page des chantiers, côte à côte, donnent exactement les mêmes lignes et les mêmes nombres tant que seul l'ancien chemin
-- (project_triage : code v3.5 en ligne, code actuel de refonte-v4) écrit les décisions. Transaction annulée ; l'ancienne
-- version (celle de la migration 20261115110000, texte identique) est recréée dans pg_temp ; décisions sur des
-- entreprises et des chantiers « [Essai] » (codes 9921 à 9929 qu'aucune vraie entreprise ni l'IA n'utilisent), à
-- côté des vrais chantiers, que rien ne touche.
--
-- Comparé : chaque ligne du rail (toutes ses colonnes d'avant), puis chantiers_page (nombres, lignes, entreprises de chaque
-- ligne, sans les colonnes et clés ajoutées) : les 26 listes pour toutes les entreprises et pour toutes les entreprises
-- d'essai ensemble ; le rail et les listes hors du rail pour chaque entreprise d'essai et deux couples. Trois moments : après les décisions de l'ancien chemin (gardé pour
-- une, deux, aucune entreprise, pour une non pertinente ; écarté ; plus tard à venir, revenu, au permis ; visas en attente
-- et revenus ; fermés ; sans entreprise pertinente ; modifié ; effacé), après une entreprise désactivée et des métiers
-- changés, après une entreprise supprimée.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/une_decision_par_entreprise_comparaison.sql

\set ON_ERROR_STOP on
-- Depuis la migration 20261115190000 (tout montrer, trié par note), le rail change exprès : Nouveau sans seuil (plus de
-- réserve ni de groupe), Gardé seulement par décision, une ancienne décision pour tout le chantier qui vaut pour chaque
-- entreprise active, Clos pour chaque entreprise. La comparaison garde ce qui ne devait pas changer : pour chaque
-- entreprise d'essai seule, sur les chantiers où elle est pertinente (score 2 ou plus), les lignes des étapes 2 à 5 et
-- des états Perdu, Délai passé, Mis de côté, Écarté et Plus tard, colonne par colonne (colonnes d'avant), sauf un chantier
-- où elle a une lettre préparée d'office sans aucune décision (Gardé avant, Nouveau maintenant). Avant 20261115190000, la
-- comparaison est complète, comme au lot 11.
select to_regclass('public.nouveaux_par_entreprise') is not null as tout_montrer \gset
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 20261117560000 (ménage élargi) : la vue triage_classee est retirée. Cet essai pose des états de l'ancien Tri comme
-- decide_liasse les écrivait : sa file classée, recopiée ici telle qu'elle était (définition de 20261115150000), le temps
-- de la transaction.
create temp view triage_classee as
 SELECT c.project_id,
    c.kind,
    c.source,
    c.canton,
    c.commune,
    c.published_on,
    c.created_at,
    c.inquiry_end,
    c.offer_deadline,
    c.window_end,
    c.best_score,
    c.company_ids,
    c.companies_count,
    c.size,
    c.work_type,
    c.has_email,
    c.has_phone,
    c.has_architect_address,
    c.has_architect_name,
    c.has_applicant_address,
    c.architect_relevant_90d,
    c.architect_replies,
    c.architect_last_sent_at,
    c.decision,
    c.snooze_until,
    c.snooze_until_permit,
    c.due_today,
    p.architect,
    p.lots_cfc,
        CASE
            WHEN NOT COALESCE(c.due_today, false) OR c.decision IS NOT NULL THEN NULL::text
            WHEN (EXISTS ( SELECT 1
               FROM public.offer_drafts od
              WHERE od.project_id = c.project_id AND (od.status = ANY (ARRAY['brouillon'::text, 'pret'::text])))) THEN NULL::text
            WHEN c.kind = 'appel_offres'::text AND cardinality(p.lots_cfc) > 0 AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) l(code)
              WHERE "left"(l.code, 1) <> '2'::text)) AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) lot(code)
                 CROSS JOIN unnest(c.company_ids) cid(id)
                 JOIN public.companies co ON co.id = cid.id
                 CROSS JOIN LATERAL unnest(co.cfc_codes) metier(code)
                 CROSS JOIN LATERAL ( SELECT replace(lot.code, '.'::text, ''::text) AS l,
                        regexp_replace(metier.code, '\D'::text, ''::text, 'g'::text) AS m) d
              WHERE length(d.m) >= 2 AND (d.l ~~ (d.m || '%'::text) OR d.m ~~ (d.l || '%'::text)))) THEN 'autre_metier'::text
            WHEN p.architect ~* '(clima|chauffage|sanitaire|charpente|couverture|ferblant|[eé]nergie|groupe e( |$)|sun energy|construction bois|installat)'::text THEN 'installateur'::text
            WHEN c.kind = 'enquete'::text AND NOT (c.has_email OR c.has_phone OR c.has_architect_address OR c.has_applicant_address OR c.has_architect_name) THEN 'sans_contact'::text
            ELSE NULL::text
        END AS liasse_regle
   FROM public.triage_candidates c
     JOIN public.projects p ON p.id = c.project_id;

-- L'ancienne version (20261115110000), à l'identique, dans pg_temp.
create function pg_temp.old_rail(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_delai integer := public.rail_jours_delai_passe();
begin
  return query
  with
  actives as materialized (
    select c.id from public.companies c where c.is_active
  ),
  -- File du Tri avec ses groupes, lue une fois.
  file as materialized (
    select c.project_id, c.due_today, c.company_ids, c.liasse_regle, c.decision, c.snooze_until, c.created_at, c.lots_cfc,
      coalesce(c.due_today and c.liasse_regle in ('autre_metier', 'sans_contact'), false) as en_bloc,
      -- Appel d'offres du jour, non décidé, sans brouillon commencé, dont tous les lots officiels sont du bâtiment (groupe 2) :
      -- ses lots se vérifient entreprise par entreprise (mêmes conditions que la liasse « autre métier » de triage_classee).
      coalesce(c.due_today, false) and c.decision is null and c.kind = 'appel_offres' and cardinality(c.lots_cfc) > 0
        and not exists (select 1 from unnest(c.lots_cfc) as l(code) where left(l.code, 1) <> '2')
        and not exists (select 1 from public.offer_drafts od where od.project_id = c.project_id and od.status in ('brouillon', 'pret'))
        as lots_a_verifier
    from pg_temp.triage_classee c
  ),
  -- Délai fermé ces 7 derniers jours : un appel d'offres dès son heure limite passée (ce matin compris), une enquête le
  -- lendemain de sa fin suivie (rail_fin_suivie).
  fermes as materialized (
    select p.id, x.fin
    from public.projects p
    cross join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) x
    where x.fin >= v_jour - 7
      and case when p.kind = 'appel_offres' then p.offer_deadline <= now() else x.fin < v_jour end
  ),
  -- Décisions hors de la file : leur chantier n'a pas de paire « Nouveau ».
  decisions as materialized (
    select t.project_id, t.decision, t.company_ids, t.liasse, t.decided_at
    from public.project_triage t
    where not exists (select 1 from file f where f.project_id = t.project_id)
  ),
  -- Entreprises pertinentes (score 2 ou plus) des seuls chantiers qui en ont besoin : décisions sans entreprises cochées et
  -- fermés récents. project_id = any descend jusqu'aux clés primaires : la vue n'est pas calculée en entier.
  pertinentes as materialized (
    select m.project_id, array_agg(m.company_id order by m.score desc, m.company_id) as ids
    from public.project_matches m
    where m.score >= 2
      and m.project_id = any (array(select d.project_id from decisions d union select f.id from fermes f))
    group by m.project_id
  ),
  a_valider as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'a_valider'
  ),
  readiness as materialized (
    select * from public.draft_readiness(v_jour)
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
    -- File du Tri : Nouveau (du jour, à décider un par un), groupe du Tri à mettre de côté en bloc (en_bloc : exactement ce
    -- que decide_liasse peut viser), lot d'une autre entreprise, ou délai encore loin. Un appel d'offres dont aucun lot
    -- officiel ne correspond aux métiers de l'entreprise, mais qui est du métier d'une autre entreprise (sinon tout le
    -- chantier serait dans le groupe du Tri), est pour elle « hors_metier » : rien à décider pour elle, il ne se met pas de
    -- côté en bloc (ce serait l'écarter pour l'autre entreprise) ; « à rendre » ne lui montre que des offres de son métier.
    select
      f.project_id, null::uuid as quote_id, x.cid as company_id,
      case when f.due_today and not f.en_bloc and not b.hors_metier then 1 else 0 end as rang,
      case when not coalesce(f.due_today, false) then 'reserve' when f.en_bloc then 'en_bloc' when b.hors_metier then 'hors_metier' end as hors,
      case when f.en_bloc then 5 when b.hors_metier then 6 else 8 end as hors_ordre, 1 as poids,
      case when f.en_bloc then f.liasse_regle when b.hors_metier then 'hors_metier' when f.decision = 'plus_tard' then 'revenu' else 'propose' end as sous_etat,
      null::text as blocage,
      case when f.decision = 'plus_tard' and f.snooze_until is not null
        then greatest(f.created_at, f.snooze_until::timestamp at time zone 'Europe/Zurich') else f.created_at end as entre_le,
      null::date as relance_on, null::text as sent_via, 0 as trous, 0 as prix_manquants,
      false as relire, false as questions, false as attente, false as a_envoyer, false as a_completer, false as relance,
      -- Lettre ou offre ouvrable (brouillon ou message commun pas parti) et ce qui lui manque.
      null::uuid as objet_id, null::text as objet_sorte, false as m_dest, 0 as m_fiche
    from file f
    cross join lateral unnest(f.company_ids) as x(cid)
    cross join lateral (
      select not f.en_bloc and f.lots_a_verifier and not m.du_metier as hors_metier
      from (
        select exists (
          select 1
          from public.companies co
          cross join unnest(f.lots_cfc) as lot(code)
          cross join unnest(co.cfc_codes) as metier(code)
          cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
          where co.id = x.cid and length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
        ) as du_metier
      ) m
    ) b

    union all
    -- Décisions du Tri hors de la file : gardé (entreprises cochées, sinon les pertinentes), écarté, reporté, mis de côté.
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
      case when d.decision = 'garder' then 'lettre_a_preparer' end,
      d.decided_at,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from decisions d
    left join pertinentes pe on pe.project_id = d.project_id
    cross join lateral unnest(
      case
        when d.decision = 'garder' and cardinality(d.company_ids) > 0 then d.company_ids
        else coalesce(pe.ids, array[null::uuid])
      end
    ) as x(cid)

    union all
    -- Brouillons ouverts, hors message commun (le message commun décrit alors le chantier).
    select
      r.project_id, null, r.company_id, 2, null, 0, 2,
      case when r.letter_ready then 'pret' when r.questions_ready and not coalesce(q.passees, false) then 'questions_pretes' else 'a_completer' end,
      case
        when r.window_closed_on is not null then 'delai_passe'
        when r.kind = 'prise_de_contact' and r.missing_recipient then 'sans_destinataire'
        when r.holes > 0 then 'infos_manquantes'
        when r.fiche_manques > 0 then 'fiche_incomplete'
        when not r.letter_ready then 'texte_vide'
      end,
      od.created_at,
      null, null, r.holes, 0,
      r.letter_ready,
      r.kind = 'offre' and r.questions_ready and not coalesce(q.passees, false),
      not r.letter_ready and r.window_closed_on is null,
      false, false, false,
      r.draft_id, r.kind, r.kind = 'prise_de_contact' and r.missing_recipient, r.fiche_manques
    from readiness r
    join public.offer_drafts od on od.id = r.draft_id
    left join questions q on q.project_id = r.project_id
    where not r.common_message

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
        (select coalesce(sum(regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')), 0)::int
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
                  where od.project_id = pc.project_id and od.company_id = x.cid and od.status = 'envoye'))

    union all
    -- Envois (brouillon seul ou ligne d'un message commun) : le suivi dit l'étape. La relance d'un message commun est sur
    -- sa ligne signataire ; elle vaut pour toutes ses entreprises.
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
    where d.status = 'envoye'

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 10, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, null, null, false, 0
    from public.offer_drafts d
    where d.status = 'ignore'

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

    union all
    -- Fermés sans décision (rien d'autre ne les décrit : sans décision, message ni envoi).
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from fermes f
    join public.projects p on p.id = f.id
    join pertinentes pe on pe.project_id = f.id
    cross join lateral unnest(pe.ids) as x(cid)
    where not exists (select 1 from public.project_triage t where t.project_id = f.id)
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore')
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.status = 'envoye')
  ),
  -- Clé du chantier (le projet, sinon le devis ou son groupe), choix d'entreprises, et entreprises inactives : rien à faire
  -- pour elles (leurs paires Gardé sont ignorées, leurs drapeaux et blocages éteints).
  cles as (
    select
      case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end as cle,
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
      -- La lettre ou l'offre à ouvrir : celle de l'entreprise qui décrit la ligne, à son étape (même règle que le blocage) ;
      -- ce qui lui manque vient de la même lettre.
      (array_agg(c.objet_id order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_id,
      (array_agg(c.objet_sorte order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_sorte,
      (array_agg(c.m_dest order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_dest,
      (array_agg(c.m_fiche order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_fiche,
      (array_agg(c.trous order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_texte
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
      f.liasse_regle as f_liasse_regle,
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
    left join file f on f.project_id = ch.project_id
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
      d.rang = 2 and d.ferme and v_jour - d.fin_suivie > v_delai and (d.fenetre is not null or not d.lettre_ouverte) as expire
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
        when f.rang = 2 and f.ferme and not f.a_relire and (f.blocage is null or f.blocage = 'lettre_a_preparer') then 'delai_passe'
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
      f.lettre_id, f.lettre_sorte, f.m_dest, f.m_fiche, f.m_texte, f.mc_nb, f.mc_depuis, f.mc_devis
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
    s.mc_devis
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

create function pg_temp.old_page(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_cles constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve'];
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_resultat jsonb;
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

  with
  r as materialized (
    select * from pg_temp.old_rail(p_companies)
  ),
  comptes as (
    select k, (select count(*) from r where k = any (r.listes)) as n from unnest(v_cles) k
  ),
  liste as (
    select r.* from r
    where case when p_liste is null then r.etape is not null else p_liste = any (r.listes) end
  ),
  -- Pertinence la plus haute (toutes entreprises actives) des chantiers d'un groupe, pour l'ordre des groupes seulement :
  -- project_matches n'est lue que pour les chantiers de la liste « à mettre de côté » ou « lot d'une autre entreprise ».
  pertinence as materialized (
    select m.project_id, max(m.score)::int as score
    from public.project_matches m
    where p_liste in ('en_bloc', 'hors_metier')
      and m.project_id = any (array(select l.project_id from liste l where l.project_id is not null))
    group by m.project_id
  ),
  -- Ordre : les échéances les plus proches d'abord ; dans un groupe à mettre de côté (et les lots d'une autre entreprise),
  -- les plus pertinents, puis les plus gros (taille donnée par l'analyse, puis nombre de logements cité), en tête.
  choix as (
    select l.*, row_number() over (
      order by
        case when p_liste in ('en_bloc', 'hors_metier') then pe.score end desc nulls last,
        case when p_liste in ('en_bloc', 'hors_metier') then case l.taille when 'grand' then 3 when 'moyen' then 2 when 'petit' then 1 end end desc nulls last,
        case when p_liste in ('en_bloc', 'hors_metier') then public.logements_du_texte(an.summary) end desc nulls last,
        l.echeance_on asc nulls last, l.echeance_at asc nulls last, l.entre_le desc nulls last, l.cle) as ord
    from liste l
    left join pertinence pe on pe.project_id = l.project_id
    left join public.project_analyses an on p_liste in ('en_bloc', 'hors_metier') and an.project_id = l.project_id
  ),
  page as (
    select c.* from choix c where c.ord > p_apres and c.ord <= p_apres + p_limite
  ),
  -- Toutes les entreprises que le chantier concerne, quel que soit le choix d'entreprises (une décision vaut pour tout le
  -- chantier) : celles que l'analyse juge pertinentes (score 1 à 3, entreprises actives), plus celles qui y ont un brouillon,
  -- un message commun, un devis ou une décision « garder ». cochee : celles que le Tri coche par défaut (actives, score 2 ou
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
      select t.cid, null, true from public.project_triage pt cross join unnest(pt.company_ids) as t(cid)
      where pt.project_id = pg.project_id and pt.decision = 'garder'
      union all
      select q.company_id, null, true from public.quotes q
      where q.project_id = pg.project_id
         or (pg.project_id is null and (q.id = pg.quote_id
           or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    ) e
    group by pg.cle, e.company_id
  ),
  -- Pourquoi une entreprise n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi sur ce chantier,
  -- comme le Tri, qui ne coche jamais une entreprise qui a envoyé) ; hors_metier (appel d'offres dont les lots officiels,
  -- tous du bâtiment, ne correspondent à aucun de ses métiers : même test que triage_classee et que l'état « lot d'une autre
  -- entreprise ») ; peu_pertinente (score sous 2, ou aucun).
  raisons as (
    select c.cle, c.company_id, c.score, c.objet, co.name, co.is_active,
      case
        when not co.is_active then 'inactive'
        when exists (select 1 from public.offer_drafts d where d.project_id = pg.project_id and d.company_id = c.company_id and d.status = 'envoye')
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
        'objet', r.objet
      ) order by r.score desc nulls last, r.name, r.company_id) as liste,
      max(r.score) as pertinence_max
    from raisons r
    group by r.cle
  )
  select jsonb_build_object(
    'chiffres', (
      select jsonb_object_agg(c.k, c.n) from comptes c
      where c.k not in ('nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
        'plus_tard', 'hors_metier', 'clos', 'reserve')
    ) || jsonb_build_object(
      'etapes', (select jsonb_object_agg(c.k, c.n) from comptes c where c.k in ('nouveau', 'garde', 'contacte', 'devis', 'signe')),
      'hors_rail', (select jsonb_object_agg(c.k, c.n) from comptes c
        where c.k in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve')),
      'groupes', (select count(distinct r.liasse_regle) from r where r.hors_rail = 'en_bloc'),
      'groupes_detail', coalesce((
        select jsonb_agg(jsonb_build_object('groupe', g.liasse_regle, 'n', g.n, 'prochaine_echeance', g.prochaine) order by g.liasse_regle)
        from (
          select r.liasse_regle, count(*) as n, min(r.echeance_on) filter (where r.echeance_on >= v_jour) as prochaine
          from r where r.hors_rail = 'en_bloc' group by r.liasse_regle
        ) g
      ), '[]'::jsonb),
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client)
    ),
    'jour', v_jour,
    'liste', p_liste,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from liste) > p_apres + p_limite,
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' || jsonb_build_object(
        'titre_court', public.titre_court(an.summary, pg.commune),
        'lots', case when pg.sorte = 'appel_offres' then public.lots_en_clair(pr.raw) end,
        'logements', public.logements_du_texte(an.summary),
        'entreprises_chantier', coalesce(en.liste, '[]'::jsonb),
        'pertinence_max', en.pertinence_max) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$;

-- Comparaison complète, sans les colonnes et clés ajoutées par la migration.
create function pg_temp.page_sans_nouveau(j jsonb) returns jsonb language sql as $f$
  select j || jsonb_build_object(
    'chiffres', (j -> 'chiffres') - 'encore_a_trier',
    'lignes', coalesce((
      select jsonb_agg(
        (l.v - 'encore_a_trier' - 'encore_a_trier_pour') || jsonb_build_object('entreprises_chantier',
          coalesce((select jsonb_agg(e.v - 'decision' - 'geste' order by e.o)
                    from jsonb_array_elements(l.v -> 'entreprises_chantier') with ordinality e(v, o)), '[]'::jsonb))
        order by l.o)
      from jsonb_array_elements(j -> 'lignes') with ordinality l(v, o)), '[]'::jsonb))
$f$;

\if :tout_montrer
create function pg_temp.comparer(moment text) returns void language plpgsql as $f$
declare
  sel uuid;
  n_sel integer := 0;
  n_lignes integer := 0;
  a jsonb;
  b jsonb;
begin
  for sel in select c.id from public.companies c where c.name like '[Essai] Comparaison%' and c.is_active order by c.id loop
    n_sel := n_sel + 1;
    select coalesce(jsonb_agg(x order by x::text), '[]') into a
    from (select to_jsonb(r) as x from pg_temp.old_rail(array[sel]) r
          where (r.etape in ('garde', 'contacte', 'devis', 'signe') or r.hors_rail in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard'))
            and exists (select 1 from public.project_matches m where m.project_id = r.project_id and m.company_id = sel and m.score >= 2)
            and not exists (select 1 from public.offer_drafts d where d.project_id = r.project_id and d.company_id = sel
                              and d.status in ('brouillon', 'pret')
                              and not exists (select 1 from public.project_triage t where t.project_id = r.project_id))) q;
    select coalesce(jsonb_agg(x order by x::text), '[]') into b
    from (select to_jsonb(r) - 'encore_a_trier' - 'encore_a_trier_pour' - 'note_tri' - 'fin_proche' - 'nouveau_du_matin' as x
          from public.chantiers_rail(array[sel]) r
          where (r.etape in ('garde', 'contacte', 'devis', 'signe') or r.hors_rail in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard'))
            and exists (select 1 from public.project_matches m where m.project_id = r.project_id and m.company_id = sel and m.score >= 2)
            and not exists (select 1 from public.offer_drafts d where d.project_id = r.project_id and d.company_id = sel
                              and d.status in ('brouillon', 'pret')
                              and not exists (select 1 from public.project_triage t where t.project_id = r.project_id))) q;
    assert a = b, format('%s : lignes différentes pour %s (%s avant, %s après)%s%s', moment, sel, jsonb_array_length(a), jsonb_array_length(b),
      (select string_agg(x::text, ' ; ') from (select jsonb_array_elements(a) except select jsonb_array_elements(b)) d(x)),
      ' / ' || (select string_agg(x::text, ' ; ') from (select jsonb_array_elements(b) except select jsonb_array_elements(a)) d(x)));
    n_lignes := n_lignes + jsonb_array_length(a);
  end loop;
  raise warning '% : identiques, % entreprises, % lignes comparées', moment, n_sel, n_lignes;
end;
$f$;
\else
create function pg_temp.comparer(moment text) returns void language plpgsql as $f$
declare
  sel uuid[];
  toutes_listes boolean;
  k text;
  n_sel integer := 0;
  n_pages integer := 0;
  a jsonb;
  b jsonb;
begin
  -- Toutes les entreprises et toutes les entreprises d'essai ensemble : les 26 listes. Chaque entreprise d'essai et deux
  -- couples : le rail entier, sa page et les listes hors du rail (les autres listes ne sont que des lignes du rail, déjà
  -- comparées colonne par colonne). Les vraies entreprises n'ont aucune paire sur les chantiers d'essai (codes 9921 à
  -- 9929) : « toutes » couvre ce qui les concerne.
  for sel, toutes_listes in
    select null::uuid[], true
    union all select array(select c.id from public.companies c where c.name like '[Essai] Comparaison%' order by c.id), true
    union all select array[c.id], false from public.companies c where c.name like '[Essai] Comparaison%'
    union all select array['00000000-0000-4000-8000-0000000051e1', '00000000-0000-4000-8000-0000000051e2']::uuid[], false
    union all select array['00000000-0000-4000-8000-0000000051e2', '00000000-0000-4000-8000-0000000051e3']::uuid[], false
  loop
    n_sel := n_sel + 1;
    select coalesce(jsonb_agg(x order by x::text), '[]') into a from (select to_jsonb(r) as x from pg_temp.old_rail(sel) r) q;
    select coalesce(jsonb_agg(x order by x::text), '[]') into b
    from (select to_jsonb(r) - 'encore_a_trier' - 'encore_a_trier_pour' as x from public.chantiers_rail(sel) r) q;
    assert a = b, format('%s : rail différent pour %s (%s lignes avant, %s après)', moment, sel, jsonb_array_length(a), jsonb_array_length(b));
    foreach k in array case when toutes_listes then array[null, 'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire',
      'questions_a_envoyer', 'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre',
      'messages_clients', 'nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
      'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve']
      else array[null, 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve'] end loop
      a := pg_temp.old_page(sel, k, 500, 0);
      b := pg_temp.page_sans_nouveau(public.chantiers_page(sel, k, 500, 0));
      n_pages := n_pages + 1;
      assert a = b, format('%s : page %s différente pour %s', moment, coalesce(k, '(rail)'), sel);
    end loop;
  end loop;
  raise warning '% : identiques, % choix d''entreprises, % pages', moment, n_sel, n_pages;
end;
$f$;
\endif

-- Entreprises d'essai : E1 (9921), E2 (9921, 9922), E3 (9922, désactivée en route), E4 (9923, supprimée en route), E5 (9925, métiers
-- changés en route), E6 (9926 : jamais pertinente, gardée quand même par l'ancien chemin).
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000051e1', '[Essai] Comparaison E1', '{9921}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000051e2', '[Essai] Comparaison E2', '{9921,9922}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000051e3', '[Essai] Comparaison E3', '{9922}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000051e4', '[Essai] Comparaison E4', '{9923}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000051e5', '[Essai] Comparaison E5', '{9925}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000051e6', '[Essai] Comparaison E6', '{9926}', '{VD}', true);

-- Chantiers d'essai : n, sorte, fin (jours), âge (jours), architecte, source, décision de permis, lots, métiers notés.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end, offer_deadline, created_at, decision, raw)
select ('00000000-0000-4000-8000-0000000052' || x.n)::uuid, x.src, '[Essai] C' || x.n, x.kind, 'VD', 'Vevey', '[Essai] C' || x.n || ' ' || x.ref,
  x.archi, case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + x.fin end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + make_interval(days => x.fin)) at time zone 'Europe/Zurich' end,
  ((now() at time zone 'Europe/Zurich') - make_interval(days => x.age)) at time zone 'Europe/Zurich', x.permis,
  case when x.lots is not null then jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes',
    (select jsonb_agg(jsonb_build_object('code', l)) from unnest(x.lots) l)))) end
from (values
  ('01', 'gardé pour E1', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null::text, null::text[]),
  ('02', 'gardé pour E1 et E2', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('03', 'gardé sans entreprise', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('04', 'gardé pour E6, non pertinente', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('05', 'écarté', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('06', 'écarté sans entreprise cochée', 'enquete', 20, 0, 'Bureau Essai SA', 'vd_camac', null, null),
  ('07', 'plus tard à venir', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('08', 'plus tard revenu', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('09', 'plus tard au permis, délivré', 'enquete', -40, 60, 'Bureau Essai SA', 'vd_camac', 'Permis délivré', null),
  ('10', 'plus tard au permis, en attente', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('11', 'lot d''un autre métier, visa', 'appel_offres', 20, 0, 'Bureau Essai SA', 'simap', null, array['211']),
  ('12', 'sans personne à joindre, visa', 'enquete', 20, 0, null, 'vd_camac', null, null),
  ('13', 'visa sans personne à joindre revenu', 'enquete', 20, 30, null, 'vd_camac', null, null),
  ('14', 'fermé sans décision', 'enquete', -2, 30, 'Bureau Essai SA', 'vd_camac', null, null),
  ('15', 'fermé écarté', 'enquete', -2, 30, 'Bureau Essai SA', 'vd_camac', null, null),
  ('16', 'fermé gardé', 'enquete', -2, 30, 'Bureau Essai SA', 'vd_camac', null, null),
  ('17', 'sans entreprise pertinente, écarté', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('18', 'sans entreprise pertinente, gardé sans entreprise', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('19', 'modifié par l''ancien chemin', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('20', 'effacé par l''ancien chemin', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('21', 'gardé pour E4, à supprimer', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('22', 'gardé pour E3, à désactiver', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('23', 'écarté, E5 change de métiers', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null),
  ('24', 'sans décision, du jour, brouillon de E1', 'enquete', 5, 0, 'Bureau Essai SA', 'vd_camac', null, null),
  ('25', 'appel d''offres gardé, urgent', 'appel_offres', 1, 0, 'Bureau Essai SA', 'simap', null, null),
  ('26', 'sans décision, délai loin', 'enquete', 20, 10, 'Bureau Essai SA', 'vd_camac', null, null)
) as x(n, ref, kind, fin, age, archi, src, permis, lots);

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit',
  case right(p.id::text, 2)
    when '17' then '[{"cfc": "9929", "confidence": "haute"}]'::jsonb
    when '18' then '[{"cfc": "9929", "confidence": "haute"}]'::jsonb
    when '21' then '[{"cfc": "9921", "confidence": "haute"}, {"cfc": "9923", "confidence": "haute"}]'::jsonb
    when '22' then '[{"cfc": "9921", "confidence": "haute"}, {"cfc": "9922", "confidence": "haute"}]'::jsonb
    when '23' then '[{"cfc": "9921", "confidence": "haute"}, {"cfc": "9924", "confidence": "haute"}]'::jsonb
    else '[{"cfc": "9921", "confidence": "haute"}]'::jsonb
  end, '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000052%';

insert into public.offer_drafts (project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-000000005224', '00000000-0000-4000-8000-0000000051e1', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid'),
  ('00000000-0000-4000-8000-000000005205', '00000000-0000-4000-8000-0000000051e2', 'prise_de_contact', 'ignore',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid');

select pg_temp.comparer('chantiers d''essai, sans décision');

-- Décisions de l'ancien chemin.
insert into public.project_triage (project_id, decision, company_ids, reason, snooze_until, snooze_until_permit, decided_at)
select ('00000000-0000-4000-8000-0000000052' || x.n)::uuid, x.decision, x.ids::uuid[], x.reason, (now() at time zone 'Europe/Zurich')::date + x.jours,
  x.permis, now() - make_interval(hours => x.n::int)
from (values
  ('01', 'garder', '{00000000-0000-4000-8000-0000000051e1}', null::text, null::int, false),
  ('02', 'garder', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', null, null, false),
  ('03', 'garder', '{}', null, null, false),
  ('04', 'garder', '{00000000-0000-4000-8000-0000000051e6}', null, null, false),
  ('05', 'ecarter', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', 'trop_loin', null, false),
  ('06', 'ecarter', '{}', 'pas_notre_metier', null, false),
  ('07', 'plus_tard', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', null, 10, false),
  ('08', 'plus_tard', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', null, -1, false),
  ('09', 'plus_tard', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', null, null, true),
  ('10', 'plus_tard', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', null, null, true),
  ('15', 'ecarter', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', 'autre', null, false),
  ('16', 'garder', '{00000000-0000-4000-8000-0000000051e2}', null, null, false),
  ('17', 'ecarter', '{}', 'autre', null, false),
  ('18', 'garder', '{}', null, null, false),
  ('19', 'ecarter', '{00000000-0000-4000-8000-0000000051e1}', 'trop_petit', null, false),
  ('20', 'ecarter', '{00000000-0000-4000-8000-0000000051e1}', 'trop_petit', null, false),
  ('21', 'garder', '{00000000-0000-4000-8000-0000000051e4}', null, null, false),
  ('22', 'garder', '{00000000-0000-4000-8000-0000000051e3}', null, null, false),
  ('23', 'ecarter', '{00000000-0000-4000-8000-0000000051e1,00000000-0000-4000-8000-0000000051e2}', 'carnet_plein', null, false),
  ('25', 'garder', '{00000000-0000-4000-8000-0000000051e2}', null, null, false)
) as x(n, decision, ids, reason, jours, permis);
-- Visas de l'ancien chemin : lot d'un autre métier et sans personne à joindre ; un visa sans personne à joindre revenu.
-- 20261117560000 : decide_liasse (viser une liasse de l'ancien Tri) est retirée ; des visas qu'elle a posés restent dans la base.
-- Sa copie (pg_temp.poser_un_visa, telle qu'avant), appelée par le propriétaire de la base, les pose ici comme elle les écrivait.
create function pg_temp.poser_un_visa(p_regle text, p_project_ids uuid[], p_today date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_liasse uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_n integer;
  v_k integer;
begin
  if p_regle is null or p_regle not in ('autre_metier', 'sans_contact') then
    raise exception 'liasse sans réponse proposée : %', coalesce(p_regle, 'nulle') using errcode = '22023';
  end if;
  if coalesce(cardinality(p_project_ids), 0) = 0 or cardinality(p_project_ids) > 300 then
    raise exception 'de 1 à 300 chantiers par visa' using errcode = '22023';
  end if;

  -- Lot 13 : les verrous de tous les chantiers demandés avant d'écrire, dans l'ordre de tri_verrouiller (lignes triées,
  -- puis paquets triés) ; le déclencheur reprend ensuite des verrous déjà tenus (aucun interblocage avec un geste en bloc).
  perform 1 from public.project_triage t where t.project_id = any (p_project_ids) order by t.project_id for update;
  for v_k in select distinct public.tri_paquet(x) from unnest(p_project_ids) as x where x is not null order by 1 loop
    perform pg_advisory_xact_lock(7313, v_k);
  end loop;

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
  from pg_temp.triage_classee c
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
$function$;
select pg_temp.poser_un_visa('autre_metier', array['00000000-0000-4000-8000-000000005211'::uuid], (now() at time zone 'Europe/Zurich')::date) \g /dev/null
select pg_temp.poser_un_visa('sans_contact', array['00000000-0000-4000-8000-000000005212'::uuid, '00000000-0000-4000-8000-000000005213'::uuid],
  (now() at time zone 'Europe/Zurich')::date) \g /dev/null
update public.project_triage set snooze_until = (now() at time zone 'Europe/Zurich')::date - 2
where project_id = '00000000-0000-4000-8000-000000005213';
-- Modification (comme une annulation qui remet la décision d'avant) et effacement, upsert compris.
insert into public.project_triage (project_id, decision, company_ids, reason)
values ('00000000-0000-4000-8000-000000005219', 'ecarter', '{00000000-0000-4000-8000-0000000051e2}', 'carnet_plein')
on conflict (project_id) do update set decision = 'plus_tard', reason = null, company_ids = excluded.company_ids,
  snooze_until = (now() at time zone 'Europe/Zurich')::date + 30, decided_at = ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich';
delete from public.project_triage where project_id = '00000000-0000-4000-8000-000000005220';

do $$
begin
  assert (select count(*) from public.project_triage where project_id::text like '00000000-0000-4000-8000-0000000052%') = 21,
    '21 décisions de l''ancien chemin';
  -- Sur les chantiers de l'essai seulement (indépendant des lignes que d'autres essais posent).
  assert (select count(*) from public.project_triage where project_id::text like '00000000-0000-4000-8000-0000000052%')
    = (select count(*) from public.project_company_triage where company_id is null and project_id::text like '00000000-0000-4000-8000-0000000052%'),
    'une ligne pour tout le chantier par décision';
end;
$$;
select pg_temp.comparer('décisions de l''ancien chemin');

-- Une entreprise désactivée, des métiers changés (E5 passe à 9924 : elle devient pertinente pour C23, déjà écarté).
update public.companies set is_active = false where id = '00000000-0000-4000-8000-0000000051e3';
update public.companies set cfc_codes = '{9924}' where id = '00000000-0000-4000-8000-0000000051e5';
select pg_temp.comparer('entreprise désactivée et métiers changés');

-- Une entreprise supprimée (comme entreprises/actions.ts) : C21, gardé pour elle seule, n'est Gardé pour personne d'autre.
delete from public.companies where id = '00000000-0000-4000-8000-0000000051e4';
do $$
begin
  -- Lot 13 : Gardé pour personne, à trier (Nouveau) pour les entreprises actives ; avant, absent du rail.
  assert not exists (select 1 from public.chantiers_rail() r where r.project_id = '00000000-0000-4000-8000-000000005221'
                       and (to_regclass('public.nouveaux_par_entreprise') is null or r.etape is distinct from 'nouveau')),
    'C21 : gardé pour une entreprise supprimée, Gardé pour personne';
end;
$$;
select pg_temp.comparer('entreprise supprimée');

rollback;

\echo 'une décision par entreprise, comparaison : tous les essais passent'
