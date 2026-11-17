-- Défaire la migration 20261117470000_tour_les_bons_d_abord (lot 6), en une seule transaction : tri_ecarter_mal_notes,
-- tri_annuler_gestes, tour_ensembles et tour_empreinte disparaissent ; tour_du_jour reprend sa définition d'avant (trois
-- paramètres, tous les pressés dans lignes et total, pas de mal_notes) ; puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Rien n'est perdu : les écarts déjà faits depuis la carte groupée restent (des décisions « ecarter » ordinaires, au journal
-- des écarts en bloc : ils s'annulent encore par tri_annuler_geste, un geste par entreprise). Ordre : d'abord (la plus
-- récente), puis 20261117460000. Quand : après avoir remis le code d'avant, ou avec lui (le code qui lit mal_notes le trouve
-- absent ; celui qui appelle tri_ecarter_mal_notes reçoit une erreur).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117470000_tour_les_bons_d_abord.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117470000_tour_les_bons_d_abord.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117470000') then
    raise exception 'une migration plus récente que 20261117470000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117470000') then
    raise exception '20261117470000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

drop function if exists public.tri_annuler_gestes(uuid[]);
drop function if exists public.tri_ecarter_mal_notes(uuid[], integer, integer, text);
drop function if exists public.tour_du_jour(uuid[], integer, integer, integer, integer);
drop function if exists public.tour_empreinte(text[]);
drop function if exists public.tour_ensembles(uuid[], integer);

CREATE OR REPLACE FUNCTION public.tour_du_jour(p_companies uuid[] DEFAULT NULL::uuid[], p_jours integer DEFAULT 7, p_limite integer DEFAULT 12)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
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
    -- 20261117420000 : le jour de l'échéance d'abord (celui de la fenêtre), puis la note (la plus haute, sans note en
    -- dernier), puis l'heure de l'échéance, puis la clé : dans une même journée, la meilleure note passe d'abord.
    select d.cle, row_number() over (order by o.jour nulls last, coalesce(-d.note_tri, 1), o.k2, d.cle) as n
    from a_decider d
    cross join lateral (
      select case d.sorte when 'appel_offres' then d.delai_offre_jour when 'enquete' then d.inquiry_end end as jour,
        coalesce(extract(epoch from case d.sorte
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
$function$;

revoke execute on function public.tour_du_jour(uuid[], integer, integer) from public, anon;
grant execute on function public.tour_du_jour(uuid[], integer, integer) to authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261117470000';

commit;
