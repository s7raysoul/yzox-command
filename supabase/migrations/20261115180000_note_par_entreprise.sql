-- Note de 0 à 5 de chaque avis pour chaque entreprise active (décision du patron du 15.11.2026 : tout montrer, noté sur 5
-- par entreprise, trié par note ; l'application ne cache plus rien). Cette migration n'ajoute que la note : une vue que
-- l'équipe lit, calculée à la lecture sur les données déjà là (codes notés par l'IA et leur confiance, codes de la fiche,
-- lots officiels d'un appel d'offres, nature des travaux). Ni le rail, ni la file du Tri, ni les nombres, ni
-- project_matches ne changent ; aucune donnée n'est écrite ; aucune analyse n'est relue.
--
-- Barème (le meilleur de ce qui s'applique, puis le plafond des lots) :
--   5  code de la fiche noté « sûr » par l'IA (le code lui-même, ou un code plus précis : 24 pour 24, 281.6 pour 281.6) ;
--      ou lot officiel de l'appel d'offres du métier (égal ou plus précis) ;
--   4  code de la fiche noté « probable » ;
--   3  code de la fiche noté « possible » ; ou lot officiel plus large que le métier (281 pour 281.6) ;
--   2  code plus large que la fiche, noté « sûr » (281 « revêtements de sol » pour le carrelage 281.6) ; ou, pour une
--      entreprise de carrelage ou de faïence (281.6, 282.4), un chantier de bâtiment avec travaux d'intérieur ;
--   1  code plus large que la fiche, « probable » ou « possible » ; ou chantier de bâtiment sans le métier noté ;
--   0  rien ; ou travaux que l'IA juge hors du bâtiment.
-- Plafond : un appel d'offres dont tous les lots officiels sont du bâtiment (groupe 2) et dont aucun n'est du métier ne
-- dépasse pas 1 (« lot d'un autre métier ») : l'entreprise ne peut pas y répondre. Sans analyse, ou analyse en erreur : pas
-- de note (nulle), la raison le dit. Chantier de bâtiment : construction neuve, transformation, rénovation, agrandissement.
-- Hors des cantons, du rayon, des tailles ou des appels d'offres de la fiche : seulement une mention (hors_zone), la note
-- ne change pas.
--
-- Colonnes : project_id, company_id, note (0 à 5, nulle sans analyse), motif (lot_metier, lot_large, lot_autre_metier,
-- metier_exact, metier_voisin, interieur, batiment, hors_batiment, aucun, non_analyse, analyse_en_erreur), raison (une
-- phrase), code (le code ou le lot retenu), confiance (haute, moyenne, faible : celle de l'IA pour ce code), hors_zone,
-- hors_zone_raison. Une ligne par avis et par entreprise active.
--
-- Mêmes règles d'accès que project_matches : security_invoker (les règles des projets, des analyses et des fiches
-- s'appliquent : l'équipe lit) ; ni écriture, ni visiteurs.
--
-- Défaire la v4.0, dans cet ordre, chaque script dans SQL Editor de Supabase (fichier entier, une seule exécution) :
-- 20261115180000 (ce script), 20261115170000, 20261115160000, 20261115150000, 20261115140000, 20261115120000,
-- 20261115110000, 20261115100000.

create view public.notes_par_entreprise with (security_invoker = true) as
with entreprises as (
  select c.id, c.cfc_codes, c.cantons, c.radius_km, c.base_east, c.base_north, c.project_sizes, c.wants_public_tenders
  from public.companies c
  where c.is_active
)
select
  p.id as project_id,
  e.id as company_id,
  n.note,
  n.motif,
  case n.motif
    when 'lot_metier' then format('Lot officiel %s : votre métier.', lo.lot)
    when 'lot_large' then format('Lot officiel %s, plus large que votre métier.', lo.lot)
    when 'lot_autre_metier' then format('Appel d''offres sans lot de votre métier (lots %s).', lo.lots_liste)
    when 'metier_exact' then format('Votre métier %s, %s selon l''IA : %s', tr.code, tr.mot, tr.raison)
    when 'metier_voisin' then format('Code %s, plus large que votre métier, %s selon l''IA : %s', tr.code, tr.mot, tr.raison)
    when 'interieur' then 'Travaux d''intérieur : du carrelage est possible.'
    when 'batiment' then 'Chantier de bâtiment, sans votre métier noté par l''IA.'
    when 'hors_batiment' then 'Pas des travaux de bâtiment selon l''IA.'
    when 'aucun' then 'Aucun de vos métiers selon l''IA.'
    when 'analyse_en_erreur' then 'Analyse en erreur : à relancer.'
    else 'Pas encore analysé.'
  end as raison,
  case when n.motif like 'lot%' then lo.lot when n.motif like 'metier%' then tr.code end as code,
  case when n.motif like 'metier%' then tr.conf end as confiance,
  z.raison is not null as hors_zone,
  z.raison as hors_zone_raison
from public.projects p
cross join entreprises e
left join public.project_analyses a on a.project_id = p.id
-- Le meilleur code noté par l'IA pour l'entreprise : exact (ou plus précis que sa fiche), sinon voisin (plus large que sa
-- fiche) ; noté selon la confiance.
left join lateral (
  select y.code, y.conf, y.note,
    case y.conf when 'haute' then 'sûr' when 'moyenne' then 'probable' else 'possible' end as mot,
    left(coalesce(nullif(btrim(y.raison), ''), 'sans précision'), 160) as raison
  from (
    select t ->> 'cfc' as code, t ->> 'confidence' as conf, t ->> 'reason' as raison,
      case
        when exists (select 1 from unnest(e.cfc_codes) m(code) where m.code = t ->> 'cfc' or (t ->> 'cfc') like m.code || '.%') then
          case t ->> 'confidence' when 'haute' then 5 when 'moyenne' then 4 else 3 end
        when exists (select 1 from unnest(e.cfc_codes) m(code) where m.code like (t ->> 'cfc') || '.%') then
          case t ->> 'confidence' when 'haute' then 2 else 1 end
      end as note
    from jsonb_array_elements(case when a.error is null and jsonb_typeof(a.trades) = 'array' then a.trades else '[]'::jsonb end) t
  ) y
  where y.note is not null
  order by y.note desc, y.code
  limit 1
) tr on true
-- Lots officiels d'un appel d'offres, s'ils sont tous du bâtiment (groupe 2, mêmes conditions que triage_classee) : le lot
-- du métier (égal ou plus précis : 5 ; plus large : 3), ou aucun lot du métier.
left join lateral (
  select
    bool_or(true) as du_batiment,
    (array_agg(d.lot order by d.rang desc, d.lot) filter (where d.rang > 0))[1] as lot,
    max(d.rang) as rang,
    (select string_agg(x.code, ', ' order by x.code) from (select l.code from unnest(p.lots_cfc) l(code) limit 4) x) as lots_liste
  from (
    select lot.code as lot,
      coalesce(max(case
        when length(dd.m) >= 2 and dd.l like dd.m || '%' then 2
        when length(dd.m) >= 2 and dd.m like dd.l || '%' then 1
        else 0 end), 0) as rang
    from unnest(p.lots_cfc) lot(code)
    cross join unnest(e.cfc_codes) metier(code)
    cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) dd
    group by lot.code
  ) d
  where p.kind = 'appel_offres' and cardinality(p.lots_cfc) > 0
    and not exists (select 1 from unnest(p.lots_cfc) l(code) where left(l.code, 1) <> '2')
) lo on lo.du_batiment
cross join lateral (
  select
    a.project_id is not null and a.error is null and coalesce(a.is_relevant_work, true)
      and a.work_type in ('construction_neuve', 'transformation', 'renovation', 'agrandissement') as batiment,
    exists (select 1 from unnest(e.cfc_codes) m(code) where m.code like '281.6%' or m.code like '282.4%') as carreleur
) b
cross join lateral (
  select
    case
      when a.project_id is null then null
      when a.error is not null then null
      else greatest(coalesce(tr.note, 0), case lo.rang when 2 then 5 when 1 then 3 else 0 end,
        case when b.batiment and b.carreleur then 2 when b.batiment then 1 else 0 end)
    end as brute
) g
cross join lateral (
  select
    case when lo.du_batiment and coalesce(lo.rang, 0) = 0 and g.brute is not null then least(g.brute, 1) else g.brute end as note,
    case
      when a.project_id is null then 'non_analyse'
      when a.error is not null then 'analyse_en_erreur'
      when lo.du_batiment and coalesce(lo.rang, 0) = 0 then 'lot_autre_metier'
      when lo.rang = 2 and g.brute = 5 then 'lot_metier'
      when tr.note is not null and tr.note = g.brute and tr.note >= 3 then 'metier_exact'
      when lo.rang = 1 and g.brute = 3 then 'lot_large'
      when tr.note is not null and tr.note = g.brute and tr.note >= 1 and tr.note <= 2 then 'metier_voisin'
      when b.batiment and b.carreleur and g.brute = 2 then 'interieur'
      when b.batiment and g.brute = 1 then 'batiment'
      when a.is_relevant_work = false then 'hors_batiment'
      else 'aucun'
    end as motif
) n
-- Hors de la zone ou des préférences de la fiche : seulement une mention, la note ne change pas.
cross join lateral (
  select nullif(concat_ws(' ; ',
    case when not (p.canton = any (e.cantons)) then 'hors de vos cantons' end,
    case when e.radius_km is not null and e.base_east is not null and e.base_north is not null and p.lv95_east is not null
      and sqrt(power(p.lv95_east - e.base_east, 2) + power(p.lv95_north - e.base_north, 2)) > e.radius_km * 1000 then 'hors de votre rayon' end,
    case when a.size is not null and not (a.size = any (e.project_sizes)) then 'taille hors de vos choix' end,
    case when p.kind = 'appel_offres' and not e.wants_public_tenders then 'appel d''offres public' end
  ), '') as raison
) z;

comment on view public.notes_par_entreprise is
  'Note de 0 à 5 de chaque avis pour chaque entreprise active, avec sa raison (barème en tête de la migration 20261115180000).';

revoke all on public.notes_par_entreprise from anon, authenticated, service_role;
grant select on public.notes_par_entreprise to authenticated, service_role;
