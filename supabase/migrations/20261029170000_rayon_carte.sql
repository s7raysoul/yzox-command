-- Rayon d'intervention et carte :
-- - position de base des entreprises (MN95), géocodée par l'application depuis la localité de base (geo.admin.ch) ;
-- - latitude / longitude des projets, colonnes générées depuis les coordonnées MN95 : elles sont remplies d'un coup
--   pour les projets existants et calculées à chaque enregistrement d'une collecte, sans toucher aux données envoyées
--   par les collecteurs (qui ne peuvent pas les écraser) ;
-- - le rapprochement projet × entreprise écarte les projets hors du rayon et signale les communes prioritaires.

alter table public.companies
  add column base_east double precision,
  add column base_north double precision,
  add column base_label text;

-- Formules approchées de swisstopo (MN95 → WGS84), précises au mètre près : largement suffisant pour une carte.
-- Une coordonnée hors de l'emprise suisse (erreur de saisie dans un avis) donne null, comme une position inconnue.
create or replace function public.lv95_to_lat(e double precision, n double precision)
returns double precision
language sql immutable parallel safe
as $$
  select (16.9023892
      + 3.238272 * x
      - 0.270978 * y * y
      - 0.002528 * x * x
      - 0.0447 * y * y * x
      - 0.0140 * x * x * x) * 100 / 36
  from (select (e - 2600000) / 1000000 as y, (n - 1200000) / 1000000 as x) as t
  where e between 2480000 and 2840000 and n between 1070000 and 1300000
$$;

create or replace function public.lv95_to_lon(e double precision, n double precision)
returns double precision
language sql immutable parallel safe
as $$
  select (2.6779094
      + 4.728982 * y
      + 0.791484 * y * x
      + 0.1306 * y * x * x
      - 0.0436 * y * y * y) * 100 / 36
  from (select (e - 2600000) / 1000000 as y, (n - 1200000) / 1000000 as x) as t
  where e between 2480000 and 2840000 and n between 1070000 and 1300000
$$;

-- Nom de commune comparable : minuscules, sans accents ni tirets, sans précision finale entre parenthèses
-- (« Carouge (GE) », « Forel (Lavaux) ») ; les communes prioritaires sont saisies à la main.
create or replace function public.commune_key(value text)
returns text
language sql immutable parallel safe
as $$
  select nullif(btrim(regexp_replace(
    translate(
      regexp_replace(lower(value), '\s*\([^)]*\)\s*$', ''),
      'àâäáãçéèêëíìîïñóòôöõúùûüýÿ''’-',
      'aaaaaceeeeiiiinooooouuuuyy   '
    ),
    '\s+', ' ', 'g'
  )), '')
$$;

revoke execute on function public.lv95_to_lat(double precision, double precision) from public, anon;
revoke execute on function public.lv95_to_lon(double precision, double precision) from public, anon;
revoke execute on function public.commune_key(text) from public, anon;
grant execute on function public.lv95_to_lat(double precision, double precision) to authenticated, service_role;
grant execute on function public.lv95_to_lon(double precision, double precision) to authenticated, service_role;
grant execute on function public.commune_key(text) to authenticated, service_role;

-- Changer ces formules plus tard demande de recréer les colonnes (suppression puis ajout) pour tout recalculer.
alter table public.projects
  add column lat double precision generated always as (public.lv95_to_lat(lv95_east, lv95_north)) stored,
  add column lon double precision generated always as (public.lv95_to_lon(lv95_east, lv95_north)) stored;

-- Même définition qu'avant, plus deux règles :
-- - rayon d'intervention (distance à vol d'oiseau depuis la base) quand le rayon, la base et la position du projet
--   sont connus ; les projets sans coordonnées (simap) ou hors de l'emprise suisse (lat nulle) restent proposés ;
-- - colonne « priority » ajoutée à la fin : le projet est dans une commune prioritaire de l'entreprise.
create or replace view public.project_matches with (security_invoker = true) as
with trade_matches as (
  select
    a.project_id,
    c.id as company_id,
    t ->> 'cfc' as cfc,
    t ->> 'reason' as reason,
    greatest(
      1,
      case t ->> 'confidence' when 'haute' then 3 when 'moyenne' then 2 else 1 end
        - case when (t ->> 'cfc') = any (c.cfc_codes) then 0 else 1 end
    ) as score
  from public.project_analyses a
  join public.projects p on p.id = a.project_id
  cross join lateral jsonb_array_elements(a.trades) as t
  join public.companies c
    on c.is_active
   and exists (
     select 1
     from unnest(c.cfc_codes) as code
     where code = (t ->> 'cfc')
        or (t ->> 'cfc') like code || '.%'
        or code like (t ->> 'cfc') || '.%'
   )
   and p.canton = any (c.cantons)
   and (a.size is null or a.size = any (c.project_sizes))
   and (p.kind <> 'appel_offres' or c.wants_public_tenders)
   and (
     c.radius_km is null
     or c.base_east is null
     or c.base_north is null
     or p.lat is null
     or sqrt(power(p.lv95_east - c.base_east, 2) + power(p.lv95_north - c.base_north, 2)) <= c.radius_km * 1000
   )
  where a.error is null
    and coalesce(a.is_relevant_work, true)
)
select
  m.project_id,
  m.company_id,
  max(m.score) as score,
  (array_agg(m.reason order by m.score desc))[1] as reason,
  array_agg(distinct m.cfc) as matched_cfc,
  p.published_on,
  p.canton,
  p.kind,
  exists (
    select 1
    from public.companies c2
    cross join unnest(c2.communes) as cm
    where c2.id = m.company_id
      and public.commune_key(cm) = public.commune_key(p.commune)
  ) as priority
from trade_matches m
join public.projects p on p.id = m.project_id
group by m.project_id, m.company_id, p.published_on, p.canton, p.kind, p.commune;
