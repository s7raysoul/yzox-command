-- Rail des chantiers (v4.0, lot 1b) : ce que la base calcule pour la nouvelle interface (maquette D : Aujourd'hui,
-- Chantiers, Chercher). Rien n'est retiré ni changé dans l'existant : des colonnes et des fonctions s'ajoutent.
--
--   - companies.short_name : le nom court de chaque entreprise (« Chauffage », « Carrelage »), posé pour les cinq
--     entreprises par correspondance exacte du nom ;
--   - offer_drafts.sent_via : comment est parti un brouillon envoyé seul (e-mail de l'application, messagerie, courrier,
--     téléphone, remis en main propre), comme project_contacts.sent_via pour un message commun. Nul pour les envois
--     d'avant et tant que le code ne l'écrit pas ;
--   - cle_texte, jour_ou_nul, localite_adresse : texte comparable (recherche), date lue sans erreur, localité seule d'une
--     adresse ; rail_fin_suivie, rail_jours_delai_passe : la fin suivie d'un chantier (une seule expression) et le seul
--     réglage du rail (jours pendant lesquels un chantier gardé reste sur le rail après son délai) ;
--   - chantiers_rail : une ligne par chantier suivi, avec son étape (Nouveau, Gardé, Contacté, Devis, Signé) ou ce qui le
--     met hors du rail, ce qui bloque, sa prochaine échéance et les listes (nombres du jour) auxquelles il appartient ;
--   - chantiers_page : en une lecture, tous les nombres du jour et les lignes d'une liste (par défaut : le rail), paginées ;
--   - chantiers_chiffres : les nombres seuls (les mêmes, lus dans chantiers_page) ;
--   - recherche_generale : chantiers, architectes, clients des devis, lettres et devis, sans accents ni majuscules, mots
--     dans n'importe quel ordre.
--
-- Compatibilité avec le code déjà en ligne (la migration passe avant le code, docs/deploiement.md) : deux colonnes
-- facultatives et deux colonnes calculées ajoutées en dernier (jamais écrites par le code, comme projects.lots_cfc), des
-- fonctions nouvelles, aucune fonction ni vue existante touchée. Fichier non rejouable : une correction passe par le script
-- qui défait la migration.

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
-- Date lue sans erreur, et le réglage du rail

-- Jour AAAA-MM-JJ en tête d'un texte, ou nul s'il n'existe pas (« 2026-02-30 », « 2026-13-01 », texte libre) ou s'il tombe
-- hors des années plausibles (de l'année passée à dans trois ans, heure de Zurich) : les dates des fiches de dossier sont
-- écrites par l'IA sans vérification, une date impossible ou absurde ne doit ni faire tomber le rail ni s'afficher.
-- Stable (et non immuable) : les bornes suivent l'année en cours.
create function public.jour_ou_nul(p_texte text)
returns date
language sql
stable
parallel safe
set search_path = ''
as $$
  select case
    when p_texte ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])'
      and left(p_texte, 4)::int between extract(year from now() at time zone 'Europe/Zurich')::int - 1
                                     and extract(year from now() at time zone 'Europe/Zurich')::int + 3
      and substr(p_texte, 9, 2)::int
        <= extract(day from ((left(p_texte, 7) || '-01')::date + interval '1 month' - interval '1 day'))::int
    then left(p_texte, 10)::date
  end;
$$;

-- Le seul réglage du rail : un chantier gardé dont le délai est passé reste sur le rail (Gardé, « délai passé ») pendant ce
-- nombre de jours après la fermeture, puis il sort du rail (état « délai passé »). Pour le changer : create or replace de
-- cette seule fonction.
create function public.rail_jours_delai_passe()
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  select 7;
$$;

-- Fin suivie d'un chantier, la seule expression (fermés, « délai passé », date d'entrée des fermés) : le jour de l'heure
-- limite d'un appel d'offres ; la fin d'une enquête, ou sans fin connue 45 jours après sa publication (comme
-- triage_candidates), à défaut 45 jours après son arrivée. Jamais affichée comme une fin d'enquête.
create function public.rail_fin_suivie(
  p_kind text, p_offer_deadline timestamptz, p_inquiry_end date, p_published_on date, p_created_at timestamptz
)
returns date
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when p_kind = 'appel_offres' then (p_offer_deadline at time zone 'Europe/Zurich')::date
    else coalesce(p_inquiry_end, p_published_on + 45, (p_created_at at time zone 'Europe/Zurich')::date + 45)
  end;
$$;

-- Localité seule d'une adresse : ce qui suit le NPA, jusqu'à une virgule, un saut de ligne, un mot de rue (rue, route,
-- chemin…) ou un chiffre. « Rue du Rhône 5, 1950 Sion » et « 1950 Sion Rue du Rhône 5 » donnent « Sion ». Nul si rien de
-- sûr ne reste : la rue d'un particulier n'est jamais rendue ni cherchée.
create function public.localite_adresse(p_adresse text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(
    substring(p_adresse from '[1-9][0-9]{3}\s+([^,\n]+)'),
    '(^|\s+)((rue|route|rte|chemin|ch|avenue|av|place|pl|impasse|imp|all[ée]e|quai|boulevard|bd|sentier|ruelle|passage|chauss[ée]e|promenade|esplanade|clos|cit[ée]|r[ée]sidence|via|strasse|str|weg|gasse|case postale|cp)\M|[0-9]).*$',
    '', 'i')), '');
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le rail des chantiers

-- Une ligne par chantier suivi, pour un choix d'entreprises (p_companies ; nul : toutes). Un chantier est un projet, ou un
-- devis sur plans sans projet (un groupe de devis établis ensemble compte pour un chantier).
--
-- Un seul « maintenant » : now(), lu à l'heure de Zurich, comme la file du Tri (triage_classee). Aucun jour n'est passé par
-- l'appelant : une page commencée à 23 h 59 et lue après minuit prend simplement le nouveau jour, que chantiers_page renvoie.
--
-- Chaque objet donne une étape à une paire (chantier, entreprise) ; le chantier prend l'étape la plus avancée parmi les
-- entreprises choisies. Ainsi un chantier contacté pour Chauffage et chiffré par Carrelage est « Contacté » pour
-- Chauffage, « Devis » pour Carrelage et pour toutes.
--   Nouveau (1)  : dans la file du Tri du jour (triage_classee, due_today), à décider un par un : appels d'offres et
--                  chantiers proposés, hors groupes à mettre de côté. Entreprises : celles que project_matches juge
--                  pertinentes (score 2 ou plus) ;
--   Gardé (2)    : gardé au Tri (entreprises cochées), ou un brouillon ouvert (brouillon, prêt) de l'entreprise, ou un message
--                  commun pas encore parti (préparation, prêt, à poster, erreur) : rien n'est encore parti. Délai passé :
--                  il reste Gardé (« délai passé ») rail_jours_delai_passe() jours, puis sort du rail (une enquête sans
--                  fin connue se ferme 45 jours après sa publication, comme dans triage_candidates) ;
--   Contacté (3) : un brouillon est parti, ou un message commun quand l'entreprise n'a aucune ligne d'envoi sur ce
--                  chantier ; en attente, réponse ou visite notée ;
--   Devis (4)    : un devis sur plans ni signé ni perdu (en lecture, à compléter, prêt, envoyé, lu), ou un envoi dont le
--                  suivi dit « Devis » ;
--   Signé (5)    : devis gagné ou signé en ligne (version envoyée), ou envoi gagné.
-- Hors du rail (quand aucune entreprise choisie n'a d'étape), par priorité : perdu (tout ce qui est parti est perdu),
-- delai_passe (gardé, délai passé depuis plus de rail_jours_delai_passe() jours), mis_de_cote (décision prise en bloc),
-- ecarte (écarté au Tri), plus_tard (reporté, pas encore revenu), en_bloc (dans la file du jour, dans un groupe du Tri à
-- mettre de côté en bloc : « lot d'un autre métier » ou « sans personne à joindre », même si son délai est proche ; ce que
-- decide_liasse peut viser), hors_metier (appel d'offres du jour dont aucun lot officiel n'est du métier de l'entreprise,
-- mais de celui d'une autre : rien à décider pour elle), clos (pertinent,
-- délai fermé ces 7 derniers jours ou ce matin, sans décision ni envoi), reserve (dans la file du Tri, délai encore loin :
-- à plus de 7 jours, arrivé il y a plus de 48 heures), puis ecarte (brouillon ou message écarté, seul).
--
-- Une ligne ne mélange pas les entreprises : son sous-état, son blocage, ses trous, ses prix manquants, sa date de relance et
-- son moyen d'envoi viennent de l'entreprise qui donne son étape au chantier (la première dans l'ordre du rail) ; company_ids
-- liste toutes les entreprises choisies à cette étape.
--
-- listes : les nombres du jour auxquels la ligne appartient, plus son étape ou son état hors du rail. Chaque nombre de
-- chantiers_page compte les lignes qui portent sa clé, et rien d'autre. Les drapeaux d'à-faire se lisent sur toutes les
-- entreprises choisies, quelle que soit l'étape (une lettre prête pour une entreprise, une autre incomplète) :
--   offres_a_rendre     : appel d'offres Nouveau ou Gardé, offre pas partie, délai à venir et au plus tard après-demain ;
--   offres_a_decider    : la partie Nouveau de offres_a_rendre (tri = offre_urgente) ;
--   a_trier             : les autres Nouveaux (tri = un_par_un). Nouveau = offres_a_decider + a_trier ;
--   a_relire            : lettre ou offre complète à relire et envoyer : brouillon « lettre prête » (draft_readiness :
--                         aucun trou, fiche complète, destinataire pour une prise de contact, délai ouvert), ou message
--                         commun prêt ou à poster, sans trou, avec un destinataire joignable ;
--   questions_a_envoyer : offre dont les questions à l'adjudicateur sont complètes et peuvent partir (draft_readiness :
--                         questions_ready), pas encore parties, délai de questions pas passé (inconnu : pas passé) ;
--   en_attente_infos    : lettre ou offre ouverte incomplète (pas de destinataire, trous, fiche de l'entreprise incomplète,
--                         texte vide), délai encore ouvert ;
--   devis_a_envoyer     : devis sur plans lu, jamais envoyé, ni gagné ni perdu, sans prix manquant ;
--   devis_a_completer   : le même, avec au moins un prix manquant ;
--   relances            : envoi ou devis parti, ni gagné ni perdu, prochaine action aujourd'hui ou passée, ou relance
--                         préparée à valider.
-- Une entreprise inactive ne donne rien à faire : ses brouillons ouverts, messages pas partis et décisions « garder » sont
-- ignorés, et ses envois et devis ne portent ni blocage ni drapeau d'à-faire.
--
-- Fonction plutôt que vue : le résultat dépend du jour et du choix d'entreprises, et l'étape se calcule après ce choix.
-- plpgsql (le jour et le réglage lus une fois) ; security invoker : chaque table est lue avec les règles d'accès de
-- l'appelant. Lue par l'API sans filtre, la réponse est coupée à 1 000 lignes (max_rows) : l'application lit chantiers_page.
create function public.chantiers_rail(p_companies uuid[] default null)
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
  questions_a_envoyer boolean,
  en_attente_infos boolean,
  devis_a_envoyer boolean,
  devis_a_completer boolean,
  relance_a_faire boolean,
  listes text[]
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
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
    from public.triage_classee c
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
      false as relire, false as questions, false as attente, false as a_envoyer, false as a_completer, false as relance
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
      null, null, 0, 0, false, false, false, false, false, false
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
      false, false, false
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
      false, false, false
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
      false, false, false, false, false, s.relance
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
      false, false, false, false, false, false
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
        q.status = 'done' and q.sent_at is null and not g0.signe and q.outcome is distinct from 'perdu' as ouvert_non_envoye,
        not g0.signe and q.sent_at is not null and q.outcome is distinct from 'perdu'
          and (q.next_action_on <= v_jour or exists (select 1 from a_valider v where v.quote_id = q.id)) as relance
    ) g

    union all
    -- Fermés sans décision (rien d'autre ne les décrit : sans décision, message ni envoi).
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false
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
      coalesce(bool_or(c.rang = 2 and c.poids = 2 and c.actif), false) as lettre_ouverte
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
      f.liasse_regle as f_liasse_regle,
      qu.prochain as p_questions_on,
      case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end as fenetre,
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
    left join file f on f.project_id = ch.project_id
    left join questions qu on qu.project_id = ch.project_id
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
      f.relance_a_faire as r_relance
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
      case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
      s.r_hors
    ], null)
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
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Une page : les nombres du jour et les lignes d'une liste, en une lecture

-- Tous les nombres du jour et les lignes d'une liste, calculés sur une seule lecture du rail (un seul instant). p_liste :
-- une clé de chantiers_rail.listes (nombre du jour, étape ou état hors du rail) ; nulle : le rail (les cinq étapes, qui
-- portent tous les à-faire). Lignes dans l'ordre des échéances (la plus proche d'abord, à l'heure près, sans échéance
-- ensuite), puis les plus récentes ; p_limite lignes (0 à 500) à partir de p_apres. total : lignes de la liste ; suite : il en
-- reste après cette page. Une réponse jsonb : pas de coupure silencieuse à 1 000 lignes (max_rows de l'API). jour : le jour
-- de Zurich du calcul (celui que l'écran affiche). Pagination par position : entre deux pages, une ligne peut changer de
-- place ; l'écran dédoublonne par cle.
--
-- Les nombres : chaque clé de chantiers_rail.listes compte les lignes qui la portent (0 si aucune) ; groupes et
-- groupes_detail décrivent les groupes à mettre de côté en bloc (nombre de chantiers et délai le plus proche) ;
-- questions_prochain_delai : le délai de questions le plus proche des offres dont les questions peuvent partir.
create function public.chantiers_page(
  p_companies uuid[] default null,
  p_liste text default null,
  p_limite integer default 300,
  p_apres integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_cles constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances',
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
    select * from public.chantiers_rail(p_companies)
  ),
  comptes as (
    select k, (select count(*) from r where k = any (r.listes)) as n from unnest(v_cles) k
  ),
  choix as (
    select r.*, row_number() over (
      order by r.echeance_on asc nulls last, r.echeance_at asc nulls last, r.entre_le desc nulls last, r.cle) as ord
    from r
    where case when p_liste is null then r.etape is not null else p_liste = any (r.listes) end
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
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer)
    ),
    'jour', v_jour,
    'liste', p_liste,
    'total', (select count(*) from choix),
    'apres', p_apres,
    'suite', (select count(*) from choix) > p_apres + p_limite,
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(c) - 'ord' order by c.ord)
      from choix c
      where c.ord > p_apres and c.ord <= p_apres + p_limite
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$$;

-- Les nombres seuls : ceux de chantiers_page (même lecture du rail, même définition), sans lignes.
create function public.chantiers_chiffres(p_companies uuid[] default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select public.chantiers_page(p_companies, null, 0, 0) -> 'chiffres';
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- La recherche générale

-- Pour un texte saisi (100 premiers caractères, 2 au moins, sans accents ni majuscules), chaque mot (10 au plus) doit être
-- présent, dans n'importe quel ordre ; au plus p_limite résultats par famille (1 à 20), dans cet ordre : chantier (titre
-- affiché, résumé, commune, adresse, n° de dossier), architecte (nom, adresse, e-mail), client (nom et localité du client
-- d'un devis, jamais sa rue ; un résultat par client : même nom et même e-mail, ou même adresse à défaut d'e-mail ; seule
-- la localité est rendue), lettre (brouillon seul ou message commun non écarté : destinataire, objet,
-- chantier), devis (numéro, client, titre). id : le projet, l'architecte, le dernier devis du client, le brouillon ou le
-- message commun, le devis. « % » et « _ » saisis ne sont jamais des jokers.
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
      x.k,
      (select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%')
       from (select w from regexp_split_to_table(x.k, ' ') with ordinality as s(w, o) where w <> '' order by o limit 10) m) as motifs,
      replace(replace(replace(split_part(x.k, ' ', 1), '\', '\\'), '%', '\%'), '_', '\_') || '%' as debut,
      least(greatest(coalesce(p_limite, 5), 1), 20) as n
    from (select public.cle_texte(left(p_q, 100)) as k) x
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
    cross join lateral (select coalesce(p.cle_recherche, '') || ' ' || coalesce(a.cle_resume, '') as texte) s
    where (select bool_and(s.texte like m) from unnest(t.motifs) m)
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
    cross join lateral (select coalesce(public.cle_texte(ar.name || ' ' || coalesce(ar.address, '') || ' ' || coalesce(ar.email, '')), '') as texte) s
    where (select bool_and(s.texte like m) from unnest(t.motifs) m)
  ),
  clients as (
    select 'client'::text, c.dernier, null::uuid,
      c.nom, concat_ws(' · ', c.localite, c.n || ' devis'), null::text, null::text, c.quand, c.company_ids,
      row_number() over (order by c.au_debut desc, c.quand desc nulls last, c.nom, c.dernier)
    from (
      select
        (array_agg(q.client_name order by q.created_at desc))[1] as nom,
        -- Localité seule (après le NPA), jamais la rue : un client est souvent un particulier.
        (array_agg(public.localite_adresse(q.client_address) order by q.created_at desc)
          filter (where public.localite_adresse(q.client_address) is not null))[1] as localite,
        (array_agg(q.id order by q.created_at desc))[1] as dernier,
        max((q.created_at at time zone 'Europe/Zurich')::date) as quand,
        count(*) as n,
        array_agg(distinct q.company_id) as company_ids,
        bool_or(public.cle_texte(q.client_name) like t.debut) as au_debut
      from public.quotes q
      cross join t
      -- Nom et localité seulement : chercher une rue ne doit pas trouver le client qui y habite.
      cross join lateral (select coalesce(public.cle_texte(
        q.client_name || ' ' || coalesce(public.localite_adresse(q.client_address), '')), '') as texte) s
      where nullif(btrim(q.client_name), '') is not null
        and (select bool_and(s.texte like m) from unnest(t.motifs) m)
      -- Deux homonymes ne sont pas fusionnés : même nom ET même e-mail, ou même adresse sans e-mail ; sans l'un ni l'autre,
      -- chaque devis reste seul.
      group by public.cle_texte(q.client_name),
        coalesce('e:' || public.cle_texte(nullif(btrim(q.client_email), '')), 'a:' || public.cle_texte(nullif(btrim(q.client_address), '')), 'q:' || q.id)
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
        array[d.company_id] as company_ids,
        coalesce(public.cle_texte(coalesce(d.recipient_email, '') || ' ' || coalesce(d.content ->> 'email_subject', '')), '')
          || ' ' || coalesce(p.cle_recherche, '') || ' ' || coalesce(a.cle_resume, '') as texte
      from public.offer_drafts d
      join public.projects p on p.id = d.project_id
      left join public.project_analyses a on a.project_id = p.id
      where d.status <> 'ignore'
        and d.contact_id is null
      union all
      select pc.id, pc.project_id,
        coalesce(nullif(btrim(pc.content ->> 'email_subject'), ''), p.title, a.summary, p.description, 'Message'),
        concat_ws(' · ', nullif(btrim(p.commune), ''), nullif(btrim(pc.recipient_name), ''), pc.recipient_email),
        'message_commun', p.canton, (coalesce(pc.sent_at, pc.updated_at) at time zone 'Europe/Zurich')::date,
        pc.company_ids,
        coalesce(public.cle_texte(coalesce(pc.recipient_name, '') || ' ' || coalesce(pc.recipient_email, '') || ' '
          || coalesce(pc.content ->> 'email_subject', '')), '')
          || ' ' || coalesce(p.cle_recherche, '') || ' ' || coalesce(a.cle_resume, '')
      from public.project_contacts pc
      join public.projects p on p.id = pc.project_id
      left join public.project_analyses a on a.project_id = p.id
      where pc.status <> 'ignore'
    ) l
    cross join t
    where (select bool_and(l.texte like m) from unnest(t.motifs) m)
  ),
  devis as (
    select 'devis'::text, q.id, q.project_id,
      q.title, concat_ws(' · ', q.number, nullif(btrim(q.client_name), '')), q.status, null::text,
      (q.created_at at time zone 'Europe/Zurich')::date, array[q.company_id],
      row_number() over (order by (public.cle_texte(q.number) like t.debut) desc, q.created_at desc, q.id)
    from public.quotes q
    cross join t
    cross join lateral (select coalesce(public.cle_texte(q.number || ' ' || coalesce(q.client_name, '') || ' ' || q.title), '') as texte) s
    where (select bool_and(s.texte like m) from unnest(t.motifs) m)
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
revoke execute on function public.jour_ou_nul(text) from public, anon;
revoke execute on function public.rail_jours_delai_passe() from public, anon;
revoke execute on function public.rail_fin_suivie(text, timestamptz, date, date, timestamptz) from public, anon;
revoke execute on function public.localite_adresse(text) from public, anon;
revoke execute on function public.chantiers_rail(uuid[]) from public, anon;
revoke execute on function public.chantiers_page(uuid[], text, integer, integer) from public, anon;
revoke execute on function public.chantiers_chiffres(uuid[]) from public, anon;
revoke execute on function public.recherche_generale(text, integer) from public, anon;
grant execute on function public.cle_texte(text) to authenticated, service_role;
grant execute on function public.jour_ou_nul(text) to authenticated, service_role;
grant execute on function public.rail_jours_delai_passe() to authenticated, service_role;
grant execute on function public.rail_fin_suivie(text, timestamptz, date, date, timestamptz) to authenticated, service_role;
grant execute on function public.localite_adresse(text) to authenticated, service_role;
grant execute on function public.chantiers_rail(uuid[]) to authenticated, service_role;
grant execute on function public.chantiers_page(uuid[], text, integer, integer) to authenticated, service_role;
grant execute on function public.chantiers_chiffres(uuid[]) to authenticated, service_role;
grant execute on function public.recherche_generale(text, integer) to authenticated, service_role;
