-- Note de 0 à 5 de chaque avis pour chaque entreprise active (décision du patron du 15.11.2026 : tout montrer, noté sur 5
-- par entreprise, trié par note ; l'application ne cache plus rien ; dans le doute, une note plus basse plutôt que caché,
-- mais une note haute doit être méritée). Cette migration n'ajoute que la note : une vue que l'équipe lit, calculée à la
-- lecture sur les données déjà là (codes notés par l'IA et leur confiance, codes de la fiche, lots officiels d'un appel
-- d'offres, nature des travaux), et trois fonctions de réglage. Ni le rail, ni la file du Tri, ni les nombres, ni
-- project_matches ne changent ; aucune donnée n'est écrite ; aucune analyse n'est relue.
--
-- Barème :
--   5  lot officiel du métier ; ou code de la fiche (ou plus précis) noté « sûr » par l'IA ;
--   4  code de la fiche « probable » ;
--   3  code de la fiche « possible » ; ou lot officiel général plus large que le métier (281 Chapes et revêtements de
--      sol, 282 Revêtements de paroi pour le carrelage ; 283 Faux-plafonds pour 283.1 à 283.5), sauf un lot de chape seule ;
--   2  travaux proches du métier notés par l'IA, sans le métier (famille : intérieur pour la Plâtrerie, Uniform et le
--      Carrelage ; toiture et façade pour la Charpente ; installations techniques pour le Chauffage ; façade pour la
--      peinture extérieure) ; ou code large incertain « sûr » (283) ; ou code de la fiche pour des travaux que l'IA juge
--      hors du bâtiment ;
--   1  chantier de bâtiment sans le métier ni travaux proches ; ou code large incertain « probable » ou « possible » ; ou
--      appel d'offres dont aucun lot n'est le métier (« Appel d'offres pour un autre lot ») ;
--   0  rien ; ou travaux que l'IA juge hors du bâtiment.
--
-- Ordre des règles quand plusieurs s'appliquent :
--   1. Appel d'offres dont tous les lots officiels sont du bâtiment (groupe 2) : les lots commandent, même sans analyse,
--      et rien d'autre ne compte : lot du métier 5, lot général plus large 3, aucun lot du métier 1. Un autre lot du même
--      marché ne retire rien (couverture 224 avec un lot 225 d'étanchéité : 5 pour la couverture).
--   2. Sans analyse, ou analyse en erreur : pas de note (nulle), la raison le dit.
--   3. Travaux hors du bâtiment selon l'IA : la note du meilleur code, au plus 2 ; sinon 0.
--   4. Sinon le meilleur code noté par l'IA (métier 5 à 3, famille 2, voisin incertain 2 ou 1), sinon 1 pour un chantier
--      de bâtiment (construction neuve, transformation, rénovation, agrandissement), sinon 0.
-- Ce qui ne compte jamais comme le métier (note_exclusions, décisions du patron du 15.11.2026) : un sous-lot qui est le
-- code exact d'une autre entreprise active plus précise (258 Cuisines est à Uniform, pas au Chauffage 25) ; le lot 224.1
-- seul et un code 224 « toiture plate » pour la couverture ; le rebouchage coupe-feu autour des câbles (225.4) ; une chape
-- seule pour le carrelage (code 281 de l'IA, ou lot 281 dont le libellé ou le titre ne parle que de chape ; le lot 281.0
-- Chapes n'est de toute façon pas un lot général). Un code de l'IA plus large que la fiche n'est un voisin que pour les
-- codes larges incertains (note_codes_larges : 283) ; ailleurs l'IA connaît le code précis (225.4, 281.4, 281.6, 282.2,
-- 282.4). Un lot n'est « plus large » que s'il est le code général lui-même (note_lots_larges : 281, 282, 283) : 281.2
-- (sols synthétiques) ou 282.5 (parois en bois) sont les métiers précis d'autres entreprises.
-- Hors des cantons ou du rayon de la fiche (hors_zone), hors de ses tailles ou de ses appels d'offres (hors_choix) :
-- seulement une mention, la note ne change pas. Départage, à note égale : d'abord le nombre de métiers de la fiche
-- trouvés (lots du métier, ou codes de la fiche notés par l'IA), puis la meilleure confiance de l'IA pour eux.
--
-- Colonnes : project_id, company_id, note (0 à 5, nulle sans analyse), motif (lot_metier, lot_large,
-- lot_autre_metier, metier_exact, metier_voisin, famille, batiment, hors_batiment_code, hors_batiment, aucun, non_analyse,
-- analyse_en_erreur), raison (une phrase), code (le code ou le lot retenu), confiance (haute, moyenne, faible : celle de
-- l'IA pour ce code), departage, hors_zone, hors_choix, mention. Une ligne par avis et par entreprise active.
--
-- Règles d'accès : security_invoker (les règles des projets, des analyses et des fiches s'appliquent : l'équipe lit) ; ni
-- écriture, ni visiteurs.
--
-- Défaire la v4.0, dans cet ordre, chaque script dans SQL Editor de Supabase (fichier entier, une seule exécution) :
-- 20261115180000 (ce script), 20261115170000, 20261115160000, 20261115150000, 20261115140000, 20261115120000,
-- 20261115110000, 20261115100000.

-- ---------------------------------------------------------------------------------------------------------------------
-- Réglages du barème : chacun se change par une nouvelle version de sa fonction, sans toucher à la vue.

-- Codes larges qui restent une vraie incertitude sur le sous-métier : un code noté par l'IA, ou un lot officiel, plus
-- large que la fiche ne compte que pour eux (283 Faux-plafonds, sans matériau, pour 283.1 à 283.5). Ailleurs, l'IA connaît
-- le code précis (225.4, 281.4, 281.6, 282.2, 282.4) : un code large n'est pas le métier.
create function public.note_codes_larges()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$ select array['283']::text[] $$;

-- Lots officiels généraux, plus larges qu'un métier de la fiche, qui peuvent en faire partie (note 3) : 281 Chapes et
-- revêtements de sol et 282 Revêtements de paroi (« il peut très bien y avoir du carrelage »), 283 Faux-plafonds. Le code
-- général seul : ses sous-codes (281.0 Chapes, 281.2 sols synthétiques…) sont d'autres métiers précis.
create function public.note_lots_larges()
returns text[]
language sql
immutable
parallel safe
set search_path = ''
as $$ select array['281', '282', '283']::text[] $$;

-- Familles : les travaux proches d'un métier. Pour un code de fiche, la ligne au préfixe le plus long ; codes notés par
-- l'IA comparés par préfixe ; les codes de la fiche elle-même n'y comptent pas (ils sont son métier). Sans ligne, pas de
-- famille (283.4 : les faux-plafonds en bois ne font pas de la Charpente une entreprise d'intérieur). Travaux d'intérieur :
-- plâtrerie, sols, parois, plafonds, peinture intérieure (pas le sanitaire, qui note aussi le drainage, ni la menuiserie,
-- qui note aussi les pergolas).
create function public.note_familles()
returns table (fiche text, nom text, codes text[])
language sql
immutable
parallel safe
set search_path = ''
as $$
  select * from (values
    ('214', 'toiture et façade', array['214', '221', '222', '224', '226']),
    ('224', 'toiture et façade', array['214', '221', '222', '224', '226']),
    ('24', 'installations techniques', array['23', '24', '25', '26']),
    ('25', 'installations techniques', array['23', '24', '25', '26']),
    ('258', 'travaux d''intérieur', array['271', '281', '282', '283', '285']),
    ('27', 'travaux d''intérieur', array['271', '281', '282', '283', '285']),
    ('28', 'travaux d''intérieur', array['271', '281', '282', '283', '285']),
    ('283.4', null, null::text[]),
    ('227', 'façade', array['226', '227']),
    ('225.4', null, null::text[])
  ) v(fiche, nom, codes)
$$;

-- Exclusions décidées par le patron (15.11.2026). Pour une entreprise dont un code de fiche commence par fiche :
--   ia        : un code noté par l'IA commençant par code, dont la raison correspond à motif (et pas à sauf), ne compte pas ;
--   lot       : un lot officiel commençant par code ne compte pas comme son métier ;
--   lot_texte : un lot officiel commençant par code ne compte pas (ni comme métier ni comme lot plus large) si son
--               libellé, le titre ou le résumé du chantier correspond à motif (et pas à sauf).
-- La ventilation et la climatisation (244) et les automatismes (248) restent au Chauffage (fiche 24, réponse du patron du
-- 15.11.2026) : aucune ligne ici. Pour retirer un sous-lot à une fiche plus large, ajouter (fiche, sous-lot, 'lot', null,
-- null). L'isolation d'une toiture en pente reste à la Charpente : seule la « toiture plate » est exclue.
create function public.note_exclusions()
returns table (fiche text, code text, sur text, motif text, sauf text)
language sql
immutable
parallel safe
set search_path = ''
as $$
  select * from (values
    -- MS Charpente : pas l'étanchéité des toitures plates (lot 224.1 seul, code 224 « toiture plate »).
    ('224', '224.1', 'lot', null::text, null::text),
    ('224', '224', 'ia', 'toit(ure)?s? plat', null),
    -- Plâtrerie : pas le rebouchage coupe-feu autour des câbles.
    ('225.4', '225.4', 'ia', 'obtur|optur|calfeutr|c[âa]ble', null),
    ('225.4', '225.4', 'lot_texte', 'obtur|optur|calfeutr|c[âa]ble', null),
    -- Carrelage : un chantier ou un lot général qui n'est que de la chape.
    ('281', '281', 'ia', 'chape', 'carrel|pierre|fa[iï]ence|dalle|rev[êe]tement'),
    ('282', '281', 'ia', 'chape', 'carrel|pierre|fa[iï]ence|dalle|rev[êe]tement'),
    ('281', '281', 'lot_texte', 'chape', 'carrel|pierre|fa[iï]ence|dalle|rev[êe]tement'),
    ('282', '281', 'lot_texte', 'chape', 'carrel|pierre|fa[iï]ence|dalle|rev[êe]tement')
  ) v(fiche, code, sur, motif, sauf)
$$;

-- Un lot exclu par le texte (exclusions « lot_texte » de l'entreprise) : son libellé officiel, le titre ou le résumé du
-- chantier correspond au motif, et pas au « sauf ».
create function public.note_lot_exclu_par_texte(p_exclusions jsonb, p_lot text, p_raw jsonb, p_titre text, p_resume text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select exists (
    select 1
    from jsonb_to_recordset(p_exclusions) ex(code text, sur text, motif text, sauf text)
    cross join lateral (
      select concat_ws(' ', (select c.lot from unnest(public.lots_en_clair(p_raw)) c(lot) where c.lot like p_lot || ' %' limit 1),
        p_titre, p_resume) as texte
    ) t
    where ex.sur = 'lot_texte' and p_lot like ex.code || '%'
      and t.texte ~* ex.motif and (ex.sauf is null or not t.texte ~* ex.sauf)
  )
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- La note

create view public.notes_par_entreprise with (security_invoker = true) as
with entreprises as materialized (
  select c.id, c.cfc_codes, c.cantons, c.radius_km, c.base_east, c.base_north, c.project_sizes, c.wants_public_tenders,
    -- Familles et exclusions de la fiche, lues une fois par entreprise.
    (select coalesce(array_agg(distinct x.code), '{}'::text[])
     from unnest(c.cfc_codes) f(code)
     cross join lateral (
       select fa.codes from public.note_familles() fa where f.code like fa.fiche || '%' order by length(fa.fiche) desc limit 1
     ) best
     cross join lateral unnest(best.codes) x(code)) as famille,
    (select coalesce(jsonb_agg(jsonb_build_object('code', ex.code, 'sur', ex.sur, 'motif', ex.motif, 'sauf', ex.sauf)), '[]'::jsonb)
     from public.note_exclusions() ex
     where exists (select 1 from unnest(c.cfc_codes) f(code) where f.code like ex.fiche || '%')) as exclusions,
    public.note_codes_larges() as larges,
    public.note_lots_larges() as lots_larges
  from public.companies c
  where c.is_active
),
-- Codes des autres entreprises actives : un sous-lot qui est exactement le code d'une autre entreprise est le sien.
codes_actifs as materialized (
  select c.id, f.code, regexp_replace(f.code, '\D', '', 'g') as chiffres
  from public.companies c cross join unnest(c.cfc_codes) f(code)
  where c.is_active
)
select
  p.id as project_id,
  e.id as company_id,
  n.note,
  n.motif,
  case n.motif
    when 'lot_metier' then format('Lot officiel %s : votre métier.', lo.lot_clair)
    when 'lot_large' then format('Lot officiel %s : plus large que votre métier, il peut en faire partie.', lo.lot_clair)
    when 'lot_autre_metier' then format('Appel d''offres pour %s : %s.',
      case when cardinality(p.lots_cfc) > 1 then 'd''autres lots' else 'un autre lot' end, lo.lots_liste)
    when 'metier_exact' then format('Votre métier %s, %s selon l''IA : %s', ia.code, ia.mot, ia.raison)
    when 'metier_voisin' then format('Code %s, plus large que votre métier, %s selon l''IA : %s', ia.code, ia.mot, ia.raison)
    when 'famille' then format('Travaux proches de votre métier notés par l''IA (code %s), sans votre métier : %s', ia.code, ia.raison)
    when 'batiment' then 'Chantier de bâtiment, sans votre métier ni travaux proches notés par l''IA.'
    when 'hors_batiment_code' then format('Pas des travaux de bâtiment selon l''IA, mais votre métier %s est noté (%s).', ia.code, ia.mot)
    when 'hors_batiment' then 'Pas des travaux de bâtiment selon l''IA.'
    when 'aucun' then 'Aucun de vos métiers ni travaux proches selon l''IA.'
    when 'analyse_en_erreur' then 'Analyse en erreur : à relancer.'
    else 'Pas encore analysé.'
  end as raison,
  case when n.motif like 'lot%' then lo.lot when n.motif in ('metier_exact', 'metier_voisin', 'famille', 'hors_batiment_code') then ia.code end as code,
  case when n.motif in ('metier_exact', 'metier_voisin', 'famille', 'hors_batiment_code') then ia.conf end as confiance,
  n.departage,
  z.hors_zone is not null as hors_zone,
  z.hors_choix is not null as hors_choix,
  nullif(concat_ws(' ; ', z.hors_zone, z.hors_choix), '') as mention
from public.projects p
cross join entreprises e
left join public.project_analyses a on a.project_id = p.id
-- Les codes notés par l'IA pour l'entreprise, un par code (le mieux noté), sans les exclusions : métier (le code de la
-- fiche ou plus précis), voisin (plus large, seulement pour les codes larges incertains), famille.
left join lateral (
  select
    (array_agg(y.code order by y.note desc, y.code, y.rang desc, y.raison))[1] as code,
    (array_agg(y.conf order by y.note desc, y.code, y.rang desc, y.raison))[1] as conf,
    (array_agg(y.genre order by y.note desc, y.code, y.rang desc, y.raison))[1] as genre,
    (array_agg(y.raison order by y.note desc, y.code, y.rang desc, y.raison))[1] as raison_brute,
    max(y.note) as note,
    count(distinct y.code) filter (where y.genre = 'metier') as n_metiers,
    coalesce(max(y.rang) filter (where y.genre = 'metier'), 0) as rang_metier
  from (
    select x.code, x.conf, x.raison, x.rang, k.genre,
      case k.genre
        when 'metier' then case x.rang when 3 then 5 when 2 then 4 else 3 end
        when 'voisin' then case x.rang when 3 then 2 else 1 end
        when 'famille' then 2
      end as note
    from jsonb_array_elements(case when a.error is null and jsonb_typeof(a.trades) = 'array' then a.trades else '[]'::jsonb end) t
    cross join lateral (
      select t ->> 'cfc' as code, t ->> 'confidence' as conf, coalesce(t ->> 'reason', '') as raison,
        case t ->> 'confidence' when 'haute' then 3 when 'moyenne' then 2 else 1 end as rang
    ) x
    cross join lateral (
      select case
        when exists (select 1 from unnest(e.cfc_codes) f(code) where f.code = x.code or x.code like f.code || '.%') then 'metier'
        when x.code = any (e.larges) and exists (select 1 from unnest(e.cfc_codes) f(code) where f.code like x.code || '.%') then 'voisin'
        when exists (select 1 from unnest(e.famille) fam(code) where x.code like fam.code || '%') then 'famille'
      end as genre
    ) k
    where k.genre is not null
      and not exists (
        select 1 from jsonb_to_recordset(e.exclusions) ex(code text, sur text, motif text, sauf text)
        where ex.sur = 'ia' and x.code like ex.code || '%'
          and (ex.motif is null or x.raison ~* ex.motif) and (ex.sauf is null or not x.raison ~* ex.sauf)
      )
  ) y
) ia0 on true
cross join lateral (
  select ia0.*,
    case ia0.conf when 'haute' then 'sûr' when 'moyenne' then 'probable' else 'possible' end as mot,
    case when length(btrim(ia0.raison_brute)) = 0 then 'sans précision'
      when length(btrim(ia0.raison_brute)) > 160 then left(btrim(ia0.raison_brute), 159) || '…'
      else btrim(ia0.raison_brute) end as raison
) ia
-- Lots officiels d'un appel d'offres, s'ils sont tous du bâtiment (groupe 2) : ils commandent la note.
left join lateral (
  select
    bool_or(true) as commandent,
    max(d.rang) as rang,
    (array_agg(d.lot order by d.rang desc, d.lot) filter (where d.rang > 0))[1] as lot,
    (array_agg(d.clair order by d.rang desc, d.lot) filter (where d.rang > 0))[1] as lot_clair,
    count(*) filter (where d.rang = 2) as n_lots_metier,
    -- Les lots en clair (« 224.1 Couches d'étanchéité toitures plates »), trois au plus.
    case when count(*) > 3 then string_agg(d.clair, ', ' order by d.o) filter (where d.o <= 3) || '…'
      else string_agg(d.clair, ', ' order by d.o) end as lots_liste
  from (
    select lot.code as lot, lot.o,
      coalesce((select c.lot from unnest(public.lots_en_clair(p.raw)) c(lot) where c.lot like lot.code || ' %' limit 1), lot.code) as clair,
      case
        -- Le lot, ou un lot plus précis, d'un code de la fiche (comparés chiffre à chiffre), sauf exclusion, et sauf s'il
        -- est le code exact d'une autre entreprise plus précise.
        when exists (
          select 1 from unnest(e.cfc_codes) f(code)
          cross join lateral (select regexp_replace(f.code, '\D', '', 'g') as m, replace(lot.code, '.', '') as l) dd
          where length(dd.m) >= 2 and dd.l like dd.m || '%'
            and not exists (select 1 from codes_actifs o where o.id <> e.id and length(o.chiffres) > length(dd.m)
                            and dd.l like o.chiffres || '%')
        )
        and not exists (
          select 1 from jsonb_to_recordset(e.exclusions) ex(code text, sur text, motif text, sauf text)
          where lot.code like ex.code || '%' and ex.sur = 'lot'
        )
        and not public.note_lot_exclu_par_texte(e.exclusions, lot.code, p.raw, p.title, a.summary) then 2
        -- Lot général plus large que la fiche (281, 282, 283), sauf exclusion par le texte (chape seule).
        when lot.code = any (e.lots_larges)
          and exists (select 1 from unnest(e.cfc_codes) f(code) where f.code like lot.code || '.%')
          and not public.note_lot_exclu_par_texte(e.exclusions, lot.code, p.raw, p.title, a.summary) then 1
        else 0
      end as rang
    from unnest(p.lots_cfc) with ordinality lot(code, o)
  ) d
  where p.kind = 'appel_offres' and cardinality(p.lots_cfc) > 0
    and not exists (select 1 from unnest(p.lots_cfc) l(code) where left(l.code, 1) <> '2')
) lo on true
cross join lateral (
  select
    a.project_id is not null and a.error is null and a.is_relevant_work is distinct from false
      and a.work_type in ('construction_neuve', 'transformation', 'renovation', 'agrandissement') as batiment
) b
cross join lateral (
  select
    case
      -- 1. Les lots officiels commandent (même sans analyse) : lot du métier 5 (4 avec de l'étanchéité dans le même
      --    marché), lot plus large 3, aucun 1.
      when lo.commandent then case when lo.rang = 2 then 5 when lo.rang = 1 then 3 else 1 end
      -- 2. Sans analyse ou analyse en erreur : pas de note.
      when a.project_id is null or a.error is not null then null
      -- 3. Hors du bâtiment selon l'IA : la note du code, au plus 2.
      when a.is_relevant_work = false then least(coalesce(ia.note, 0), 2)
      -- 4. Le meilleur code de l'IA (métier 5 à 3, voisin 2 ou 1, famille 2), sinon bâtiment 1, sinon 0.
      else greatest(coalesce(ia.note, 0), case when b.batiment then 1 else 0 end)
    end as note,
    case
      when lo.commandent then case when lo.rang = 2 then 'lot_metier'
        when lo.rang = 1 then 'lot_large' else 'lot_autre_metier' end
      when a.project_id is null then 'non_analyse'
      when a.error is not null then 'analyse_en_erreur'
      when a.is_relevant_work = false then case when ia.note is not null then 'hors_batiment_code' else 'hors_batiment' end
      when ia.genre = 'metier' then 'metier_exact'
      when ia.genre = 'voisin' and not (b.batiment and ia.note < 1) then 'metier_voisin'
      when ia.genre = 'famille' then 'famille'
      when b.batiment then 'batiment'
      else 'aucun'
    end as motif,
    -- À note égale : d'abord le nombre de vos métiers trouvés (lots du métier ou codes de la fiche notés), puis la confiance
    -- la plus haute de l'IA pour eux.
    case when lo.commandent then 10 * coalesce(lo.n_lots_metier, 0) + case when lo.rang = 2 then 3 else 0 end
      else 10 * coalesce(ia.n_metiers, 0) + coalesce(ia.rang_metier, 0) end as departage
) n
-- Mentions seulement, la note ne change pas : hors de la zone (cantons, rayon) ; hors des choix (taille, appels d'offres).
cross join lateral (
  select
    nullif(concat_ws(' ; ',
      case when not (p.canton = any (e.cantons)) then 'hors de vos cantons' end,
      case when e.radius_km is not null and e.base_east is not null and e.base_north is not null and p.lv95_east is not null
        and sqrt(power(p.lv95_east - e.base_east, 2) + power(p.lv95_north - e.base_north, 2)) > e.radius_km * 1000 then 'hors de votre rayon' end
    ), '') as hors_zone,
    nullif(concat_ws(' ; ',
      case when a.size is not null and not (a.size = any (e.project_sizes)) then 'taille hors de vos choix' end,
      case when p.kind = 'appel_offres' and not e.wants_public_tenders then 'appel d''offres public' end
    ), '') as hors_choix
) z;

comment on view public.notes_par_entreprise is
  'Note de 0 à 5 de chaque avis pour chaque entreprise active, avec sa raison (barème en tête de la migration 20261115180000).';

revoke all on public.notes_par_entreprise from anon, authenticated, service_role;
grant select on public.notes_par_entreprise to authenticated, service_role;
revoke execute on function public.note_codes_larges() from public, anon;
revoke execute on function public.note_familles() from public, anon;
revoke execute on function public.note_exclusions() from public, anon;
revoke execute on function public.note_lots_larges() from public, anon;
revoke execute on function public.note_lot_exclu_par_texte(jsonb, text, jsonb, text, text) from public, anon;
grant execute on function public.note_codes_larges() to authenticated, service_role;
grant execute on function public.note_familles() to authenticated, service_role;
grant execute on function public.note_exclusions() to authenticated, service_role;
grant execute on function public.note_lots_larges() to authenticated, service_role;
grant execute on function public.note_lot_exclu_par_texte(jsonb, text, jsonb, text, text) to authenticated, service_role;
