-- Lot 6 « Faire le tour » : les bons d'abord, les mal notés en une carte (décision du patron du 17.11.2026, après le
-- parcours de l'ergonome : près de 200 décisions pressent, le tour en montrait 12, dont des appels d'offres notés 1 sur 5
-- pour toutes les entreprises).
--
-- Une seule règle, en un seul endroit : tour_ensembles(p_companies, p_jours), que lisent tour_du_jour et le geste.
--   - Les pressés : les lignes du rail à trier ou à décider (appels d'offres), d'un chantier, dont l'échéance tombe d'ici
--     p_jours (aujourd'hui compris), un appel d'offres à décider toujours ; encore à décider pour le choix (au moins une
--     entreprise du choix — toutes les actives sans choix — a le chantier à trier : nouveaux_par_entreprise). Inchangé.
--   - Pour chaque pressé, les entreprises du choix qui l'ont à trier et leurs notes (notes_par_entreprise) :
--       « mal_note » : toutes ces entreprises ont une note, et aucune ne dépasse 2 ;
--       « bon »      : sinon (au moins une note de 3 ou plus, ou une entreprise pas encore notée : on ne cache pas ce qui
--                      n'est pas jugé ; sans_note : aucune entreprise notée).
--     Les notes entreprise par entreprise ne sont lues que pour les pressés dont la meilleure note (note_tri) est de 2 ou
--     moins (les seuls qui peuvent être mal notés) ; entreprises et empreinte ne sont rendues que pour les mal notés.
--   - L'ordre de 20261117420000 : le jour de l'échéance, la note (note_tri, la plus haute d'abord, sans note en dernier),
--     l'heure de l'échéance, la clé.
--
-- tour_du_jour(p_companies, p_jours, p_limite, p_decalage, p_limite_mal_notes) → jsonb :
--   { jour, total, lignes, decalage, suite, sans_note, presses, a_trier, offres_a_decider,
--     mal_notes: { total, lignes, empreinte } }
--   - total : les bons (sans plafond) ; lignes : les bons du rang p_decalage + 1 au rang p_decalage + p_limite (les champs
--     de chantiers_page) ; suite : les bons après ces lignes ; sans_note : parmi les bons, ceux qu'aucune entreprise du choix
--     n'a encore notés. presses = total + mal_notes.total.
--   - mal_notes : total (le nombre vrai), lignes (les p_limite_mal_notes premières, mêmes champs), empreinte (ce que le
--     geste compare : tri_ecarter_mal_notes).
--   - a_trier, offres_a_decider : les nombres des listes a_trier et offres_a_decider de chantiers_page (sans note
--     minimale), lus sur les mêmes lignes du rail (la phrase du matin, la fin du tour).
--   - p_limite = 0 : les nombres seuls (l'accueil) ; mal_notes.total dit si le tour a sa carte groupée sans aucun bon.
--   - Refus 22023 : fenêtre de 0 à 60 jours, plafonds de 0 à 100, décalage de 0 à 10 000.
--
-- tri_ecarter_mal_notes(p_companies, p_jours, p_nombre, p_empreinte) → jsonb : « Oui, les écarter » de la carte groupée.
--   Écarte, pour chaque mal noté et chaque entreprise du choix qui l'a à trier, comme l'écart sous une note
--   (tri_ecarter_sous_note) : décision « ecarter » (raison autre, note « Écarté en bloc depuis le tour le … : note de 2 ou
--   moins »), lettres et offres pas parties de l'entreprise écartées (et rendues par l'annulation), la ligne d'avant gardée,
--   un geste par entreprise au journal des écarts en bloc (triage_ecarts_en_bloc, note 3 : « notes sous 3 »). Verrous :
--   les entreprises (le verrou de l'écart sous une note), puis les chantiers (tri_verrouiller) ; l'ensemble relu sous eux
--   doit être celui de la carte : même nombre (p_nombre) et même empreinte, sinon refus public.refuser YZ001 → 409 « La
--   liste a changé : rechargez. » ; rien n'est écrit. Rend { n, paires, gestes, brouillons_ecartes, decided_at }.
-- tri_annuler_gestes(p_gestes) → jsonb : « Annuler » : tri_annuler_geste de chaque geste, dans la même écriture.
--
-- Droits : l'équipe (authenticated) et la clé de service pour les lectures ; l'équipe seule pour les gestes (comme les
-- écarts existants). Aucune donnée écrite par la migration. Défaire : docs/defaire/20261117470000_tour_les_bons_d_abord.sql.

create function public.tour_ensembles(p_companies uuid[] default null, p_jours integer default 7)
returns table (
  cle text, project_id uuid, listes text[], groupe text, rang bigint, note_tri integer, note_max integer,
  sans_note boolean, entreprises uuid[], empreinte text
)
language sql
stable
set search_path = ''
as $$
  with
  jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  -- Les lignes du rail du choix, à trier ou à décider, d'un chantier (les nombres a_trier et offres_a_decider).
  r as materialized (
    select x.* from public.chantiers_rail_partiel(p_companies, null, null, false, null) x
    where x.project_id is not null and ('a_trier' = any (x.listes) or 'offres_a_decider' = any (x.listes))
  ),
  -- Qui ferment d'ici p_jours (un appel d'offres à décider presse toujours).
  presses as materialized (
    select r.* from r cross join jour
    where 'offres_a_decider' = any (r.listes)
       or (case r.sorte when 'appel_offres' then r.delai_offre_jour when 'enquete' then r.inquiry_end end) between jour.j and jour.j + p_jours
  ),
  -- Encore à décider pour le choix (la règle de Nouveau), entreprise par entreprise, avec sa note.
  -- Encore à décider pour le choix (la règle de Nouveau, nouveaux_par_entreprise), pour tous les pressés.
  decide as materialized (
    select distinct n.project_id from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select p.project_id from presses p))
      and (p_companies is null or n.company_id = any (p_companies))
  ),
  -- Les candidats à la carte groupée : la meilleure note du choix (note_tri) est de 2 ou moins. Une note de 3 ou plus, ou
  -- aucune note (pas encore lu par l'IA), fait un bon sans autre lecture.
  candidats as materialized (
    select p.project_id from presses p where p.note_tri <= 2
  ),
  -- Leurs notes, entreprise par entreprise (project_id = any descend dans la vue, comme dans le rail ; une jointure non).
  notes as materialized (
    select x.project_id, x.company_id, x.note from public.notes_par_entreprise x
    where x.project_id = any (array(select c.project_id from candidats c))
  ),
  pour as materialized (
    select n.project_id, n.company_id, max(np.note) as note
    from public.nouveaux_par_entreprise n
    left join notes np on np.project_id = n.project_id and np.company_id = n.company_id
    where n.project_id = any (array(select c.project_id from candidats c))
      and (p_companies is null or n.company_id = any (p_companies))
    group by n.project_id, n.company_id
  ),
  par_chantier as materialized (
    select p.project_id,
      max(p.note) as note_max,
      bool_or(p.note is null) as non_juge,
      array_agg(p.company_id order by p.company_id) as entreprises,
      -- Ce que le geste écrirait : l'entreprise, sa note, ses lettres et offres pas parties (l'empreinte).
      string_agg(p.company_id::text || '=' || coalesce(p.note::text, '') || '=' || coalesce((
        select string_agg(od.id::text, ',' order by od.id) from public.offer_drafts od
        where od.project_id = p.project_id and od.company_id = p.company_id and od.status in ('brouillon', 'pret') and od.depose_le is null), ''),
        ';' order by p.company_id) as part
    from pour p
    group by p.project_id
  ),
  a_decider as (
    select d.*, coalesce(pc.note_max, d.note_tri) as note_max, pc.entreprises, pc.part,
      case when d.note_tri <= 2 and pc.note_max <= 2 and not pc.non_juge then 'mal_note' else 'bon' end as groupe
    from presses d
    left join par_chantier pc on pc.project_id = d.project_id
    where d.project_id in (select x.project_id from decide x)
  ),
  ordre as (
    select d.cle, row_number() over (order by o.jour nulls last, coalesce(-d.note_tri, 1), o.k2, d.cle) as rang
    from a_decider d
    cross join lateral (
      select
        case d.sorte when 'appel_offres' then d.delai_offre_jour when 'enquete' then d.inquiry_end end as jour,
        coalesce(extract(epoch from case d.sorte
          when 'appel_offres' then d.offer_deadline
          when 'enquete' then (d.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
        end), 'Infinity'::numeric) as k2
    ) o
  )
  select r.cle, r.project_id, r.listes, d.groupe, o.rang, r.note_tri, d.note_max, r.note_tri is null, d.entreprises,
    case when d.groupe = 'mal_note' then d.project_id::text || ':' || d.part end
  from r
  left join a_decider d on d.cle = r.cle
  left join ordre o on o.cle = r.cle;
$$;
revoke execute on function public.tour_ensembles(uuid[], integer) from public, anon;
grant execute on function public.tour_ensembles(uuid[], integer) to authenticated, service_role;

-- L'empreinte d'un ensemble (ses parts, dans l'ordre des chantiers) : la même pour la carte et pour le geste.
create function public.tour_empreinte(p_parts text[])
returns text
language sql
immutable
set search_path = ''
as $$
  select md5(coalesce((select string_agg(x, '|' order by x) from unnest(p_parts) x), ''));
$$;
revoke execute on function public.tour_empreinte(text[]) from public, anon;
grant execute on function public.tour_empreinte(text[]) to authenticated, service_role;

drop function public.tour_du_jour(uuid[], integer, integer);
create function public.tour_du_jour(
  p_companies uuid[] default null, p_jours integer default 7, p_limite integer default 12, p_decalage integer default 0,
  p_limite_mal_notes integer default 50
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_bons integer;
  v_mal integer;
  v_sans_note integer;
  v_a_trier integer;
  v_offres integer;
  v_empreinte text;
  v_cles text[];
  v_cles_mal text[];
  v_page jsonb;
  v_lignes jsonb := '[]'::jsonb;
  v_lignes_mal jsonb := '[]'::jsonb;
begin
  if p_jours is null or p_jours not between 0 and 60 then
    raise exception 'tour_du_jour : de 0 à 60 jours' using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 100 then
    raise exception 'tour_du_jour : de 0 à 100 lignes' using errcode = '22023';
  end if;
  if p_limite_mal_notes is null or p_limite_mal_notes not between 0 and 100 then
    raise exception 'tour_du_jour : de 0 à 100 lignes mal notées' using errcode = '22023';
  end if;
  if p_decalage is null or p_decalage not between 0 and 10000 then
    raise exception 'tour_du_jour : un décalage de 0 à 10 000' using errcode = '22023';
  end if;

  with
  e as materialized (select * from public.tour_ensembles(p_companies, p_jours)),
  o as (
    select e.cle, e.groupe, e.sans_note, e.empreinte, row_number() over (partition by e.groupe order by e.rang) as n
    from e where e.groupe is not null
  )
  select
    (select count(*) from o where o.groupe = 'bon')::integer,
    (select count(*) from o where o.groupe = 'mal_note')::integer,
    (select count(*) from o where o.groupe = 'bon' and o.sans_note)::integer,
    (select count(*) from e where 'a_trier' = any (e.listes))::integer,
    (select count(*) from e where 'offres_a_decider' = any (e.listes))::integer,
    (select public.tour_empreinte(coalesce(array_agg(o.empreinte), '{}')) from o where o.groupe = 'mal_note'),
    (select array_agg(o.cle order by o.n) from o where o.groupe = 'bon' and o.n > p_decalage and o.n <= p_decalage + p_limite),
    (select array_agg(o.cle order by o.n) from o where o.groupe = 'mal_note' and o.n <= p_limite_mal_notes)
  into v_bons, v_mal, v_sans_note, v_a_trier, v_offres, v_empreinte, v_cles, v_cles_mal;

  -- Les champs de chantiers_page (cent clés au plus par lecture), pour les seules clés montrées ; remis dans l'ordre du tour.
  if p_limite > 0 and coalesce(cardinality(v_cles), 0) > 0 then
    v_page := public.chantiers_page(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles);
    select coalesce(jsonb_agg(l.value order by array_position(v_cles, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles);
  end if;
  if p_limite > 0 and coalesce(cardinality(v_cles_mal), 0) > 0 then
    v_page := public.chantiers_page(p_companies => p_companies, p_limite => 100, p_chiffres => false, p_cles => v_cles_mal);
    select coalesce(jsonb_agg(l.value order by array_position(v_cles_mal, l.value ->> 'cle')), '[]'::jsonb)
    into v_lignes_mal
    from jsonb_array_elements(v_page -> 'lignes') l
    where l.value ->> 'cle' = any (v_cles_mal);
  end if;

  return jsonb_build_object(
    'jour', v_jour,
    'total', v_bons,
    'lignes', v_lignes,
    'decalage', p_decalage,
    'suite', greatest(v_bons - p_decalage - jsonb_array_length(v_lignes), 0),
    'sans_note', v_sans_note,
    'presses', v_bons + v_mal,
    'a_trier', v_a_trier,
    'offres_a_decider', v_offres,
    'mal_notes', jsonb_build_object('total', v_mal, 'lignes', v_lignes_mal, 'empreinte', v_empreinte));
end;
$$;
revoke execute on function public.tour_du_jour(uuid[], integer, integer, integer, integer) from public, anon;
grant execute on function public.tour_du_jour(uuid[], integer, integer, integer, integer) to authenticated, service_role;

create function public.tri_ecarter_mal_notes(p_companies uuid[], p_jours integer, p_nombre integer, p_empreinte text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Zurich')::date;
  v_at timestamptz := now();
  v_trace text;
  v_entreprises uuid[];
  v_c uuid;
  v_p uuid;
  v_cibles uuid[];
  v_n integer;
  v_empreinte text;
  v_geste uuid;
  v_k integer;
  v_mis integer;
  v_paires integer := 0;
  v_brouillons integer := 0;
  v_gestes uuid[] := '{}';
  v_set jsonb;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_jours is null or p_jours not between 0 and 60 then
    raise exception 'tri_ecarter_mal_notes : de 0 à 60 jours' using errcode = '22023';
  end if;
  if p_nombre is null or p_nombre < 1 then
    raise exception 'tri_ecarter_mal_notes : le nombre annoncé sur la carte' using errcode = '22023';
  end if;
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{32}$' then
    raise exception 'tri_ecarter_mal_notes : l''empreinte de la carte (tour_du_jour, mal_notes.empreinte)' using errcode = '22023';
  end if;
  v_trace := 'Écarté en bloc depuis le tour le ' || to_char(v_today, 'DD.MM.YYYY') || ' : note de 2 ou moins';

  -- Les verrous des entreprises (celui de l'écart sous une note), dans l'ordre : le choix, ou toutes les actives.
  v_entreprises := array(select c.id from public.companies c
                         where c.is_active and (p_companies is null or c.id = any (p_companies)) order by c.id);
  foreach v_c in array v_entreprises loop
    perform pg_advisory_xact_lock(hashtextextended('tri-entreprise:' || v_c::text, 0));
  end loop;
  -- L'ensemble lu, les verrous des chantiers, puis l'ensemble relu sous eux : c'est lui qui est comparé et écrit.
  perform public.tri_verrouiller(coalesce(array(select e.project_id from public.tour_ensembles(p_companies, p_jours) e
                                                 where e.groupe = 'mal_note'), '{}'));
  select count(*)::integer, public.tour_empreinte(coalesce(array_agg(e.empreinte), '{}')), array_agg(e.project_id order by e.project_id),
    coalesce(jsonb_agg(jsonb_build_object('p', e.project_id, 'e', to_jsonb(e.entreprises)) order by e.project_id), '[]'::jsonb)
  into v_n, v_empreinte, v_cibles, v_set
  from public.tour_ensembles(p_companies, p_jours) e
  where e.groupe = 'mal_note';
  if v_n <> p_nombre or v_empreinte <> p_empreinte then
    perform public.refuser('YZ001', 'La liste a changé : rechargez.', 409);
  end if;

  -- Un geste par entreprise (le journal des écarts en bloc en garde un par entreprise), comme tri_ecarter_sous_note.
  for v_c in select distinct (x.c)::uuid from jsonb_array_elements(v_set) t cross join jsonb_array_elements_text(t -> 'e') x(c) order by 1 loop
    v_geste := gen_random_uuid();
    with
    cibles as (select (t ->> 'p')::uuid as project_id from jsonb_array_elements(v_set) t where (t -> 'e') ? v_c::text),
    av as (
      select od.id, od.project_id, od.status, od.updated_at
      from public.offer_drafts od
      where od.project_id in (select c.project_id from cibles c) and od.company_id = v_c and od.status in ('brouillon', 'pret') and od.depose_le is null
      for update
    ),
    mis as (
      update public.offer_drafts od set status = 'ignore' from av where od.id = av.id
      returning av.id, av.project_id, av.status, av.updated_at, od.updated_at as ecart_le
    ),
    par_chantier as (
      select m.project_id,
        jsonb_agg(jsonb_build_object('id', m.id, 'status', m.status, 'updated_at', m.updated_at, 'ecart_le', m.ecart_le) order by m.id) as brouillons,
        count(*) as n
      from mis m
      group by m.project_id
    ),
    prev as (
      select l.* from public.project_company_triage l
      where l.project_id in (select c.project_id from cibles c) and l.company_id = v_c
      for update
    ),
    ecrites as (
      insert into public.project_company_triage as l (
        project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
        geste, geste_n, origine, avant, brouillons, decided_by, decided_at
      )
      select c.project_id, v_c, 'ecarter', 'autre', v_trace, null, false, null, null, v_geste,
        (select count(*) from cibles)::integer, 'entreprise',
        case when pv.id is not null then to_jsonb(pv) || jsonb_build_object('avant', pv.avant - 'avant') end,
        coalesce(pc.brouillons, '[]'::jsonb), (select auth.uid()), v_at
      from cibles c
      left join prev pv on pv.project_id = c.project_id
      left join par_chantier pc on pc.project_id = c.project_id
      on conflict (project_id, company_id) do update set
        decision = excluded.decision, reason = excluded.reason, note = excluded.note, snooze_until = excluded.snooze_until,
        snooze_until_permit = excluded.snooze_until_permit, liasse = null, liasse_regle = null, geste = excluded.geste,
        geste_n = excluded.geste_n, origine = excluded.origine, avant = excluded.avant, brouillons = excluded.brouillons,
        decided_by = excluded.decided_by, decided_at = excluded.decided_at
      returning 1
    )
    select (select coalesce(sum(pc.n), 0) from par_chantier pc)::int, (select count(*) from ecrites)::int
    into v_mis, v_k;
    if v_k > 0 then
      insert into public.triage_ecarts_en_bloc (geste, company_id, note, n, decided_at, decided_by)
      values (v_geste, v_c, 3, v_k, v_at, (select auth.uid()));
      v_gestes := v_gestes || v_geste;
    end if;
    v_paires := v_paires + v_k;
    v_brouillons := v_brouillons + v_mis;
  end loop;

  foreach v_p in array coalesce(v_cibles, '{}') loop
    perform public.tri_resumer(v_p);
  end loop;

  return jsonb_build_object('n', v_n, 'paires', v_paires, 'gestes', to_jsonb(v_gestes), 'brouillons_ecartes', v_brouillons,
    'decided_at', v_at);
end;
$$;
revoke execute on function public.tri_ecarter_mal_notes(uuid[], integer, integer, text) from public, anon, service_role;
grant execute on function public.tri_ecarter_mal_notes(uuid[], integer, integer, text) to authenticated;

create function public.tri_annuler_gestes(p_gestes uuid[])
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_g uuid;
  v_r jsonb;
  v_n integer := 0;
  v_rendus integer := 0;
  v_chantiers jsonb := '[]'::jsonb;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_gestes is null or cardinality(p_gestes) not between 1 and 50 then
    raise exception 'tri_annuler_gestes : de 1 à 50 gestes' using errcode = '22023';
  end if;
  for v_g in select distinct g from unnest(p_gestes) g where g is not null order by 1 loop
    v_r := public.tri_annuler_geste(v_g);
    v_n := v_n + coalesce((v_r ->> 'n')::integer, 0);
    v_rendus := v_rendus + coalesce((v_r ->> 'brouillons_rendus')::integer, 0);
    v_chantiers := v_chantiers || coalesce(v_r -> 'chantiers', '[]'::jsonb);
  end loop;
  return jsonb_build_object('n', v_n, 'brouillons_rendus', v_rendus,
    'chantiers', (select coalesce(jsonb_agg(distinct x), '[]'::jsonb) from jsonb_array_elements(v_chantiers) x));
end;
$$;
revoke execute on function public.tri_annuler_gestes(uuid[]) from public, anon, service_role;
grant execute on function public.tri_annuler_gestes(uuid[]) to authenticated;
