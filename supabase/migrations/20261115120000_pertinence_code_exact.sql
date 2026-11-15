-- Pertinence au code exact (v4.0, décision du patron du 15.11.2026) : un chantier est pertinent pour une entreprise
-- seulement si l'IA a noté un code de sa fiche ou un sous-code (fiche « 24 », IA « 24.1 »). Une fiche plus précise que ce
-- que l'IA a noté ne suffit plus (fiche « 225.4 Revêtements coupe-feu », IA « 225 Étanchéité » : la plâtrerie ne fait pas
-- l'étanchéité des toitures ; fiche « 281.6 Carrelage », IA « 281 Chapes et autres sols » : le carrelage n'a pas besoin
-- de voir les chapes). Quand l'IA connaît le code précis (281.6, 282.4… sont dans sa liste) et note le code parent, elle
-- l'a écarté. Attention : 225.4 et 283 ne sont entrés dans sa liste qu'avec la v4.0 ; les analyses faites avant ne
-- peuvent pas les porter, donc ces deux codes ne rapprochent que les chantiers analysés depuis.
--
-- Seule la condition de rapprochement de la vue change (même colonnes, même ordre, mêmes droits) : la règle n'est écrite
-- nulle part ailleurs. Tout ce qui lit project_matches suit (Tri, rail, Projets, Carte, agenda, récapitulatif, brouillons
-- automatiques). Un chantier qui a un brouillon, un message commun, un devis ou une décision « garder » reste sur le rail :
-- ces lignes ne dépendent pas de la pertinence. Aucune donnée n'est écrite.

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
