-- Lignes du rail (v4.0, lot 1c) : ce que chaque ligne de chantiers_rail et chantiers_page porte en plus pour l'écran
-- « Aujourd'hui ». Les étapes, les listes et les nombres de la migration 20261115100000 ne changent pas ; un nombre s'ajoute
-- (offres_gardees_a_rendre : offres déjà gardées à rendre d'ici après-demain ; offres_a_decider, inchangé, compte celles qui
-- ne sont pas encore décidées ; leur somme est offres_a_rendre).
--
--   - titre_court, lots_en_clair, logements_du_texte : ce qui existe déjà en base, raccourci ou mis en clair, sans IA ;
--   - jour_limite : le jour où une offre doit être rendue (une heure limite à minuit pile tombe la veille), repris par
--     rail_fin_suivie (create or replace, même signature) ;
--   - les messages de clients sans réponse portés par la ligne de leur devis (nombre et liste messages_clients) ;
--   - chantiers_rail : colonnes ajoutées en dernier (offre gardée, jour et heure du délai d'offre, prochaine échéance d'un
--     appel d'offres, taille, devis, lettre à ouvrir et ce qui lui manque) ;
--   - chantiers_page : chaque ligne rendue porte en plus son titre court, ses lots en clair, les logements cités et toutes
--     les entreprises que le chantier concerne, quel que soit le choix d'entreprises, avec leur pertinence ; les groupes à
--     mettre de côté sont rangés les plus pertinents et les plus gros d'abord.
--
-- titre_court, lots et logements sont lus par chantiers_page pour les seules lignes qu'elle rend (et logements pour l'ordre
-- d'un groupe) : appelées sur les 1 155 lignes du rail à chaque lecture, ces fonctions doubleraient son temps.
--
-- Le type de retour de chantiers_rail change (colonnes ajoutées) : elle est supprimée et recréée dans la même transaction.
-- chantiers_page et chantiers_chiffres (plpgsql et sql, sans dépendance enregistrée) lisent la nouvelle. Aucune autre table,
-- vue ni fonction n'est touchée ; aucune donnée n'est écrite. Fichier non rejouable : une correction passe par le script qui
-- défait la migration.

-- ---------------------------------------------------------------------------------------------------------------------
-- Ce qui existe déjà, en court

-- Titre court d'un chantier, tiré du résumé de l'analyse (project_analyses.summary) sans rien y ajouter : la première
-- proposition (avant « avec », « pour », « afin », « dans le cadre », « comprenant », « ainsi que », deux-points, parenthèse
-- ou point-virgule), sans la commune en fin (« à Bex » ; aussi sa première partie quand le nom est composé : « à Yverdon »
-- pour Yverdon-les-Bains), s'il compte de 20 à 70 caractères et au moins deux mots porteurs de sens ; sinon nul (l'écran
-- garde le titre). « Démolition et construction d'un EMS à Bex, avec fourniture… » donne « Démolition et construction d'un
-- EMS » ; « Transformation » ou « Mise en conformité » seuls donnent nul.
create function public.titre_court(p_resume text, p_commune text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when char_length(c.z) between 20 and 70
      and (select count(*) from regexp_split_to_table(lower(c.z), '[^[:alpha:]]+') w
           where char_length(w) >= 3
             and w not in ('des', 'les', 'aux', 'une', 'sur', 'par', 'pour', 'dans', 'avec', 'son', 'ses', 'leur', 'leurs', 'cette', 'ces',
                           'qui', 'que', 'est', 'sont', 'puis', 'aussi')) >= 2
    then c.z
  end
  from (
    select btrim(regexp_replace(
      b.y,
      ',?\s+(à|au|aux|en|sur|de)\s+(la commune de\s+)?(' || n.noms || ')\M.*$',
      '', 'i')) as z
    from (
      select btrim(regexp_replace(regexp_replace(regexp_replace(coalesce(p_resume, ''), '\s+', ' ', 'g'),
        '(,? avec |,? pour |,? afin |,? dans le cadre |,? sur la parcelle|,? sur le site|,? comprenant|,? incluant|,? y compris|,? ainsi que|,? selon | : | \(|;).*$',
        '', 'i'), '[.,]+$', '')) as y
    ) b
    cross join lateral (
      -- Le nom de la fiche (sans « (VD) ») et, s'il est composé, sa première partie de quatre lettres au moins ; échappés.
      select string_agg(regexp_replace(x.nom, '([.\[\]()*+?^$|{}\\-])', '\\\1', 'g'), '|') as noms
      from (
        select k.nom from (select btrim(split_part(coalesce(nullif(btrim(p_commune), ''), '§§§'), ' (', 1)) as nom) k
        union
        select btrim(split_part(k.nom, '-', 1))
        from (select btrim(split_part(coalesce(nullif(btrim(p_commune), ''), '§§§'), ' (', 1)) as nom) k
        where k.nom like '%-%' and char_length(btrim(split_part(k.nom, '-', 1))) >= 4
      ) x
    ) n
  ) c;
$$;

-- Lots officiels d'un appel d'offres en clair (simap : raw.detail.procurement.bkpCodes[], code et libellé français), dans
-- l'ordre publié : « 283 Faux-plafonds ». Nul s'il n'y en a pas.
create function public.lots_en_clair(p_raw jsonb)
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$
  select nullif(array_agg(x.lot order by x.o), '{}'::text[])
  from (
    select e.o, nullif(btrim(coalesce(btrim(e.item ->> 'code'), '') || ' ' || coalesce(btrim(e.item -> 'label' ->> 'fr'), '')), '') as lot
    from jsonb_array_elements(case when jsonb_typeof(p_raw -> 'detail' -> 'procurement' -> 'bkpCodes') = 'array'
      then p_raw -> 'detail' -> 'procurement' -> 'bkpCodes' else '[]'::jsonb end) with ordinality as e(item, o)
  ) x
  where x.lot is not null;
$$;

-- Nombre de logements que le chantier crée, transforme ou bâtit, cité dans le résumé, sinon nul (plutôt nul que faux) :
--   - seulement quand le résumé commence par un verbe de chantier qui bâtit ou transforme (construction, création,
--     transformation, démolition, division, agrandissement, surélévation, réhabilitation, rénovation, aménagement, extension,
--     changement, réaffectation, reconstruction, conversion) : « Installation de deux pergolas … de deux logements » est nul ;
--   - lu dans la première proposition (avant « avec », « pour »…, comme titre_court) ;
--   - nul si le texte dit « chacun » ou « chacune » (« deux bâtiments de 36 logements chacun » : le total n'est pas écrit) ;
--   - après « en » (une transformation : « immeuble de trois logements en six logements » donne 6, « division d'un
--     appartement en deux logements » donne 2) ;
--   - sinon le nombre cité s'il n'y en a qu'un (plusieurs nombres différents : nul). En chiffres ou en lettres jusqu'à douze.
create function public.logements_du_texte(p_texte text)
returns integer
language sql
immutable
parallel safe
set search_path = ''
as $$
  with t as (
    select regexp_replace(regexp_replace(coalesce(p_texte, ''), '\s+', ' ', 'g'),
      '(,? avec |,? pour |,? afin |,? dans le cadre |,? sur la parcelle|,? sur le site|,? comprenant|,? incluant|,? y compris|,? ainsi que|,? selon | : | \(|;).*$',
      '', 'i') as x
  ),
  n as (
    select r.m[2] as mot, r.m[1] is not null as apres_en
    from t
    cross join lateral regexp_matches(t.x,
      '(?:^|[^0-9a-zà-ÿ])(?:(en)\s+)?([0-9]{1,4}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze)\s+(?:nouveaux\s+|nouvelles\s+)?(?:logements?|appartements?)\M',
      'gi') as r(m)
  ),
  v as (
    select
      case when n.mot ~ '^[0-9]+$' then n.mot::int
        else array_position(array['un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze'],
          case lower(n.mot) when 'une' then 'un' else lower(n.mot) end)
      end as nb,
      n.apres_en
    from n
  )
  select case
    when coalesce(p_texte, '') ~* '\mchacun(e|s|es)?\M' then null
    when lower(substring(btrim(coalesce(p_texte, '')) from '^[^ ,]+')) not in ('construction', 'création', 'transformation',
      'démolition', 'division', 'agrandissement', 'surélévation', 'réhabilitation', 'rénovation', 'aménagement', 'extension',
      'changement', 'réaffectation', 'reconstruction', 'conversion') then null
    when exists (select 1 from v where v.apres_en) then (select max(v.nb) from v where v.apres_en)
    when (select count(distinct v.nb) from v) = 1 then (select min(v.nb) from v)
  end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le jour limite d'une offre

-- Jour où il faut avoir rendu une offre, à l'heure de Zurich : le jour de l'heure limite, sauf une heure limite à minuit
-- pile (simap publie « 2026-12-16T00:00:00+01:00 ») : il faut avoir rendu avant la fin du jour d'avant (le 15).
create function public.jour_limite(p_instant timestamptz)
returns date
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when (p_instant at time zone 'Europe/Zurich')::time = time '00:00' then (p_instant at time zone 'Europe/Zurich')::date - 1
    else (p_instant at time zone 'Europe/Zurich')::date
  end;
$$;

-- La fin suivie d'un appel d'offres prend la même règle (fermés, « délai passé ») ; le reste ne change pas.
create or replace function public.rail_fin_suivie(
  p_kind text, p_offer_deadline timestamptz, p_inquiry_end date, p_published_on date, p_created_at timestamptz
)
returns date
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when p_kind = 'appel_offres' then public.jour_limite(p_offer_deadline)
    else coalesce(p_inquiry_end, p_published_on + 45, (p_created_at at time zone 'Europe/Zurich')::date + 45)
  end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le rail des chantiers, avec ses colonnes en plus

-- Même définition que la migration 20261115100000 (étapes, listes, ordre, drapeaux), et en dernier :
--   offre_gardee         : offre à rendre d'ici après-demain déjà gardée (liste offres_gardees_a_rendre) ;
--   delai_offre_jour     : jour (Zurich) où rendre l'offre (jour_limite) ; delai_offre_heure : son heure (« 11:00 »), et
--                          « 24:00 » pour une heure limite à minuit pile (rendre avant la fin de delai_offre_jour) ;
--   prochain_delai       : « questions » ou « offre » : la prochaine des deux échéances d'un appel d'offres Nouveau ou
--                          Gardé (nul une fois l'offre partie, comme echeance) ;
--   taille               : taille donnée par l'analyse (petit, moyen, grand) ;
--   devis_*              : le devis de la ligne (quote_id) : numéro, statut, hors taxe (la règle de wonNet du Suivi : accepté
--                          si signé en ligne, sinon le montant noté au suivi, sinon le total), TTC seulement s'il est
--                          enregistré (signé en ligne), prix manquants ;
--   lettre_id, lettre_sorte : le brouillon (offre, prise_de_contact) ou le message commun à ouvrir ;
--   manque_destinataire, manque_fiche, manque_texte : ce qui manque à cette lettre : un destinataire, des renseignements de
--                          la fiche de l'entreprise (nombre), des informations dans le texte (nombre). La lettre est celle de
--                          l'entreprise qui décrit la ligne (même règle que le blocage) ; nulle si elle n'en a pas ;
--   message_client, messages_clients, message_client_depuis, message_client_devis : messages de clients sans réponse sur
--                          les devis du chantier (lus par l'IA, status done ; même règle que day_gestures « client ») des
--                          entreprises actives choisies : s'il y en a, combien, le plus ancien, le devis à ouvrir (celui
--                          du plus ancien). Jamais le texte du message.
drop function public.chantiers_rail(uuid[]);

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
  listes text[],
  -- Lot 1c : ce que les lignes portent en plus.
  offre_gardee boolean,
  delai_offre_jour date,
  delai_offre_heure text,
  prochain_delai text,
  taille text,
  devis_numero text,
  devis_statut text,
  devis_ht numeric,
  devis_ttc numeric,
  devis_prix_manquants integer,
  lettre_id uuid,
  lettre_sorte text,
  manque_destinataire boolean,
  manque_fiche integer,
  manque_texte integer,
  message_client boolean,
  messages_clients integer,
  message_client_depuis timestamptz,
  message_client_devis uuid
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
$$;
-- ---------------------------------------------------------------------------------------------------------------------
-- La page

-- Comme la migration 20261115100000 (une lecture du rail, nombres et lignes d'une liste, paginées), plus :
--   - le nombre offres_gardees_a_rendre ;
--   - dans « à mettre de côté » et « lot d'une autre entreprise », les chantiers les plus pertinents, puis les plus gros
--     (taille de l'analyse, puis logements cités), en tête ;
--   - chaque ligne rendue porte titre_court (titre_court du résumé, nul si rien de court), lots (lots officiels en clair),
--     logements (cités dans le résumé) et entreprises_chantier (toutes les entreprises que le chantier concerne, quel que soit le
--     choix : id, score, pertinence, active, cochee comme dans le Tri, non_cochee : pourquoi elle ne l'est pas, objet :
--     brouillon, message, devis ou décision) et pertinence_max ;
--   - le nombre messages_clients et le plus ancien de ces messages (messages_clients_depuis). L'étape et les nombres suivent toujours le choix d'entreprises.
create or replace function public.chantiers_page(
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
    select * from public.chantiers_rail(p_companies)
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
$$;
-- ---------------------------------------------------------------------------------------------------------------------
-- Droits : l'équipe connectée et le serveur ; rien pour anon. chantiers_page garde les siens (create or replace).

revoke execute on function public.titre_court(text, text) from public, anon;
revoke execute on function public.lots_en_clair(jsonb) from public, anon;
revoke execute on function public.logements_du_texte(text) from public, anon;
revoke execute on function public.jour_limite(timestamptz) from public, anon;
revoke execute on function public.chantiers_rail(uuid[]) from public, anon;
grant execute on function public.titre_court(text, text) to authenticated, service_role;
grant execute on function public.lots_en_clair(jsonb) to authenticated, service_role;
grant execute on function public.logements_du_texte(text) to authenticated, service_role;
grant execute on function public.jour_limite(timestamptz) to authenticated, service_role;
grant execute on function public.chantiers_rail(uuid[]) to authenticated, service_role;
