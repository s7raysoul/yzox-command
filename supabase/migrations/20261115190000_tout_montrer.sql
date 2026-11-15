-- Tout montrer, trié par note (lot 13, décision du patron du 15.11.2026) : l'application ne filtre plus à sa place. Il voit
-- tous les avis ouverts, avec la note sur 5 de chaque entreprise (notes_par_entreprise, 20261115180000), triés par note ; il
-- garde ou écarte lui-même. Les lettres ne se préparent que lorsqu'il garde un chantier.
--
--   - nouveaux_par_entreprise (vue, droits de l'appelant) : Nouveau sans seuil. Chaque avis ouvert (appel d'offres avant
--     son heure limite, enquête jusqu'à sa fin, enquête sans fin publiée depuis 45 jours au plus, « plus tard » revenu) et
--     chaque entreprise active qui n'en a rien décidé (ni sa ligne, ni la ligne pour tout le chantier), qui n'y a pas
--     d'envoi confirmé et n'est pas dans un message commun. Plus de fenêtre « du jour » (due_today), plus de pertinence
--     minimale : la note 0 compte aussi ;
--   - debut_derniere_collecte() : début de la dernière collecte (ses sources partent ensemble), pour « arrivé depuis la
--     dernière collecte » ;
--   - notes_des_chantiers(p_projets, p_entreprises) : la note, sa raison, hors zone et hors choix, par chantier et par
--     entreprise active, dans l'ordre des entreprises (nom) ;
--   - chantiers_rail (recréé, même nom ; trois colonnes ajoutées à la fin : note_tri, fin_proche, nouveau_du_matin) :
--     la file vient de nouveaux_par_entreprise, toutes ses paires sont Nouveau (rang 1) : plus de « réserve », de groupe à
--     mettre de côté en bloc ni de « lot d'une autre entreprise » (leurs nombres restent, à 0, pour les écrans actuels) ;
--     « Gardé » seulement par décision (un brouillon préparé d'office ne change plus l'étape, il n'est pas supprimé) ;
--     « Contacté » seulement par un envoi confirmé (un envoi marqué « Envoi en cours » laisse l'étape d'avant) ; « Clos » pour
--     chaque entreprise active sans décision ;
--   - chantiers_page (recréée avec p_note_min et p_cle) : ordre par note du tri décroissante, puis échéance, puis départage
--     stable ; p_note_min cache les lignes Nouveau notées dessous (et éteint « encore à trier » sous elle), dans les listes
--     comme dans les nombres ; p_cle rend la ligne d'un seul chantier ; chaque ligne porte notes, decisions, brouillons et
--     devis ; les nombres ajoutent nouveau_par_note, fin_proche, nouveaux_du_matin (et par note), note_min,
--     derniere_collecte ; listes acceptées en plus : fin_proche, nouveaux_du_matin ;
--   - chantiers_chiffres (recréée avec p_note_min) : les nombres de la page, mêmes règles ;
--   - tri_compter_sous_note(p_entreprise, p_note) et tri_ecarter_sous_note(p_entreprise, p_note) : le geste « écarter tout
--     ce qui est sous telle note » pour une entreprise, en un seul geste annulable par tri_annuler_geste, avec sa trace
--     (« Écarté en bloc le … : notes sous N ») ; aucune règle permanente.
--
-- Ne change ni notes_par_entreprise, ni price_items, ni les tables du lot 11 (seulement de nouvelles fonctions qui les
-- écrivent comme tri_decider). Aucune donnée n'est réécrite. Les lecteurs de l'ancien Tri (tri_par_entreprise,
-- triage_classee, day_counts) ne changent pas.
--
-- Défaire : docs/defaire/20261115190000_tout_montrer.sql (avant 20261115180000, et seulement après avoir republié un code
-- qui ne lit pas les nouvelles colonnes).

-- ---------------------------------------------------------------------------------------------------------------------
-- Nouveau sans seuil

create view public.nouveaux_par_entreprise with (security_invoker = true) as
with zurich as (
  select (now() at time zone 'Europe/Zurich')::date as today
)
select
  p.id as project_id,
  co.id as company_id,
  p.kind,
  -- « Plus tard » revenu (sa date passée, ou le permis délivré qu'il attendait).
  t.decision is not null as revenu,
  -- Entrée dans Nouveau : la création de l'avis, ou le retour d'un « plus tard ».
  case when t.decision = 'plus_tard' and t.snooze_until is not null
    then greatest(p.created_at, t.snooze_until::timestamp at time zone 'Europe/Zurich') else p.created_at end as entre_le,
  p.created_at
from public.projects p
cross join zurich z
join public.companies co on co.is_active
-- La décision qui vaut pour l'entreprise : sa ligne, sinon la ligne pour tout le chantier (ancien Tri, reprise), qui vaut
-- alors pour toutes les entreprises (sinon un chantier déjà écarté reviendrait en Nouveau pour les autres) ; un « garder »
-- pour tout le chantier avec des entreprises cochées ne retient pas les autres : pour elles aussi, c'est décidé.
left join lateral (
  select l.decision, l.snooze_until, l.snooze_until_permit, l.liasse_regle
  from public.project_company_triage l
  where l.project_id = p.id and (l.company_id = co.id or l.company_id is null)
  order by l.company_id nulls last
  limit 1
) t on true
cross join lateral (
  select coalesce(t.snooze_until_permit and p.decision in ('Accordé', 'Permis délivré', 'Réalisé'), false) as permit_due
) s
where (t.decision is null or (t.decision = 'plus_tard' and (t.snooze_until <= z.today or s.permit_due)))
  -- Avis ouvert (mêmes règles que la file de l'ancien Tri), ou « plus tard » revenu qui le demande.
  and (
    (p.kind = 'appel_offres' and p.offer_deadline > now())
    or (p.kind = 'enquete' and p.inquiry_end >= z.today)
    or (p.kind = 'enquete' and p.inquiry_end is null and p.published_on >= z.today - 45)
    or s.permit_due
    or (t.decision = 'plus_tard' and t.liasse_regle = 'sans_contact' and t.snooze_until <= z.today)
  )
  -- Rien à trier pour une entreprise qui a déjà écrit (envoi confirmé) ou qui est dans un message commun pas écarté.
  and not exists (
    select 1 from public.offer_drafts od
    where od.project_id = p.id and od.company_id = co.id and od.status = 'envoye'
      and od.send_error is distinct from 'Envoi en cours'
  )
  and not exists (
    select 1 from public.project_contacts pc
    where pc.project_id = p.id and pc.status <> 'ignore' and co.id = any (pc.company_ids)
  );

comment on view public.nouveaux_par_entreprise is
  'Nouveau sans seuil : chaque avis ouvert et chaque entreprise active qui n''en a rien décidé (lot 13).';

-- Début de la dernière collecte : la plus ancienne des sources parties dans la demi-heure avant la plus récente (toutes
-- les sources d'une collecte partent à la même seconde). Nul sans collecte.
create function public.debut_derniere_collecte()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select min(r.started_at)
  from public.collector_runs r
  where r.started_at >= (select max(r2.started_at) - interval '30 minutes' from public.collector_runs r2);
$$;

-- La note de chaque chantier demandé pour chaque entreprise active demandée (p_entreprises nul : toutes), avec sa raison,
-- hors zone et hors choix, dans l'ordre des entreprises (nom, puis identifiant : ordre). Droits de l'appelant (la vue).
create function public.notes_des_chantiers(p_projets uuid[], p_entreprises uuid[] default null)
returns table (project_id uuid, company_id uuid, nom_court text, note integer, raison text, hors_zone boolean,
  hors_choix boolean, ordre integer)
language sql
stable
set search_path = ''
as $$
  with entreprises as (
    select co.id, coalesce(co.short_name, co.name) as nom_court,
      (row_number() over (order by co.name, co.id))::int as ordre
    from public.companies co
    where co.is_active and (p_entreprises is null or co.id = any (p_entreprises))
  )
  select n.project_id, n.company_id, e.nom_court, n.note::int, n.raison, n.hors_zone, n.hors_choix, e.ordre
  from public.notes_par_entreprise n
  join entreprises e on e.id = n.company_id
  where n.project_id = any (p_projets)
  order by n.project_id, e.ordre;
$$;


-- ---------------------------------------------------------------------------------------------------------------------
-- Le rail : Nouveau sans seuil, Gardé par décision, Contacté par envoi confirmé, note du tri. Colonnes ajoutées à la fin :
-- la fonction est remplacée (même nom, mêmes droits rendus plus bas).
drop function public.chantiers_rail(uuid[]);

create function public.chantiers_rail(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[], note_tri integer, fin_proche boolean, nouveau_du_matin boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_delai integer := public.rail_jours_delai_passe();
  v_collecte timestamptz := public.debut_derniere_collecte();
begin
  return query
  with
  actives as materialized (
    select c.id from public.companies c where c.is_active
  ),
  -- Décisions du Tri (une ligne par chantier et par entreprise, ou pour tout le chantier), lues une fois.
  lignes as materialized (
    select l.project_id, l.company_id, l.decision, l.cochees, l.liasse, l.decided_at from public.project_company_triage l
  ),
  -- Nouveau, sans seuil : chaque avis ouvert et chaque entreprise active qui n'en a encore rien décidé (nouveaux_par_entreprise),
  -- lu une fois.
  file as materialized (
    select n.project_id, n.company_id, n.revenu, n.entre_le from public.nouveaux_par_entreprise n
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
  ),
  -- Entreprises pertinentes (score 2 ou plus) des seuls chantiers qui en ont besoin : décisions pour tout le chantier
  -- (règle du lot 11, inchangée). project_id = any descend jusqu'aux clés primaires : la vue n'est pas calculée en entier.
  pertinentes as materialized (
    select m.project_id, array_agg(m.company_id order by m.score desc, m.company_id) as ids
    from public.project_matches m
    where m.score >= 2
      and m.project_id = any (array(select l.project_id from lignes l where l.company_id is null))
    group by m.project_id
  ),
  -- Décisions hors de la file, entreprise par entreprise : la ligne de l'entreprise, sinon la décision pour tout le
  -- chantier (ancien Tri et reprise), qui vaut pour chaque entreprise pertinente sans ligne à elle. Gardé pour tout le
  -- chantier avec des entreprises cochées (cochees, portées par la ligne elle-même) : les cochées ont leur ligne, les autres
  -- ne sont pas retenues (aucune paire), même quand une ligne d'entreprise change ou disparaît. Décision pour tout le chantier
  -- sans aucune entreprise pertinente ni ligne d'entreprise : une paire sans entreprise, vue seulement avec toutes.
  decisions as materialized (
    select l.project_id, l.company_id, l.decision, l.liasse, l.decided_at
    from lignes l
    where l.company_id is not null
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = l.company_id)
    union all
    select l.project_id, x.cid, l.decision, l.liasse, l.decided_at
    from lignes l
    left join pertinentes pe on pe.project_id = l.project_id
    cross join lateral unnest(
      case
        when pe.ids is not null then pe.ids
        when not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id is not null) then array[null::uuid]
        else '{}'::uuid[]
      end
    ) as x(cid)
    where l.company_id is null
      and not (l.decision = 'garder' and cardinality(l.cochees) > 0)
      and (x.cid is null or (
        not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id = x.cid)
        and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = x.cid)))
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
                          and od.status = 'envoye')
        and not exists (select 1 from public.project_contacts pc where pc.project_id = d.project_id
                          and pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') and d.company_id = any (pc.company_ids))
        then 'lettre_a_preparer' end,
      d.decided_at,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from decisions d
    cross join lateral (select d.company_id) as x(cid)

    union all
    -- Brouillons ouverts, hors message commun (le message commun décrit alors le chantier), seulement pour une entreprise
    -- qui a gardé le chantier (decisions : sa ligne, ou la ligne pour tout le chantier qui vaut pour elle). Un brouillon
    -- préparé d'office sans décision ne change plus l'étape : il reste (chantiers_page le montre dans brouillons).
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
                  where od.project_id = pc.project_id and od.company_id = x.cid and od.status = 'envoye'
                    and od.send_error is distinct from 'Envoi en cours'))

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
    -- Fermés sans décision pour l'entreprise (rien d'autre ne les décrit : sans décision, message ni envoi), pour chaque
    -- entreprise active : tout avis était Nouveau pour toutes, quelle que soit sa note.
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from fermes f
    join public.projects p on p.id = f.id
    cross join actives x(cid)
    where not exists (select 1 from lignes l where l.project_id = f.id and (l.company_id = x.cid or l.company_id is null))
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore')
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.status = 'envoye'
                        and d.send_error is distinct from 'Envoi en cours')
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
      f.lettre_id, f.lettre_sorte, f.m_dest, f.m_fiche, f.m_texte, f.mc_nb, f.mc_depuis, f.mc_devis,
      case when f.rang > 1 and not f.expire then f.encore else '{}'::uuid[] end as r_encore,
      -- Note du tri : pour une ligne Nouveau, ou plus loin avec des entreprises encore à trier ; nulle sinon.
      case when not f.expire and (f.rang = 1 or (f.rang > 1 and cardinality(f.encore) > 0)) then f.note_tri end as r_note,
      -- Appel d'offres Nouveau ou Gardé dont le délai d'offre tombe d'ici 7 jours (offre pas partie, délai pas passé).
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now()
        and f.fenetre <= v_jour + 7 as r_fin_proche,
      -- Nouveau arrivé depuis la dernière collecte (debut_derniere_collecte) : avis créé par elle ou après.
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
$function$

;

drop function public.chantiers_chiffres(uuid[]);
drop function public.chantiers_page(uuid[], text, integer, integer);

-- ---------------------------------------------------------------------------------------------------------------------
-- La page : ordre par note, note minimale, un seul chantier, et ce que chaque ligne porte en plus

-- Une page du rail pour un choix d'entreprises, et ses nombres, en un aller-retour. Mêmes paramètres qu'avant, plus :
--   - p_note_min (0 à 5, nul : tout) : une ligne Nouveau dont la note du tri est dessous n'existe pas pour cette lecture
--     (ni dans la liste, ni dans aucun nombre) ; une ligne plus loin n'est plus « encore à trier » sous elle ;
--   - p_cle : la ligne d'un seul chantier (« p:<projet> » ou « q:<devis> »), quelle que soit sa liste (p_liste nul),
--     total 0 ou 1 ; les nombres restent ceux de tout le choix.
-- Ordre : note du tri décroissante (sans note en dernier), puis échéance la plus proche, puis entrée la plus récente, puis
-- la clé (unique) : un ordre total, la pagination par position ne saute ni ne répète aucune ligne dans une même lecture.
create function public.chantiers_page(
  p_companies uuid[] default null,
  p_liste text default null,
  p_limite integer default 300,
  p_apres integer default 0,
  p_note_min integer default null,
  p_cle text default null
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $function$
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
  if p_note_min is not null and p_note_min not between 0 and 5 then
    raise exception 'chantiers_page : note minimale de 0 à 5' using errcode = '22023';
  end if;
  if p_cle is not null and (p_liste is not null or p_cle !~ '^[pq]:[0-9a-f-]{36}$') then
    raise exception 'chantiers_page : un chantier (p:… ou q:…) sans liste' using errcode = '22023';
  end if;

  with
  -- Les lignes du choix, sans les Nouveau notés sous p_note_min ; « encore à trier » éteint sous elle.
  r as materialized (
    select x.*,
      x.encore_a_trier and (p_note_min is null or coalesce(x.note_tri, 0) >= p_note_min) as encore
    from public.chantiers_rail(p_companies) x
    where p_note_min is null or x.rang <> 1 or coalesce(x.note_tri, 0) >= p_note_min
  ),
  comptes as (
    select k, (select count(*) from r where case k
      when 'encore_a_trier' then r.encore
      when 'fin_proche' then r.fin_proche
      when 'nouveaux_du_matin' then r.nouveau_du_matin
      else k = any (r.listes) end) as n
    from unnest(v_cles) k
  ),
  liste as (
    select r.* from r
    where case
      when p_cle is not null then r.cle = p_cle
      when p_liste is null then r.etape is not null
      when p_liste = 'encore_a_trier' then r.encore
      when p_liste = 'fin_proche' then r.fin_proche
      when p_liste = 'nouveaux_du_matin' then r.nouveau_du_matin
      else p_liste = any (r.listes)
    end
  ),
  choix as (
    select l.*, row_number() over (
      order by l.note_tri desc nulls last, l.echeance_on asc nulls last, l.echeance_at asc nulls last,
        l.entre_le desc nulls last, l.cle) as ord
    from liste l
  ),
  page as (
    select c.* from choix c where c.ord > p_apres and c.ord <= p_apres + p_limite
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
      case
        when dz.company_id is not null then dz.decision
        when coalesce(c.score, 0) < 2 then null
        when dz.decision = 'garder' and cardinality(dz.cochees) > 0 then 'non_retenue'
        else dz.decision
      end as decision,
      case when dz.company_id is not null or coalesce(c.score, 0) >= 2 then dz.geste end as geste,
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
    left join lateral (
      select l.company_id, l.decision, l.cochees, l.geste from public.project_company_triage l
      where l.project_id = pg.project_id and (l.company_id = c.company_id or l.company_id is null)
      order by l.company_id nulls last
      limit 1
    ) dz on true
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
        'decide_le', l.decided_at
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
        'envoi_en_cours', d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours',
        'cree_le', d.created_at,
        'envoye_le', d.sent_at
      ) order by co.name, d.company_id, d.created_at, d.id) as liste
    from page pg
    join public.offer_drafts d on d.project_id = pg.project_id
    left join public.companies co on co.id = d.company_id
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
  -- Répartition par note du tri (5 à 0) d'un ensemble de lignes.
  par_note as (
    select
      jsonb_object_agg(n::text, (select count(*) from r where r.rang = 1 and coalesce(r.note_tri, 0) = n)) as nouveau,
      jsonb_object_agg(n::text, (select count(*) from r where r.nouveau_du_matin and coalesce(r.note_tri, 0) = n)) as du_matin
    from unnest(v_notes) n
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
      -- Plus de groupes du Tri (lot 13) : toujours 0 et vide, gardés pour les écrans actuels.
      'groupes', 0,
      'groupes_detail', '[]'::jsonb,
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client),
      -- Lot 13 : Nouveau par note du tri (la somme est etapes.nouveau), arrivés depuis la dernière collecte par note (la
      -- somme est nouveaux_du_matin), la note minimale appliquée, le début de la dernière collecte.
      'nouveau_par_note', (select pn.nouveau from par_note pn),
      'nouveaux_du_matin_par_note', (select pn.du_matin from par_note pn),
      'note_min', p_note_min,
      'derniere_collecte', public.debut_derniere_collecte()
    ),
    'jour', v_jour,
    'liste', p_liste,
    'cle', p_cle,
    'note_min', p_note_min,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from liste) > p_apres + p_limite,
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' - 'encore' || jsonb_build_object(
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
        'devis', coalesce(dv.liste, '[]'::jsonb)) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join notes nt on nt.project_id = pg.project_id
      left join decisions de on de.cle = pg.cle
      left join brouillons br on br.cle = pg.cle
      left join devis dv on dv.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$;

-- Les nombres de la page seuls (pastilles, tâches du matin), pour un choix d'entreprises et une note minimale.
create function public.chantiers_chiffres(p_companies uuid[] default null, p_note_min integer default null)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select public.chantiers_page(p_companies, null, 0, 0, p_note_min) -> 'chiffres';
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le geste « écarter tout ce qui est sous telle note »

-- Ce que le geste viserait : les avis ouverts sans décision de l'entreprise (nouveaux_par_entreprise) notés strictement
-- sous p_note (1 à 5), par note. Mêmes contrôles et codes d'erreur que tri_decider (42501 hors de l'équipe, 22023 demande
-- refusée, P0002 introuvable). Lecture seule, droits de l'appelant.
-- Rend {entreprise, note, total, par_note: {"0": n, …, "<p_note - 1>": n}}.
create function public.tri_compter_sous_note(p_entreprise uuid, p_note integer)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_par_note jsonb;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_entreprise is null then
    raise exception 'une entreprise' using errcode = '22023';
  end if;
  if p_note is null or p_note not between 1 and 5 then
    raise exception 'écarter sous une note de 1 à 5' using errcode = '22023';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_entreprise) then
    raise exception 'entreprise introuvable' using errcode = 'P0002';
  end if;
  if not (select c.is_active from public.companies c where c.id = p_entreprise) then
    raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
  end if;

  with cibles as (
    select n.note
    from public.notes_par_entreprise n
    where n.company_id = p_entreprise
      and n.project_id = any (array(select f.project_id from public.nouveaux_par_entreprise f where f.company_id = p_entreprise))
      and n.note < p_note
  )
  select jsonb_object_agg(k::text, (select count(*) from cibles c where c.note = k) order by k)
  into v_par_note
  from generate_series(0, p_note - 1) k;

  return jsonb_build_object(
    'entreprise', p_entreprise,
    'note', p_note,
    'total', (select sum(v.value::int) from jsonb_each_text(v_par_note) v),
    'par_note', v_par_note);
end;
$$;

-- Écarte pour une entreprise, en un seul geste, tous les avis ouverts qu'elle n'a pas encore décidés notés strictement
-- sous p_note : une ligne « écarter » par chantier (motif « autre », précision « Écarté en bloc le JJ.MM.AAAA : notes sous
-- N »), ses brouillons non envoyés de ces chantiers mis de côté (« ignore », statut d'avant gardé), la ligne d'avant de
-- l'entreprise gardée (un « plus tard » revenu) : tri_annuler_geste défait tout. Les chantiers sont relus sous leurs
-- verrous (ceux de tri_decider) : ce qu'un autre a décidé entre-temps n'est pas touché. Aucune règle permanente : un avis
-- qui arrive ensuite est Nouveau. Mêmes droits et codes d'erreur que tri_decider.
-- Rend {geste (nul si rien), n (chantiers écartés), note, brouillons_ecartes, decided_at, par_note}.
create function public.tri_ecarter_sous_note(p_entreprise uuid, p_note integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Zurich')::date;
  v_geste uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_trace text;
  v_projets uuid[];
  v_cibles uuid[];
  v_notes integer[];
  v_n integer;
  v_brouillons integer;
  v_par_note jsonb;
  v_p uuid;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_entreprise is null then
    raise exception 'une entreprise' using errcode = '22023';
  end if;
  if p_note is null or p_note not between 1 and 5 then
    raise exception 'écarter sous une note de 1 à 5' using errcode = '22023';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_entreprise) then
    raise exception 'entreprise introuvable' using errcode = 'P0002';
  end if;
  if not (select c.is_active from public.companies c where c.id = p_entreprise) then
    raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
  end if;
  v_trace := 'Écarté en bloc le ' || to_char(v_today, 'DD.MM.YYYY') || ' : notes sous ' || p_note;

  -- Les chantiers visés, puis leurs verrous (ordre de tri_verrouiller), puis relus sous les verrous.
  select array_agg(n.project_id order by n.project_id) into v_projets
  from public.notes_par_entreprise n
  where n.company_id = p_entreprise
    and n.project_id = any (array(select f.project_id from public.nouveaux_par_entreprise f where f.company_id = p_entreprise))
    and n.note < p_note;
  if v_projets is null then
    return jsonb_build_object('geste', null, 'n', 0, 'note', p_note, 'brouillons_ecartes', 0, 'decided_at', v_at,
      'par_note', '{}'::jsonb);
  end if;
  perform public.tri_verrouiller(v_projets);

  select array_agg(n.project_id order by n.project_id), array_agg(n.note::int order by n.project_id)
  into v_cibles, v_notes
  from public.notes_par_entreprise n
  where n.company_id = p_entreprise
    and n.project_id = any (array(
      select f.project_id from public.nouveaux_par_entreprise f
      where f.company_id = p_entreprise and f.project_id = any (v_projets)))
    and n.note < p_note;
  v_n := coalesce(cardinality(v_cibles), 0);
  if v_n = 0 then
    return jsonb_build_object('geste', null, 'n', 0, 'note', p_note, 'brouillons_ecartes', 0, 'decided_at', v_at,
      'par_note', '{}'::jsonb);
  end if;

  with av as (
    select od.id, od.project_id, od.status
    from public.offer_drafts od
    where od.project_id = any (v_cibles) and od.company_id = p_entreprise and od.status in ('brouillon', 'pret')
    for update
  ),
  mis as (
    update public.offer_drafts od set status = 'ignore' from av where od.id = av.id
    returning av.id, av.project_id, av.status
  ),
  par_chantier as (
    select m.project_id, jsonb_agg(jsonb_build_object('id', m.id, 'status', m.status) order by m.id) as brouillons,
      count(*) as n
    from mis m
    group by m.project_id
  ),
  prev as (
    select l.* from public.project_company_triage l
    where l.project_id = any (v_cibles) and l.company_id = p_entreprise
    for update
  ),
  ecrites as (
    insert into public.project_company_triage as l (
      project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
      geste, geste_n, origine, avant, brouillons, decided_by, decided_at
    )
    select c.project_id, p_entreprise, 'ecarter', 'autre', v_trace, null, false, null, null, v_geste, v_n, 'entreprise',
      -- La ligne d'avant de l'entreprise (un « plus tard » revenu), avec sa propre annulation sur un seul niveau, comme
      -- tri_decider ; sans ligne à elle, rien.
      case when pv.id is not null then to_jsonb(pv) || jsonb_build_object('avant', pv.avant - 'avant') end,
      coalesce(pc.brouillons, '[]'::jsonb), (select auth.uid()), v_at
    from unnest(v_cibles) as c(project_id)
    left join prev pv on pv.project_id = c.project_id
    left join par_chantier pc on pc.project_id = c.project_id
    on conflict (project_id, company_id) do update set
      decision = excluded.decision, reason = excluded.reason, note = excluded.note, snooze_until = excluded.snooze_until,
      snooze_until_permit = excluded.snooze_until_permit, liasse = null, liasse_regle = null, geste = excluded.geste,
      geste_n = excluded.geste_n, origine = excluded.origine, avant = excluded.avant, brouillons = excluded.brouillons,
      decided_by = excluded.decided_by, decided_at = excluded.decided_at
    returning 1
  )
  select (select coalesce(sum(pc.n), 0) from par_chantier pc)::int, (select count(*) from ecrites)::int
  into v_brouillons, v_n;

  select jsonb_object_agg(k::text, (select count(*) from unnest(v_notes) x where x = k) order by k)
  into v_par_note
  from generate_series(0, p_note - 1) k;

  foreach v_p in array v_cibles loop
    perform public.tri_resumer(v_p);
  end loop;

  return jsonb_build_object('geste', v_geste, 'n', v_n, 'note', p_note, 'brouillons_ecartes', v_brouillons,
    'decided_at', v_at, 'par_note', v_par_note);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Droits : la vue et les lectures pour l'équipe et le serveur (règles existantes des tables), le geste pour l'équipe
-- connectée seulement (comme tri_decider), aucun pour les visiteurs.

revoke all on public.nouveaux_par_entreprise from anon, authenticated, service_role;
grant select on public.nouveaux_par_entreprise to authenticated, service_role;
revoke execute on function public.debut_derniere_collecte() from public, anon;
grant execute on function public.debut_derniere_collecte() to authenticated, service_role;
revoke execute on function public.notes_des_chantiers(uuid[], uuid[]) from public, anon;
grant execute on function public.notes_des_chantiers(uuid[], uuid[]) to authenticated, service_role;
revoke execute on function public.chantiers_rail(uuid[]) from public, anon;
grant execute on function public.chantiers_rail(uuid[]) to authenticated, service_role;
revoke execute on function public.chantiers_page(uuid[], text, integer, integer, integer, text) from public, anon;
grant execute on function public.chantiers_page(uuid[], text, integer, integer, integer, text) to authenticated, service_role;
revoke execute on function public.chantiers_chiffres(uuid[], integer) from public, anon;
grant execute on function public.chantiers_chiffres(uuid[], integer) to authenticated, service_role;
revoke execute on function public.tri_compter_sous_note(uuid, integer) from public, anon, service_role;
grant execute on function public.tri_compter_sous_note(uuid, integer) to authenticated;
revoke execute on function public.tri_ecarter_sous_note(uuid, integer) from public, anon, service_role;
grant execute on function public.tri_ecarter_sous_note(uuid, integer) to authenticated;
