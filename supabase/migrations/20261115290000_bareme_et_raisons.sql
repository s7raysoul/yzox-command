-- Le barème et les raisons (décision du patron du 16.11.2026, parcours de l'ergonome) : vue notes_par_entreprise.
--
--   1. Les automatismes du bâtiment (lot 248) ne sont pas un métier de FS Sanitaire et Chauffage (fiche 24) : exclusion
--      explicite, comme les cuisines (258) pour la fiche 25, pour le lot officiel et pour le code noté par l'analyse. Un
--      appel d'offres pour ce lot seul reçoit 1 (« Appel d'offres pour un autre lot : 248 Automatismes du bâtiment. »),
--      ou la note de ses autres lots. La ventilation et la climatisation (244) restent à elle.
--   2. Les raisons, en mots simples :
--      - note 2 (famille de métiers) : « Métier voisin (plâtrerie) : cloisons ; pas de carrelage annoncé. » (le métier
--        voisin en clair, ce que dit l'avis, puis « pas de <son métier> annoncé ») ;
--      - plus large que le métier (lot ou code) : « Lot 281 Revêtements de sol, pas forcément du carrelage : à vérifier. »,
--        « Chapes et revêtements de sol, pas forcément du carrelage : à vérifier. ».
--      Les métiers en clair : note_metiers (libellés du référentiel de l'application, src/lib/referentiels.ts).
--
-- Hors du point 1, seules les raisons changent (aucune note, aucun motif). Aucune donnée n'est écrite.
--
-- Défaire : docs/defaire/20261115290000_bareme_et_raisons.sql (avant 20261115280000).

-- ---------------------------------------------------------------------------------------------------------------------
-- Point 1 (décision du patron du 16.11.2026) : les automatismes du bâtiment (248) ne sont pas un métier de la fiche 24

CREATE OR REPLACE FUNCTION public.note_exclusions()
 RETURNS TABLE(fiche text, code text, sur text, motif text, sauf text)
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  select * from (values
    -- MS Charpente : pas l'étanchéité des toitures plates (lot 224.1 seul, code 224.1 de l'IA, code 224 « toiture plate »
    -- sans couverture en pente) ; l'isolation d'une toiture en pente reste à elle.
    ('224', '^224\.1', 'lot', null::text, null::text),
    ('224', '^224\.1', 'ia', null, null),
    ('224', '^224$', 'ia', 'toit(ure)?s? plat', 'toiture en pente|\mpans\M|tuile|ardoise'),
    -- Chauffage : pas les cuisines (258, métier d'Uniform), même si Uniform est désactivée.
    ('25', '^258', 'lot', null, null),
    ('25', '^258', 'ia', null, null),
    -- Chauffage : pas les automatismes du bâtiment (248 ; décision du patron du 16.11.2026). La ventilation et la
    -- climatisation (244) restent à lui.
    ('24', '^248', 'lot', null, null),
    ('24', '^248', 'ia', null, null),
    -- Chauffage : pas le drainage ni les canalisations extérieures notés « sanitaire » (génie civil).
    ('25', '^25$', 'ia', '\mdrain|canalisation|collecteur|eaux claires|s[ée]paratif|r[ée]seaux? (d.)?(assainissement|eaux)',
     'salles? de bains?|\mwc\M|douche|cuisine|appareils sanitaires|sanitaires (du|de la|des|int)'),
    -- Plâtrerie : pas le rebouchage coupe-feu autour des câbles (« câble », pas « praticable »).
    ('225.4', '^225\.4', 'ia', 'obtur|optur|calfeutr|\mc[âa]bl', null),
    ('225.4', '^225\.4$', 'lot_texte', 'obtur|optur|calfeutr|\mc[âa]bl', null),
    -- Plâtrerie et Uniform : un carrelage de balcon ou de terrasse n'est pas un travail d'intérieur (sauf si la raison
    -- parle aussi de l'intérieur).
    ('271', '^28[12]', 'ia', 'balcon|terrasse', 'salles? de bains?|cuisine|sanitaire|int[ée]rieur'),
    ('273', '^28[12]', 'ia', 'balcon|terrasse', 'salles? de bains?|cuisine|sanitaire|int[ée]rieur'),
    ('258', '^28[12]', 'ia', 'balcon|terrasse', 'salles? de bains?|cuisine|sanitaire|int[ée]rieur'),
    -- Carrelage : un chantier qui n'est que de la chape (codes 281 et 281.0 de l'IA), ou le lot général 281 lui-même
    -- (jamais 281.6 ni 281.4) ; « dalle » seulement pour un dallage ou des dalles de revêtement.
    ('281', '^281(\.0)?$', 'ia', 'chape', 'carrel|carreau|pierre|fa[iï]ence|gr[èe]s|c[ée]rame|dallage|dalles? (en |de )?(pierre|c[ée]ramique|carrel|gr[èe]s)|rev[êe]tement'),
    ('282', '^281(\.0)?$', 'ia', 'chape', 'carrel|carreau|pierre|fa[iï]ence|gr[èe]s|c[ée]rame|dallage|dalles? (en |de )?(pierre|c[ée]ramique|carrel|gr[èe]s)|rev[êe]tement'),
    ('281', '^281$', 'lot_texte', 'chape', 'carrel|carreau|pierre|fa[iï]ence|gr[èe]s|c[ée]rame|dallage|dalles? (en |de )?(pierre|c[ée]ramique|carrel|gr[èe]s)|rev[êe]tement'),
    ('282', '^281$', 'lot_texte', 'chape', 'carrel|carreau|pierre|fa[iï]ence|gr[èe]s|c[ée]rame|dallage|dalles? (en |de )?(pierre|c[ée]ramique|carrel|gr[èe]s)|rev[êe]tement')
  ) v(fiche, code, sur, motif, sauf)
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Point 2 : les métiers en clair, pour dire « Métier voisin (plâtrerie) … ; pas de carrelage annoncé » et « pas forcément
-- du carrelage ». Libellés repris du référentiel de l'application (src/lib/referentiels.ts), plus 248 et 282.
-- nom : le métier en un mot ou deux ; genre : m, f, mp, fp (accord de « annoncé ») ; partitif : « pas forcément … ».

create function public.note_metiers()
returns table (code text, libelle text, nom text, genre text, partitif text)
language sql
immutable
parallel safe
set search_path = ''
as $$
  select * from (values
    ('112', 'Démolition', 'démolition', 'f', 'de la démolition'),
    ('201', 'Fouilles et terrassement', 'terrassement', 'm', 'du terrassement'),
    ('211', 'Maçonnerie et béton armé', 'maçonnerie', 'f', 'de la maçonnerie'),
    ('214', 'Charpente', 'charpente', 'f', 'de la charpente'),
    ('221', 'Fenêtres et portes extérieures', 'fenêtres', 'fp', 'des fenêtres'),
    ('222', 'Ferblanterie', 'ferblanterie', 'f', 'de la ferblanterie'),
    ('224', 'Couverture', 'couverture', 'f', 'de la couverture'),
    ('225', 'Étanchéité', 'étanchéité', 'f', 'de l''étanchéité'),
    ('225.4', 'Revêtements coupe-feu', 'coupe-feu', 'm', 'du coupe-feu'),
    ('226', 'Isolation et crépissage de façade', 'façade', 'f', 'de la façade'),
    ('227', 'Peinture extérieure', 'peinture', 'f', 'de la peinture'),
    ('228', 'Stores et protections solaires', 'stores', 'mp', 'des stores'),
    ('23', 'Électricité', 'électricité', 'f', 'de l''électricité'),
    ('24', 'Chauffage et ventilation', 'chauffage', 'm', 'du chauffage'),
    ('248', 'Automatismes du bâtiment', 'automatismes', 'mp', 'des automatismes'),
    ('25', 'Sanitaire', 'sanitaire', 'm', 'du sanitaire'),
    ('258', 'Agencement de cuisine', 'cuisine', 'f', 'de la cuisine'),
    ('26', 'Ascenseurs', 'ascenseurs', 'mp', 'des ascenseurs'),
    ('271', 'Plâtrerie', 'plâtrerie', 'f', 'de la plâtrerie'),
    ('272', 'Serrurerie', 'serrurerie', 'f', 'de la serrurerie'),
    ('273', 'Menuiserie intérieure', 'menuiserie', 'f', 'de la menuiserie'),
    ('281', 'Chapes et revêtements de sol', 'sols', 'mp', 'des sols'),
    ('281.4', 'Revêtements de sol en pierre naturelle', 'pierre naturelle', 'f', 'de la pierre naturelle'),
    ('281.6', 'Carrelage (sols)', 'carrelage', 'm', 'du carrelage'),
    ('282', 'Revêtements de paroi', 'revêtements muraux', 'mp', 'des revêtements muraux'),
    ('282.2', 'Revêtements de paroi en pierre naturelle', 'pierre naturelle', 'f', 'de la pierre naturelle'),
    ('282.4', 'Faïence et carrelage mural', 'carrelage', 'm', 'du carrelage'),
    ('283', 'Faux-plafonds', 'faux-plafonds', 'mp', 'des faux-plafonds'),
    ('283.1', 'Faux-plafonds en métal', 'faux-plafonds en métal', 'mp', 'en métal'),
    ('283.2', 'Faux-plafonds en plâtre', 'faux-plafonds en plâtre', 'mp', 'en plâtre'),
    ('283.3', 'Faux-plafonds en fibres minérales', 'faux-plafonds en fibres minérales', 'mp', 'en fibres minérales'),
    ('283.4', 'Faux-plafonds en bois', 'faux-plafonds en bois', 'mp', 'en bois'),
    ('283.5', 'Faux-plafonds en matières synthétiques ou textiles', 'faux-plafonds synthétiques', 'mp', 'en matières synthétiques'),
    ('285', 'Peinture intérieure', 'peinture', 'f', 'de la peinture'),
    ('287', 'Nettoyage', 'nettoyage', 'm', 'du nettoyage')
  ) v(code, libelle, nom, genre, partitif)
$$;

-- Le métier d'un code : le code lui-même, sinon le plus précis dont il dépend (281.61 → 281.6 ; 241 → 24) ; rien sinon.
create function public.note_metier(p_code text)
returns table (code text, libelle text, nom text, genre text, partitif text)
language sql
immutable
parallel safe
set search_path = ''
as $$
  select m.* from public.note_metiers() m
  where p_code = m.code or p_code like m.code || '.%' or (m.code like '%.%' and p_code like m.code || '%')
    or (length(m.code) = 2 and p_code like m.code || '%')
  order by length(m.code) desc
  limit 1
$$;

-- « pas de carrelage annoncé », « pas de plâtrerie annoncée », « pas d'automatismes annoncés ».
create function public.note_pas_de(p_nom text, p_genre text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select 'pas ' || case when p_nom ~* '^[aeiouyhàâéèêîôû]' then 'd''' else 'de ' end || p_nom || ' annoncé'
    || case p_genre when 'f' then 'e' when 'mp' then 's' when 'fp' then 'es' else '' end
$$;

-- Note 2 (famille de métiers, ou métier voisin) : « Métier voisin (plâtrerie) : cloisons ; pas de carrelage annoncé. ».
-- Le métier voisin : celui du code noté par l'analyse ; le texte : ce que dit l'analyse, s'il est trop long jusqu'à sa
-- première proposition (avant « , », « pour », « pouvant »…), puis au dernier mot entier ; l'entreprise : son premier
-- métier (ordre de sa fiche) dont la famille contient ce code. 90 caractères au plus.
create function public.note_raison_voisin(p_code text, p_texte text, p_codes text[])
returns text
language sql
immutable
set search_path = ''
as $$
  with v as (select (select m.nom from public.note_metier(p_code) m) as voisin),
  moi as (
    select coalesce((
      select m.nom || '|' || m.genre
      from unnest(p_codes) with ordinality as f(code, o)
      cross join lateral (select fa.codes from public.note_familles() fa where f.code like fa.fiche || '%' order by length(fa.fiche) desc limit 1) best
      cross join lateral public.note_metier(f.code) m
      where exists (select 1 from unnest(best.codes) c where p_code like c || '%')
      order by f.o limit 1),
      (select m.nom || '|' || m.genre from public.note_metier(p_codes[1]) m)) as nom_genre
  ),
  t as (
    select 'Métier voisin' || coalesce(' (' || v.voisin || ')', '') as debut,
      case when moi.nom_genre is null then '.'
        else ' ; ' || public.note_pas_de(split_part(moi.nom_genre, '|', 1), split_part(moi.nom_genre, '|', 2)) || '.' end as fin,
      regexp_replace(btrim(coalesce(p_texte, '')), '\s*:\s+', ', ', 'g') as x
    from v, moi
  ),
  u0 as (
    select debut, fin,
      case when substr(x, 2, 1) ~ '[[:lower:]]' then lower(left(x, 1)) || substr(x, 2) else x end as texte
    from t
  ),
  u as (
    select debut, fin,
      case when length(debut || ' : ' || texte || fin) <= 90 then texte
        else coalesce(nullif(btrim(substring(texte from
          '^(.*?)(\s*[,;(]|\s+(pour|afin|avec|lors|dans|qui|car|mais|peut|pourrait|pouvant|impliquant|incluant|notamment|selon|sans|sur|ou|et)\M)')), ''), texte)
      end as texte
    from u0
  )
  select case
    when texte = '' then debut || ' : ' || ltrim(fin, ' ;')
    when length(debut || ' : ' || texte || fin) <= 90 then debut || ' : ' || texte || fin
    else debut || ' : ' || public.note_raison_coupe(texte, 90 - length(debut || ' : ') - length(fin)) || fin
  end
  from u
$$;

-- Ce qu'une entreprise fait sous un code plus large (« pas forcément … ») : le seul métier de ses codes plus précis, ou,
-- s'ils en ont plusieurs (ou aucun), son premier métier. 281 pour le carrelage : « du carrelage » ; 283 pour la
-- charpente (283.4) : « en bois » ; 283 pour la plâtrerie (283.1, 283.2, 283.3, 283.5) : « de la plâtrerie ».
create function public.note_partitif_sous(p_codes text[], p_large text)
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (select min(m.partitif) from unnest(p_codes) f(code) cross join lateral public.note_metier(f.code) m
     where f.code like p_large || '.%' having count(distinct m.partitif) = 1),
    (select m.partitif from public.note_metier(p_codes[1]) m),
    'votre métier')
$$;

-- « Plus large que votre métier » (code ou lot plus large) : « Chapes et revêtements de sol, pas forcément du carrelage :
-- à vérifier. »
create function public.note_raison_large(p_code text, p_codes text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select coalesce((select m.libelle from public.note_metier(p_code) m where m.code = p_code), 'Travaux plus larges')
    || ', pas forcément ' || public.note_partitif_sous(p_codes, p_code) || ' : à vérifier.'
$$;

-- Le code du bâtiment d'un lot officiel (348 → 248 ; 1458 → 258), comme la vue pour ses lots.
create function public.note_code_batiment(p_lot text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case
    when p_lot ~ '^2' then p_lot
    when p_lot ~ '^3[0-9]' then '2' || substr(p_lot, 2)
    when p_lot ~ '^14[0-9]' then '2' || substr(p_lot, 3)
  end
$$;

revoke execute on function public.note_metiers() from public, anon;
revoke execute on function public.note_metier(text) from public, anon;
revoke execute on function public.note_pas_de(text, text) from public, anon;
revoke execute on function public.note_raison_voisin(text, text, text[]) from public, anon;
revoke execute on function public.note_partitif_sous(text[], text) from public, anon;
revoke execute on function public.note_raison_large(text, text[]) from public, anon;
revoke execute on function public.note_code_batiment(text) from public, anon;
grant execute on function public.note_metiers() to authenticated, service_role;
grant execute on function public.note_metier(text) to authenticated, service_role;
grant execute on function public.note_pas_de(text, text) to authenticated, service_role;
grant execute on function public.note_raison_voisin(text, text, text[]) to authenticated, service_role;
grant execute on function public.note_partitif_sous(text[], text) to authenticated, service_role;
grant execute on function public.note_raison_large(text, text[]) to authenticated, service_role;
grant execute on function public.note_code_batiment(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- La vue : les raisons des notes 2 (« Métier voisin (…) : … ; pas de … annoncé. ») et « plus large » (« …, pas forcément … :
-- à vérifier. ») ; le reste inchangé (mêmes colonnes, mêmes notes, mêmes motifs).

create or replace view public.notes_par_entreprise with (security_invoker = true) as
 WITH entreprises AS MATERIALIZED (
         SELECT c.id,
            c.cfc_codes,
            c.cantons,
            c.radius_km,
            c.base_east,
            c.base_north,
            c.project_sizes,
            c.wants_public_tenders,
            ( SELECT COALESCE(array_agg(DISTINCT x.code), '{}'::text[]) AS "coalesce"
                   FROM unnest(c.cfc_codes) f(code)
                     CROSS JOIN LATERAL ( SELECT fa.codes
                           FROM public.note_familles() fa(fiche, nom, codes)
                          WHERE f.code ~~ (fa.fiche || '%'::text)
                          ORDER BY (length(fa.fiche)) DESC
                         LIMIT 1) best
                     CROSS JOIN LATERAL unnest(best.codes) x(code)) AS famille,
            ( SELECT COALESCE(jsonb_agg(jsonb_build_object('code', ex.code, 'sur', ex.sur, 'motif', ex.motif, 'sauf', ex.sauf)), '[]'::jsonb) AS "coalesce"
                   FROM public.note_exclusions() ex(fiche, code, sur, motif, sauf)
                  WHERE (EXISTS ( SELECT 1
                           FROM unnest(c.cfc_codes) f(code)
                          WHERE f.code = ex.fiche OR f.code ~~ (ex.fiche || '.%'::text)))) AS exclusions,
            public.note_codes_larges() AS larges,
            public.note_lots_larges() AS lots_larges
           FROM public.companies c
          WHERE c.is_active
        ), codes_actifs AS MATERIALIZED (
         SELECT c.id,
            f.code,
            regexp_replace(f.code, '\D'::text, ''::text, 'g'::text) AS chiffres
           FROM public.companies c
             CROSS JOIN LATERAL unnest(c.cfc_codes) f(code)
          WHERE c.is_active
        )
 SELECT p.id AS project_id,
    e.id AS company_id,
    n.note,
    n.motif,
        CASE n.motif
            WHEN 'lot_metier'::text THEN public.note_raison_lot(lo.lot_clair, ' : c''est votre métier'::text)
            WHEN 'lot_equivalent'::text THEN
            CASE
                WHEN n.note > 3 THEN public.note_raison_lot(lo.lot_clair, ', pour un bâtiment existant ou des équipements : c''est votre métier'::text, ' : c''est votre métier, bâtiment existant ou équipements'::text)
                ELSE public.note_raison_lot(lo.lot_clair, ', pour un bâtiment existant ou des équipements : à vérifier'::text, ' : à vérifier, bâtiment existant ou équipements'::text)
            END
            WHEN 'lot_large'::text THEN public.note_raison_lot(lo.lot_clair, (', pas forcément '::text || public.note_partitif_sous(e.cfc_codes, public.note_code_batiment(lo.lot))) || ' : à vérifier'::text)
            WHEN 'lot_autre_metier'::text THEN public.note_raison(NULL::text, format('Appel d''offres pour %s : %s'::text,
            CASE
                WHEN cardinality(p.lots_cfc) > 1 THEN 'd''autres lots'::text
                ELSE 'un autre lot'::text
            END, rtrim(rtrim(lo.lots_liste, '…'::text), '.'::text)) ||
            CASE
                WHEN lo.lots_liste ~~ '%…'::text THEN '…'::text
                ELSE ''::text
            END)
            WHEN 'metier_exact'::text THEN public.note_raison(
            CASE
                WHEN ia.conf = 'haute'::text OR public.note_raison_texte(ia0.raison_brute) ~* public.note_raison_degres() THEN NULL::text
                WHEN ia.conf = 'moyenne'::text THEN 'Probable'::text
                ELSE 'Possible'::text
            END, COALESCE(NULLIF(public.note_raison_texte(ia0.raison_brute), ''::text), 'votre métier est cité dans l''avis'::text))
            WHEN 'metier_voisin'::text THEN public.note_raison_large(ia.code, e.cfc_codes)
            WHEN 'metier_general'::text THEN public.note_raison_large(ia.code, e.cfc_codes)
            WHEN 'famille'::text THEN public.note_raison_voisin(ia.code, public.note_raison_texte(ia0.raison_brute), e.cfc_codes)
            WHEN 'batiment'::text THEN 'Bâtiment, sans travaux de votre métier dans l''avis.'::text
            WHEN 'hors_batiment_code'::text THEN 'Pas un chantier de bâtiment, même si votre métier y est cité.'::text
            WHEN 'hors_batiment'::text THEN 'Rien pour votre métier : ce n''est pas un chantier de bâtiment.'::text
            WHEN 'aucun'::text THEN 'Rien pour votre métier dans cet avis.'::text
            WHEN 'analyse_en_erreur'::text THEN 'Avis pas encore lu : la lecture a échoué, à relancer.'::text
            ELSE 'Avis pas encore lu.'::text
        END AS raison,
        CASE
            WHEN n.motif ~~ 'lot%'::text THEN lo.lot
            WHEN n.motif = ANY (ARRAY['metier_exact'::text, 'metier_general'::text, 'metier_voisin'::text, 'famille'::text, 'hors_batiment_code'::text]) THEN ia.code
            ELSE NULL::text
        END AS code,
        CASE
            WHEN n.motif = ANY (ARRAY['metier_exact'::text, 'metier_general'::text, 'metier_voisin'::text, 'famille'::text, 'hors_batiment_code'::text]) THEN ia.conf
            ELSE NULL::text
        END AS confiance,
    n.departage,
    z.hors_zone IS NOT NULL AS hors_zone,
    z.hors_choix IS NOT NULL AS hors_choix,
    NULLIF(concat_ws(' ; '::text, z.hors_zone, z.hors_choix), ''::text) AS mention
   FROM public.projects p
     CROSS JOIN entreprises e
     LEFT JOIN public.project_analyses a ON a.project_id = p.id
     LEFT JOIN LATERAL ( SELECT (array_agg(y.code ORDER BY y.note DESC, y.code, y.rang DESC, y.raison))[1] AS code,
            (array_agg(y.conf ORDER BY y.note DESC, y.code, y.rang DESC, y.raison))[1] AS conf,
            (array_agg(y.genre ORDER BY y.note DESC, y.code, y.rang DESC, y.raison))[1] AS genre,
            (array_agg(y.raison ORDER BY y.note DESC, y.code, y.rang DESC, y.raison))[1] AS raison_brute,
            max(y.note) AS note,
            max(y.note) FILTER (WHERE y.genre = 'metier'::text) AS note_metier,
            count(DISTINCT y.code) FILTER (WHERE y.genre = 'metier'::text) AS n_metiers,
            COALESCE(max(y.rang) FILTER (WHERE y.genre = 'metier'::text), 0) AS rang_metier
           FROM ( SELECT x.code,
                    x.conf,
                    x.raison,
                    x.rang,
                    k.genre,
                        CASE k.genre
                            WHEN 'metier'::text THEN
                            CASE x.rang
                                WHEN 3 THEN 5
                                WHEN 2 THEN 4
                                ELSE 3
                            END
                            WHEN 'general'::text THEN 3
                            WHEN 'voisin'::text THEN
                            CASE x.rang
                                WHEN 3 THEN 2
                                ELSE 1
                            END
                            WHEN 'famille'::text THEN 2
                            ELSE NULL::integer
                        END AS note
                   FROM jsonb_array_elements(
                        CASE
                            WHEN a.error IS NULL AND jsonb_typeof(a.trades) = 'array'::text THEN a.trades
                            ELSE '[]'::jsonb
                        END) t(value)
                     CROSS JOIN LATERAL ( SELECT t.value ->> 'cfc'::text AS code,
                            t.value ->> 'confidence'::text AS conf,
                            regexp_replace(COALESCE(t.value ->> 'reason'::text, ''::text), '\s*\(relecture du [0-9./ -]+\)'::text, ''::text, 'gi'::text) AS raison,
                                CASE t.value ->> 'confidence'::text
                                    WHEN 'haute'::text THEN 3
                                    WHEN 'moyenne'::text THEN 2
                                    ELSE 1
                                END AS rang) x
                     CROSS JOIN LATERAL ( SELECT
                                CASE
                                    WHEN (EXISTS ( SELECT 1
                                       FROM unnest(e.cfc_codes) f(code)
                                      WHERE f.code = x.code OR x.code ~~ (f.code || '.%'::text))) THEN 'metier'::text
                                    WHEN (x.code = ANY (e.lots_larges)) AND NOT (x.code = ANY (e.larges)) AND (EXISTS ( SELECT 1
                                       FROM unnest(e.cfc_codes) f(code)
                                      WHERE f.code ~~ (x.code || '.%'::text))) THEN 'general'::text
                                    WHEN (x.code = ANY (e.larges)) AND (EXISTS ( SELECT 1
                                       FROM unnest(e.cfc_codes) f(code)
                                      WHERE f.code ~~ (x.code || '.%'::text))) THEN 'voisin'::text
                                    WHEN (EXISTS ( SELECT 1
                                       FROM unnest(e.famille) fam(code)
                                      WHERE x.code ~~ (fam.code || '%'::text))) THEN 'famille'::text
                                    ELSE NULL::text
                                END AS genre) k
                  WHERE k.genre IS NOT NULL AND NOT (EXISTS ( SELECT 1
                           FROM jsonb_to_recordset(e.exclusions) ex(code text, sur text, motif text, sauf text)
                          WHERE ex.sur = 'ia'::text AND x.code ~ ex.code AND (ex.motif IS NULL OR x.raison ~* ex.motif) AND (ex.sauf IS NULL OR NOT x.raison ~* ex.sauf)))) y) ia0 ON true
     CROSS JOIN LATERAL ( SELECT ia0.code,
            ia0.conf,
            ia0.genre,
            ia0.raison_brute,
            ia0.note,
            ia0.note_metier,
            ia0.n_metiers,
            ia0.rang_metier,
                CASE ia0.conf
                    WHEN 'haute'::text THEN 'sûr'::text
                    WHEN 'moyenne'::text THEN 'probable'::text
                    ELSE 'possible'::text
                END AS mot,
                CASE
                    WHEN length(btrim(ia0.raison_brute)) = 0 THEN 'sans précision'::text
                    WHEN length(btrim(ia0.raison_brute)) > 160 THEN "left"(btrim(ia0.raison_brute), 159) || '…'::text
                    ELSE btrim(ia0.raison_brute)
                END AS raison) ia
     LEFT JOIN LATERAL ( SELECT bool_or(true) AS commandent,
            max(d.rang) AS rang,
            (array_agg(d.lot ORDER BY d.rang DESC, d.lot) FILTER (WHERE d.rang > 0))[1] AS lot,
            (array_agg(d.clair ORDER BY d.rang DESC, d.lot) FILTER (WHERE d.rang > 0))[1] AS lot_clair,
            count(*) FILTER (WHERE d.rang = 3) AS n_lots_metier,
                CASE
                    WHEN count(*) > 3 THEN string_agg(d.clair, ', '::text ORDER BY d.o) FILTER (WHERE d.o <= 3) || '…'::text
                    ELSE string_agg(d.clair, ', '::text ORDER BY d.o)
                END AS lots_liste
           FROM ( SELECT lot.code AS lot,
                    lot.o,
                    eq.code2,
                    eq.miroir,
                    COALESCE(( SELECT c.lot
                           FROM unnest(public.lots_en_clair(p.raw)) c(lot)
                          WHERE c.lot ~~ (lot.code || ' %'::text)
                         LIMIT 1), lot.code) AS clair,
                        CASE
                            WHEN eq.code2 IS NULL THEN 0
                            WHEN (EXISTS ( SELECT 1
                               FROM unnest(e.cfc_codes) f(code)
                                 CROSS JOIN LATERAL ( SELECT regexp_replace(f.code, '\D'::text, ''::text, 'g'::text) AS m,
                                        replace(eq.code2, '.'::text, ''::text) AS l) dd
                              WHERE length(dd.m) >= 2 AND dd.l ~~ (dd.m || '%'::text) AND NOT (EXISTS ( SELECT 1
                                       FROM codes_actifs o
                                      WHERE o.id <> e.id AND length(o.chiffres) > length(dd.m) AND dd.l ~~ (o.chiffres || '%'::text))))) AND NOT (EXISTS ( SELECT 1
                               FROM jsonb_to_recordset(e.exclusions) ex(code text, sur text, motif text, sauf text)
                              WHERE ex.sur = 'lot'::text AND (eq.code2 ~ ex.code OR replace(eq.code2, '.'::text, ''::text) ~ replace(ex.code, '\.'::text, ''::text)))) AND NOT public.note_lot_exclu_par_texte(e.exclusions, eq.code2, lot.code, p.raw, p.title, a.summary) THEN
                            CASE
                                WHEN eq.miroir THEN 2
                                ELSE 3
                            END
                            WHEN (eq.code2 = ANY (e.lots_larges)) AND (EXISTS ( SELECT 1
                               FROM unnest(e.cfc_codes) f(code)
                              WHERE f.code ~~ (eq.code2 || '.%'::text))) AND NOT public.note_lot_exclu_par_texte(e.exclusions, eq.code2, lot.code, p.raw, p.title, a.summary) THEN 1
                            ELSE 0
                        END AS rang
                   FROM unnest(p.lots_cfc) WITH ORDINALITY lot(code, o)
                     CROSS JOIN LATERAL ( SELECT
                                CASE
                                    WHEN lot.code ~ '^2'::text THEN lot.code
                                    WHEN lot.code ~ '^3[0-9]'::text THEN '2'::text || substr(lot.code, 2)
                                    WHEN lot.code ~ '^14[0-9]'::text THEN '2'::text || substr(lot.code, 3)
                                    ELSE NULL::text
                                END AS code2,
                            lot.code !~ '^2'::text AS miroir) eq) d
          WHERE p.kind = 'appel_offres'::text AND cardinality(p.lots_cfc) > 0) lo ON true
     CROSS JOIN LATERAL ( SELECT a.project_id IS NOT NULL AND a.error IS NULL AND a.is_relevant_work IS DISTINCT FROM false AND (a.work_type = ANY (ARRAY['construction_neuve'::text, 'transformation'::text, 'renovation'::text, 'agrandissement'::text])) AS batiment) b
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN lo.commandent THEN
                    CASE
                        WHEN lo.rang = 3 THEN 5
                        WHEN lo.rang = 2 THEN GREATEST(3,
                        CASE
                            WHEN a.error IS NULL THEN COALESCE(ia.note_metier, 0)
                            ELSE 0
                        END)
                        WHEN lo.rang = 1 THEN 3
                        WHEN a.is_relevant_work = false THEN 0
                        ELSE 1
                    END
                    WHEN a.project_id IS NULL OR a.error IS NOT NULL THEN NULL::integer
                    WHEN a.is_relevant_work = false THEN LEAST(COALESCE(ia.note, 0), 2)
                    ELSE GREATEST(COALESCE(ia.note, 0),
                    CASE
                        WHEN b.batiment THEN 1
                        ELSE 0
                    END)
                END AS note,
                CASE
                    WHEN lo.commandent THEN
                    CASE
                        WHEN lo.rang = 3 THEN 'lot_metier'::text
                        WHEN lo.rang = 2 THEN 'lot_equivalent'::text
                        WHEN lo.rang = 1 THEN 'lot_large'::text
                        ELSE 'lot_autre_metier'::text
                    END
                    WHEN a.project_id IS NULL THEN 'non_analyse'::text
                    WHEN a.error IS NOT NULL THEN 'analyse_en_erreur'::text
                    WHEN a.is_relevant_work = false THEN
                    CASE
                        WHEN ia.note IS NOT NULL THEN 'hors_batiment_code'::text
                        ELSE 'hors_batiment'::text
                    END
                    WHEN ia.genre = 'metier'::text THEN 'metier_exact'::text
                    WHEN ia.genre = 'general'::text THEN 'metier_general'::text
                    WHEN ia.genre = 'voisin'::text AND NOT (b.batiment AND ia.note < 1) THEN 'metier_voisin'::text
                    WHEN ia.genre = 'famille'::text THEN 'famille'::text
                    WHEN b.batiment THEN 'batiment'::text
                    ELSE 'aucun'::text
                END AS motif,
                CASE
                    WHEN lo.commandent THEN 10 * COALESCE(lo.n_lots_metier, 0::bigint) +
                    CASE
                        WHEN lo.rang = 3 THEN 3
                        ELSE 0
                    END
                    ELSE 10 * COALESCE(ia.n_metiers, 0::bigint) + COALESCE(ia.rang_metier, 0)
                END AS departage) n
     CROSS JOIN LATERAL ( SELECT NULLIF(concat_ws(' ; '::text,
                CASE
                    WHEN NOT (p.canton = ANY (e.cantons)) THEN 'hors de vos cantons'::text
                    ELSE NULL::text
                END,
                CASE
                    WHEN e.radius_km IS NOT NULL AND e.base_east IS NOT NULL AND e.base_north IS NOT NULL AND p.lv95_east IS NOT NULL AND sqrt(power(p.lv95_east - e.base_east, 2::double precision) + power(p.lv95_north - e.base_north, 2::double precision)) > (e.radius_km * 1000)::double precision THEN 'hors de votre rayon'::text
                    ELSE NULL::text
                END), ''::text) AS hors_zone,
            NULLIF(concat_ws(' ; '::text,
                CASE
                    WHEN a.size IS NOT NULL AND NOT (a.size = ANY (e.project_sizes)) THEN 'taille hors de vos choix'::text
                    ELSE NULL::text
                END,
                CASE
                    WHEN p.kind = 'appel_offres'::text AND NOT e.wants_public_tenders THEN 'appel d''offres public'::text
                    ELSE NULL::text
                END), ''::text) AS hors_choix) z;
