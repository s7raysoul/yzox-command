-- La raison de la note en mots simples (lot 13, demande du patron du 16.11.2026) : le patron lit la raison à côté de la
-- note ; elle ne parle plus de « code » ni d'« IA », ne cite plus le numéro de métier de la fiche, tient sur une ligne de
-- téléphone (90 caractères au plus, coupée proprement au-delà) et finit par un point.
--
--   - un lot officiel : son numéro et son nom restent (« Lot 224 Couverture : c'est votre métier. ») ;
--   - un métier relevé dans l'avis : la raison écrite par l'analyse, seule, avec une majuscule et un point ; le degré en un
--     mot au début (« Probable : », « Possible : ») seulement quand la raison ne le dit pas et que la note n'est pas 5 ;
--   - travaux voisins, plus larges, bâtiment sans le métier, rien pour le métier, hors bâtiment : une phrase fixe.
--
-- Seul le texte de raison change : la vue est recréée avec les mêmes colonnes et les mêmes règles (note, motif, code,
-- confiance, départage, hors_zone, hors_choix, mention identiques ; la mention, « hors de vos cantons », « hors de votre
-- rayon », « taille hors de vos choix », « appel d'offres public », reste telle quelle). Aucune donnée n'est réécrite.
--
-- Défaire : docs/defaire/20261115210000_raisons_en_clair.sql (avant 20261115200000).

-- Les mots qui disent déjà le degré dans une raison écrite par l'analyse.
create function public.note_raison_degres()
returns text
language sql
immutable
set search_path = ''
as $$
  select '(s[uû]re?s?\M|certain|explicit|probabl|possibl|peut-[eê]tre|[ée]ventuel|pourrai|potentiel|vraisemblabl|sans doute|mentionn|pr[ée]vu|indiqu|confirm)';
$$;

-- La raison écrite par l'analyse, nettoyée : sans parenthèse technique (numéro, CFC, code, IA), sans numéro CFC, sans la
-- ponctuation finale, espaces resserrés ; vide si rien ne reste.
create function public.note_raison_texte(p_texte text)
returns text
language sql
immutable
set search_path = ''
as $$
  select btrim(rtrim(btrim(regexp_replace(regexp_replace(regexp_replace(
    regexp_replace(coalesce(p_texte, ''), '\s*\(relecture du [0-9./ -]+\)', '', 'gi'),
    '\s*\([^()]*(\d|\mCFC\M|\mcode\M|\mIA\M)[^()]*\)', '', 'gi'),
    '\m(CFC|BKP|code)\s*\d+(\.\d+)*\M', '', 'gi'),
    '\s+', ' ', 'g')), ' .;:,'));
$$;

-- Une phrase : « Préfixe : texte. » (texte en minuscule après les deux-points, sauf un sigle ; un deux-points du texte
-- devient une virgule, pour n'en garder qu'un) ou « Texte. » (majuscule), 90 caractères au plus : au-delà, coupée au
-- dernier mot entier, suivie de « … » (sans point).
create function public.note_raison(p_prefixe text, p_texte0 text)
returns text
language sql
immutable
set search_path = ''
as $$
  with x as (
    select case when p_prefixe is null then p_texte0 else regexp_replace(p_texte0, '\s*:\s+', ', ', 'g') end as p_texte
  ),
  t as (
    select case
      when p_prefixe is null then upper(left(btrim(p_texte), 1)) || substr(btrim(p_texte), 2)
      when substr(btrim(p_texte), 2, 1) ~ '[[:lower:]]' then p_prefixe || ' : ' || lower(left(btrim(p_texte), 1)) || substr(btrim(p_texte), 2)
      else p_prefixe || ' : ' || btrim(p_texte)
    end as s
    from x
  )
  select case
    when right(t.s, 1) = '…' and length(t.s) <= 90 then t.s
    when length(t.s) + 1 <= 90 then t.s || '.'
    else rtrim(regexp_replace(left(t.s, 89), '\s+\S*$', ''), ' ,;:.-–') || '…'
  end
  from t;
$$;

-- Une phrase sur un lot officiel : « Lot <numéro et nom><suite>. » ; si elle dépasse 90 caractères, la fin courte
-- (p_suite_courte) remplace la fin ; si elle dépasse encore, c'est le nom du lot qui est raccourci (la fin, « c'est votre
-- métier » ou « à vérifier », reste entière).
create function public.note_raison_lot(p_lot text, p_suite text, p_suite_courte text default null)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when length('Lot ' || p_lot || p_suite) + 1 <= 90 then 'Lot ' || p_lot || p_suite || '.'
    when p_suite_courte is not null and length('Lot ' || p_lot || p_suite_courte) + 1 <= 90 then 'Lot ' || p_lot || p_suite_courte || '.'
    else rtrim(regexp_replace(left('Lot ' || p_lot, 89 - length(coalesce(p_suite_courte, p_suite)) - 1), '\s+\S*$', ''), ' ,;:.-–')
      || '…' || coalesce(p_suite_courte, p_suite) || '.'
  end;
$$;

revoke execute on function public.note_raison_degres() from public, anon;
revoke execute on function public.note_raison_texte(text) from public, anon;
revoke execute on function public.note_raison(text, text) from public, anon;
revoke execute on function public.note_raison_lot(text, text, text) from public, anon;
grant execute on function public.note_raison_degres() to authenticated, service_role;
grant execute on function public.note_raison_texte(text) to authenticated, service_role;
grant execute on function public.note_raison(text, text) to authenticated, service_role;
grant execute on function public.note_raison_lot(text, text, text) to authenticated, service_role;

-- La vue, recréée (create or replace : mêmes colonnes, mêmes droits) ; seule l'expression de raison change.
create or replace view public.notes_par_entreprise with (security_invoker = true) as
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
     -- La fiche a ce code, ou un code plus précis (« 25 » ne vise pas « 258 », qui est un autre métier).
     where exists (select 1 from unnest(c.cfc_codes) f(code) where f.code = ex.fiche or f.code like ex.fiche || '.%')) as exclusions,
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
  -- Lot 13 (20261115210000) : la raison en mots simples, une phrase courte (note_raison : 90 caractères au plus, coupée
  -- proprement). Les lots officiels gardent leur numéro et leur nom ; jamais le numéro de métier de la fiche, ni « IA », ni
  -- « code ».
  case n.motif
    when 'lot_metier' then public.note_raison_lot(lo.lot_clair, ' : c''est votre métier')
    when 'lot_equivalent' then case when n.note > 3
      then public.note_raison_lot(lo.lot_clair, ', pour un bâtiment existant ou des équipements : c''est votre métier',
        ' : c''est votre métier, bâtiment existant ou équipements')
      else public.note_raison_lot(lo.lot_clair, ', pour un bâtiment existant ou des équipements : à vérifier',
        ' : à vérifier, bâtiment existant ou équipements') end
    when 'lot_large' then public.note_raison_lot(lo.lot_clair, ', plus large que votre métier : à vérifier')
    when 'lot_autre_metier' then public.note_raison(null,
      format('Appel d''offres pour %s : %s', case when cardinality(p.lots_cfc) > 1 then 'd''autres lots' else 'un autre lot' end,
        rtrim(rtrim(lo.lots_liste, '…'), '.')) || case when lo.lots_liste like '%…' then '…' else '' end)
    when 'metier_exact' then public.note_raison(
      -- Le degré en un mot, seulement quand la raison ne le dit pas et que la note n'est pas 5 (sûr).
      case when ia.conf = 'haute' or public.note_raison_texte(ia0.raison_brute) ~* public.note_raison_degres() then null
        when ia.conf = 'moyenne' then 'Probable' else 'Possible' end,
      coalesce(nullif(public.note_raison_texte(ia0.raison_brute), ''), 'votre métier est cité dans l''avis'))
    when 'metier_voisin' then public.note_raison('Travaux voisins de votre métier',
      coalesce(nullif(public.note_raison_texte(ia0.raison_brute), ''), 'à vérifier'))
    when 'metier_general' then public.note_raison('Plus large que votre métier',
      coalesce(nullif(public.note_raison_texte(ia0.raison_brute), ''), 'à vérifier'))
    when 'famille' then public.note_raison('Travaux voisins de votre métier',
      coalesce(nullif(public.note_raison_texte(ia0.raison_brute), ''), 'à vérifier'))
    when 'batiment' then 'Bâtiment, sans travaux de votre métier dans l''avis.'
    when 'hors_batiment_code' then 'Pas un chantier de bâtiment, même si votre métier y est cité.'
    when 'hors_batiment' then 'Rien pour votre métier : ce n''est pas un chantier de bâtiment.'
    when 'aucun' then 'Rien pour votre métier dans cet avis.'
    when 'analyse_en_erreur' then 'Avis pas encore lu : la lecture a échoué, à relancer.'
    else 'Avis pas encore lu.'
  end as raison,
  case when n.motif like 'lot%' then lo.lot when n.motif in ('metier_exact', 'metier_general', 'metier_voisin', 'famille', 'hors_batiment_code') then ia.code end as code,
  case when n.motif in ('metier_exact', 'metier_general', 'metier_voisin', 'famille', 'hors_batiment_code') then ia.conf end as confiance,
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
    max(y.note) filter (where y.genre = 'metier') as note_metier,
    count(distinct y.code) filter (where y.genre = 'metier') as n_metiers,
    coalesce(max(y.rang) filter (where y.genre = 'metier'), 0) as rang_metier
  from (
    select x.code, x.conf, x.raison, x.rang, k.genre,
      case k.genre
        when 'metier' then case x.rang when 3 then 5 when 2 then 4 else 3 end
        when 'general' then 3
        when 'voisin' then case x.rang when 3 then 2 else 1 end
        when 'famille' then 2
      end as note
    from jsonb_array_elements(case when a.error is null and jsonb_typeof(a.trades) = 'array' then a.trades else '[]'::jsonb end) t
    cross join lateral (
      select t ->> 'cfc' as code, t ->> 'confidence' as conf,
        -- Sans la mention technique de la relecture par l'IA (« (relecture du 15.11.2026) »).
        regexp_replace(coalesce(t ->> 'reason', ''), '\s*\(relecture du [0-9./ -]+\)', '', 'gi') as raison,
        case t ->> 'confidence' when 'haute' then 3 when 'moyenne' then 2 else 1 end as rang
    ) x
    cross join lateral (
      select case
        when exists (select 1 from unnest(e.cfc_codes) f(code) where f.code = x.code or x.code like f.code || '.%') then 'metier'
        -- Code général (281 Chapes et revêtements de sol, 282 Revêtements de paroi) : comme le lot général, 3.
        when x.code = any (e.lots_larges) and not (x.code = any (e.larges))
          and exists (select 1 from unnest(e.cfc_codes) f(code) where f.code like x.code || '.%') then 'general'
        when x.code = any (e.larges) and exists (select 1 from unnest(e.cfc_codes) f(code) where f.code like x.code || '.%') then 'voisin'
        when exists (select 1 from unnest(e.famille) fam(code) where x.code like fam.code || '%') then 'famille'
      end as genre
    ) k
    where k.genre is not null
      and not exists (
        select 1 from jsonb_to_recordset(e.exclusions) ex(code text, sur text, motif text, sauf text)
        where ex.sur = 'ia' and x.code ~ ex.code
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
-- Lots officiels d'un appel d'offres : dès qu'ils sont renseignés, ils commandent la note. Un lot du groupe 2 se compare
-- tel quel ; un lot des équipements d'exploitation (3xx, qui reprend les subdivisions du groupe 2 : 324 Couverture, 373
-- Menuiserie en bois) ou des adaptations du bâtiment existant (14x : 144 CVC, 145 Sanitaire) se compare par son équivalent
-- du groupe 2 (224, 273, 24, 25), à 3 (« à vérifier ») ; tout autre lot (112 Déconstruction, 421 Jardins) n'est le
-- métier de personne.
left join lateral (
  select
    bool_or(true) as commandent,
    max(d.rang) as rang,
    (array_agg(d.lot order by d.rang desc, d.lot) filter (where d.rang > 0))[1] as lot,
    (array_agg(d.clair order by d.rang desc, d.lot) filter (where d.rang > 0))[1] as lot_clair,
    count(*) filter (where d.rang = 3) as n_lots_metier,
    -- Les lots en clair (« 224.1 Couches d'étanchéité toitures plates »), trois au plus.
    case when count(*) > 3 then string_agg(d.clair, ', ' order by d.o) filter (where d.o <= 3) || '…'
      else string_agg(d.clair, ', ' order by d.o) end as lots_liste
  from (
    select lot.code as lot, lot.o, eq.code2, eq.miroir,
      coalesce((select c.lot from unnest(public.lots_en_clair(p.raw)) c(lot) where c.lot like lot.code || ' %' limit 1), lot.code) as clair,
      case
        when eq.code2 is null then 0
        -- Le lot (ou son équivalent), ou un lot plus précis, d'un code de la fiche (comparés chiffre à chiffre), sauf
        -- exclusion, et sauf s'il est le code exact d'une autre entreprise plus précise : 3 (équivalent : 2).
        when exists (
          select 1 from unnest(e.cfc_codes) f(code)
          cross join lateral (select regexp_replace(f.code, '\D', '', 'g') as m, replace(eq.code2, '.', '') as l) dd
          where length(dd.m) >= 2 and dd.l like dd.m || '%'
            and not exists (select 1 from codes_actifs o where o.id <> e.id and length(o.chiffres) > length(dd.m)
                            and dd.l like o.chiffres || '%')
        )
        and not exists (
          select 1 from jsonb_to_recordset(e.exclusions) ex(code text, sur text, motif text, sauf text)
          where ex.sur = 'lot' and (eq.code2 ~ ex.code or replace(eq.code2, '.', '') ~ replace(ex.code, '\.', ''))
        )
        and not public.note_lot_exclu_par_texte(e.exclusions, eq.code2, lot.code, p.raw, p.title, a.summary) then case when eq.miroir then 2 else 3 end
        -- Lot général plus large que la fiche (281, 282, 283), sauf exclusion par le texte (chape seule) : 1.
        when eq.code2 = any (e.lots_larges)
          and exists (select 1 from unnest(e.cfc_codes) f(code) where f.code like eq.code2 || '.%')
          and not public.note_lot_exclu_par_texte(e.exclusions, eq.code2, lot.code, p.raw, p.title, a.summary) then 1
        else 0
      end as rang
    from unnest(p.lots_cfc) with ordinality lot(code, o)
    cross join lateral (
      select
        case
          when lot.code ~ '^2' then lot.code
          when lot.code ~ '^3[0-9]' then '2' || substr(lot.code, 2)
          when lot.code ~ '^14[0-9]' then '2' || substr(lot.code, 3)
        end as code2,
        lot.code !~ '^2' as miroir
    ) eq
  ) d
  where p.kind = 'appel_offres' and cardinality(p.lots_cfc) > 0
) lo on true
cross join lateral (
  select
    a.project_id is not null and a.error is null and a.is_relevant_work is distinct from false
      and a.work_type in ('construction_neuve', 'transformation', 'renovation', 'agrandissement') as batiment
) b
cross join lateral (
  select
    case
      -- 1. Les lots officiels commandent (même sans analyse) : lot du métier 5, lot équivalent (exploitation,
      --    bâtiment existant) ou lot général plus large 3, aucun 1. Un autre lot du même marché ne retire rien.
      -- Lot équivalent : au moins 3, la note du métier noté par l'IA quand elle est plus haute (exclusions respectées).
      when lo.commandent then case when lo.rang = 3 then 5
        when lo.rang = 2 then greatest(3, case when a.error is null then coalesce(ia.note_metier, 0) else 0 end)
        when lo.rang = 1 then 3
        -- Aucun lot du métier : 1 ; 0 pour des travaux que l'IA juge hors du bâtiment.
        when a.is_relevant_work = false then 0 else 1 end
      -- 2. Sans analyse ou analyse en erreur : pas de note.
      when a.project_id is null or a.error is not null then null
      -- 3. Hors du bâtiment selon l'IA : la note du code, au plus 2.
      when a.is_relevant_work = false then least(coalesce(ia.note, 0), 2)
      -- 4. Le meilleur code de l'IA (métier 5 à 3, voisin 2 ou 1, famille 2), sinon bâtiment 1, sinon 0.
      else greatest(coalesce(ia.note, 0), case when b.batiment then 1 else 0 end)
    end as note,
    case
      when lo.commandent then case when lo.rang = 3 then 'lot_metier' when lo.rang = 2 then 'lot_equivalent'
        when lo.rang = 1 then 'lot_large' else 'lot_autre_metier' end
      when a.project_id is null then 'non_analyse'
      when a.error is not null then 'analyse_en_erreur'
      when a.is_relevant_work = false then case when ia.note is not null then 'hors_batiment_code' else 'hors_batiment' end
      when ia.genre = 'metier' then 'metier_exact'
      when ia.genre = 'general' then 'metier_general'
      when ia.genre = 'voisin' and not (b.batiment and ia.note < 1) then 'metier_voisin'
      when ia.genre = 'famille' then 'famille'
      when b.batiment then 'batiment'
      else 'aucun'
    end as motif,
    -- À note égale : d'abord le nombre de vos métiers trouvés (lots du métier ou codes de la fiche notés), puis la confiance
    -- la plus haute de l'IA pour eux.
    case when lo.commandent then 10 * coalesce(lo.n_lots_metier, 0) + case when lo.rang = 3 then 3 else 0 end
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
