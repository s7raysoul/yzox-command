-- Le revenu juste (relecture de 20261115270000) : une seule règle pour dire qu'une entreprise a un chantier à trier.
--
--   - bloquant : « revenu » (decisions[].revenu, entreprises_chantier) et « sans décision en vigueur » (tri_decider,
--     p_sans_ecraser) suivaient leur propre règle (la date et le permis) ; la vue nouveaux_par_entreprise demande aussi
--     un délai encore ouvert (sauf permis délivré ou report « sans contact »), et ni lettre partie, ni message commun, ni
--     devis. Un report échu après la fin de l'enquête était dit revenu alors que l'avis restait « plus tard ». Il n'y a plus
--     qu'une règle, celle de la vue (tri_a_trier) ; tri_report_echu et les copies écrites en ligne disparaissent ;
--   - tri_decider : le « même geste redemandé » se juge sur toute la liste visée, avant de laisser celles qui ont décidé
--     (un rejeu sans écraser rend le geste d'origine, ses ecrites et ses laissees) ; un report revenu redemandé est un
--     nouveau geste ;
--   - chantiers_page : la clé de suite porte l'empreinte de la liste, des entreprises et des filtres (une clé d'une autre
--     liste : 22023) ; ses conversions sont rattrapées (une clé forgée rend 22023, jamais 22003) ;
--   - tri_decider(…, p_attendu) : la décision que l'écran a lue pour chaque entreprise visée ; si celle en vigueur, sous les
--     verrous, est autre, rien n'est écrit (YZ002, « Cette entreprise a décidé entre-temps : rechargez. ») ;
--   - tri_ecarts_en_bloc lit un journal (triage_ecarts_en_bloc, tenu par tri_ecarter_sous_note) au lieu de reconnaître un
--     écart en bloc au texte de sa précision.
--
-- Nouvelles : tri_a_trier(uuid, uuid), table triage_ecarts_en_bloc (reprend les écarts en bloc déjà faits : 0 en local).
-- Retirée : tri_report_echu. tri_decider prend p_attendu (à la fin, avec un défaut : les appels d'avant restent valables) ;
-- mêmes signatures pour chantiers_page, tri_ecarter_sous_note, tri_ecarts_en_bloc.
--
-- Défaire : docs/defaire/20261115280000_revenu_juste.sql (avant 20261115270000).

-- ---------------------------------------------------------------------------------------------------------------------
-- La règle unique : à trier au sens de Nouveau

-- Une entreprise a ce chantier à trier : elle est dans Nouveau pour lui (nouveaux_par_entreprise : rien de décidé pour elle,
-- ou un « plus tard » revenu ; délai encore ouvert, sauf permis délivré ou report « sans contact » échu ; ni lettre partie,
-- ni message commun, ni devis). C'est la seule règle : un « plus tard » est revenu quand l'entreprise est à trier ; une
-- décision est en vigueur quand elle ne l'est pas.
create function public.tri_a_trier(p_project_id uuid, p_company_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from public.nouveaux_par_entreprise n where n.project_id = p_project_id and n.company_id = p_company_id);
$$;

revoke execute on function public.tri_a_trier(uuid, uuid) from public, anon;
grant execute on function public.tri_a_trier(uuid, uuid) to authenticated, service_role;

drop function public.tri_report_echu(uuid, text, date, boolean);

-- ---------------------------------------------------------------------------------------------------------------------
-- tri_decider : le même geste jugé sur toute la liste ; sans écraser, la règle unique ; p_attendu

drop function public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean);

CREATE FUNCTION public.tri_decider(p_project_id uuid, p_company_ids uuid[], p_decision text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_snooze_until date DEFAULT NULL::date, p_snooze_permit boolean DEFAULT false, p_sans_ecraser boolean DEFAULT false, p_attendu jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Europe/Zurich')::date;
  v_geste uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_ids uuid[];
  v_source text;
  v_note text := nullif(btrim(p_note), '');
  v_cid uuid;
  v_prev public.project_company_triage;
  v_ch public.project_company_triage;
  v_brouillons jsonb;
  v_lignes jsonb := '[]'::jsonb;
  v_meme uuid;
  v_laissees uuid[] := '{}'::uuid[];
  v_ecrites_avant uuid[];
  v_ecarts jsonb;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('garder', 'ecarter', 'plus_tard') then
    raise exception 'décision inconnue : %', coalesce(p_decision, 'nulle') using errcode = '22023';
  end if;
  select array_agg(distinct x order by x) into v_ids from unnest(p_company_ids) as x where x is not null;
  if coalesce(cardinality(v_ids), 0) = 0 or cardinality(v_ids) > 20 then
    raise exception 'de 1 à 20 entreprises par geste' using errcode = '22023';
  end if;
  if (select count(*) from public.companies c where c.id = any (v_ids)) <> cardinality(v_ids) then
    raise exception 'entreprise introuvable' using errcode = 'P0002';
  end if;
  -- Rien à décider pour une entreprise désactivée (le rail ne lui montre rien à faire) ; ses lignes d'avant restent.
  if exists (select 1 from public.companies c where c.id = any (v_ids) and not c.is_active) then
    raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
  end if;
  -- 20261115280000 : p_attendu, la décision que l'écran a lue pour chaque entreprise visée (garder, ecarter, plus_tard ; nul :
  -- aucune, un « plus tard » revenu compris), et rien d'autre.
  if p_attendu is not null and (
      jsonb_typeof(p_attendu) <> 'object'
      or exists (select 1 from jsonb_each(p_attendu) e
                 where e.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                   or not (jsonb_typeof(e.value) = 'null'
                     or (jsonb_typeof(e.value) = 'string' and e.value #>> '{}' in ('garder', 'ecarter', 'plus_tard'))))
      or (select count(*) from jsonb_object_keys(p_attendu)) <> cardinality(v_ids)
      or exists (select 1 from unnest(v_ids) as x where not p_attendu ? x::text)) then
    raise exception 'p_attendu : la décision lue pour chaque entreprise visée (garder, ecarter, plus_tard ou nulle), et rien d''autre'
      using errcode = '22023';
  end if;
  select p.source into v_source from public.projects p where p.id = p_project_id;
  if not found then
    raise exception 'chantier introuvable' using errcode = 'P0002';
  end if;
  if p_decision = 'ecarter' then
    if p_reason is null or p_reason not in ('trop_petit', 'trop_loin', 'pas_notre_metier', 'deja_attribue', 'carnet_plein', 'delai_trop_court', 'autre') then
      raise exception 'écarter demande un motif' using errcode = '22023';
    end if;
    if char_length(v_note) > 500 then
      raise exception 'précision trop longue (500 caractères au plus)' using errcode = '22023';
    end if;
  elsif p_reason is not null or v_note is not null then
    raise exception 'motif et précision ne vont qu''avec écarter' using errcode = '22023';
  end if;
  if p_decision = 'plus_tard' then
    if coalesce(p_snooze_permit, false) then
      if p_snooze_until is not null then
        raise exception 'plus tard : une date ou le permis, pas les deux' using errcode = '22023';
      end if;
      if v_source is distinct from 'vd_camac' then
        raise exception 'le report au permis délivré n''existe que pour Vaud' using errcode = '22023';
      end if;
    elsif p_snooze_until is null or p_snooze_until not between v_today + 1 and v_today + 180 then
      raise exception 'plus tard : une date de demain à 180 jours' using errcode = '22023';
    end if;
  elsif p_snooze_until is not null or coalesce(p_snooze_permit, false) then
    raise exception 'une date de report ne va qu''avec plus tard' using errcode = '22023';
  end if;

  perform public.tri_verrouiller(array[p_project_id]);

  -- Le même geste redemandé à la suite (double clic, nouvelle tentative) : rendu tel quel, sans rien réécrire. 20261115280000 :
  -- jugé sur la liste complète des entreprises visées, avant de laisser celles qui ont décidé (sans écraser, le geste d'origine
  -- a pu en laisser : elles sont rendues dans laissees) ; un « plus tard » revenu redemandé est un nouveau geste.
  select g.geste, g.ids into v_meme, v_ecrites_avant
  from (
    select l.geste, array_agg(l.company_id order by l.company_id) as ids
    from public.project_company_triage l
    where l.project_id = p_project_id and l.company_id = any (v_ids)
      and l.origine = 'entreprise' and l.liasse is null
      and l.decision = p_decision and l.reason is not distinct from p_reason
      and l.note is not distinct from case when p_decision = 'ecarter' then v_note end
      and l.snooze_until is not distinct from p_snooze_until and l.snooze_until_permit = coalesce(p_snooze_permit, false)
      and not public.tri_a_trier(p_project_id, l.company_id)
    group by l.geste
    having count(*) = max(l.geste_n)
      and count(*) = (select count(*) from public.project_company_triage x where x.geste = l.geste)
  ) g
  where case
    when p_sans_ecraser then not exists (select 1 from unnest(v_ids) as y where not (y = any (g.ids)) and public.tri_a_trier(p_project_id, y))
    else cardinality(g.ids) = cardinality(v_ids)
  end
  order by cardinality(g.ids) desc, g.geste
  limit 1;
  if v_meme is not null then
    return jsonb_build_object(
      'geste', v_meme,
      'decided_at', (select max(l.decided_at) from public.project_company_triage l where l.geste = v_meme),
      'inchange', true,
      'ecrites', to_jsonb(v_ecrites_avant),
      'laissees', to_jsonb(coalesce(array(select y from unnest(v_ids) as y where not (y = any (v_ecrites_avant)) order by y), '{}'::uuid[])),
      'lignes', (
        select jsonb_agg(jsonb_build_object(
          'company_id', l.company_id, 'decision', l.decision,
          'avant', case when l.avant is not null then jsonb_build_object('pour', 'entreprise', 'decision', l.avant ->> 'decision',
            'decided_by', l.avant -> 'decided_by', 'decided_at', l.avant -> 'decided_at') end,
          'brouillons_ecartes', jsonb_array_length(l.brouillons)) order by l.company_id)
        from public.project_company_triage l where l.geste = v_meme));
  end if;

  -- « Pour celles qui n'ont pas décidé » (p_sans_ecraser) : sous les verrous, seules les entreprises visées qui ont ce
  -- chantier à trier (tri_a_trier) sont écrites ; les autres (décision en vigueur, ou hors de Nouveau pour elles : délai
  -- fermé, lettre partie, message commun, devis) sont laissées.
  if p_sans_ecraser then
    select coalesce(array_agg(x order by x) filter (where public.tri_a_trier(p_project_id, x)), '{}'::uuid[]),
      coalesce(array_agg(x order by x) filter (where not public.tri_a_trier(p_project_id, x)), '{}'::uuid[])
    into v_ids, v_laissees
    from unnest(v_ids) as x;
    if cardinality(v_ids) = 0 then
      return jsonb_build_object('geste', null, 'decided_at', null, 'inchange', true, 'lignes', '[]'::jsonb,
        'ecrites', '[]'::jsonb, 'laissees', to_jsonb(v_laissees));
    end if;
  end if;

  -- p_attendu : sous les verrous, la décision en vigueur de chaque entreprise qui va être écrite (avec p_sans_ecraser :
  -- seulement celles qui ne sont pas laissées) doit être celle que l'écran a lue ; nulle quand elle a le chantier à trier
  -- (rien de décidé, ou un « plus tard » revenu), sinon sa décision (la sienne ou celle de tout le chantier qui vaut pour
  -- elle). Une seule différence : rien n'est écrit, refus YZ002 (le détail dit lesquelles, attendu et en vigueur).
  if p_attendu is not null then
    select coalesce(jsonb_agg(jsonb_build_object('entreprise', x, 'attendu', p_attendu ->> x::text, 'en_vigueur', e.decision)
      order by x), '[]'::jsonb)
    into v_ecarts
    from unnest(v_ids) as x
    cross join lateral (
      select case when public.tri_a_trier(p_project_id, x) then null
        else (select t.decision from public.tri_decision_de(p_project_id, x) t) end as decision
    ) e
    where e.decision is distinct from (p_attendu ->> x::text);
    if jsonb_array_length(v_ecarts) > 0 then
      raise exception 'Cette entreprise a décidé entre-temps : rechargez.' using errcode = 'YZ002', detail = v_ecarts::text;
    end if;
  end if;

  select * into v_ch from public.project_company_triage l where l.project_id = p_project_id and l.company_id is null;

  foreach v_cid in array v_ids loop
    v_prev := null;
    select * into v_prev from public.project_company_triage l
    where l.project_id = p_project_id and l.company_id = v_cid
    for update;

    v_brouillons := '[]'::jsonb;
    if p_decision = 'ecarter' then
      with avant as (
        select od.id, od.status, od.updated_at from public.offer_drafts od
        where od.project_id = p_project_id and od.company_id = v_cid and od.status in ('brouillon', 'pret')
        for update
      ),
      mis as (
        update public.offer_drafts od set status = 'ignore' from avant a where od.id = a.id
        returning a.id, a.status, a.updated_at
      )
      select coalesce(jsonb_agg(jsonb_build_object('id', mis.id, 'status', mis.status, 'updated_at', mis.updated_at) order by mis.id), '[]'::jsonb)
      into v_brouillons from mis;
    end if;

    insert into public.project_company_triage as l (
      project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
      geste, geste_n, origine, avant, brouillons, decided_by, decided_at
    )
    values (
      p_project_id, v_cid, p_decision, p_reason, case when p_decision = 'ecarter' then v_note end, p_snooze_until,
      coalesce(p_snooze_permit, false), null, null, v_geste, cardinality(v_ids), 'entreprise',
      -- La ligne d'avant de l'entreprise, avec sa propre annulation sur un seul niveau (comme previousUndo de l'ancien
      -- Tri). Sans ligne à elle, rien : l'annulation la rend à la ligne pour tout le chantier.
      case when v_prev.id is not null then to_jsonb(v_prev) || jsonb_build_object('avant', v_prev.avant - 'avant') end,
      v_brouillons, (select auth.uid()), v_at
    )
    on conflict (project_id, company_id) do update set
      decision = excluded.decision, reason = excluded.reason, note = excluded.note, snooze_until = excluded.snooze_until,
      snooze_until_permit = excluded.snooze_until_permit, liasse = null, liasse_regle = null, geste = excluded.geste,
      geste_n = excluded.geste_n, origine = excluded.origine, avant = excluded.avant, brouillons = excluded.brouillons,
      decided_by = excluded.decided_by, decided_at = excluded.decided_at;

    v_lignes := v_lignes || jsonb_build_array(jsonb_build_object(
      'company_id', v_cid,
      'decision', p_decision,
      'avant', case
        when v_prev.id is not null then jsonb_build_object(
          'pour', 'entreprise', 'decision', v_prev.decision, 'decided_by', v_prev.decided_by, 'decided_at', v_prev.decided_at)
        when v_ch.id is not null then jsonb_build_object(
          'pour', 'chantier',
          'decision', case when v_ch.decision = 'garder' and cardinality(v_ch.cochees) > 0 and not (v_cid = any (v_ch.cochees))
            then 'non_retenue' else v_ch.decision end,
          'decided_by', v_ch.decided_by, 'decided_at', v_ch.decided_at)
      end,
      'brouillons_ecartes', jsonb_array_length(v_brouillons)
    ));
  end loop;

  perform public.tri_resumer(p_project_id);

  return jsonb_build_object('geste', v_geste, 'decided_at', v_at, 'inchange', false, 'lignes', v_lignes,
    'ecrites', to_jsonb(v_ids), 'laissees', to_jsonb(v_laissees));
end;
$function$;

revoke execute on function public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb) from public, anon, service_role;
grant execute on function public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
-- Le journal des écarts en bloc

-- Le journal des écarts en bloc (tri_ecarter_sous_note) : la marque sûre d'un geste en bloc, avec son seuil et son nombre
-- d'avis d'origine. tri_ecarts_en_bloc le lit ; seule tri_ecarter_sous_note y écrit (droits du propriétaire).
create table public.triage_ecarts_en_bloc (
  geste uuid primary key,
  company_id uuid not null references public.companies (id) on delete cascade,
  note integer not null check (note between 1 and 5),
  n integer not null check (n > 0),
  decided_at timestamptz not null default now(),
  decided_by uuid references auth.users (id) on delete set null
);
create index triage_ecarts_en_bloc_quand on public.triage_ecarts_en_bloc (decided_at desc);
alter table public.triage_ecarts_en_bloc enable row level security;
create policy "Équipe : lecture des écarts en bloc" on public.triage_ecarts_en_bloc
  for select to authenticated using ((select public.is_team_member()));
revoke all on public.triage_ecarts_en_bloc from anon;
revoke insert, update, delete, truncate on public.triage_ecarts_en_bloc from authenticated;

-- Les écarts en bloc déjà faits (20261115260000 à 20261115270000), reconnus à leur trace : repris une fois.
insert into public.triage_ecarts_en_bloc (geste, company_id, note, n, decided_at, decided_by)
select l.geste, min(l.company_id::text)::uuid, min((regexp_match(l.note, ' : notes sous ([1-5])$'))[1]::integer), max(l.geste_n),
  min(l.decided_at), case when exists (select 1 from auth.users u where u.id = min(l.decided_by::text)::uuid) then min(l.decided_by::text)::uuid end
from public.project_company_triage l
where l.company_id is not null and l.decision = 'ecarter' and l.origine = 'entreprise' and l.liasse is null
  and l.note ~ '^Écarté en bloc le [0-9]{2}\.[0-9]{2}\.[0-9]{4} : notes sous [1-5]$'
group by l.geste
on conflict (geste) do nothing;

CREATE OR REPLACE FUNCTION public.tri_ecarter_sous_note(p_entreprise uuid, p_note integer, p_empreinte text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Europe/Zurich')::date;
  v_geste uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_trace text;
  v_cibles uuid[];
  v_notes integer[];
  v_brouillons text[];
  v_n integer;
  v_mis integer;
  v_par_note jsonb;
  v_p uuid;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_entreprise is null then
    raise exception 'une entreprise' using errcode = '22023';
  end if;
  if p_note is null or p_note not between 1 and 5 then
    raise exception 'écarter sous une note de 1 à 5' using errcode = '22023';
  end if;
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{32}$' then
    raise exception 'l''empreinte du compte annoncé est obligatoire (tri_compter_sous_note)' using errcode = '22023';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_entreprise) then
    raise exception 'entreprise introuvable' using errcode = 'P0002';
  end if;
  if not (select c.is_active from public.companies c where c.id = p_entreprise) then
    raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
  end if;
  v_trace := 'Écarté en bloc le ' || to_char(v_today, 'DD.MM.YYYY') || ' : notes sous ' || p_note;

  -- Un verrou pour l'entreprise, puis l'ensemble lu et comparé à ce qui a été annoncé.
  perform pg_advisory_xact_lock(hashtextextended('tri-entreprise:' || p_entreprise::text, 0));
  select array_agg(c.project_id order by c.project_id) into v_cibles from public.tri_cibles_sous_note(p_entreprise, p_note) c;
  -- Les verrous des chantiers (paquets), puis l'ensemble relu sous eux : c'est lui qui est écrit.
  perform public.tri_verrouiller(coalesce(v_cibles, '{}'));
  select array_agg(c.project_id order by c.project_id), array_agg(c.note order by c.project_id),
    array_agg(array_to_string(c.brouillons, ',') order by c.project_id)
  into v_cibles, v_notes, v_brouillons
  from public.tri_cibles_sous_note(p_entreprise, p_note) c;
  -- Refus d'application YZ001 (pas 40001 : la couche d'API relancerait la transaction sans fin, et une relance pourrait
  -- réussir sans que personne ait validé à ce moment-là).
  if public.tri_empreinte_cibles(coalesce(v_cibles, '{}'), coalesce(v_notes, '{}'), coalesce(v_brouillons, '{}')) <> p_empreinte then
    raise exception 'La liste a changé : relisez le nombre avant d''écarter.' using errcode = 'YZ001';
  end if;

  select jsonb_object_agg(k::text, (select count(*) from unnest(coalesce(v_notes, '{}')) x where x = k) order by k)
  into v_par_note
  from generate_series(0, p_note - 1) k;
  v_n := coalesce(cardinality(v_cibles), 0);
  if v_n = 0 then
    return jsonb_build_object('geste', null, 'n', 0, 'note', p_note, 'brouillons_ecartes', 0, 'decided_at', v_at,
      'par_note', v_par_note);
  end if;

  with av as (
    select od.id, od.project_id, od.status, od.updated_at
    from public.offer_drafts od
    where od.project_id = any (v_cibles) and od.company_id = p_entreprise and od.status in ('brouillon', 'pret')
    for update
  ),
  mis as (
    update public.offer_drafts od set status = 'ignore' from av where od.id = av.id
    returning av.id, av.project_id, av.status, av.updated_at
  ),
  par_chantier as (
    select m.project_id,
      jsonb_agg(jsonb_build_object('id', m.id, 'status', m.status, 'updated_at', m.updated_at) order by m.id) as brouillons,
      count(*) as n
    from mis m
    group by m.project_id
  ),
  prev as (
    select l.* from public.project_company_triage l
    where l.project_id = any (v_cibles) and l.company_id = p_entreprise
    for update
  ),
  ecrites as (
    insert into public.project_company_triage as l (
      project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
      geste, geste_n, origine, avant, brouillons, decided_by, decided_at
    )
    select c.project_id, p_entreprise, 'ecarter', 'autre', v_trace, null, false, null, null, v_geste, v_n, 'entreprise',
      -- La ligne d'avant de l'entreprise (un « plus tard » revenu), avec sa propre annulation sur un seul niveau, comme
      -- tri_decider ; sans ligne à elle, rien.
      case when pv.id is not null then to_jsonb(pv) || jsonb_build_object('avant', pv.avant - 'avant') end,
      coalesce(pc.brouillons, '[]'::jsonb), (select auth.uid()), v_at
    from unnest(v_cibles) as c(project_id)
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
  into v_mis, v_n;

  -- 20261115280000 : le geste en bloc au journal (la marque que lit tri_ecarts_en_bloc).
  if v_n > 0 then
    insert into public.triage_ecarts_en_bloc (geste, company_id, note, n, decided_at, decided_by)
    values (v_geste, p_entreprise, p_note, v_n, v_at, (select auth.uid()));
  end if;

  foreach v_p in array v_cibles loop
    perform public.tri_resumer(v_p);
  end loop;

  return jsonb_build_object('geste', v_geste, 'n', v_n, 'note', p_note, 'brouillons_ecartes', v_mis,
    'decided_at', v_at, 'par_note', v_par_note);
end;
$function$;

CREATE OR REPLACE FUNCTION public.tri_ecarts_en_bloc(p_entreprise uuid DEFAULT NULL::uuid, p_jours integer DEFAULT 30)
 RETURNS TABLE(geste uuid, entreprise uuid, note integer, decide_le timestamp with time zone, decide_par uuid, decide_par_nom text, n integer, restants integer)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if p_jours is null or p_jours not between 1 and 365 then
    raise exception 'tri_ecarts_en_bloc : de 1 à 365 jours' using errcode = '22023';
  end if;
  return query
  select j.geste, j.company_id, j.note, j.decided_at, j.decided_by, pr.full_name, j.n, r.restants
  from public.triage_ecarts_en_bloc j
  cross join lateral (
    select count(*)::integer as restants from public.project_company_triage l where l.geste = j.geste and l.decision = 'ecarter'
  ) r
  left join public.profiles pr on pr.id = j.decided_by
  where j.decided_at >= now() - make_interval(days => p_jours)
    and (p_entreprise is null or j.company_id = p_entreprise)
    and r.restants > 0
  order by j.decided_at desc, j.geste;
end;
$function$;

-- ---------------------------------------------------------------------------------------------------------------------
-- chantiers_page : revenu selon la règle unique ; clé de suite liée à la liste, conversions rattrapées

CREATE OR REPLACE FUNCTION public.chantiers_page(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0, p_note_min integer DEFAULT NULL::integer, p_cle text DEFAULT NULL::text, p_chiffres boolean DEFAULT true, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone, p_apres_cle text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  v_cles constant text[] := array[
    'offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer', 'en_attente_infos',
    'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients',
    'nouveau', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve',
    -- Hors de listes (colonnes du rail) : plus loin pour une entreprise, encore à trier pour une autre ; appel d'offres
    -- qui se termine d'ici 7 jours ; Nouveau arrivé depuis la dernière collecte.
    'encore_a_trier', 'fin_proche', 'nouveaux_du_matin'];
  v_notes constant int[] := array[5, 4, 3, 2, 1, 0];
  -- Listes qui ne contiennent jamais une ligne seulement Nouveau.
  v_avancees constant text[] := array[
    'a_relire', 'questions_a_envoyer', 'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances',
    'offres_gardees_a_rendre', 'messages_clients', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve', 'encore_a_trier'];
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_projets uuid[];
  v_groupe uuid;
  v_avances boolean := false;
  v_note_min integer := p_note_min;
  v_resultat jsonb;
  -- 20261115270000 : la place d'ordre d'où reprendre (p_apres_cle, clé opaque lue en quatre parts).
  v_suite text[];
  v_k1 integer;
  v_k2 numeric;
  v_k3 numeric;
  v_k4 text;
  -- 20261115280000 : l'empreinte de la liste, des entreprises et des filtres, portée par la clé de suite.
  v_fp text;
begin
  if p_liste is not null and not (p_liste = any (v_cles)) then
    raise exception 'chantiers_page : liste inconnue « % »', p_liste using errcode = '22023';
  end if;
  if p_limite is null or p_limite not between 0 and 500 then
    raise exception 'chantiers_page : de 0 à 500 lignes par page' using errcode = '22023';
  end if;
  if p_apres is null or p_apres < 0 then
    raise exception 'chantiers_page : position de départ négative' using errcode = '22023';
  end if;
  if p_note_min is not null and p_note_min not between 0 and 5 then
    raise exception 'chantiers_page : note minimale de 0 à 5' using errcode = '22023';
  end if;
  if p_cle is not null and (p_liste is not null or p_cle !~ '^[pq]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise exception 'chantiers_page : un chantier (p:… ou q:…) sans liste' using errcode = '22023';
  end if;
  v_fp := left(md5(coalesce(p_liste, '') || '|'
    || coalesce((select string_agg(distinct x::text, ',' order by x::text) from unnest(p_companies) as x), case when p_companies is null then '*' else '' end)
    || '|' || coalesce(p_note_min::text, '') || '|' || coalesce(extract(epoch from p_depuis)::text, '')), 12);
  if p_apres_cle is not null then
    if p_cle is not null or p_apres <> 0 then
      raise exception 'chantiers_page : une clé de suite, sans chantier ni position' using errcode = '22023';
    end if;
    -- 20261115280000 : lecture et conversions dans le même bloc (une clé forgée rend 22023, jamais 22003).
    begin
      v_suite := regexp_match(convert_from(decode(translate(p_apres_cle, '-_', '+/')
        || repeat('=', (4 - length(p_apres_cle) % 4) % 4), 'base64'), 'UTF8'),
        '^v2\|([0-9a-f]{12})\|(-?[0-9]+)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|(-?[0-9]+(?:\.[0-9]+)?|Infinity)\|([pq]:[0-9a-f-]{36})$');
      v_k1 := v_suite[2]::integer;
      v_k2 := v_suite[3]::numeric;
      v_k3 := v_suite[4]::numeric;
      v_k4 := v_suite[5];
    exception when others then
      v_suite := null;
    end;
    if v_suite is null then
      raise exception 'chantiers_page : clé de suite illisible' using errcode = '22023';
    end if;
    if v_suite[1] <> v_fp then
      raise exception 'chantiers_page : clé de suite d''une autre liste (liste, entreprises ou filtres différents)' using errcode = '22023';
    end if;
  end if;
  if p_chiffres is null then
    raise exception 'chantiers_page : chiffres vrai ou faux' using errcode = '22023';
  end if;
  if p_cle like 'p:%' then
    v_projets := array[substring(p_cle from 3)::uuid];
    v_note_min := null;
  elsif p_cle like 'q:%' then
    v_groupe := substring(p_cle from 3)::uuid;
    v_note_min := null;
  elsif not p_chiffres and p_liste = any (v_avancees) then
    v_avances := true;
  end if;

  with
  -- Les lignes du choix, sans les Nouveau notés sous p_note_min ; « encore à trier » éteint sous elle.
  r as materialized (
    select x.*,
      x.encore_a_trier and (v_note_min is null or x.note_tri is null or x.note_tri >= v_note_min) as encore
    from public.chantiers_rail_partiel(p_companies, v_projets, v_groupe, v_avances, p_depuis) x
    -- Un avis pas encore lu par l'IA (sans note) reste visible, compté dans nouveau_sans_note.
    where v_note_min is null or x.rang <> 1 or x.note_tri is null or x.note_tri >= v_note_min
  ),
  comptes as (
    select k, (select count(*) from r where case k
      when 'encore_a_trier' then r.encore
      when 'fin_proche' then r.fin_proche
      when 'nouveaux_du_matin' then r.nouveau_du_matin
      else k = any (r.listes) end) as n
    from unnest(v_cles) k
  ),
  liste as (
    select r.* from r
    where case
      when p_cle is not null then r.cle = p_cle
      when p_liste is null then r.etape is not null
      when p_liste = 'encore_a_trier' then r.encore
      when p_liste = 'fin_proche' then r.fin_proche
      when p_liste = 'nouveaux_du_matin' then r.nouveau_du_matin
      else p_liste = any (r.listes)
    end
  ),
  -- 20261115240000 : après la note, la vraie échéance de l'avis, la plus proche d'abord, à la même échelle de temps :
  -- l'heure limite de l'offre d'un appel d'offres, la fin de la journée de fin d'enquête (minuit à Zurich, le lendemain)
  -- d'une enquête ; sans échéance (enquête sans fin publiée, devis sans projet) en dernier ; puis l'entrée la plus récente,
  -- puis la clé (unique : ordre total, la pagination ne saute ni ne répète aucune ligne). echeance_* (la prochaine
  -- échéance, questions comprises) ne sert plus à l'ordre.
  -- 20261115270000 : le même ordre en quatre parts sans nul (k1 : la note, la plus haute d'abord, sans note en dernier ; k2 :
  -- l'échéance en secondes, sans échéance en dernier ; k3 : l'entrée, la plus récente d'abord ; puis la clé), pour reprendre
  -- une liste à une place d'ordre (p_apres_cle), même si la ligne de cette place n'y est plus.
  choix as (
    select l.*, o.k1, o.k2, o.k3, row_number() over (order by o.k1, o.k2, o.k3, l.cle) as ord
    from liste l
    cross join lateral (
      select coalesce(-l.note_tri, 1) as k1,
        coalesce(extract(epoch from case l.sorte
          when 'appel_offres' then l.offer_deadline
          when 'enquete' then (l.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich'
        end), 'Infinity'::numeric) as k2,
        coalesce(-extract(epoch from l.entre_le), 'Infinity'::numeric) as k3
    ) o
  ),
  -- La page et une ligne de plus (qui dit s'il y a une suite) : choix n'est lu qu'une fois.
  page_plus as (
    select c.* from choix c
    where case when p_apres_cle is null then c.ord > p_apres and c.ord <= p_apres + p_limite + 1
      else (c.k1, c.k2, c.k3, c.cle) > (v_k1, v_k2, v_k3, v_k4) end
    order by c.ord
    limit p_limite + 1
  ),
  page as (
    select c.* from page_plus c order by c.ord limit p_limite
  ),
  -- 20261115280000 : la règle unique (tri_a_trier) : les entreprises qui ont chaque chantier de la page à trier
  -- (nouveaux_par_entreprise, lue une fois), revenu : avec un « plus tard » revenu.
  a_trier as materialized (
    select n.project_id, n.company_id, n.revenu from public.nouveaux_par_entreprise n
    where n.project_id = any (array(select pg.project_id from page pg where pg.project_id is not null))
  ),
  -- Toutes les entreprises que le chantier concerne, quel que soit le choix d'entreprises (une décision vaut pour tout le
  -- chantier) : celles que l'analyse juge pertinentes (score 1 à 3, entreprises actives), plus celles qui y ont un brouillon,
  -- un message commun, un devis ou une décision « garder » à elle. cochee : celles que le Tri coche par défaut (actives, score 2 ou
  -- plus). Lues pour les seules lignes de la page.
  concernees as (
    select pg.cle, e.company_id, max(e.score)::int as score, bool_or(e.objet) as objet
    from page pg
    cross join lateral (
      select m.company_id, m.score, false as objet from public.project_matches m where m.project_id = pg.project_id
      union all
      select d.company_id, null, true from public.offer_drafts d where d.project_id = pg.project_id and d.status <> 'ignore'
      union all
      select x.cid, null, true from public.project_contacts pc cross join unnest(pc.company_ids) as x(cid)
      where pc.project_id = pg.project_id and pc.status <> 'ignore'
      union all
      select t.company_id, null, true from public.project_company_triage t
      where t.project_id = pg.project_id and t.company_id is not null and t.decision = 'garder'
      union all
      -- Une entreprise dont le « plus tard » est revenu (à trier pour ce chantier : a_trier) figure, sans décision.
      select a.company_id, null, false from a_trier a where a.project_id = pg.project_id and a.revenu
      union all
      select q.company_id, null, true from public.quotes q
      where q.project_id = pg.project_id
         or (pg.project_id is null and (q.id = pg.quote_id
           or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    ) e
    group by pg.cle, e.company_id
  ),
  -- Pourquoi une entreprise n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi confirmé sur ce
  -- chantier) ; hors_metier (appel d'offres dont les lots officiels, tous du bâtiment, ne correspondent à aucun de ses
  -- métiers) ; peu_pertinente (score sous 2, ou aucun). decision : la décision du Tri qui vaut pour elle (la sienne, sinon
  -- celle de tout le chantier si elle est pertinente ; non_retenue : chantier gardé par l'ancien chemin pour d'autres
  -- entreprises cochées), geste : de quoi l'annuler. Inchangé (lot 11), sauf l'envoi pas encore confirmé.
  raisons as (
    select c.cle, c.company_id, c.score, c.objet, co.name, co.is_active,
      -- Lot 13 : la décision qui vaut pour elle (tri_decision_de : une ancienne décision pour tout le chantier vaut pour
      -- toutes les entreprises actives, un ancien « garder » pour celles qu'il retenait) ; nulle : rien de décidé pour elle.
      -- 20261115270000 : un « plus tard » échu ne vaut plus (même règle que tri_report_echu) : rien de décidé pour elle.
      case when not ex.echu then dz.decision end as decision,
      case when not ex.echu then dz.geste end as geste,
      case
        when not co.is_active then 'inactive'
        when exists (select 1 from public.offer_drafts d where d.project_id = pg.project_id and d.company_id = c.company_id
                       and d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours')
          then 'deja_envoye'
        when pr.kind = 'appel_offres' and cardinality(pr.lots_cfc) > 0
          and not exists (select 1 from unnest(pr.lots_cfc) as l(code) where left(l.code, 1) <> '2')
          and not exists (
            select 1
            from unnest(pr.lots_cfc) as lot(code)
            cross join unnest(co.cfc_codes) as metier(code)
            cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
            where length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
          ) then 'hors_metier'
        when coalesce(c.score, 0) < 2 then 'peu_pertinente'
      end as non_cochee
    from concernees c
    join public.companies co on co.id = c.company_id
    join page pg on pg.cle = c.cle
    left join public.projects pr on pr.id = pg.project_id
    left join lateral public.tri_decision_de(pg.project_id, c.company_id) dz on true
    cross join lateral (
      select exists (select 1 from a_trier a where a.project_id = pg.project_id and a.company_id = c.company_id and a.revenu) as echu
    ) ex
  ),
  entreprises as (
    select r.cle,
      jsonb_agg(jsonb_build_object(
        'id', r.company_id,
        'score', r.score,
        'pertinence', case r.score when 3 then 'tres_pertinent' when 2 then 'pertinent' when 1 then 'possible' end,
        'active', r.is_active,
        'cochee', r.non_cochee is null,
        'non_cochee', r.non_cochee,
        'objet', r.objet,
        'decision', r.decision,
        'geste', r.geste
      ) order by r.score desc nulls last, r.name, r.company_id) as liste,
      max(r.score) as pertinence_max
    from raisons r
    group by r.cle
  ),
  -- Lot 13 : la note de chaque entreprise active (toutes, choisies ou non : choisie le dit), dans l'ordre des entreprises,
  -- avec sa raison ; lue pour les seuls chantiers de la page.
  notes as (
    select n.project_id,
      jsonb_agg(jsonb_build_object(
        'entreprise', n.company_id,
        'nom_court', n.nom_court,
        'note', n.note,
        'raison', n.raison,
        'hors_zone', n.hors_zone,
        'hors_choix', n.hors_choix,
        'choisie', p_companies is null or n.company_id = any (p_companies)
      ) order by n.ordre) as liste
    from public.notes_des_chantiers(array(select pg.project_id from page pg where pg.project_id is not null)) n
    group by n.project_id
  ),
  -- Les décisions du chantier : la ligne pour tout le chantier (entreprise nulle) d'abord, puis chaque entreprise (nom).
  decisions as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'entreprise', l.company_id,
        'pour_tout_le_chantier', l.company_id is null,
        'decision', l.decision,
        'motif', l.reason,
        'precision', l.note,
        'jusqu_au', l.snooze_until,
        'au_permis', l.snooze_until_permit,
        'cochees', l.cochees,
        'origine', l.origine,
        'geste', l.geste,
        'decide_le', l.decided_at,
        -- 20261115280000 : un « plus tard » revenu : l'entreprise a de nouveau l'avis à trier (a_trier, la vue de Nouveau) ;
        -- pour la ligne de tout le chantier, revenu pour au moins une entreprise sans ligne à elle.
        'revenu', l.decision = 'plus_tard' and exists (
          select 1 from a_trier a
          where a.project_id = l.project_id and a.revenu
            and (a.company_id = l.company_id
              or (l.company_id is null and not exists (select 1 from public.project_company_triage o
                                                       where o.project_id = l.project_id and o.company_id = a.company_id))))
      ) order by l.company_id is not null, co.name, l.company_id) as liste
    from page pg
    join public.project_company_triage l on l.project_id = pg.project_id
    left join public.companies co on co.id = l.company_id
    group by pg.cle
  ),
  -- Les lettres et offres du chantier, une par entreprise (offer_drafts : une au plus par chantier et entreprise), écartées
  -- comprises ; envoi_en_cours : partie sans confirmation (elle ne compte pas comme envoyée).
  brouillons as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', d.id,
        'entreprise', d.company_id,
        'sorte', d.kind,
        'statut', d.status,
        -- 20261115240000 : comment la lettre part (offer_drafts.channel : email, telephone, courrier ; nul : pas choisi).
        'canal', d.channel,
        'envoi_en_cours', d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours',
        'cree_le', d.created_at,
        'envoye_le', d.sent_at
      ) order by co.name, d.company_id, d.created_at, d.id) as liste
    from page pg
    join public.offer_drafts d on d.project_id = pg.project_id
    left join public.companies co on co.id = d.company_id
    group by pg.cle
  ),
  -- Les devis sur plans du chantier (ou du groupe de devis d'une ligne sans projet).
  devis as (
    select pg.cle,
      jsonb_agg(jsonb_build_object(
        'id', q.id,
        'entreprise', q.company_id,
        'numero', q.number,
        'statut', q.status,
        'issue', q.outcome,
        'envoye_le', q.sent_at,
        'accepte_le', q.accepted_at,
        'total', q.total
      ) order by q.created_at, q.id) as liste
    from page pg
    join public.quotes q on q.project_id = pg.project_id
      or (pg.project_id is null and (q.id = pg.quote_id
        or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    group by pg.cle
  ),
  -- Répartition par note du tri (5 à 0) des lignes Nouveau notées ; un avis pas encore lu par l'IA n'a pas de note : il
  -- est compté à part (sans_note), et le geste en bloc ne le vise jamais.
  par_note as (
    select
      jsonb_object_agg(n::text, (select count(*) from r where r.rang = 1 and r.note_tri = n)) as nouveau,
      jsonb_object_agg(n::text, (select count(*) from r where r.nouveau_du_matin and r.note_tri = n)) as du_matin,
      (select count(*) from r where r.rang = 1 and r.note_tri is null) as sans_note,
      (select count(*) from r where r.nouveau_du_matin and r.note_tri is null) as du_matin_sans_note,
      -- 20261115240000 : les appels d'offres qui finissent dans 7 jours encore Nouveau (la liste fin_proche, lignes Nouveau).
      jsonb_object_agg(n::text, (select count(*) from r where r.fin_proche and r.rang = 1 and r.note_tri = n)) as fin_proche_nouveau,
      (select count(*) from r where r.fin_proche and r.rang = 1 and r.note_tri is null) as fin_proche_nouveau_sans_note
    from unnest(v_notes) n
  )
  select jsonb_build_object(
    -- Pas de nombres pour un seul chantier, ni quand on ne les demande pas (p_chiffres faux).
    'chiffres', case when p_cle is null and p_chiffres then (
      select jsonb_object_agg(c.k, c.n) from comptes c
      where c.k not in ('nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
        'plus_tard', 'hors_metier', 'clos', 'reserve')
    ) || jsonb_build_object(
      'etapes', (select jsonb_object_agg(c.k, c.n) from comptes c where c.k in ('nouveau', 'garde', 'contacte', 'devis', 'signe')),
      'hors_rail', (select jsonb_object_agg(c.k, c.n) from comptes c
        where c.k in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve')),
      -- Plus de groupes du Tri (lot 13) : toujours 0 et vide, gardés pour les écrans actuels.
      'groupes', 0,
      'groupes_detail', '[]'::jsonb,
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client),
      -- Lot 13 : Nouveau par note du tri, et sans note (pas encore lu par l'IA) : la somme est etapes.nouveau ; de même
      -- pour les arrivés depuis la collecte du matin (somme : nouveaux_du_matin) ; la note minimale appliquée.
      'nouveau_par_note', (select pn.nouveau from par_note pn),
      'nouveaux_du_matin_par_note', (select pn.du_matin from par_note pn),
      'nouveau_sans_note', (select pn.sans_note from par_note pn),
      'nouveaux_du_matin_sans_note', (select pn.du_matin_sans_note from par_note pn),
      -- 20261115240000 : appels d'offres qui finissent dans 7 jours, encore Nouveau, par note et sans note (leur somme : les
      -- lignes Nouveau de la liste fin_proche), pour la pastille.
      'fin_proche_a_decider_par_note', (select pn.fin_proche_nouveau from par_note pn),
      'fin_proche_a_decider_sans_note', (select pn.fin_proche_nouveau_sans_note from par_note pn),
      -- 20261115240000 : l'état de la collecte complète de ce matin (faite, arretee, en_erreur, pas_encore), et p_depuis
      -- (nul : « du matin » suit la collecte de ce matin).
      'collecte_du_matin', (select c.etat from public.collecte_du_matin() c),
      'depuis', p_depuis,
      'note_min', v_note_min,
      -- La dernière collecte complète du matin (debut_derniere_collecte) : son instant et son jour à Zurich (« arrivés à la
      -- collecte du 6 novembre »), nuls sans collecte du matin.
      'derniere_collecte', public.debut_derniere_collecte(),
      'derniere_collecte_jour', (public.debut_derniere_collecte() at time zone 'Europe/Zurich')::date
    ) end,
    'jour', v_jour,
    'liste', p_liste,
    'cle', p_cle,
    'note_min', v_note_min,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from page_plus) > p_limite,
    -- 20261115270000 : de quoi reprendre juste après la dernière ligne de la page (p_apres_cle) ; page vide : la clé reçue.
    'suite_cle', coalesce((
      select translate(rtrim(encode(convert_to('v2|' || v_fp || '|' || c.k1 || '|' || c.k2 || '|' || c.k3 || '|' || c.cle, 'UTF8'), 'base64'), '='),
        E'+/\n', '-_')
      from page c order by c.ord desc limit 1), p_apres_cle),
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' - 'encore' - 'k1' - 'k2' - 'k3' || jsonb_build_object(
        'encore_a_trier', pg.encore,
        'encore_a_trier_pour', case when pg.encore then to_jsonb(pg.encore_a_trier_pour) else '[]'::jsonb end,
        'titre_court', public.titre_court(an.summary, pg.commune),
        'lots', case when pg.sorte = 'appel_offres' then public.lots_en_clair(pr.raw) end,
        'logements', public.logements_du_texte(an.summary),
        'entreprises_chantier', coalesce(en.liste, '[]'::jsonb),
        'pertinence_max', en.pertinence_max,
        'notes', coalesce(nt.liste, '[]'::jsonb),
        'decisions', coalesce(de.liste, '[]'::jsonb),
        'brouillons', coalesce(br.liste, '[]'::jsonb),
        'devis', coalesce(dv.liste, '[]'::jsonb)) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join notes nt on nt.project_id = pg.project_id
      left join decisions de on de.cle = pg.cle
      left join brouillons br on br.cle = pg.cle
      left join devis dv on dv.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$;
