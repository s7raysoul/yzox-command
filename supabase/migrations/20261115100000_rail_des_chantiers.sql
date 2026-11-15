-- Rail des chantiers (v4.0, lot 1b) : ce que la base calcule pour la nouvelle interface (maquette D : Aujourd'hui,
-- Chantiers, Chercher). Rien n'est retiré ni changé dans l'existant : une colonne et trois fonctions s'ajoutent.
--
--   - companies.short_name : le nom court de chaque entreprise (« Chauffage », « Carrelage »), posé pour les cinq
--     entreprises par correspondance exacte du nom ;
--   - offer_drafts.sent_via : comment est parti un brouillon envoyé seul (e-mail de l'application, messagerie, courrier,
--     téléphone, remis en main propre), comme project_contacts.sent_via pour un message commun. Nul pour les envois
--     d'avant et tant que le code ne l'écrit pas ;
--   - cle_texte : un texte comparable, sans accents ni majuscules (recherche) ;
--   - chantiers_rail : une ligne par chantier suivi, avec son étape (Nouveau, Gardé, Contacté, Devis, Signé) ou ce qui le
--     met hors du rail, ce qui bloque, sa prochaine échéance et les drapeaux des nombres du jour ;
--   - chantiers_chiffres : tous les nombres de la phrase du matin, des onglets et du rail, comptés sur chantiers_rail et
--     nulle part ailleurs : un nombre ne peut pas contredire sa liste ;
--   - recherche_generale : chantiers, architectes, clients des devis, lettres et devis, sans accents ni majuscules.
--
-- Compatibilité avec le code déjà en ligne (la migration passe avant le code, docs/deploiement.md) : deux colonnes
-- facultatives et deux colonnes calculées ajoutées en dernier (jamais écrites par le code, comme projects.lots_cfc), quatre
-- fonctions nouvelles, aucune fonction ni vue existante touchée. Fichier non rejouable : une correction passe par le script qui défait la migration.

-- ---------------------------------------------------------------------------------------------------------------------
-- Nom court des entreprises

alter table public.companies
  add column short_name text check (short_name is null or char_length(btrim(short_name)) between 1 and 30);

comment on column public.companies.short_name is
  'Nom court affiché dans l''application (pastilles, phrases) ; vide : déduit du nom (src/companies/nom-court.ts).';

-- Valeurs décidées par le patron (15.11.2026), par nom exact : une entreprise absente ou renommée est simplement laissée
-- vide. La date de modification de la fiche ne bouge pas (déclencheur suspendu le temps de l'écriture).
alter table public.companies disable trigger companies_updated_at;
update public.companies c
set short_name = v.court
from (values
  ('FS Chauffage et Sanitaire', 'Chauffage'),
  ('FS Plâtrerie et Peinture', 'Plâtrerie'),
  ('MS Charpente et Couverture', 'Charpente'),
  ('Uniform', 'Menuiserie'),
  ('APS Concept Carrelage', 'Carrelage')
) as v(nom, court)
where c.name = v.nom
  and c.short_name is null;
alter table public.companies enable trigger companies_updated_at;

-- ---------------------------------------------------------------------------------------------------------------------
-- Moyen d'envoi d'un brouillon envoyé seul

-- La règle « Équipe : modification des brouillons » couvre la colonne (aucun droit par colonne sur offer_drafts).
alter table public.offer_drafts
  add column sent_via text check (sent_via is null or sent_via in ('app', 'messagerie', 'courrier', 'telephone', 'main_propre'));

comment on column public.offer_drafts.sent_via is
  'Comment le brouillon est parti : app (e-mail de l''application), messagerie, courrier, telephone, main_propre. Nul : inconnu (envois d''avant le lot 1b).';

-- ---------------------------------------------------------------------------------------------------------------------
-- Texte comparable

-- Minuscules, sans accents, apostrophes et tirets changés en espaces, espaces réduits : « Cormondrèche » = « cormondreche »,
-- « 2026-001 » = « 2026 001 ». Même table de lettres que commune_key, plus les capitales accentuées (lower les couvre),
-- œ et æ. Immuable : utilisable dans un index d'expression si la recherche en demande un un jour.
create function public.cle_texte(p_texte text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
    translate(
      replace(replace(lower(p_texte), 'œ', 'oe'), 'æ', 'ae'),
      'àâäáãåçéèêëíìîïñóòôöõøúùûüýÿ''’‘-–—',
      'aaaaaaceeeeiiiinoooooouuuuyy      '
    ),
    '\s+', ' ', 'g'
  )), '');
$$;

-- Textes de recherche calculés à l'écriture (colonnes calculées, jamais écrites par l'application) : lower et translate
-- coûtent environ 35 ms par frappe sur les 2 152 projets s'ils sont refaits à chaque recherche, moins de 5 ms une fois
-- enregistrés. Projet : commune, titre, adresse, n° de dossier (source_ref, n° simap, n° FAO). Analyse : le résumé, souvent
-- le titre affiché. Écrits avec || et coalesce (concat_ws n'est pas immuable). Comme lots_cfc : changer la formule demande
-- de supprimer puis de recréer la colonne.
alter table public.projects
  add column cle_recherche text generated always as (public.cle_texte(
    coalesce(commune, '') || ' ' || coalesce(title, '') || ' ' || coalesce(address, '') || ' ' || coalesce(source_ref, '')
    || ' ' || coalesce(raw -> 'search' ->> 'projectNumber', '') || ' ' || coalesce(raw ->> 'NO_FAO', '')
  )) stored;

alter table public.project_analyses
  add column cle_resume text generated always as (public.cle_texte(summary)) stored;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le rail des chantiers

-- Une ligne par chantier suivi, pour un choix d'entreprises (p_companies ; nul : toutes). Un chantier est un projet, ou un
-- devis sur plans sans projet (un groupe de devis établis ensemble compte pour un chantier).
--
-- Chaque objet donne une étape à une paire (chantier, entreprise) ; le chantier prend l'étape la plus avancée parmi les
-- entreprises choisies. Ainsi un chantier contacté pour Chauffage et chiffré par Carrelage est « Contacté » pour
-- Chauffage, « Devis » pour Carrelage et pour toutes.
--   Nouveau (1)  : dans la file du Tri du jour (triage_classee, due_today) : proposé, pas encore décidé. Entreprises : celles
--                  que project_matches juge pertinentes (score 2 ou plus) ;
--   Gardé (2)    : gardé au Tri (entreprises cochées), ou un brouillon ouvert (brouillon, prêt) de l'entreprise, ou un message
--                  commun pas encore parti (préparation, prêt, à poster, erreur) : rien n'est encore parti ;
--   Contacté (3) : un message commun ou un brouillon est parti (envoyé, ou noté parti à la main), en attente, réponse ou
--                  visite notée ;
--   Devis (4)    : un devis sur plans ni signé ni perdu (en lecture, à compléter, prêt, envoyé, lu), ou un envoi dont le
--                  suivi dit « Devis » ;
--   Signé (5)    : devis gagné ou signé en ligne (version envoyée), ou envoi gagné.
-- Hors du rail (quand aucune entreprise choisie n'a d'étape) : perdu (tout ce qui est parti est perdu), mis_de_cote (décision
-- visée en bloc, une liasse), ecarte (écarté au Tri, ou brouillon et message écartés), plus_tard (reporté, pas encore
-- revenu), clos (pertinent, fenêtre fermée ces 7 derniers jours sans décision ni envoi : même règle que les « fermés sans
-- décision » de Projets), reserve (dans la file du Tri mais pas encore du jour : fenêtre à plus de 7 jours, arrivé il y a
-- plus de 48 heures).
--
-- Drapeaux des nombres du jour (comptés par chantier, sur toutes les entreprises choisies, quelle que soit l'étape) :
--   tri              : pour un Nouveau seulement : offre_urgente (appel d'offres à rendre d'ici deux jours), en_bloc (liasse
--                      « lot d'un autre métier » ou « sans personne à joindre » : à mettre de côté en bloc), un_par_un
--                      (le reste, installateurs compris). Une offre urgente n'est jamais en bloc ;
--   a_rendre         : appel d'offres Nouveau ou Gardé, offre pas partie, délai à venir et au plus tard après-demain ;
--   a_relire         : une lettre ou une offre complète attend d'être relue et envoyée : brouillon « lettre prête »
--                      (draft_readiness.letter_ready : aucun trou, fiche complète, destinataire pour une prise de contact,
--                      fenêtre ouverte), ou message commun prêt ou à poster, sans trou, avec un destinataire joignable ;
--   en_attente_infos : une lettre ou une offre ouverte n'est pas complète (pas de destinataire, trous, fiche de
--                      l'entreprise incomplète, texte vide), fenêtre encore ouverte ;
--   devis_a_envoyer  : un devis sur plans lu (status done), jamais envoyé, ni gagné ni perdu ;
--   relance_a_faire  : un envoi ou un devis parti, ni gagné ni perdu, dont la prochaine action est aujourd'hui ou passée, ou
--                      qui a une relance préparée à valider.
-- Un même chantier peut porter plusieurs drapeaux (une lettre prête pour une entreprise, une autre incomplète).
--
-- Fonction plutôt que vue : le résultat dépend du jour (p_today, celui de Zurich, passé par l'appelant comme day_counts) et
-- du choix d'entreprises, et l'étape se calcule après ce choix (filtrer après coup une vue par entreprise donnerait
-- l'étape d'une autre entreprise). security invoker : chaque table est lue avec les règles d'accès de l'appelant.
create function public.chantiers_rail(p_today date, p_companies uuid[] default null)
returns table (
  cle text,
  project_id uuid,
  quote_id uuid,
  etape text,
  hors_rail text,
  rang integer,
  sous_etat text,
  blocage text,
  company_ids uuid[],
  sorte text,
  canton text,
  commune text,
  titre text,
  architecte text,
  client text,
  echeance_type text,
  echeance_on date,
  echeance_at timestamptz,
  inquiry_end date,
  offer_deadline timestamptz,
  questions_on date,
  relance_on date,
  sent_via text,
  entre_le timestamptz,
  trous integer,
  prix_manquants integer,
  liasse_regle text,
  tri text,
  a_rendre boolean,
  a_relire boolean,
  en_attente_infos boolean,
  devis_a_envoyer boolean,
  relance_a_faire boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  with
  -- File du Tri avec ses liasses, lue une fois.
  file as materialized (
    select c.project_id, c.due_today, c.company_ids, c.liasse_regle, c.decision, c.snooze_until, c.created_at
    from public.triage_classee c
  ),
  -- Fenêtre fermée ces 7 derniers jours (même fin de fenêtre que triage_candidates).
  fermes as materialized (
    select p.id
    from public.projects p
    where case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end
      between p_today - 7 and p_today - 1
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
  -- Relances préparées, à valider.
  a_valider as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'a_valider'
  ),
  readiness as materialized (
    select * from public.draft_readiness(p_today)
  ),
  -- Toutes les paires (chantier, entreprise). rang : 1 à 5 sur le rail, 0 hors du rail. poids : à rang égal, la ligne qui
  -- décrit le mieux le chantier (une lettre plutôt qu'une décision seule). hors_ordre : priorité d'un état hors du rail.
  paires as (
    -- File du Tri : Nouveau (du jour) ou réserve.
    select
      f.project_id, null::uuid as quote_id, x.cid as company_id,
      case when f.due_today then 1 else 0 end as rang,
      case when f.due_today then null else 'reserve' end as hors,
      6 as hors_ordre, 1 as poids,
      case when f.decision = 'plus_tard' then 'revenu' else 'propose' end as sous_etat,
      null::text as blocage,
      case when f.decision = 'plus_tard' and f.snooze_until is not null
        then greatest(f.created_at, f.snooze_until::timestamp at time zone 'Europe/Zurich') else f.created_at end as entre_le,
      null::date as relance_on, null::text as sent_via, 0 as trous, 0 as prix_manquants,
      false as relire, false as attente, false as a_envoyer, false as relance
    from file f
    cross join lateral unnest(f.company_ids) as x(cid)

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
      null, null, 0, 0, false, false, false, false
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
      case when r.letter_ready then 'pret' when r.questions_ready then 'questions_pretes' else 'a_completer' end,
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
      not r.letter_ready and r.window_closed_on is null,
      false, false
    from readiness r
    join public.offer_drafts od on od.id = r.draft_id
    where not r.common_message

    union all
    -- Messages communs : pas encore partis (Gardé), partis (Contacté ; le suivi est sur les lignes d'envoi), écartés.
    select
      pc.project_id, null, x.cid,
      case when pc.status = 'envoye' then 3 when pc.status = 'ignore' then 0 else 2 end,
      case when pc.status = 'ignore' then 'ecarte' end,
      7, 2,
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
      pc.status in ('pret', 'a_imprimer') and not (m.joignable and m.trous = 0),
      false, false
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
      false, false, false, s.relance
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
          and (r0.relance_on <= p_today
            or exists (select 1 from a_valider v where v.draft_id = d.id or v.draft_id = lead.id)) as relance
    ) s
    where d.status = 'envoye'

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 8, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false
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
      false, false,
      q.status = 'done' and q.sent_at is null and not g.signe and q.outcome is distinct from 'perdu',
      g.relance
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
        not g0.signe and q.sent_at is not null and q.outcome is distinct from 'perdu'
          and (q.next_action_on <= p_today or exists (select 1 from a_valider v where v.quote_id = q.id)) as relance
    ) g

    union all
    -- Fermés sans décision ces 7 derniers jours (rien d'autre ne les décrit : sans décision, message ni envoi).
    select f.id, null, x.cid, 0, 'clos', 5, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else p.inquiry_end::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false
    from fermes f
    join public.projects p on p.id = f.id
    join pertinentes pe on pe.project_id = f.id
    cross join lateral unnest(pe.ids) as x(cid)
    where not exists (select 1 from public.project_triage t where t.project_id = f.id)
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore')
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.status = 'envoye')
  ),
  -- Clé du chantier : le projet, sinon le devis (ou son groupe de devis établis ensemble).
  cles as (
    select
      case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end as cle,
      pa.*
    from paires pa
    -- Choix d'entreprises : une paire sans entreprise (décision d'un chantier qui n'est plus pertinent) n'est vue qu'avec
    -- toutes les entreprises.
    where p_companies is null or pa.company_id = any (p_companies)
  ),
  classees as (
    select
      c.*,
      max(c.rang) over w as rang_max,
      min(case when c.rang = 0 then c.hors_ordre end) over w as hors_min,
      row_number() over (
        partition by c.cle
        order by c.rang desc, c.poids desc, c.hors_ordre, c.relire desc, c.entre_le
      ) as n
    from cles c
    window w as (partition by c.cle)
  ),
  chantiers as (
    select
      c.cle,
      (array_agg(c.project_id) filter (where c.project_id is not null))[1] as project_id,
      coalesce(
        (array_agg(c.quote_id order by c.rang desc, c.entre_le desc) filter (where c.quote_id is not null and c.rang = c.rang_max))[1],
        (array_agg(c.quote_id order by c.entre_le desc) filter (where c.quote_id is not null))[1]
      ) as quote_id,
      max(c.rang_max) as rang,
      (array_agg(c.hors) filter (where c.n = 1))[1] as hors,
      (array_agg(c.sous_etat) filter (where c.n = 1))[1] as sous_etat,
      (array_agg(c.blocage order by c.n) filter (where c.blocage is not null
        and ((c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.n = 1))))[1] as blocage,
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null
        and ((c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min))), '{}'::uuid[]) as company_ids,
      min(c.entre_le) filter (where (c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min)) as entre_le,
      min(c.relance_on) as relance_on,
      (array_agg(c.sent_via order by c.rang desc, c.entre_le desc) filter (where c.sent_via is not null))[1] as sent_via,
      coalesce(sum(c.trous), 0)::int as trous,
      coalesce(sum(c.prix_manquants), 0)::int as prix_manquants,
      bool_or(c.relire) as a_relire,
      bool_or(c.attente) as en_attente_infos,
      bool_or(c.a_envoyer) as devis_a_envoyer,
      bool_or(c.relance) as relance_a_faire
    from classees c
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
      f.liasse_regle as f_liasse_regle,
      -- Prochain tour de questions d'un appel d'offres : simap (raw.detail.dates.qnas[].date) ou fiche du dossier lu par
      -- l'IA (key_dates dont le libellé parle de questions), à partir d'aujourd'hui.
      case when p.kind = 'appel_offres' then (
        select min(x.jour)
        from (
          select case when e.value ->> 'date' ~ '^\d{4}-\d{2}-\d{2}' then left(e.value ->> 'date', 10)::date end as jour
          from jsonb_array_elements(case when jsonb_typeof(p.raw -> 'detail' -> 'dates' -> 'qnas') = 'array'
            then p.raw -> 'detail' -> 'dates' -> 'qnas' else '[]'::jsonb end) e
          union all
          select case when k.value ->> 'date' ~ '^\d{4}-\d{2}-\d{2}$' then (k.value ->> 'date')::date end
          from public.tender_dossiers td
          cross join lateral jsonb_array_elements(case when jsonb_typeof(td.extraction -> 'key_dates') = 'array'
            then td.extraction -> 'key_dates' else '[]'::jsonb end) k
          where td.project_id = p.id and td.status = 'done' and k.value ->> 'label' ~* 'question'
        ) x
        where x.jour >= p_today
      ) end as p_questions_on
    from chantiers ch
    left join public.projects p on p.id = ch.project_id
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    left join public.quotes q on q.id = ch.quote_id
    left join file f on f.project_id = ch.project_id
  ),
  fin as (
    select
      d.*,
      case d.rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end as d_etape,
      coalesce(d.p_kind, 'devis_plans') as d_sorte,
      case when d.p_kind = 'appel_offres' then (d.p_offer_deadline at time zone 'Europe/Zurich')::date else d.p_inquiry_end end as fenetre,
      -- Fenêtre fermée : délai d'offre passé (à l'instant près), fin d'enquête avant aujourd'hui.
      case
        when d.p_kind = 'appel_offres' then d.p_offer_deadline < now()
        when d.p_kind = 'enquete' then d.p_inquiry_end < p_today
        else false
      end as ferme
    from details d
  )
  select
    f.cle,
    f.project_id,
    f.quote_id,
    f.d_etape,
    case when f.rang = 0 then f.hors end,
    f.rang,
    f.sous_etat,
    -- Un chantier gardé sans lettre, fenêtre fermée : délai passé. Un brouillon dont la fenêtre est fermée le dit déjà
    -- (draft_readiness le refuse) ; un message commun, que l'application laisse partir après la fenêtre, garde le sien.
    case when f.rang = 2 and coalesce(f.ferme, false) and not f.a_relire and (f.blocage is null or f.blocage = 'lettre_a_preparer')
      then 'delai_passe' else f.blocage end,
    f.company_ids,
    f.d_sorte,
    f.p_canton,
    f.p_commune,
    f.p_titre,
    f.p_architecte,
    f.q_client,
    e.typ,
    e.jour,
    e.instant,
    f.p_inquiry_end,
    f.p_offer_deadline,
    f.p_questions_on,
    f.relance_on,
    f.sent_via,
    f.entre_le,
    f.trous,
    f.prix_manquants,
    f.f_liasse_regle,
    case when f.rang = 1 then
      case
        when f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre between p_today and p_today + 2 then 'offre_urgente'
        when f.f_liasse_regle in ('autre_metier', 'sans_contact') then 'en_bloc'
        else 'un_par_un'
      end
    end,
    f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre <= p_today + 2,
    f.a_relire,
    f.en_attente_infos,
    f.devis_a_envoyer,
    f.relance_a_faire
  from fin f
  -- Prochaine échéance selon l'étape : délai de questions puis d'offre, ou fin d'enquête, avant l'envoi ; relance, puis fin
  -- de validité du devis, après ; début des travaux une fois signé ; fin de la fenêtre hors du rail.
  left join lateral (
    select x.typ, x.jour, x.instant from (
      select 'questions'::text as typ, f.p_questions_on as jour, null::timestamptz as instant, 1 as o
        where f.rang in (1, 2) and f.p_questions_on is not null and (f.fenetre is null or f.p_questions_on <= f.fenetre)
      union all select 'offre', f.fenetre, f.p_offer_deadline, 2 where f.rang in (0, 1, 2) and f.p_kind = 'appel_offres' and f.fenetre is not null
      union all select 'fin_enquete', f.fenetre, null, 2 where f.rang in (0, 1, 2) and f.p_kind = 'enquete' and f.fenetre is not null
      union all select 'relance', f.relance_on, null, 3 where f.rang in (3, 4) and f.relance_on is not null
      union all select 'validite', f.q_accept_until, null, 4 where f.rang = 4 and f.q_accept_until >= p_today
      union all select 'fin_enquete', f.fenetre, null, 5 where f.rang = 3 and f.p_kind = 'enquete' and f.fenetre >= p_today
      union all select 'debut_travaux', f.q_works_start_on, null, 6 where f.rang = 5 and f.q_works_start_on is not null
    ) x
    order by x.o
    limit 1
  ) e on true;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Les nombres du jour

-- Tous les nombres de la phrase du matin, des onglets et du rail, pour un choix d'entreprises : chacun compte les lignes de
-- chantiers_rail qui portent son drapeau. La liste d'un nombre est « select * from chantiers_rail(…) where <drapeau> » : ils
-- ne peuvent pas se contredire. Partition du Nouveau : nouveau = offres_a_decider + a_trier + en_bloc.
create function public.chantiers_chiffres(p_today date, p_companies uuid[] default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'offres_a_rendre', count(*) filter (where r.a_rendre),
    'offres_a_decider', count(*) filter (where r.tri = 'offre_urgente'),
    'a_trier', count(*) filter (where r.tri = 'un_par_un'),
    'en_bloc', count(*) filter (where r.tri = 'en_bloc'),
    'groupes', count(distinct r.liasse_regle) filter (where r.tri = 'en_bloc'),
    'en_bloc_autre_metier', count(*) filter (where r.tri = 'en_bloc' and r.liasse_regle = 'autre_metier'),
    'en_bloc_sans_contact', count(*) filter (where r.tri = 'en_bloc' and r.liasse_regle = 'sans_contact'),
    'a_relire', count(*) filter (where r.a_relire),
    'en_attente_infos', count(*) filter (where r.en_attente_infos),
    'devis_a_envoyer', count(*) filter (where r.devis_a_envoyer),
    'relances', count(*) filter (where r.relance_a_faire),
    'etapes', jsonb_build_object(
      'nouveau', count(*) filter (where r.etape = 'nouveau'),
      'garde', count(*) filter (where r.etape = 'garde'),
      'contacte', count(*) filter (where r.etape = 'contacte'),
      'devis', count(*) filter (where r.etape = 'devis'),
      'signe', count(*) filter (where r.etape = 'signe')
    ),
    'hors_rail', jsonb_build_object(
      'perdu', count(*) filter (where r.hors_rail = 'perdu'),
      'mis_de_cote', count(*) filter (where r.hors_rail = 'mis_de_cote'),
      'ecarte', count(*) filter (where r.hors_rail = 'ecarte'),
      'plus_tard', count(*) filter (where r.hors_rail = 'plus_tard'),
      'clos', count(*) filter (where r.hors_rail = 'clos'),
      'reserve', count(*) filter (where r.hors_rail = 'reserve')
    )
  )
  from public.chantiers_rail(p_today, p_companies) r;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- La recherche générale

-- Pour un texte saisi (2 caractères au moins, sans accents ni majuscules), au plus p_limite résultats par famille (1 à 20),
-- dans cet ordre : chantier (titre affiché, commune, adresse, n° de dossier), architecte (nom, adresse, e-mail), client
-- (nom, e-mail ou adresse du client d'un devis, un résultat par client), lettre (brouillon ou message commun non écarté :
-- destinataire, objet, commune et titre du chantier), devis (numéro, client, titre). id : le projet, l'architecte, le
-- dernier devis du client, le brouillon ou le message commun, le devis. « % » et « _ » saisis ne sont jamais des jokers.
create function public.recherche_generale(p_q text, p_limite integer default 5)
returns table (
  famille text,
  id uuid,
  project_id uuid,
  titre text,
  detail text,
  sorte text,
  canton text,
  quand date,
  company_ids uuid[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  with t as (
    select
      k,
      '%' || replace(replace(replace(k, '\', '\\'), '%', '\%'), '_', '\_') || '%' as motif,
      replace(replace(replace(k, '\', '\\'), '%', '\%'), '_', '\_') || '%' as debut,
      least(greatest(coalesce(p_limite, 5), 1), 20) as n
    from (select public.cle_texte(p_q) as k) x
    where char_length(x.k) >= 2
  ),
  chantiers as (
    select 'chantier'::text as famille, p.id, p.id as project_id,
      coalesce(p.title, a.summary, p.description, p.nature, 'Projet sans titre') as titre,
      concat_ws(' · ', nullif(btrim(p.commune), ''), nullif(btrim(p.address), ''), p.source_ref) as detail,
      p.kind as sorte, p.canton, coalesce(p.published_on, (p.created_at at time zone 'Europe/Zurich')::date) as quand,
      null::uuid[] as company_ids,
      row_number() over (
        order by (public.cle_texte(p.commune) like t.debut) desc, p.published_on desc nulls last, p.created_at desc, p.id
      ) as o
    from public.projects p
    cross join t
    left join public.project_analyses a on a.project_id = p.id
    where p.cle_recherche like t.motif or a.cle_resume like t.motif
  ),
  architectes as (
    select 'architecte'::text, ar.id, null::uuid,
      ar.name,
      concat_ws(' · ', nullif(btrim(ar.address), ''), ar.email),
      null::text, null::text, (select max(p.published_on) from public.projects p where p.architect_id = ar.id),
      null::uuid[],
      row_number() over (order by (public.cle_texte(ar.name) like t.debut) desc, ar.name, ar.id)
    from public.architects ar
    cross join t
    where public.cle_texte(ar.name) like t.motif
       or public.cle_texte(ar.address) like t.motif
       or public.cle_texte(ar.email) like t.motif
  ),
  clients as (
    select 'client'::text, c.dernier, null::uuid,
      c.nom, concat_ws(' · ', c.adresse, c.n || ' devis'), null::text, null::text, c.quand, c.company_ids,
      row_number() over (order by c.au_debut desc, c.quand desc nulls last, c.nom)
    from (
      select
        public.cle_texte(q.client_name) as cle,
        (array_agg(q.client_name order by q.created_at desc))[1] as nom,
        (array_agg(q.client_address order by q.created_at desc) filter (where q.client_address is not null))[1] as adresse,
        (array_agg(q.id order by q.created_at desc))[1] as dernier,
        max((q.created_at at time zone 'Europe/Zurich')::date) as quand,
        count(*) as n,
        array_agg(distinct q.company_id) as company_ids,
        bool_or(public.cle_texte(q.client_name) like t.debut) as au_debut
      from public.quotes q
      cross join t
      where nullif(btrim(q.client_name), '') is not null
        and (public.cle_texte(q.client_name) like t.motif
          or public.cle_texte(q.client_email) like t.motif
          or public.cle_texte(q.client_address) like t.motif)
      group by public.cle_texte(q.client_name)
    ) c
  ),
  lettres as (
    select 'lettre'::text, l.id, l.project_id, l.titre, l.detail, l.sorte, l.canton, l.quand, l.company_ids,
      row_number() over (order by l.quand desc nulls last, l.id)
    from (
      -- Brouillons seuls (une ligne d'un message commun est trouvée par son message).
      select d.id, d.project_id,
        coalesce(nullif(btrim(d.content ->> 'email_subject'), ''), p.title, a.summary, p.description, 'Lettre') as titre,
        concat_ws(' · ', nullif(btrim(p.commune), ''), d.recipient_email) as detail,
        d.kind as sorte, p.canton, (coalesce(d.sent_at, d.updated_at) at time zone 'Europe/Zurich')::date as quand,
        array[d.company_id] as company_ids
      from public.offer_drafts d
      join public.projects p on p.id = d.project_id
      left join public.project_analyses a on a.project_id = p.id
      cross join t
      where d.status <> 'ignore'
        and d.contact_id is null
        and (public.cle_texte(d.recipient_email) like t.motif
          or public.cle_texte(d.content ->> 'email_subject') like t.motif
          or p.cle_recherche like t.motif
          or a.cle_resume like t.motif)
      union all
      select pc.id, pc.project_id,
        coalesce(nullif(btrim(pc.content ->> 'email_subject'), ''), p.title, a.summary, p.description, 'Message'),
        concat_ws(' · ', nullif(btrim(p.commune), ''), nullif(btrim(pc.recipient_name), ''), pc.recipient_email),
        'message_commun', p.canton, (coalesce(pc.sent_at, pc.updated_at) at time zone 'Europe/Zurich')::date,
        pc.company_ids
      from public.project_contacts pc
      join public.projects p on p.id = pc.project_id
      left join public.project_analyses a on a.project_id = p.id
      cross join t
      where pc.status <> 'ignore'
        and (public.cle_texte(pc.recipient_name) like t.motif
          or public.cle_texte(pc.recipient_email) like t.motif
          or public.cle_texte(pc.content ->> 'email_subject') like t.motif
          or p.cle_recherche like t.motif
          or a.cle_resume like t.motif)
    ) l
  ),
  devis as (
    select 'devis'::text, q.id, q.project_id,
      q.title, concat_ws(' · ', q.number, nullif(btrim(q.client_name), '')), q.status, null::text,
      (q.created_at at time zone 'Europe/Zurich')::date, array[q.company_id],
      row_number() over (order by (public.cle_texte(q.number) like t.debut) desc, q.created_at desc, q.id)
    from public.quotes q
    cross join t
    where public.cle_texte(q.number) like t.motif
       or public.cle_texte(q.client_name) like t.motif
       or public.cle_texte(q.title) like t.motif
  ),
  tout as (
    select 1 as f, x.* from chantiers x
    union all select 2, x.* from architectes x
    union all select 3, x.* from clients x
    union all select 4, x.* from lettres x
    union all select 5, x.* from devis x
  )
  select tt.famille, tt.id, tt.project_id, tt.titre, tt.detail, tt.sorte, tt.canton, tt.quand, tt.company_ids
  from tout tt
  cross join t
  where tt.o <= t.n
  order by tt.f, tt.o;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Droits : l'équipe connectée et le serveur ; rien pour anon (comme v3.3 à v3.5).

revoke execute on function public.cle_texte(text) from public, anon;
revoke execute on function public.chantiers_rail(date, uuid[]) from public, anon;
revoke execute on function public.chantiers_chiffres(date, uuid[]) from public, anon;
revoke execute on function public.recherche_generale(text, integer) from public, anon;
grant execute on function public.cle_texte(text) to authenticated, service_role;
grant execute on function public.chantiers_rail(date, uuid[]) to authenticated, service_role;
grant execute on function public.chantiers_chiffres(date, uuid[]) to authenticated, service_role;
grant execute on function public.recherche_generale(text, integer) to authenticated, service_role;
