-- Lot 6 « Faire le tour » : la lecture rangée par échéance (17.11.2026, demande du designer, formes.md du lot 6).
--
-- tour_du_jour(p_companies, p_jours, p_limite) → jsonb { jour, total, lignes } : les décisions les plus pressées du jour.
--   - Les lignes : celles du rail (chantiers_rail_partiel, la source de chantiers_page) dans les listes a_trier ou
--     offres_a_decider, d'un chantier, encore à décider pour le choix d'entreprises (la règle de Nouveau,
--     nouveaux_par_entreprise, celle des ✕ ✓ : au moins une entreprise du choix — toutes les actives sans choix — a le
--     chantier à trier), dont l'échéance tombe d'ici p_jours (aujourd'hui compris) : le jour du délai d'offre d'un appel
--     d'offres (delai_offre_jour, le jour limite à Zurich), le jour de fin d'enquête d'une mise à l'enquête. Un appel d'offres
--     de offres_a_decider y est toujours.
--   - L'ordre : l'échéance en secondes d'abord (la plus proche ; le calcul de k2 de chantiers_page : l'heure limite de
--     l'offre, la fin de la journée de fin d'enquête, minuit à Zurich le lendemain), puis la note (note_tri, la plus haute
--     d'abord, sans note en dernier), puis la clé.
--   - total : le nombre de lignes retenues, sans plafond ; lignes : les p_limite premières, avec les champs de
--     chantiers_page (lue pour ces seules clés : notes, decisions, entreprises_chantier…) ; p_limite = 0 : le total seul.
--   - Refus : 22023 (fenêtre de 0 à 60 jours, plafond de 0 à 100), comme chantiers_page ; aucun 55000 ni P0002.
--   - Droits : ceux de chantiers_page (l'équipe et la clé de service ; rien pour anon) ; les règles d'accès de l'équipe
--     s'appliquent (security invoker).
--
-- Aucune donnée écrite. Défaire : docs/defaire/20261117350000_tour_du_jour.sql.

create function public.tour_du_jour(p_companies uuid[] default null, p_jours integer default 7, p_limite integer default 12)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_total integer;
  v_cles text[];
  v_page jsonb;
  v_lignes jsonb := '[]'::jsonb;
begin
  if p_jours is null or p_jours not between 0 and 60 then
    raise exception 'tour_du_jour : de 0 à 60 jours' using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 100 then
    raise exception 'tour_du_jour : de 0 à 100 lignes' using errcode = '22023';
  end if;

  with
  -- Les lignes du rail du choix, à trier ou à décider, d'un chantier.
  r as materialized (
    select x.* from public.chantiers_rail_partiel(p_companies, null, null, false, null) x
    where x.project_id is not null and ('a_trier' = any (x.listes) or 'offres_a_decider' = any (x.listes))
  ),
  -- Qui ferment d'ici p_jours (un appel d'offres à décider presse toujours).
  presses as (
    select r.* from r
    where 'offres_a_decider' = any (r.listes)
       or (case r.sorte when 'appel_offres' then r.delai_offre_jour when 'enquete' then r.inquiry_end end)
            between v_jour and v_jour + p_jours
  ),
  -- Encore à décider pour le choix : la règle de Nouveau (nouveaux_par_entreprise), lue une fois pour ces seuls chantiers.
  nouveaux as materialized (
    select distinct n.project_id from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select p.project_id from presses p))
      and (p_companies is null or n.company_id = any (p_companies))
  ),
  a_decider as (
    select p.* from presses p where p.project_id in (select n.project_id from nouveaux n)
  ),
  ordre as (
    select d.cle, row_number() over (order by o.k2, coalesce(-d.note_tri, 1), d.cle) as n
    from a_decider d
    cross join lateral (
      select coalesce(extract(epoch from case d.sorte
        when 'appel_offres' then d.offer_deadline
        when 'enquete' then (d.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
      end), 'Infinity'::numeric) as k2
    ) o
  )
  select count(*)::integer, array_agg(o.cle order by o.n) filter (where o.n <= p_limite)
  into v_total, v_cles
  from ordre o;

  if p_limite > 0 and cardinality(v_cles) > 0 then
    -- Les champs de chantiers_page, pour ces seules clés ; remis dans l'ordre du tour.
    v_page := public.chantiers_page(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles);
    select coalesce(jsonb_agg(l.value order by array_position(v_cles, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles);
  end if;

  return jsonb_build_object('jour', v_jour, 'total', v_total, 'lignes', v_lignes);
end;
$$;
revoke execute on function public.tour_du_jour(uuid[], integer, integer) from public, anon;
grant execute on function public.tour_du_jour(uuid[], integer, integer) to authenticated, service_role;
