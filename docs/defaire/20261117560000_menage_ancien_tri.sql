-- Défaire la migration 20261117560000_menage_ancien_tri, en une seule transaction : decide_liasse, undo_liasse,
-- tri_visas_du_jour, tri_mettre_de_cote et la vue tri_par_entreprise reviennent avec leurs définitions et leurs droits d'avant
-- (repris de la base à 107 migrations), ainsi que la vue triage_classee et tri_gestes_du_jour (ménage élargi le 18.11.2026,
-- repris de la base à 112 migrations) ; les politiques d'écriture de project_triage et de triage_visas reviennent, avec les
-- droits d'écriture d'avant (anon compris sur project_triage, comme avant) ; puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Rien n'est perdu : la migration n'a supprimé aucune ligne. Ordre : après avoir défait 20261118210000 puis 20261118200000
-- si elles sont passées (elles viennent après elle) ; ensuite celle-ci, puis
-- 20261117557000, 20261117556000, 20261117555000, 20261117550000. Quand : seulement si le code qui appelait ces fonctions revient (l'ancien Tri, v3.5) ; le code de la v4 ne
-- les appelle pas.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117560000_menage_ancien_tri.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117560000_menage_ancien_tri.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117560000') then
    raise exception 'une migration plus récente que 20261117560000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117560000') then
    raise exception '20261117560000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

-- La file classée de l'ancien Tri (lue par day_counts jusqu'à 20261117556000) et ses droits.
create view public.triage_classee with (security_invoker = true) as
 SELECT c.project_id,
    c.kind,
    c.source,
    c.canton,
    c.commune,
    c.published_on,
    c.created_at,
    c.inquiry_end,
    c.offer_deadline,
    c.window_end,
    c.best_score,
    c.company_ids,
    c.companies_count,
    c.size,
    c.work_type,
    c.has_email,
    c.has_phone,
    c.has_architect_address,
    c.has_architect_name,
    c.has_applicant_address,
    c.architect_relevant_90d,
    c.architect_replies,
    c.architect_last_sent_at,
    c.decision,
    c.snooze_until,
    c.snooze_until_permit,
    c.due_today,
    p.architect,
    p.lots_cfc,
        CASE
            WHEN NOT COALESCE(c.due_today, false) OR c.decision IS NOT NULL THEN NULL::text
            WHEN (EXISTS ( SELECT 1
               FROM offer_drafts od
              WHERE od.project_id = c.project_id AND (od.status = ANY (ARRAY['brouillon'::text, 'pret'::text])))) THEN NULL::text
            WHEN c.kind = 'appel_offres'::text AND cardinality(p.lots_cfc) > 0 AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) l(code)
              WHERE "left"(l.code, 1) <> '2'::text)) AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) lot(code)
                 CROSS JOIN unnest(c.company_ids) cid(id)
                 JOIN companies co ON co.id = cid.id
                 CROSS JOIN LATERAL unnest(co.cfc_codes) metier(code)
                 CROSS JOIN LATERAL ( SELECT replace(lot.code, '.'::text, ''::text) AS l,
                        regexp_replace(metier.code, '\D'::text, ''::text, 'g'::text) AS m) d
              WHERE length(d.m) >= 2 AND (d.l ~~ (d.m || '%'::text) OR d.m ~~ (d.l || '%'::text)))) THEN 'autre_metier'::text
            WHEN p.architect ~* '(clima|chauffage|sanitaire|charpente|couverture|ferblant|[eé]nergie|groupe e( |$)|sun energy|construction bois|installat)'::text THEN 'installateur'::text
            WHEN c.kind = 'enquete'::text AND NOT (c.has_email OR c.has_phone OR c.has_architect_address OR c.has_applicant_address OR c.has_architect_name) THEN 'sans_contact'::text
            ELSE NULL::text
        END AS liasse_regle
   FROM triage_candidates c
     JOIN projects p ON p.id = c.project_id;
revoke all on public.triage_classee from anon, authenticated, service_role;
-- Dans l'ordre d'avant (la clé de service, puis l'équipe) : la liste des droits revient à l'identique.
grant all on public.triage_classee to service_role;
grant select on public.triage_classee to authenticated;

-- Les décisions du Tri d'un jour (lues par la pastille et le plan du jour jusqu'au code de 32548447), son commentaire et
-- ses droits.
CREATE OR REPLACE FUNCTION public.tri_gestes_du_jour(p_jour date DEFAULT NULL::date, p_entreprise uuid DEFAULT NULL::uuid)
 RETURNS TABLE(geste uuid, decision text, reason text, decided_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with bornes as (
    select j::timestamp at time zone 'Europe/Zurich' as debut, (j + 1)::timestamp at time zone 'Europe/Zurich' as fin
    from (select coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) as j) x
  ),
  lignes as (
    select l.geste, l.decision, l.reason, l.decided_at,
      row_number() over (partition by l.geste order by l.decided_at, l.company_id) as n
    from public.project_company_triage l
    cross join bornes b
    where l.origine = 'entreprise' and l.liasse is null
      and l.decided_at >= b.debut and l.decided_at < b.fin
      and (p_entreprise is null or l.company_id = p_entreprise)
  )
  select l.geste, l.decision, l.reason, l.decided_at from lignes l where l.n = 1 order by l.decided_at, l.geste;
$function$;
comment on function public.tri_gestes_du_jour(date, uuid) is
  'Les gestes du Tri d''un jour (aujourd''hui par défaut), un par décision, comme src/triage/gestes-du-jour.ts.';
revoke all on function public.tri_gestes_du_jour(date, uuid) from public, anon;
grant execute on function public.tri_gestes_du_jour(date, uuid) to authenticated, service_role;

-- La file du Tri par entreprise (20261115150000), son commentaire et ses droits.
create view public.tri_par_entreprise with (security_invoker = true) as
with best as (
  select m.project_id, max(m.score) as best_score, array_agg(m.company_id order by m.score desc) as company_ids,
    count(*) as companies_count
  from public.project_matches m
  where m.score >= 2
  group by m.project_id
), zurich as (
  select (now() at time zone 'Europe/Zurich')::date as today
)
select
  p.id as project_id,
  x.company_id,
  p.kind,
  p.source,
  p.canton,
  p.commune,
  p.published_on,
  p.created_at,
  p.inquiry_end,
  p.offer_deadline,
  w.window_end,
  b.best_score,
  b.company_ids,
  b.companies_count,
  p.architect,
  p.lots_cfc,
  t.decision,
  t.snooze_until,
  t.snooze_until_permit,
  t.geste,
  d.due_today,
  case
    when not coalesce(d.due_today, false) or t.decision is not null then null
    when exists (select 1 from public.offer_drafts od where od.project_id = p.id and od.status in ('brouillon', 'pret')) then null
    when p.kind = 'appel_offres' and cardinality(p.lots_cfc) > 0
      and not exists (select 1 from unnest(p.lots_cfc) as l(code) where left(l.code, 1) <> '2')
      and not exists (
        select 1
        from unnest(p.lots_cfc) as lot(code)
        cross join unnest(b.company_ids) as cid(id)
        join public.companies co on co.id = cid.id
        cross join lateral unnest(co.cfc_codes) as metier(code)
        cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as dd
        where length(dd.m) >= 2 and (dd.l like dd.m || '%' or dd.m like dd.l || '%')
      ) then 'autre_metier'
    when p.architect ~* '(clima|chauffage|sanitaire|charpente|couverture|ferblant|[eé]nergie|groupe e( |$)|sun energy|construction bois|installat)' then 'installateur'
    when p.kind = 'enquete' and not (
      ar.email is not null
      or ar.phone is not null
      or coalesce(coalesce(nullif(btrim(p.architect_contact), ''), ar.address) ~ '[1-9][0-9]{3}', false)
      or coalesce(coalesce(p.applicant, p.owner) ~ '[1-9][0-9]{3}' and p.source in ('fr_fo', 'ne_sitn'), false)
      or nullif(btrim(p.architect), '') is not null
    ) then 'sans_contact'
  end as liasse_regle
from best b
join public.projects p on p.id = b.project_id
cross join zurich z
cross join lateral unnest(b.company_ids) as x(company_id)
cross join lateral (
  select case when p.kind = 'appel_offres' then (p.offer_deadline at time zone 'Europe/Zurich')::date else p.inquiry_end end as window_end
) w
left join public.architects ar on ar.id = p.architect_id
left join lateral (
  select l.decision, l.snooze_until, l.snooze_until_permit, l.liasse_regle, l.geste
  from public.project_company_triage l
  where l.project_id = p.id and (l.company_id = x.company_id or l.company_id is null)
  order by l.company_id nulls last
  limit 1
) t on true
cross join lateral (
  select coalesce(t.snooze_until_permit and p.decision in ('Accordé', 'Permis délivré', 'Réalisé'), false) as permit_due
) s
cross join lateral (
  select coalesce(w.window_end <= z.today + 7 or p.created_at >= now() - interval '48 hours' or t.decision = 'plus_tard', false) as due_today
) d
where (t.decision is null or (t.decision = 'plus_tard' and (t.snooze_until <= z.today or s.permit_due)))
  and not exists (select 1 from public.project_contacts c where c.project_id = p.id and c.status <> 'ignore')
  and not exists (select 1 from public.offer_drafts od where od.project_id = p.id and od.status = 'envoye')
  and (
    (p.kind = 'appel_offres' and p.offer_deadline > now())
    or (p.kind = 'enquete' and p.inquiry_end >= z.today)
    or (p.kind = 'enquete' and p.inquiry_end is null and p.published_on >= z.today - 45)
    or s.permit_due
    or (t.decision = 'plus_tard' and t.liasse_regle = 'sans_contact' and t.snooze_until <= z.today)
  );

comment on view public.tri_par_entreprise is
  'File du Tri, une ligne par chantier et par entreprise encore à trier pour elle, avec son groupe (liasse_regle).';
revoke all on public.tri_par_entreprise from anon, authenticated, service_role;
grant select on public.tri_par_entreprise to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.decide_liasse(p_regle text, p_project_ids uuid[], p_today date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_liasse uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_n integer;
  v_k integer;
begin
  if p_regle is null or p_regle not in ('autre_metier', 'sans_contact') then
    raise exception 'liasse sans réponse proposée : %', coalesce(p_regle, 'nulle') using errcode = '22023';
  end if;
  if coalesce(cardinality(p_project_ids), 0) = 0 or cardinality(p_project_ids) > 300 then
    raise exception 'de 1 à 300 chantiers par visa' using errcode = '22023';
  end if;

  -- Lot 13 : les verrous de tous les chantiers demandés avant d'écrire, dans l'ordre de tri_verrouiller (lignes triées,
  -- puis paquets triés) ; le déclencheur reprend ensuite des verrous déjà tenus (aucun interblocage avec un geste en bloc).
  perform 1 from public.project_triage t where t.project_id = any (p_project_ids) order by t.project_id for update;
  for v_k in select distinct public.tri_paquet(x) from unnest(p_project_ids) as x where x is not null order by 1 loop
    perform pg_advisory_xact_lock(7313, v_k);
  end loop;

  insert into public.project_triage (
    project_id, decision, company_ids, reason, note, snooze_until, snooze_until_permit,
    decided_by, decided_at, undo, liasse, liasse_regle
  )
  select
    c.project_id,
    case p_regle when 'autre_metier' then 'ecarter' else 'plus_tard' end,
    coalesce(c.company_ids, '{}'::uuid[]),
    case p_regle when 'autre_metier' then 'pas_notre_metier' end,
    null,
    -- Report « sans personne à joindre » : au permis délivré (Vaud, seul canton dont le permis est relevé) et au plus tard
    -- 60 jours après la fin d'enquête (jour du visa sans fin connue).
    case p_regle when 'sans_contact' then coalesce(c.inquiry_end, p_today) + 60 end,
    p_regle = 'sans_contact' and c.source = 'vd_camac',
    (select auth.uid()),
    v_at,
    jsonb_build_object(
      'projectId', c.project_id, 'previous', null, 'previousUndo', null, 'drafts', '[]'::jsonb,
      'createdContactId', null, 'shelvedContact', null, 'writtenAt', to_jsonb(v_at)
    ),
    v_liasse,
    p_regle
  from public.triage_classee c
  where c.liasse_regle = p_regle
    and c.project_id = any (p_project_ids)
  on conflict (project_id) do nothing;
  get diagnostics v_n = row_count;

  if v_n > 0 then
    insert into public.triage_visas (id, regle, n, decided_at, decided_by)
    values (v_liasse, p_regle, v_n, v_at, (select auth.uid()));
  end if;

  return jsonb_build_object(
    'liasse', case when v_n > 0 then v_liasse end,
    'n', v_n,
    'ignores', (select count(distinct x) from unnest(p_project_ids) x) - v_n,
    'decided_at', v_at
  );
end;
$function$;
revoke all on function public.decide_liasse(text, uuid[], date) from public, anon;
grant execute on function public.decide_liasse(text, uuid[], date) to authenticated, service_role;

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
    perform public.refuser('P0002', 'visa introuvable', 404);
  end if;

  v_n := 0;
  if exists (select 1 from public.project_company_triage l where l.geste = p_liasse and l.origine = 'entreprise')
    -- 20261115220000 : les copies d'un retrait sous ce visa s'annulent aussi par tri_annuler_geste.
    or exists (select 1 from public.project_company_triage l where l.liasse = p_liasse and l.origine = 'recopie')
    -- 20261115260000 : une ligne pour tout le chantier sous ce visa que l'effacement de l'ancien chemin (plus bas) ne
    -- défera pas : chantier décidé aussi entreprise par entreprise, ou résumé qui n'a plus le visa à son heure.
    or exists (
      select 1 from public.project_company_triage l
      where l.company_id is null and l.liasse = p_liasse
        and (exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.origine in ('entreprise', 'recopie'))
          or not exists (select 1 from public.project_triage t
                         where t.project_id = l.project_id and t.liasse = p_liasse and t.decided_at = v_visa.decided_at))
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
revoke all on function public.undo_liasse(uuid) from public, anon;
grant execute on function public.undo_liasse(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tri_visas_du_jour(p_jour date DEFAULT NULL::date, p_company uuid DEFAULT NULL::uuid)
 RETURNS TABLE(liasse uuid, regle text, n integer, restants integer, chantiers uuid[], concernes integer, nouveau_chemin boolean, decided_at timestamp with time zone, decided_by uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select v.id, v.regle, v.n,
    (select count(distinct l.project_id)::int from public.project_company_triage l where l.liasse = v.id),
    (select coalesce(array_agg(distinct l.project_id order by l.project_id), '{}'::uuid[])
     from public.project_company_triage l where l.liasse = v.id),
    case when p_company is not null then (
      select count(distinct l.project_id)::int
      from public.project_company_triage l
      where l.liasse = v.id and (l.company_id = p_company or l.company_id is null)
        and exists (select 1 from public.project_matches m where m.project_id = l.project_id and m.company_id = p_company and m.score >= 2)
    ) end,
    exists (select 1 from public.project_company_triage l where l.liasse = v.id and l.origine = 'entreprise'),
    v.decided_at, v.decided_by
  from public.triage_visas v
  where v.annule_at is null
    and v.decided_at >= coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date)::timestamp at time zone 'Europe/Zurich'
    and v.decided_at < (coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) + 1)::timestamp at time zone 'Europe/Zurich'
  order by v.decided_at desc, v.id;
$function$;
revoke all on function public.tri_visas_du_jour(date, uuid) from public, anon;
grant execute on function public.tri_visas_du_jour(date, uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tri_mettre_de_cote(p_regle text, p_project_ids uuid[], p_company_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := (now() at time zone 'Europe/Zurich')::date;
  v_liasse uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_projets uuid[];
  v_entreprises uuid[];
  v_p uuid;
  v_lignes integer;
  v_chantiers integer;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_regle is null or p_regle not in ('autre_metier', 'sans_contact') then
    raise exception 'groupe sans réponse proposée : %', coalesce(p_regle, 'nul') using errcode = '22023';
  end if;
  select array_agg(distinct x order by x) into v_projets from unnest(p_project_ids) as x where x is not null;
  if coalesce(cardinality(v_projets), 0) = 0 or cardinality(v_projets) > 300 then
    raise exception 'de 1 à 300 chantiers par visa' using errcode = '22023';
  end if;
  if p_company_ids is not null then
    select array_agg(distinct x order by x) into v_entreprises from unnest(p_company_ids) as x where x is not null;
    if coalesce(cardinality(v_entreprises), 0) = 0 or cardinality(v_entreprises) > 20 then
      raise exception 'de 1 à 20 entreprises, ou aucun choix pour toutes' using errcode = '22023';
    end if;
    if (select count(*) from public.companies c where c.id = any (v_entreprises)) <> cardinality(v_entreprises) then
      perform public.refuser('P0002', 'entreprise introuvable', 404);
    end if;
  end if;

  perform public.tri_verrouiller(v_projets);

  insert into public.project_company_triage (
    project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
    geste, geste_n, origine, avant, brouillons, decided_by, decided_at
  )
  select
    f.project_id, f.company_id,
    case p_regle when 'autre_metier' then 'ecarter' else 'plus_tard' end,
    case p_regle when 'autre_metier' then 'pas_notre_metier' end,
    null,
    case p_regle when 'sans_contact' then coalesce(f.inquiry_end, v_today) + 60 end,
    p_regle = 'sans_contact' and f.source = 'vd_camac',
    v_liasse, p_regle, v_liasse, 1, 'entreprise', null, '[]'::jsonb, (select auth.uid()), v_at
  from public.tri_par_entreprise f
  where f.liasse_regle = p_regle
    and f.project_id = any (v_projets)
    and (v_entreprises is null or f.company_id = any (v_entreprises))
  on conflict (project_id, company_id) do nothing;
  get diagnostics v_lignes = row_count;

  select count(distinct l.project_id) into v_chantiers from public.project_company_triage l where l.geste = v_liasse;
  if v_lignes > 0 then
    update public.project_company_triage l set geste_n = v_lignes where l.geste = v_liasse;
    insert into public.triage_visas (id, regle, n, decided_at, decided_by)
    values (v_liasse, p_regle, v_chantiers, v_at, (select auth.uid()));
    for v_p in select distinct l.project_id from public.project_company_triage l where l.geste = v_liasse order by 1 loop
      perform public.tri_resumer(v_p);
    end loop;
  end if;

  return jsonb_build_object(
    'liasse', case when v_lignes > 0 then v_liasse end,
    'geste', case when v_lignes > 0 then v_liasse end,
    'n', v_chantiers,
    'lignes', v_lignes,
    'ignores', cardinality(v_projets) - v_chantiers,
    'decided_at', v_at
  );
end;
$function$;
revoke all on function public.tri_mettre_de_cote(text, uuid[], uuid[]) from public, anon, service_role;
grant execute on function public.tri_mettre_de_cote(text, uuid[], uuid[]) to authenticated;

-- project_triage : les écritures de l'équipe et les droits d'avant.
create policy "Équipe : création des décisions de tri" on public.project_triage
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : modification des décisions de tri" on public.project_triage
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
create policy "Équipe : suppression des décisions de tri" on public.project_triage
  for delete to authenticated using ((select public.is_team_member()));
grant all on public.project_triage to anon;
grant insert, update, delete, truncate on public.project_triage to authenticated, service_role;

-- triage_visas : de même (anon n'y avait aucun droit).
create policy "Équipe : création des visas du tri" on public.triage_visas
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : modification des visas du tri" on public.triage_visas
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
grant insert, update, delete, truncate on public.triage_visas to authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261117560000';

commit;
