-- Défaire la migration 20261115290000_bareme_et_raisons (v4.0), en une seule transaction : la vue notes_par_entreprise et
-- note_exclusions reprennent leur définition d'avant (248 redevient le métier de la fiche 24, les raisons reprennent leurs
-- formes « Travaux voisins de votre métier » et « plus large que votre métier ») ; les fonctions des métiers en clair sont
-- retirées ; puis la migration quitte supabase_migrations.schema_migrations. Aucune donnée n'avait été écrite.
--
-- Ordre pour défaire toute la v4.0 : ce script d'abord, puis 20261115280000, 20261115270000, 20261115260000, …,
-- 20261115100000 (voir docs/defaire/20261115280000_revenu_juste.sql).
--
-- Quand : à tout moment (mêmes colonnes) ; les notes du lot 248 pour FS Sanitaire et Chauffage reviennent à 5.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115290000_bareme_et_raisons.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115290000_bareme_et_raisons.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; il ne se passe qu'une fois.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115290000') then
    raise exception 'une migration plus récente que 20261115290000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115290000') then
    raise exception 'la migration 20261115290000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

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
            WHEN 'lot_large'::text THEN public.note_raison_lot(lo.lot_clair, ', plus large que votre métier : à vérifier'::text)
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
            WHEN 'metier_voisin'::text THEN public.note_raison('Travaux voisins de votre métier'::text, COALESCE(NULLIF(public.note_raison_texte(ia0.raison_brute), ''::text), 'à vérifier'::text))
            WHEN 'metier_general'::text THEN public.note_raison('Plus large que votre métier'::text, COALESCE(NULLIF(public.note_raison_texte(ia0.raison_brute), ''::text), 'à vérifier'::text))
            WHEN 'famille'::text THEN public.note_raison('Travaux voisins de votre métier'::text, COALESCE(NULLIF(public.note_raison_texte(ia0.raison_brute), ''::text), 'à vérifier'::text))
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

drop function public.note_raison_large(text, text[]);
drop function public.note_partitif_sous(text[], text);
drop function public.note_raison_voisin(text, text, text[]);
drop function public.note_pas_de(text, text);
drop function public.note_metier(text);
drop function public.note_metiers();
drop function public.note_code_batiment(text);

delete from supabase_migrations.schema_migrations where version = '20261115290000';

commit;
