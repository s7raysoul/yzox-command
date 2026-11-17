-- Défaire la migration 20261115260000_copies_protegees (v4.0), en une seule transaction : project_triage_verrou,
-- tri_annuler_geste, undo_liasse, collecte_du_matin, note_raison_degres, note_raison, note_raison_lot,
-- tri_ecarter_sous_note et tri_resumer reprennent leur définition d'avant (les résumés refaits restent tels quels jusqu'au
-- prochain geste sur leur chantier) ; note_raison_coupe et le déclencheur avant suppression d'une entreprise sont retirés, puis la
-- migration quitte supabase_migrations.schema_migrations. Aucune autre donnée n'avait été écrite.
--
-- Ordre pour défaire toute la v4.0 : ce script d'abord, puis 20261115250000, 20261115240000, 20261115230000,
-- 20261115220000, 20261115210000, 20261115200000, 20261115190000, 20261115180000, 20261115170000, 20261115160000,
-- 20261115150000, 20261115140000, 20261115120000, 20261115110000, 20261115100000. Lancé quand une migration plus récente
-- est en place, il s'arrête sur une erreur claire, sans rien changer.
--
-- Quand : à tout moment (mêmes signatures ; collecte_du_matin ne dit plus en_cours) ; les défauts corrigés reviennent.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115260000_copies_protegees.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115260000_copies_protegees.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il ne change rien.

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115260000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115260000') then
    raise exception 'une migration plus récente que 20261115260000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115260000') then
    raise exception '20261115260000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115260000') then
    raise exception 'une migration plus récente que 20261115260000 est en place : défaites-la d''abord';
  end if;
end;
$$;

drop trigger if exists companies_tri_avant_suppression on public.companies;
drop function if exists public.tri_entreprise_avant_suppression();

CREATE OR REPLACE FUNCTION public.project_triage_verrou()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'INSERT' then
    perform 1 from public.project_triage t where t.project_id = new.project_id for update;
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    perform pg_advisory_xact_lock(7313, public.tri_paquet(old.project_id));
  end if;
  if tg_op = 'DELETE'
    and coalesce(current_setting('erigo.tri_resume', true), '') <> 'on'
    and exists (select 1 from public.project_company_triage l where l.project_id = old.project_id and l.origine = 'entreprise')
    and exists (select 1 from public.projects p where p.id = old.project_id) then
    raise exception 'Ce chantier a des décisions prises pour une seule entreprise : annulez-les d''abord.'
      using errcode = '55000';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform pg_advisory_xact_lock(7313, public.tri_paquet(new.project_id));
    return new;
  end if;
  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION public.tri_annuler_geste(p_geste uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_projets uuid[];
  v_visas uuid[];
  v_total integer;
  v_p uuid;
  v_l public.project_company_triage;
  v_avant public.project_company_triage;
  v_n integer := 0;
  v_c integer := 0;
  v_rendus integer := 0;
  v_k integer;
  v_est_visa boolean;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  v_est_visa := exists (select 1 from public.triage_visas v where v.id = p_geste);
  -- Les chantiers du geste : ses lignes d'entreprise ; pour un visa, aussi ses lignes « pour tout le chantier » restées sur un
  -- chantier où des entreprises ont décidé seules depuis (l'ancien chemin ne peut plus les effacer).
  select array_agg(distinct x.id order by x.id) into v_projets
  from (
    select l.project_id as id from public.project_company_triage l where l.geste = p_geste and l.origine = 'entreprise'
    union
    select l.project_id from public.project_company_triage l
    where v_est_visa and l.company_id is null and l.liasse = p_geste
      and exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.origine = 'entreprise')
    union
    -- 20261115220000 : les copies d'une ancienne décision (origine recopie), par leur geste à elles ou, pour un visa, par
    -- leur visa (« Annuler la liasse » les défait avec le reste).
    select l.project_id from public.project_company_triage l
    where l.origine = 'recopie' and (l.geste = p_geste or (v_est_visa and l.liasse = p_geste))
  ) x;
  if v_projets is null then
    if exists (select 1 from public.project_company_triage l where l.geste = p_geste) then
      raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
    end if;
    raise exception 'rien à annuler : ce geste est déjà défait ou remplacé' using errcode = 'P0002';
  end if;
  -- Des lignes de l'ancien chemin à ce geste : seulement pour un visa (voir plus haut), jamais pour un geste de tri_decider.
  if exists (select 1 from public.project_company_triage l where l.geste = p_geste and l.origine not in ('entreprise', 'recopie'))
    and not v_est_visa then
    raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
  end if;

  perform public.tri_verrouiller(v_projets);

  -- Relu sous les verrous : les lignes d'entreprise encore à ce geste.
  -- Le visa n'est marqué annulé que par ses lignes du nouveau chemin (une copie annulée seule ne l'annule pas).
  select max(l.geste_n), array_agg(distinct l.liasse) filter (where l.liasse is not null and l.origine = 'entreprise')
  into v_total, v_visas
  from public.project_company_triage l
  where (l.geste = p_geste and l.origine in ('entreprise', 'recopie')) or (v_est_visa and l.liasse = p_geste and l.origine = 'recopie');

  -- Lignes « pour tout le chantier » du visa sur un chantier décidé aussi entreprise par entreprise : retirées (les
  -- entreprises sans ligne à elles redeviennent à trier ; les décisions des autres restent).
  delete from public.project_company_triage l
  where v_est_visa and l.company_id is null and l.liasse = p_geste and l.project_id = any (v_projets)
    and exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.origine = 'entreprise');
  get diagnostics v_c = row_count;
  if v_c = 0 and v_total is null then
    raise exception 'rien à annuler : ce geste est déjà défait ou remplacé' using errcode = 'P0002';
  end if;

  for v_l in
    select * from public.project_company_triage l
    where (l.geste = p_geste and l.origine in ('entreprise', 'recopie')) or (v_est_visa and l.liasse = p_geste and l.origine = 'recopie')
    order by l.project_id, l.company_id
    for update
  loop
    -- Lot 13 : le statut et la date de mise à jour d'avant (gardée par le geste ; sans elle, l'heure de l'annulation).
    perform set_config('erigo.tri_rendre', 'on', true);
    update public.offer_drafts od set status = b.status, updated_at = coalesce(b.updated_at, now())
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status, (e ->> 'updated_at')::timestamptz as updated_at
          from jsonb_array_elements(v_l.brouillons) e) b
    where od.id = b.id and od.status = 'ignore' and b.status in ('brouillon', 'pret');
    get diagnostics v_k = row_count;
    perform set_config('erigo.tri_rendre', 'off', true);
    v_rendus := v_rendus + v_k;

    if v_l.avant is null then
      delete from public.project_company_triage l where l.id = v_l.id;
    else
      v_avant := jsonb_populate_record(null::public.project_company_triage, v_l.avant);
      update public.project_company_triage l set
        decision = v_avant.decision, reason = v_avant.reason, note = v_avant.note, snooze_until = v_avant.snooze_until,
        snooze_until_permit = v_avant.snooze_until_permit, liasse = v_avant.liasse, liasse_regle = v_avant.liasse_regle,
        geste = v_avant.geste, geste_n = v_avant.geste_n, origine = v_avant.origine, avant = v_avant.avant,
        brouillons = v_avant.brouillons,
        -- L'auteur d'avant, seulement si son compte existe encore (sinon vide, comme la clé étrangère le ferait).
        decided_by = case when exists (select 1 from auth.users u where u.id = v_avant.decided_by) then v_avant.decided_by end,
        decided_at = v_avant.decided_at
      where l.id = v_l.id;
    end if;
    v_n := v_n + 1;
  end loop;

  if v_visas is not null or (v_est_visa and v_c > 0) then
    update public.triage_visas v set annule_at = coalesce(v.annule_at, now())
    where v.id = any (coalesce(v_visas, '{}'::uuid[]) || case when v_est_visa and v_c > 0 then array[p_geste] else '{}'::uuid[] end);
  end if;
  foreach v_p in array v_projets loop
    perform public.tri_resumer(v_p);
  end loop;

  return jsonb_build_object('n', v_n + v_c, 'deja', greatest(coalesce(v_total, 0) - v_n, 0), 'brouillons_rendus', v_rendus,
    'chantiers', to_jsonb(v_projets));
end;
$function$;

CREATE OR REPLACE FUNCTION public.undo_liasse(p_liasse uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_visa public.triage_visas;
  v_n integer;
  v_k integer;
  v_r jsonb;
  v_projets uuid[];
  v_p integer;
begin
  -- Lot 13 : les verrous des chantiers du visa d'abord (lignes de l'ancien chemin et du nouveau), dans l'ordre de
  -- tri_verrouiller, puis la ligne du visa (même ordre que tri_annuler_geste, qui reprend ensuite des verrous tenus).
  v_projets := array(
    select t.project_id from public.project_triage t where t.liasse = p_liasse
    union select l.project_id from public.project_company_triage l where l.geste = p_liasse or l.liasse = p_liasse);
  perform 1 from public.project_triage t where t.project_id = any (v_projets) order by t.project_id for update;
  for v_p in select distinct public.tri_paquet(x) from unnest(v_projets) as x order by 1 loop
    perform pg_advisory_xact_lock(7313, v_p);
  end loop;
  -- 20261115220000 (M5) : la liste relue sous les verrous. Un chantier ne rejoint jamais un visa après sa création (un
  -- retrait ne fait que recopier sur un chantier qui y est déjà) : la liste relue est la même, ou plus courte. Si elle en
  -- avait un de plus, ses verrous sont pris aussi, avant toute écriture.
  for v_p in
    select distinct public.tri_paquet(x.id) from (
      select t.project_id as id from public.project_triage t where t.liasse = p_liasse
      union select l.project_id from public.project_company_triage l where l.geste = p_liasse or l.liasse = p_liasse) x
    where not (x.id = any (v_projets))
    order by 1
  loop
    perform pg_advisory_xact_lock(7313, v_p);
  end loop;

  select * into v_visa from public.triage_visas v where v.id = p_liasse for update;
  if not found then
    raise exception 'visa introuvable' using errcode = 'P0002';
  end if;

  v_n := 0;
  if exists (select 1 from public.project_company_triage l where l.geste = p_liasse and l.origine = 'entreprise')
    -- 20261115220000 : les copies d'un retrait sous ce visa s'annulent aussi par tri_annuler_geste.
    or exists (select 1 from public.project_company_triage l where l.liasse = p_liasse and l.origine = 'recopie')
    or exists (
      select 1 from public.project_company_triage l
      where l.company_id is null and l.liasse = p_liasse
        and exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.origine = 'entreprise')
    ) then
    -- Comme tri_annuler_geste : un membre connecté seulement (contrôle explicite, la clé de service n'a pas d'utilisateur).
    if not coalesce((select public.is_team_member()), false) then
      raise exception 'visa du nouveau chemin : réservé à un membre de l''équipe connecté' using errcode = '42501';
    end if;
    v_r := public.tri_annuler_geste(p_liasse);
    v_n := jsonb_array_length(v_r -> 'chantiers');
  end if;

  delete from public.project_triage t
  where t.liasse = p_liasse
    and t.decided_at = v_visa.decided_at;
  get diagnostics v_k = row_count;
  v_n := v_n + v_k;

  update public.triage_visas set annule_at = coalesce(annule_at, now()) where id = p_liasse;

  return jsonb_build_object('n', v_n, 'deja', greatest(v_visa.n - v_n, 0));
end;
$function$;

CREATE OR REPLACE FUNCTION public.collecte_du_matin()
 RETURNS TABLE(etat text, debut timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with j as (
    select t.id, t.status, t.result, t.created_at
    from public.jobs t
    where t.type = 'daily' and t.payload ->> 'matin' = 'true'
      and t.created_at >= (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich'
    order by t.created_at desc, t.id
    limit 1
  )
  select
    case
      when j.id is null or j.status in ('queued', 'running') then 'pas_encore'
      when j.status = 'error' then 'en_erreur'
      when j.result ->> 'skipped' is not null then 'arretee'
      when exists (select 1 from public.jobs c where c.type = 'collect' and c.payload ->> 'daily' = j.id::text)
        and not exists (select 1 from public.jobs c where c.type = 'collect' and c.payload ->> 'daily' = j.id::text and c.status <> 'error')
        then 'en_erreur'
      else 'faite'
    end,
    j.created_at
  from (select 1) x
  left join j on true;
$function$;

CREATE OR REPLACE FUNCTION public.note_raison_degres()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select '(s[uû]re?s?\M|certain|explicit|probabl|possibl|peut-[eê]tre|[ée]ventuel|pourrai|potentiel|vraisemblabl|sans doute|mentionn|pr[ée]vu|indiqu|confirm)';
$function$;

CREATE OR REPLACE FUNCTION public.note_raison(p_prefixe text, p_texte0 text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
$function$;

CREATE OR REPLACE FUNCTION public.note_raison_lot(p_lot text, p_suite text, p_suite_courte text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when length('Lot ' || p_lot || p_suite) + 1 <= 90 then 'Lot ' || p_lot || p_suite || '.'
    when p_suite_courte is not null and length('Lot ' || p_lot || p_suite_courte) + 1 <= 90 then 'Lot ' || p_lot || p_suite_courte || '.'
    else rtrim(regexp_replace(left('Lot ' || p_lot, 89 - length(coalesce(p_suite_courte, p_suite)) - 1), '\s+\S*$', ''), ' ,;:.-–')
      || '…' || coalesce(p_suite_courte, p_suite) || '.'
  end;
$function$;

drop function if exists public.note_raison_coupe(text, integer);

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
  if public.tri_empreinte_cibles(coalesce(v_cibles, '{}'), coalesce(v_notes, '{}'), coalesce(v_brouillons, '{}')) <> p_empreinte then
    raise exception 'La liste a changé : relisez le nombre avant d''écarter.' using errcode = '40001';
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

  foreach v_p in array v_cibles loop
    perform public.tri_resumer(v_p);
  end loop;

  return jsonb_build_object('geste', v_geste, 'n', v_n, 'note', p_note, 'brouillons_ecartes', v_mis,
    'decided_at', v_at, 'par_note', v_par_note);
end;
$function$;

CREATE OR REPLACE FUNCTION public.tri_resumer(p_project_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_row public.project_triage;
  v_ch public.project_company_triage;
  v_decision text;
  v_ids uuid[] := '{}'::uuid[];
  v_reason text;
  v_note text;
  v_snooze date;
  v_permit boolean := false;
  v_liasse uuid;
  v_regle text;
begin
  select * into v_row from public.project_triage t where t.project_id = p_project_id;
  select * into v_ch from public.project_company_triage l where l.project_id = p_project_id and l.company_id is null;

  with concernees as (
    select m.company_id from public.project_matches m where m.project_id = p_project_id and m.score >= 2
    union
    select l.company_id from public.project_company_triage l where l.project_id = p_project_id and l.company_id is not null
    union
    select x.id from unnest(coalesce(v_ch.cochees, '{}'::uuid[])) as x(id) where exists (select 1 from public.companies co where co.id = x.id)
  ),
  -- Ce qui vaut pour chaque entreprise concernée (nul : rien de décidé pour elle).
  effet as (
    select c.company_id,
      case
        when o.id is not null then o.decision
        when v_ch.id is null then null
        when v_ch.decision = 'garder' and cardinality(v_ch.cochees) > 0 and not (c.company_id = any (v_ch.cochees)) then 'non_retenue'
        else v_ch.decision
      end as decision,
      case when o.id is not null then o.reason else v_ch.reason end as reason,
      case when o.id is not null then o.note else v_ch.note end as note,
      case when o.id is not null then o.snooze_until else v_ch.snooze_until end as snooze_until,
      case when o.id is not null then o.snooze_until_permit else coalesce(v_ch.snooze_until_permit, false) end as snooze_until_permit,
      case when o.id is not null then o.liasse else v_ch.liasse end as liasse,
      case when o.id is not null then o.liasse_regle else v_ch.liasse_regle end as liasse_regle,
      case when o.id is not null then o.decided_at else v_ch.decided_at end as decided_at
    from concernees c
    left join public.project_company_triage o on o.project_id = p_project_id and o.company_id = c.company_id
  ),
  sorte as (
    select case
      when not exists (select 1 from effet) then 'chantier'
      when bool_or(e.decision = 'garder') then 'garder'
      when bool_or(e.decision is null) then 'aucune'
      when bool_or(e.decision = 'plus_tard') then 'plus_tard'
      when bool_or(e.decision = 'ecarter') then 'ecarter'
      else 'chantier'
    end as k
    from effet e
  ),
  -- Les entreprises de la décision résumée (garder : celles qui gardent ; plus tard ou écarter : celles qui ont reporté ou
  -- écarté) et ce qu'elles portent.
  retenues as (
    select e.* from effet e, sorte d
    where (d.k = 'garder' and e.decision = 'garder') or (d.k in ('plus_tard', 'ecarter') and e.decision in ('plus_tard', 'ecarter'))
  )
  select d.k,
    (select array_agg(r.company_id order by r.company_id) from retenues r),
    (select min(r.snooze_until) from retenues r where r.decision = 'plus_tard'),
    coalesce((select bool_or(r.snooze_until_permit) from retenues r where r.decision = 'plus_tard'), false),
    (select r.reason from retenues r where r.decision = 'ecarter' order by r.decided_at desc, r.company_id limit 1),
    (select r.note from retenues r where r.decision = 'ecarter' order by r.decided_at desc, r.company_id limit 1),
    (select min(r.liasse::text)::uuid from retenues r where r.decision = d.k
       having count(distinct r.liasse) = 1 and count(*) filter (where r.liasse is null) = 0),
    (select min(r.liasse_regle) from retenues r where r.decision = d.k
       having count(distinct r.liasse) = 1 and count(*) filter (where r.liasse is null) = 0)
  into v_decision, v_ids, v_snooze, v_permit, v_reason, v_note, v_liasse, v_regle
  from sorte d;

  if v_decision = 'aucune' or (v_decision = 'chantier' and v_ch.id is null) then
    v_decision := null;
  elsif v_decision = 'chantier' then
    v_decision := v_ch.decision;
    v_ids := v_ch.cochees;
    v_reason := v_ch.reason;
    v_note := v_ch.note;
    v_snooze := v_ch.snooze_until;
    v_permit := v_ch.snooze_until_permit;
    v_liasse := v_ch.liasse;
    v_regle := v_ch.liasse_regle;
    -- Rien n'a changé pour personne : les entreprises de la ligne de l'ancien chemin restent telles qu'il les a écrites.
    if v_row.project_id is not null and v_row.decision = v_decision then
      v_ids := v_row.company_ids;
    end if;
  elsif v_decision = 'garder' then
    v_reason := null;
    v_note := null;
    v_snooze := null;
    v_permit := false;
    v_liasse := null;
    v_regle := null;
  elsif v_decision = 'plus_tard' then
    v_reason := null;
    v_note := null;
  end if;

  perform set_config('erigo.tri_resume', 'on', true);
  if v_decision is null then
    delete from public.project_triage t where t.project_id = p_project_id;
  elsif v_row.project_id is null
    or (v_row.decision, v_row.reason, v_row.note, v_row.snooze_until, v_row.snooze_until_permit, v_row.liasse, v_row.liasse_regle)
      is distinct from (v_decision, v_reason, v_note, v_snooze, v_permit, v_liasse, v_regle)
    or not (v_row.company_ids @> coalesce(v_ids, '{}') and coalesce(v_ids, '{}') @> v_row.company_ids) then
    insert into public.project_triage as t (
      project_id, decision, company_ids, reason, note, snooze_until, snooze_until_permit, decided_by, decided_at, undo,
      liasse, liasse_regle
    )
    values (p_project_id, v_decision, coalesce(v_ids, '{}'), v_reason, v_note, v_snooze, v_permit, (select auth.uid()), now(),
      null, v_liasse, v_regle)
    on conflict (project_id) do update set
      decision = excluded.decision, company_ids = excluded.company_ids, reason = excluded.reason, note = excluded.note,
      snooze_until = excluded.snooze_until, snooze_until_permit = excluded.snooze_until_permit,
      decided_by = excluded.decided_by, decided_at = excluded.decided_at, undo = excluded.undo,
      liasse = excluded.liasse, liasse_regle = excluded.liasse_regle;
  end if;
  perform set_config('erigo.tri_resume', 'off', true);
end;
$function$;

delete from supabase_migrations.schema_migrations where version = '20261115260000';

commit;
