-- La note et sa raison gardées en table (20261117557000). Rien ne change à l'écran : la note sur 5 de chaque avis pour
-- chaque entreprise active, et la phrase qui la justifie, sont les mêmes, au caractère près. Elles ne sont plus recalculées
-- à chaque lecture (la liste des chantiers, le tour, la carte, la page d'un chantier) : la base les tient à jour dans
-- public.notes_des_paires, dans la transaction même de chaque écriture qui peut les changer.
--
-- 1. public.notes_par_entreprise_calcul : le calcul d'avant, mot pour mot (la vue notes_par_entreprise de
--    20261115290000_bareme_et_raisons).
--    C'est la référence de vérité : la table lui est toujours égale (essai notes_en_table.sql, contrôle du jour J).
-- 2. public.notes_des_paires : une ligne par avis et par entreprise active (clé primaire avis, entreprise), les colonnes de
--    la vue. Lecture : l'équipe (RLS) et la clé de service ; aucune écriture directe : seuls les déclencheurs, avec les
--    droits du propriétaire, l'écrivent.
-- 3. public.notes_par_entreprise lit désormais la table (mêmes colonnes, mêmes types, mêmes droits) : chantiers_page,
--    notes_des_chantiers, tour_ensembles, map_points, tri_cibles_sous_note la lisent sans changer.
-- 4. chantiers_rail_partiel (20261117555000) lit la note de chaque paire de Nouveau par la clé primaire de la table, au
--    lieu d'un objet jsonb reconstruit à chaque appel.
--
-- De quoi dépendent la note et la raison, et qui recalcule (déclencheurs d'instruction, après l'écriture, même transaction) :
--   - l'avis (projects : kind, canton, lots_cfc — calculée depuis raw —, lv95_east, lv95_north, raw, title) : à sa création,
--     et à toute modification de l'une de ces colonnes, ses paires ; un avis supprimé emporte les siennes (clé étrangère) ;
--   - son analyse (project_analyses : project_id, error, trades, is_relevant_work, work_type, size, summary) : création,
--     modification de l'une de ces colonnes (reanalyze compris), suppression : les paires de l'avis (l'ancien et le nouveau
--     si l'analyse change d'avis) ;
--   - une entreprise (companies : is_active, cfc_codes, cantons, radius_km, base_east, base_north, project_sizes,
--     wants_public_tenders) : ses paires ; et si son activité ou ses métiers changent (ou créée active, supprimée active),
--     aussi les appels d'offres à lots pour toutes les entreprises : les lots se jugent d'après les métiers des autres
--     entreprises actives (le seul endroit où une entreprise touche la note d'une autre) ; une entreprise supprimée
--     emporte les siennes (clé étrangère) ;
--   - truncate de l'une de ces tables : tout ;
--   - les référentiels (note_metiers, note_familles, note_exclusions, note_codes_larges, note_lots_larges), les phrases
--     (note_raison, note_raison_voisin, note_raison_large, note_raison_lot, note_raison_coupe, note_pas_de,
--     note_partitif_sous, note_raison_texte, note_code_batiment…), lots_en_clair, note_lot_exclu_par_texte et lots_cfc_of
--     sont du code. RÈGLE : toute migration qui change une fonction de note, un référentiel de note ou lots_cfc_of finit
--     par « select public.notes_recalculer(null, null); » (environ 3 s). Deux filets si on l'oublie : l'essai
--     notes_en_table.sql (partie 1, « table = calcul ») échoue ; et public.notes_verifier(), appelée par la tâche du matin,
--     compte les écarts et, s'il y en a, recalcule tout (5 ci-dessous).
--   La note ne dépend ni de l'heure ni du jour.
--
-- Concurrence : chaque recalcul prend d'abord un verrou consultatif de transaction (un seul recalcul à la fois, tenu jusqu'à
-- la fin de la transaction qui écrit) ; ses lectures, faites après le verrou, voient tout ce qui a été validé avant. Deux
-- écritures concurrentes sur une même paire ne laissent donc jamais une note d'avant. (En lecture répétable ou
-- sérialisable, l'instantané est celui du début de la transaction : l'application n'écrit qu'en lecture validée.)
--
-- 5. public.notes_verifier() : le contrôle du matin, qui se répare seul. Il compare toute la table au calcul en une seule
--    lecture (un seul instantané : une table et ses sources s'écrivent dans la même transaction, la comparaison ne prend
--    aucun verrou et ne gêne pas la collecte) ; s'il trouve des écarts, il le dit dans le journal de la base et recalcule
--    tout (le verrou du recalcul : il attend son tour, il ne fait échouer personne). Rend {"ecarts", "repare", "paires"}.
--    La clé de service seulement (la tâche du matin), ni l'équipe ni anon.
--
-- Défaire : docs/defaire/20261117557000_notes_en_table.sql (remet la vue qui calcule et le rail de 20261117555000).

-- Aucune écriture ne peut manquer à la table, sans verrou explicite (un « lock table » au premier niveau est refusé par
-- « supabase db push », qui joue le fichier sans « begin » : SQLSTATE 25P01) : les déclencheurs sont posés AVANT le
-- remplissage. Dans la transaction de db push (le fichier entier et sa ligne d'historique, tout ou rien), chaque
-- « create trigger » prend sur sa table un verrou qui bloque les écritures jusqu'à la fin : rien n'écrit entre le
-- remplissage et la fin de la migration. Et même jouée sans transaction, une écriture faite après la pose d'un
-- déclencheur recalcule ses paires elle-même (le verrou consultatif de notes_recalculer l'ordonne avec le remplissage),
-- une écriture validée avant est vue par le remplissage.

-- 1. La référence de vérité : le calcul d'avant.
create view public.notes_par_entreprise_calcul with (security_invoker = true) as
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
                           FROM note_familles() fa(fiche, nom, codes)
                          WHERE f.code ~~ (fa.fiche || '%'::text)
                          ORDER BY (length(fa.fiche)) DESC
                         LIMIT 1) best
                     CROSS JOIN LATERAL unnest(best.codes) x(code)) AS famille,
            ( SELECT COALESCE(jsonb_agg(jsonb_build_object('code', ex.code, 'sur', ex.sur, 'motif', ex.motif, 'sauf', ex.sauf)), '[]'::jsonb) AS "coalesce"
                   FROM note_exclusions() ex(fiche, code, sur, motif, sauf)
                  WHERE (EXISTS ( SELECT 1
                           FROM unnest(c.cfc_codes) f(code)
                          WHERE f.code = ex.fiche OR f.code ~~ (ex.fiche || '.%'::text)))) AS exclusions,
            note_codes_larges() AS larges,
            note_lots_larges() AS lots_larges
           FROM companies c
          WHERE c.is_active
        ), codes_actifs AS MATERIALIZED (
         SELECT c.id,
            f.code,
            regexp_replace(f.code, '\D'::text, ''::text, 'g'::text) AS chiffres
           FROM companies c
             CROSS JOIN LATERAL unnest(c.cfc_codes) f(code)
          WHERE c.is_active
        )
 SELECT p.id AS project_id,
    e.id AS company_id,
    n.note,
    n.motif,
        CASE n.motif
            WHEN 'lot_metier'::text THEN note_raison_lot(lo.lot_clair, ' : c''est votre métier'::text)
            WHEN 'lot_equivalent'::text THEN
            CASE
                WHEN n.note > 3 THEN note_raison_lot(lo.lot_clair, ', pour un bâtiment existant ou des équipements : c''est votre métier'::text, ' : c''est votre métier, bâtiment existant ou équipements'::text)
                ELSE note_raison_lot(lo.lot_clair, ', pour un bâtiment existant ou des équipements : à vérifier'::text, ' : à vérifier, bâtiment existant ou équipements'::text)
            END
            WHEN 'lot_large'::text THEN note_raison_lot(lo.lot_clair, (', pas forcément '::text || note_partitif_sous(e.cfc_codes, note_code_batiment(lo.lot))) || ' : à vérifier'::text)
            WHEN 'lot_autre_metier'::text THEN note_raison(NULL::text, format('Appel d''offres pour %s : %s'::text,
            CASE
                WHEN cardinality(p.lots_cfc) > 1 THEN 'd''autres lots'::text
                ELSE 'un autre lot'::text
            END, rtrim(rtrim(lo.lots_liste, '…'::text), '.'::text)) ||
            CASE
                WHEN lo.lots_liste ~~ '%…'::text THEN '…'::text
                ELSE ''::text
            END)
            WHEN 'metier_exact'::text THEN note_raison(
            CASE
                WHEN ia.conf = 'haute'::text OR note_raison_texte(ia0.raison_brute) ~* note_raison_degres() THEN NULL::text
                WHEN ia.conf = 'moyenne'::text THEN 'Probable'::text
                ELSE 'Possible'::text
            END, COALESCE(NULLIF(note_raison_texte(ia0.raison_brute), ''::text), 'votre métier est cité dans l''avis'::text))
            WHEN 'metier_voisin'::text THEN note_raison_large(ia.code, e.cfc_codes)
            WHEN 'metier_general'::text THEN note_raison_large(ia.code, e.cfc_codes)
            WHEN 'famille'::text THEN note_raison_voisin(ia.code, note_raison_texte(ia0.raison_brute), e.cfc_codes)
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
   FROM projects p
     CROSS JOIN entreprises e
     LEFT JOIN project_analyses a ON a.project_id = p.id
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
                           FROM unnest(lots_en_clair(p.raw)) c(lot)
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
                              WHERE ex.sur = 'lot'::text AND (eq.code2 ~ ex.code OR replace(eq.code2, '.'::text, ''::text) ~ replace(ex.code, '\.'::text, ''::text)))) AND NOT note_lot_exclu_par_texte(e.exclusions, eq.code2, lot.code, p.raw, p.title, a.summary) THEN
                            CASE
                                WHEN eq.miroir THEN 2
                                ELSE 3
                            END
                            WHEN (eq.code2 = ANY (e.lots_larges)) AND (EXISTS ( SELECT 1
                               FROM unnest(e.cfc_codes) f(code)
                              WHERE f.code ~~ (eq.code2 || '.%'::text))) AND NOT note_lot_exclu_par_texte(e.exclusions, eq.code2, lot.code, p.raw, p.title, a.summary) THEN 1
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
comment on view public.notes_par_entreprise_calcul is
  'Le calcul de la note de 0 à 5 de chaque avis pour chaque entreprise active, avec sa raison (barème : 20261115180000). Référence de vérité de notes_des_paires (20261117557000).';
revoke all on public.notes_par_entreprise_calcul from anon, authenticated, service_role;
grant select on public.notes_par_entreprise_calcul to authenticated, service_role;

-- 2. La table.
create table public.notes_des_paires (
  project_id uuid not null references public.projects (id) on delete cascade,
  company_id uuid not null references public.companies (id) on delete cascade,
  note integer,
  motif text,
  raison text,
  code text,
  confiance text,
  departage bigint,
  hors_zone boolean,
  hors_choix boolean,
  mention text,
  primary key (project_id, company_id)
);
create index notes_des_paires_company_id_idx on public.notes_des_paires (company_id);
comment on table public.notes_des_paires is
  'La note de 0 à 5 de chaque avis pour chaque entreprise active, avec sa raison, tenue à jour par des déclencheurs (20261117557000). Toujours égale à notes_par_entreprise_calcul.';
alter table public.notes_des_paires enable row level security;
create policy "Équipe : lecture des notes" on public.notes_des_paires for select to authenticated using ((select public.is_team_member()));
revoke all on public.notes_des_paires from anon, authenticated, service_role;
grant select on public.notes_des_paires to authenticated, service_role;

-- 3. Le recalcul : les paires des avis p_projets (nul : tous) et des entreprises p_entreprises (nulle : toutes).
create function public.notes_recalculer(p_projets uuid[], p_entreprises uuid[])
returns void
language plpgsql
security definer
set search_path = ''
-- Un plan sur mesure à chaque appel : le filtre « ces avis, ces entreprises » descend dans le calcul (un plan générique,
-- après cinq appels dans une session, recalculerait tout avant de filtrer).
set plan_cache_mode = force_custom_plan
as $$
begin
  if p_projets is not null and cardinality(p_projets) = 0 or p_entreprises is not null and cardinality(p_entreprises) = 0 then
    return;
  end if;
  -- Un recalcul à la fois, jusqu'à la fin de la transaction : les lectures qui suivent voient tout ce qui est validé.
  perform pg_advisory_xact_lock(20261117557000);
  -- Les paires d'une entreprise qui n'est plus active partent.
  delete from public.notes_des_paires n
  where (p_projets is null or n.project_id = any (p_projets))
    and (p_entreprises is null or n.company_id = any (p_entreprises))
    and not exists (select 1 from public.companies c where c.id = n.company_id and c.is_active);
  insert into public.notes_des_paires as t (project_id, company_id, note, motif, raison, code, confiance, departage, hors_zone, hors_choix, mention)
  select project_id, company_id, note, motif, raison, code, confiance, departage, hors_zone, hors_choix, mention
  from public.notes_par_entreprise_calcul c
  where (p_projets is null or c.project_id = any (p_projets))
    and (p_entreprises is null or c.company_id = any (p_entreprises))
  on conflict (project_id, company_id) do update set
    note = excluded.note, motif = excluded.motif, raison = excluded.raison, code = excluded.code,
    confiance = excluded.confiance, departage = excluded.departage, hors_zone = excluded.hors_zone,
    hors_choix = excluded.hors_choix, mention = excluded.mention
  where (t.note, t.motif, t.raison, t.code, t.confiance, t.departage, t.hors_zone, t.hors_choix, t.mention)
    is distinct from (excluded.note, excluded.motif, excluded.raison, excluded.code, excluded.confiance, excluded.departage,
                      excluded.hors_zone, excluded.hors_choix, excluded.mention);
end;
$$;
comment on function public.notes_recalculer(uuid[], uuid[]) is
  'Recalcule notes_des_paires (avis p_projets, entreprises p_entreprises ; nul : tous) depuis notes_par_entreprise_calcul. Appelée par les déclencheurs, et par toute migration qui change un référentiel ou une phrase des raisons (20261117557000).';
revoke all on function public.notes_recalculer(uuid[], uuid[]) from public, anon, authenticated, service_role;

-- Le contrôle du matin : table = calcul ; sinon, tout est recalculé.
create function public.notes_verifier()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_en_trop bigint;
  v_en_moins bigint;
  v_differentes bigint;
  v_ecarts bigint;
  v_paires bigint;
begin
  -- Une seule requête, un seul instantané : la table et le calcul de toutes les paires, rapprochés par leur clé.
  select count(*) filter (where c.project_id is null),
         count(*) filter (where t.project_id is null),
         count(*) filter (where t.project_id is not null and c.project_id is not null
           and (t.note, t.motif, t.raison, t.code, t.confiance, t.departage, t.hors_zone, t.hors_choix, t.mention)
               is distinct from (c.note, c.motif, c.raison, c.code, c.confiance, c.departage, c.hors_zone, c.hors_choix, c.mention))
  into v_en_trop, v_en_moins, v_differentes
  from public.notes_des_paires t
  full join public.notes_par_entreprise_calcul c on c.project_id = t.project_id and c.company_id = t.company_id;
  v_ecarts := v_en_trop + v_en_moins + v_differentes;
  if v_ecarts > 0 then
    raise warning 'notes_verifier : % écarts entre notes_des_paires et le calcul (% en trop, % en moins, % différentes) : table recalculée',
      v_ecarts, v_en_trop, v_en_moins, v_differentes;
    perform public.notes_recalculer(null, null);
  end if;
  select count(*) into v_paires from public.notes_des_paires;
  return jsonb_build_object('ecarts', v_ecarts, 'repare', v_ecarts > 0, 'paires', v_paires);
end;
$$;
comment on function public.notes_verifier() is
  'Le contrôle du matin (20261117557000) : compte les écarts entre notes_des_paires et notes_par_entreprise_calcul et, s''il y en a, recalcule tout. Rend {"ecarts", "repare", "paires"}. La clé de service seulement.';
revoke all on function public.notes_verifier() from public, anon, authenticated;
grant execute on function public.notes_verifier() to service_role;

-- 4. Les déclencheurs : un par source et par sorte d'écriture (tables de transition, une instruction à la fois).
create function public.notes_suivre_avis()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid[];
begin
  if tg_op = 'INSERT' then
    select array_agg(n.id) into v from nouveaux n;
  elsif tg_op = 'UPDATE' then
    select array_agg(n.id) into v
    from nouveaux n left join anciens o on o.id = n.id
    where o.id is null
       or (o.kind, o.canton, o.lots_cfc, o.lv95_east, o.lv95_north, o.raw, o.title)
          is distinct from (n.kind, n.canton, n.lots_cfc, n.lv95_east, n.lv95_north, n.raw, n.title);
  elsif tg_op = 'TRUNCATE' then
    perform public.notes_recalculer(null, null);
    return null;
  end if;
  -- Rien d'utile n'a changé (aucune ligne, ou aucune colonne lue par la note) : rien à recalculer (nul voudrait dire tout).
  if v is not null then
    perform public.notes_recalculer(v, null);
  end if;
  return null;
end;
$$;

create function public.notes_suivre_analyses()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v uuid[];
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct n.project_id) into v from nouveaux n;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct o.project_id) into v from anciens o;
  elsif tg_op = 'UPDATE' then
    -- Les deux avis quand l'analyse change d'avis (la clé primaire est project_id) ; sinon l'avis, si une colonne lue par la
    -- note a changé.
    select array_agg(distinct x.project_id) into v
    from (
      select n.project_id from nouveaux n
      where not exists (
        select 1 from anciens o
        where o.project_id = n.project_id
          and (o.error, o.trades, o.is_relevant_work, o.work_type, o.size, o.summary)
              is not distinct from (n.error, n.trades, n.is_relevant_work, n.work_type, n.size, n.summary))
      union
      select o.project_id from anciens o
      where not exists (select 1 from nouveaux n where n.project_id = o.project_id)
    ) x;
  elsif tg_op = 'TRUNCATE' then
    perform public.notes_recalculer(null, null);
    return null;
  end if;
  -- Rien d'utile n'a changé (aucune ligne, ou aucune colonne lue par la note) : rien à recalculer (nul voudrait dire tout).
  if v is not null then
    perform public.notes_recalculer(v, null);
  end if;
  return null;
end;
$$;

create function public.notes_suivre_entreprises()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Les entreprises dont les paires changent ; croise : les métiers ou l'activité d'une entreprise ont changé, et les lots
  -- d'un appel d'offres se jugent aussi d'après les métiers des autres entreprises actives (le seul endroit où une
  -- entreprise touche la note d'une autre) : les appels d'offres à lots, pour toutes les entreprises.
  touchees uuid[];
  croise boolean := false;
begin
  if tg_op = 'INSERT' then
    select array_agg(n.id) into touchees from nouveaux n where n.is_active;
    croise := touchees is not null;
  elsif tg_op = 'DELETE' then
    -- Ses paires partent avec elle (clé étrangère).
    croise := exists (select 1 from anciens o where o.is_active);
  elsif tg_op = 'UPDATE' then
    select array_agg(n.id) into touchees
    from nouveaux n left join anciens o on o.id = n.id
    where o.id is null
       or (o.is_active, o.cfc_codes, o.cantons, o.radius_km, o.base_east, o.base_north, o.project_sizes, o.wants_public_tenders)
          is distinct from (n.is_active, n.cfc_codes, n.cantons, n.radius_km, n.base_east, n.base_north, n.project_sizes, n.wants_public_tenders);
    croise := exists (
      select 1 from nouveaux n full join anciens o on o.id = n.id
      where o.id is null or n.id is null
         or (o.is_active, o.cfc_codes) is distinct from (n.is_active, n.cfc_codes));
  elsif tg_op = 'TRUNCATE' then
    perform public.notes_recalculer(null, null);
    return null;
  end if;
  if touchees is not null then
    perform public.notes_recalculer(null, touchees);
  end if;
  if croise then
    perform public.notes_recalculer(array(select p.id from public.projects p where p.kind = 'appel_offres' and cardinality(p.lots_cfc) > 0), null);
  end if;
  return null;
end;
$$;

revoke all on function public.notes_suivre_avis() from public, anon, authenticated, service_role;
revoke all on function public.notes_suivre_analyses() from public, anon, authenticated, service_role;
revoke all on function public.notes_suivre_entreprises() from public, anon, authenticated, service_role;

create trigger notes_avis_cree after insert on public.projects
  referencing new table as nouveaux for each statement execute function public.notes_suivre_avis();
create trigger notes_avis_modifie after update on public.projects
  referencing old table as anciens new table as nouveaux for each statement execute function public.notes_suivre_avis();
create trigger notes_avis_vide after truncate on public.projects
  for each statement execute function public.notes_suivre_avis();
create trigger notes_analyse_creee after insert on public.project_analyses
  referencing new table as nouveaux for each statement execute function public.notes_suivre_analyses();
create trigger notes_analyse_modifiee after update on public.project_analyses
  referencing old table as anciens new table as nouveaux for each statement execute function public.notes_suivre_analyses();
create trigger notes_analyse_supprimee after delete on public.project_analyses
  referencing old table as anciens for each statement execute function public.notes_suivre_analyses();
create trigger notes_analyses_videes after truncate on public.project_analyses
  for each statement execute function public.notes_suivre_analyses();
create trigger notes_entreprise_creee after insert on public.companies
  referencing new table as nouveaux for each statement execute function public.notes_suivre_entreprises();
create trigger notes_entreprise_modifiee after update on public.companies
  referencing old table as anciens new table as nouveaux for each statement execute function public.notes_suivre_entreprises();
create trigger notes_entreprise_supprimee after delete on public.companies
  referencing old table as anciens for each statement execute function public.notes_suivre_entreprises();
create trigger notes_entreprises_videes after truncate on public.companies
  for each statement execute function public.notes_suivre_entreprises();

-- 5. Le remplissage, après la pose des déclencheurs.
select public.notes_recalculer(null, null);
analyze public.notes_des_paires;

-- 6. La vue que tout lit : la table, mêmes colonnes, mêmes types, mêmes droits.
create or replace view public.notes_par_entreprise with (security_invoker = true) as
  select project_id, company_id, note, motif, raison, code, confiance, departage, hors_zone, hors_choix, mention
  from public.notes_des_paires;
comment on view public.notes_par_entreprise is
  'Note de 0 à 5 de chaque avis pour chaque entreprise active, avec sa raison (barème en tête de la migration 20261115180000). Lue dans notes_des_paires, tenue à jour par la base (20261117557000) ; le calcul : notes_par_entreprise_calcul.';

-- 7. Le rail : la note de chaque paire de Nouveau par la clé primaire de la table.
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
  -- 20261116200000 : les relances réservées (« Envoi en cours ») : pas parties, jamais « à relancer » tant que la marque
  -- est là (lettres_et_offres les met dans « Est-elle partie ? »).
  reservees as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  ),
  -- 20261117555000 : pour quelques chantiers (v_projets), l'état des seules lettres de ces chantiers (draft_readiness par
  -- lettre), et non de toutes les lettres filtrées ensuite.
  readiness as materialized (
    select * from public.draft_readiness(v_jour) r where v_projets is null
    union all
    select r.* from public.offer_drafts od
    cross join lateral public.draft_readiness(v_jour, od.id) r
    where v_projets is not null and od.project_id = any (v_projets)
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
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0, null::integer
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

