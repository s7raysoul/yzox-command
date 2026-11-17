-- Défaire la migration 20261115120000_pertinence_code_exact (v4.0), en une seule transaction : project_matches revient à la règle de la migration
-- 20261029170000_rayon_carte (rapprochement dans les deux sens : une fiche plus précise que l'IA suffit à nouveau), puis la
-- migration est retirée de supabase_migrations.schema_migrations.
--
-- Ordre pour défaire la v4.0 : 20261115180000, puis 20261115170000, puis 20261115160000, puis 20261115150000, puis
-- 20261115140000, puis celle-ci, puis 20261115110000, puis 20261115100000. Aucune migration plus récente ne redéfinit
-- project_matches aujourd'hui (tri_par_entreprise, du lot 11, la lit seulement) ; celle qui le fera un jour portera un
-- numéro postérieur à 20261115180000 et devra ajouter ici son propre garde-fou (« défaites-la d'abord »).
--
-- Comment : en ligne, le fichier entier dans SQL Editor de Supabase, en une seule exécution ; ou par psql, arrêté à la
-- première erreur :
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115120000_pertinence_code_exact.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115120000_pertinence_code_exact.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il remet la même vue et ne change rien.
-- Aucune donnée n'avait été écrite : seule la règle de pertinence revient en arrière (les chantiers concernés redeviennent
-- pertinents à la lecture suivante).

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115120000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115120000') then
    raise exception 'une migration plus récente que 20261115120000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115120000') then
    raise exception '20261115120000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

-- project_matches de la migration 20261029170000_rayon_carte, à l'identique.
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

delete from supabase_migrations.schema_migrations where version = '20261115120000';

commit;
