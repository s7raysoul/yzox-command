-- Défaire la migration 20261115190000_tout_montrer (v4.0, lot 13), en une seule transaction : retour du rail, de la page et
-- des nombres du lot 11, des verrous du Tri (tri_verrouiller, project_triage_verrou, decide_liasse, undo_liasse), de
-- tri_decider et tri_annuler_geste
-- et du déclencheur de date des brouillons (définitions exactes de 20261115150000 et d'avant), retrait de la vue
-- nouveaux_par_entreprise et des nouvelles fonctions, puis de la migration dans supabase_migrations.schema_migrations.
--
-- Les données ne sont pas touchées : les décisions écrites entre-temps par tri_ecarter_sous_note restent (des lignes
-- « écarter » ordinaires de project_company_triage, motif « autre », précision « Écarté en bloc le … ») ; elles s'annulent,
-- avant de défaire, par tri_annuler_geste si on le veut. Les brouillons ne sont pas touchés.
--
-- Ordre pour défaire toute la v4.0 : 20261115200000, puis ce script, puis 20261115180000, 20261115170000, 20261115160000, 20261115150000,
-- 20261115140000, 20261115120000, 20261115110000, 20261115100000. Lancé quand une migration plus récente est en place, il
-- s'arrête sur une erreur claire, sans rien changer.
--
-- Quand : seulement APRÈS avoir republié un code qui n'appelle plus chantiers_page avec p_note_min ou p_cle, ni
-- chantiers_chiffres avec p_note_min, ni les nouvelles fonctions (docs/deploiement.md, « Défaire »).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115190000_tout_montrer.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115190000_tout_montrer.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il ne change rien.

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115190000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115190000') then
    raise exception 'une migration plus récente que 20261115190000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115190000') then
    raise exception '20261115190000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115190000') then
    raise exception 'une migration plus récente que 20261115190000 est en place : défaites-la d''abord';
  end if;
end;
$$;

-- Déjà défaite (l'ancienne page à quatre paramètres est là) : rien à faire.
do $$
begin
  if to_regprocedure('public.chantiers_page(uuid[], text, integer, integer)') is not null
    and to_regclass('public.nouveaux_par_entreprise') is null then
    raise notice '20261115190000 déjà défaite : rien à faire';
  end if;
end;
$$;

drop function if exists public.tri_retirer_decision(uuid, uuid);
drop function if exists public.tri_ecarter_sous_note(uuid, integer, text);
drop function if exists public.tri_ecarter_sous_note(uuid, integer);
drop function if exists public.tri_compter_sous_note(uuid, integer);
drop function if exists public.tri_cibles_sous_note(uuid, integer);
drop function if exists public.tri_empreinte_cibles(uuid[], integer[], text[]);
drop function if exists public.chantiers_chiffres(uuid[], integer);
drop function if exists public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean);
drop function if exists public.chantiers_page(uuid[], text, integer, integer, integer, text);
drop function if exists public.notes_des_chantiers(uuid[], uuid[]);
drop function if exists public.debut_derniere_collecte();

-- Le déclencheur de date des brouillons, comme avant (set_updated_at).
drop trigger if exists offer_drafts_updated_at on public.offer_drafts;
create trigger offer_drafts_updated_at
before update on public.offer_drafts
for each row execute function public.set_updated_at();
drop function if exists public.offer_drafts_updated_at();

-- Les verrous du Tri (un verrou consultatif par chantier), tri_decider et tri_annuler_geste du lot 11.
CREATE OR REPLACE FUNCTION public.tri_verrouiller(p_project_ids uuid[])
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_p uuid;
begin
  perform 1 from public.project_triage t where t.project_id = any (p_project_ids) order by t.project_id for update;
  for v_p in select distinct x from unnest(p_project_ids) as x where x is not null order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('tri:' || v_p::text, 0));
  end loop;
end;
$function$;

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
    perform pg_advisory_xact_lock(hashtextextended('tri:' || old.project_id::text, 0));
  end if;
  if tg_op = 'DELETE'
    and coalesce(current_setting('erigo.tri_resume', true), '') <> 'on'
    and exists (select 1 from public.project_company_triage l where l.project_id = old.project_id and l.origine = 'entreprise')
    and exists (select 1 from public.projects p where p.id = old.project_id) then
    raise exception 'Ce chantier a des décisions prises pour une seule entreprise : annulez-les d''abord.'
      using errcode = '55000';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform pg_advisory_xact_lock(hashtextextended('tri:' || new.project_id::text, 0));
    return new;
  end if;
  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION public.tri_decider(p_project_id uuid, p_company_ids uuid[], p_decision text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_snooze_until date DEFAULT NULL::date, p_snooze_permit boolean DEFAULT false)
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

  -- Le même geste redemandé à la suite : rendu tel quel, sans rien réécrire.
  select min(l.geste::text)::uuid into v_meme
  from public.project_company_triage l
  where l.project_id = p_project_id and l.company_id = any (v_ids)
  having count(*) = cardinality(v_ids) and count(distinct l.geste) = 1
    and bool_and(l.origine = 'entreprise' and l.liasse is null and l.geste_n = cardinality(v_ids)
      and l.decision = p_decision and l.reason is not distinct from p_reason
      and l.note is not distinct from case when p_decision = 'ecarter' then v_note end
      and l.snooze_until is not distinct from p_snooze_until and l.snooze_until_permit = coalesce(p_snooze_permit, false));
  if v_meme is not null and (select count(*) from public.project_company_triage l where l.geste = v_meme) = cardinality(v_ids) then
    return jsonb_build_object(
      'geste', v_meme,
      'decided_at', (select max(l.decided_at) from public.project_company_triage l where l.geste = v_meme),
      'inchange', true,
      'lignes', (
        select jsonb_agg(jsonb_build_object(
          'company_id', l.company_id, 'decision', l.decision,
          'avant', case when l.avant is not null then jsonb_build_object('pour', 'entreprise', 'decision', l.avant ->> 'decision',
            'decided_by', l.avant -> 'decided_by', 'decided_at', l.avant -> 'decided_at') end,
          'brouillons_ecartes', jsonb_array_length(l.brouillons)) order by l.company_id)
        from public.project_company_triage l where l.geste = v_meme));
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
        select od.id, od.status from public.offer_drafts od
        where od.project_id = p_project_id and od.company_id = v_cid and od.status in ('brouillon', 'pret')
        for update
      ),
      mis as (
        update public.offer_drafts od set status = 'ignore' from avant a where od.id = a.id
        returning a.id, a.status
      )
      select coalesce(jsonb_agg(jsonb_build_object('id', mis.id, 'status', mis.status) order by mis.id), '[]'::jsonb)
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

  return jsonb_build_object('geste', v_geste, 'decided_at', v_at, 'inchange', false, 'lignes', v_lignes);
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
  ) x;
  if v_projets is null then
    if exists (select 1 from public.project_company_triage l where l.geste = p_geste) then
      raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
    end if;
    raise exception 'rien à annuler : ce geste est déjà défait ou remplacé' using errcode = 'P0002';
  end if;
  -- Des lignes de l'ancien chemin à ce geste : seulement pour un visa (voir plus haut), jamais pour un geste de tri_decider.
  if exists (select 1 from public.project_company_triage l where l.geste = p_geste and l.origine <> 'entreprise')
    and not v_est_visa then
    raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
  end if;

  perform public.tri_verrouiller(v_projets);

  -- Relu sous les verrous : les lignes d'entreprise encore à ce geste.
  select max(l.geste_n), array_agg(distinct l.liasse) filter (where l.liasse is not null)
  into v_total, v_visas
  from public.project_company_triage l where l.geste = p_geste and l.origine = 'entreprise';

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
    where l.geste = p_geste and l.origine = 'entreprise'
    order by l.project_id, l.company_id
    for update
  loop
    update public.offer_drafts od set status = b.status
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status from jsonb_array_elements(v_l.brouillons) e) b
    where od.id = b.id and od.status = 'ignore' and b.status in ('brouillon', 'pret');
    get diagnostics v_k = row_count;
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

-- decide_liasse et undo_liasse d'avant (sans les verrous pris d'abord).
CREATE OR REPLACE FUNCTION public.decide_liasse(p_regle text, p_project_ids uuid[], p_today date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_liasse uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_n integer;
begin
  if p_regle is null or p_regle not in ('autre_metier', 'sans_contact') then
    raise exception 'liasse sans réponse proposée : %', coalesce(p_regle, 'nulle') using errcode = '22023';
  end if;
  if coalesce(cardinality(p_project_ids), 0) = 0 or cardinality(p_project_ids) > 300 then
    raise exception 'de 1 à 300 chantiers par visa' using errcode = '22023';
  end if;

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
begin
  select * into v_visa from public.triage_visas v where v.id = p_liasse for update;
  if not found then
    raise exception 'visa introuvable' using errcode = 'P0002';
  end if;

  v_n := 0;
  if exists (select 1 from public.project_company_triage l where l.geste = p_liasse and l.origine = 'entreprise')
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

drop function if exists public.tri_paquet(uuid);

-- Le rail du lot 11 (sans note_tri, fin_proche, nouveau_du_matin), recréé seulement s'il n'est pas déjà celui-là.
do $do$
begin
  if exists (select 1 from pg_proc where oid = to_regprocedure('public.chantiers_rail(uuid[])')
             and 'note_tri' = any (proargnames)) then
    drop function public.chantiers_rail(uuid[]);
  end if;
end;
$do$;
drop function if exists public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean);
drop view if exists public.nouveaux_par_entreprise;
drop function if exists public.tri_decision_de(uuid, uuid);
drop function if exists public.tri_ancien_garde_pour(uuid, uuid);

do $do$
begin
  if to_regprocedure('public.chantiers_rail(uuid[])') is null then
    execute $rail$
create function public.chantiers_rail(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[])
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_delai integer := public.rail_jours_delai_passe();
begin
  return query
  with
  actives as materialized (
    select c.id from public.companies c where c.is_active
  ),
  -- Décisions du Tri (une ligne par chantier et par entreprise, ou pour tout le chantier), lues une fois.
  lignes as materialized (
    select l.project_id, l.company_id, l.decision, l.cochees, l.liasse, l.decided_at from public.project_company_triage l
  ),
  -- File du Tri avec ses groupes, lue une fois : une ligne par chantier et par entreprise encore à trier pour elle.
  file as materialized (
    select c.project_id, c.company_id, c.due_today, c.company_ids, c.liasse_regle, c.decision, c.snooze_until, c.created_at, c.lots_cfc,
      coalesce(c.due_today and c.liasse_regle in ('autre_metier', 'sans_contact'), false) as en_bloc,
      -- Appel d'offres du jour, non décidé pour l'entreprise, sans brouillon commencé, dont tous les lots officiels sont du bâtiment (groupe 2) :
      -- ses lots se vérifient entreprise par entreprise (mêmes conditions que la liasse « autre métier » de triage_classee).
      coalesce(c.due_today, false) and c.decision is null and c.kind = 'appel_offres' and cardinality(c.lots_cfc) > 0
        and not exists (select 1 from unnest(c.lots_cfc) as l(code) where left(l.code, 1) <> '2')
        and not exists (select 1 from public.offer_drafts od where od.project_id = c.project_id and od.status in ('brouillon', 'pret'))
        as lots_a_verifier
    from public.tri_par_entreprise c
  ),
  -- Délai fermé ces 7 derniers jours : un appel d'offres dès son heure limite passée (ce matin compris), une enquête le
  -- lendemain de sa fin suivie (rail_fin_suivie).
  fermes as materialized (
    select p.id, x.fin
    from public.projects p
    cross join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) x
    where x.fin >= v_jour - 7
      and case when p.kind = 'appel_offres' then p.offer_deadline <= now() else x.fin < v_jour end
  ),
  -- Entreprises pertinentes (score 2 ou plus) des seuls chantiers qui en ont besoin : décisions pour tout le chantier et
  -- fermés récents. project_id = any descend jusqu'aux clés primaires : la vue n'est pas calculée en entier.
  pertinentes as materialized (
    select m.project_id, array_agg(m.company_id order by m.score desc, m.company_id) as ids
    from public.project_matches m
    where m.score >= 2
      and m.project_id = any (array(select l.project_id from lignes l where l.company_id is null union select f.id from fermes f))
    group by m.project_id
  ),
  -- Décisions hors de la file, entreprise par entreprise : la ligne de l'entreprise, sinon la décision pour tout le
  -- chantier (ancien Tri et reprise), qui vaut pour chaque entreprise pertinente sans ligne à elle. Gardé pour tout le
  -- chantier avec des entreprises cochées (cochees, portées par la ligne elle-même) : les cochées ont leur ligne, les autres
  -- ne sont pas retenues (aucune paire), même quand une ligne d'entreprise change ou disparaît. Décision pour tout le chantier
  -- sans aucune entreprise pertinente ni ligne d'entreprise : une paire sans entreprise, vue seulement avec toutes.
  decisions as materialized (
    select l.project_id, l.company_id, l.decision, l.liasse, l.decided_at
    from lignes l
    where l.company_id is not null
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = l.company_id)
    union all
    select l.project_id, x.cid, l.decision, l.liasse, l.decided_at
    from lignes l
    left join pertinentes pe on pe.project_id = l.project_id
    cross join lateral unnest(
      case
        when pe.ids is not null then pe.ids
        when not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id is not null) then array[null::uuid]
        else '{}'::uuid[]
      end
    ) as x(cid)
    where l.company_id is null
      and not (l.decision = 'garder' and cardinality(l.cochees) > 0)
      and (x.cid is null or (
        not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id = x.cid)
        and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = x.cid)))
  ),
  a_valider as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'a_valider'
  ),
  readiness as materialized (
    select * from public.draft_readiness(v_jour)
  ),
  -- Tours de questions des appels d'offres suivis : simap (raw.detail.dates.qnas[].date) et fiche du dossier lu par l'IA
  -- (key_dates dont le libellé parle de questions). prochain : le premier à partir d'aujourd'hui ; passees : des dates sont
  -- connues et toutes sont passées.
  questions as materialized (
    select p.id as project_id,
      min(x.jour) filter (where x.jour >= v_jour) as prochain,
      count(x.jour) > 0 and count(x.jour) filter (where x.jour >= v_jour) = 0 as passees
    from public.projects p
    cross join lateral (
      select public.jour_ou_nul(e.value ->> 'date') as jour
      from jsonb_array_elements(case when jsonb_typeof(p.raw -> 'detail' -> 'dates' -> 'qnas') = 'array'
        then p.raw -> 'detail' -> 'dates' -> 'qnas' else '[]'::jsonb end) e
      union all
      select public.jour_ou_nul(k.value ->> 'date')
      from public.tender_dossiers td
      cross join lateral jsonb_array_elements(case when jsonb_typeof(td.extraction -> 'key_dates') = 'array'
        then td.extraction -> 'key_dates' else '[]'::jsonb end) k
      where td.project_id = p.id and td.status = 'done' and k.value ->> 'label' ~* 'question'
    ) x
    where p.kind = 'appel_offres'
      and p.id in (select f.project_id from file f union select r.project_id from readiness r union select d.project_id from decisions d)
    group by p.id
  ),
  -- Toutes les paires (chantier, entreprise). rang : 1 à 5 sur le rail, 0 hors du rail. hors_ordre : priorité d'un état
  -- hors du rail (le plus petit l'emporte). poids : à rang égal sur le rail, la ligne qui décrit le mieux le chantier.
  paires as (
    -- File du Tri : Nouveau (du jour, à décider un par un), groupe du Tri à mettre de côté en bloc (en_bloc : exactement ce
    -- que decide_liasse peut viser), lot d'une autre entreprise, ou délai encore loin. Un appel d'offres dont aucun lot
    -- officiel ne correspond aux métiers de l'entreprise, mais qui est du métier d'une autre entreprise (sinon tout le
    -- chantier serait dans le groupe du Tri), est pour elle « hors_metier » : rien à décider pour elle, il ne se met pas de
    -- côté en bloc (ce serait l'écarter pour l'autre entreprise) ; « à rendre » ne lui montre que des offres de son métier.
    select
      f.project_id, null::uuid as quote_id, x.cid as company_id,
      case when f.due_today and not f.en_bloc and not b.hors_metier then 1 else 0 end as rang,
      case when not coalesce(f.due_today, false) then 'reserve' when f.en_bloc then 'en_bloc' when b.hors_metier then 'hors_metier' end as hors,
      case when f.en_bloc then 5 when b.hors_metier then 6 else 8 end as hors_ordre, 1 as poids,
      case when f.en_bloc then f.liasse_regle when b.hors_metier then 'hors_metier' when f.decision = 'plus_tard' then 'revenu' else 'propose' end as sous_etat,
      null::text as blocage,
      case when f.decision = 'plus_tard' and f.snooze_until is not null
        then greatest(f.created_at, f.snooze_until::timestamp at time zone 'Europe/Zurich') else f.created_at end as entre_le,
      null::date as relance_on, null::text as sent_via, 0 as trous, 0 as prix_manquants,
      false as relire, false as questions, false as attente, false as a_envoyer, false as a_completer, false as relance,
      -- Lettre ou offre ouvrable (brouillon ou message commun pas parti) et ce qui lui manque.
      null::uuid as objet_id, null::text as objet_sorte, false as m_dest, 0 as m_fiche
    from file f
    cross join lateral (select f.company_id) as x(cid)
    cross join lateral (
      select not f.en_bloc and f.lots_a_verifier and not m.du_metier as hors_metier
      from (
        select exists (
          select 1
          from public.companies co
          cross join unnest(f.lots_cfc) as lot(code)
          cross join unnest(co.cfc_codes) as metier(code)
          cross join lateral (select replace(lot.code, '.', '') as l, regexp_replace(metier.code, '\D', '', 'g') as m) as d
          where co.id = x.cid and length(d.m) >= 2 and (d.l like d.m || '%' or d.m like d.l || '%')
        ) as du_metier
      ) m
    ) b

    union all
    -- Décisions du Tri hors de la file, une paire par entreprise (decisions) : gardé, écarté, reporté, mis de côté.
    select
      d.project_id, null, x.cid,
      case when d.decision = 'garder' then 2 else 0 end,
      case
        when d.decision = 'garder' then null
        when d.liasse is not null then 'mis_de_cote'
        when d.decision = 'ecarter' then 'ecarte'
        else 'plus_tard'
      end,
      case when d.liasse is not null then 2 when d.decision = 'ecarter' then 3 else 4 end,
      1,
      case when d.decision = 'garder' then 'a_preparer' else d.decision end,
      case when d.decision = 'garder' then 'lettre_a_preparer' end,
      d.decided_at,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from decisions d
    cross join lateral (select d.company_id) as x(cid)

    union all
    -- Brouillons ouverts, hors message commun (le message commun décrit alors le chantier).
    select
      r.project_id, null, r.company_id, 2, null, 0, 2,
      case when r.letter_ready then 'pret' when r.questions_ready and not coalesce(q.passees, false) then 'questions_pretes' else 'a_completer' end,
      case
        when r.window_closed_on is not null then 'delai_passe'
        when r.kind = 'prise_de_contact' and r.missing_recipient then 'sans_destinataire'
        when r.holes > 0 then 'infos_manquantes'
        when r.fiche_manques > 0 then 'fiche_incomplete'
        when not r.letter_ready then 'texte_vide'
      end,
      od.created_at,
      null, null, r.holes, 0,
      r.letter_ready,
      r.kind = 'offre' and r.questions_ready and not coalesce(q.passees, false),
      not r.letter_ready and r.window_closed_on is null,
      false, false, false,
      r.draft_id, r.kind, r.kind = 'prise_de_contact' and r.missing_recipient, r.fiche_manques
    from readiness r
    join public.offer_drafts od on od.id = r.draft_id
    left join questions q on q.project_id = r.project_id
    where not r.common_message

    union all
    -- Messages communs : pas encore partis (Gardé), partis (Contacté, seulement pour une entreprise qui n'a aucune ligne
    -- d'envoi sur ce chantier, rattachée au message ou envoyée seule avant lui, que l'envoi du message n'écrase pas : sinon
    -- c'est cette ligne et son suivi qui disent l'étape, perdu compris), écartés.
    select
      pc.project_id, null, x.cid,
      case when pc.status = 'envoye' then 3 when pc.status = 'ignore' then 0 else 2 end,
      case when pc.status = 'ignore' then 'ecarte' end,
      9, 2,
      case pc.status
        when 'preparation' then 'en_redaction'
        when 'pret' then 'pret'
        when 'a_imprimer' then 'a_poster'
        when 'erreur' then 'erreur'
        when 'envoye' then 'parti'
        else 'ecarte'
      end,
      case
        when pc.status = 'preparation' then 'en_redaction'
        when pc.status = 'erreur' then 'erreur_redaction'
        when pc.status in ('pret', 'a_imprimer') and not m.joignable then 'sans_destinataire'
        when pc.status in ('pret', 'a_imprimer') and m.trous > 0 then 'infos_manquantes'
      end,
      case when pc.status = 'envoye' then coalesce(pc.sent_at, pc.updated_at) else pc.created_at end,
      null, case when pc.status = 'envoye' then pc.sent_via end,
      case when pc.status in ('pret', 'a_imprimer') then m.trous else 0 end, 0,
      pc.status in ('pret', 'a_imprimer') and m.joignable and m.trous = 0,
      false,
      pc.status in ('pret', 'a_imprimer') and not (m.joignable and m.trous = 0),
      false, false, false,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then pc.id end,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then 'message_commun' end,
      pc.status in ('pret', 'a_imprimer') and not m.joignable, 0
    from public.project_contacts pc
    cross join lateral unnest(pc.company_ids) as x(cid)
    cross join lateral (
      select
        -- Destinataire joignable par le canal choisi (sans canal : contact à trouver) ; adresse postale avec un NPA.
        coalesce(case pc.channel
          when 'email' then nullif(btrim(pc.recipient_email), '') is not null
          when 'courrier' then nullif(btrim(pc.recipient_name), '') is not null and pc.recipient_address ~ '[1-9][0-9]{3}'
          when 'telephone' then nullif(btrim(pc.recipient_phone), '') is not null
        end, false) as joignable,
        -- Trous des textes que le canal envoie (sentTexts de src/contacts/content.ts), comme day_counts.
        (select coalesce(sum(regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')), 0)::int
         from (
           select pc.content ->> 'cover_letter' as texte where pc.channel = 'courrier'
           union all select pc.content ->> 'call_script' where pc.channel = 'telephone'
           union all select pc.content ->> 'email_subject' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
           union all select pc.content ->> 'email_body' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
         ) t
         where t.texte is not null) as trous
    ) m
    where not (pc.status = 'envoye'
      and exists (select 1 from public.offer_drafts od
                  where od.project_id = pc.project_id and od.company_id = x.cid and od.status = 'envoye'))

    union all
    -- Envois (brouillon seul ou ligne d'un message commun) : le suivi dit l'étape. La relance d'un message commun est sur
    -- sa ligne signataire ; elle vaut pour toutes ses entreprises.
    select
      d.project_id, null, d.company_id,
      case d.outcome when 'gagne' then 5 when 'devis' then 4 when 'perdu' then 0 else 3 end,
      case when d.outcome = 'perdu' then 'perdu' end,
      1, 3,
      case d.outcome
        when 'reponse' then 'reponse'
        when 'visite' then 'visite'
        when 'devis' then 'devis_note'
        when 'gagne' then 'gagne'
        when 'perdu' then 'perdu'
        else 'en_attente'
      end,
      case
        when d.outcome in ('gagne', 'perdu') then null
        when s.relance then 'relance_due'
        when s.relance_on is null then 'relance_a_dater'
      end,
      case
        when d.outcome = 'gagne' then coalesce(d.outcome_updated_at, d.sent_at)
        when d.outcome = 'devis' then coalesce(d.quoted_at, d.outcome_updated_at, d.sent_at)
        when d.outcome = 'perdu' then coalesce(d.outcome_updated_at, d.sent_at)
        else coalesce(d.sent_at, d.updated_at)
      end,
      s.relance_on, coalesce(pc.sent_via, d.sent_via), 0, 0,
      false, false, false, false, false, s.relance, null, null, false, 0
    from public.offer_drafts d
    left join public.project_contacts pc on pc.id = d.contact_id
    left join lateral (
      select l.id, l.next_action_on
      from public.offer_drafts l
      where d.group_member and l.contact_id = d.contact_id and not l.group_member and l.status = 'envoye'
      limit 1
    ) lead on true
    cross join lateral (
      select
        case when d.outcome is null or d.outcome not in ('gagne', 'perdu') then coalesce(d.next_action_on, lead.next_action_on) end as relance_on
    ) r0
    cross join lateral (
      select
        r0.relance_on,
        (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
          and (r0.relance_on <= v_jour
            or exists (select 1 from a_valider v where v.draft_id = d.id or v.draft_id = lead.id)) as relance
    ) s
    where d.status = 'envoye'

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 10, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, null, null, false, 0
    from public.offer_drafts d
    where d.status = 'ignore'

    union all
    -- Devis sur plans : signé, perdu, ou Devis (lecture, à compléter, prêt, envoyé, lu).
    select
      q.project_id, q.id, q.company_id,
      case when g.signe then 5 when q.outcome = 'perdu' then 0 else 4 end,
      case when not g.signe and q.outcome = 'perdu' then 'perdu' end,
      1, 4,
      case
        when g.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then 'lecture'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null then case when g.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end,
      case
        when g.signe or q.outcome = 'perdu' then null
        when q.status = 'processing' then 'lecture_en_cours'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null and g.prix_manquants > 0 then 'prix_manquant'
        when q.sent_at is null then 'devis_non_envoye'
        when g.relance then 'relance_due'
        when q.next_action_on is null then 'relance_a_dater'
      end,
      case
        when g.signe then coalesce(q.accepted_at, q.outcome_updated_at, q.sent_at, q.created_at)
        when q.outcome = 'perdu' then coalesce(q.outcome_updated_at, q.created_at)
        else q.created_at
      end,
      case when not g.signe and q.outcome is distinct from 'perdu' and q.sent_at is not null then q.next_action_on end,
      q.sent_channel,
      0,
      case when g.signe or q.outcome = 'perdu' then 0 else g.prix_manquants end,
      false, false, false,
      g.ouvert_non_envoye and g.prix_manquants = 0,
      g.ouvert_non_envoye and g.prix_manquants > 0,
      g.relance, null, null, false, 0
    from public.quotes q
    cross join lateral (
      select
        coalesce(q.outcome = 'gagne', false)
          or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        -- Prix manquants : postes du devis de base sans prix (les options sont toujours chiffrées), comme quoteTotals.
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants
    ) g0
    cross join lateral (
      select
        g0.signe,
        g0.prix_manquants,
        q.status = 'done' and q.sent_at is null and not g0.signe and q.outcome is distinct from 'perdu' as ouvert_non_envoye,
        not g0.signe and q.sent_at is not null and q.outcome is distinct from 'perdu'
          and (q.next_action_on <= v_jour or exists (select 1 from a_valider v where v.quote_id = q.id)) as relance
    ) g

    union all
    -- Fermés sans décision pour l'entreprise (rien d'autre ne les décrit : sans décision, message ni envoi).
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from fermes f
    join public.projects p on p.id = f.id
    join pertinentes pe on pe.project_id = f.id
    cross join lateral unnest(pe.ids) as x(cid)
    where not exists (select 1 from lignes l where l.project_id = f.id and (l.company_id = x.cid or l.company_id is null))
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore')
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.status = 'envoye')
  ),
  -- Clé du chantier (le projet, sinon le devis ou son groupe), choix d'entreprises, et entreprises inactives : rien à faire
  -- pour elles (leurs paires Gardé sont ignorées, leurs drapeaux et blocages éteints).
  cles as (
    select
      case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end as cle,
      pa.*,
      pa.company_id is null or exists (select 1 from actives a where a.id = pa.company_id) as actif
    from paires pa
    -- Une paire sans entreprise (décision d'un chantier qui n'est plus pertinent) n'est vue qu'avec toutes les entreprises.
    where p_companies is null or pa.company_id = any (p_companies)
  ),
  utiles as (
    select c.* from cles c where c.actif or c.rang not in (1, 2)
  ),
  -- Ordre du rail : l'étape la plus avancée ; hors du rail, l'état le plus fort ; puis la ligne qui décrit le mieux.
  classees as (
    select
      c.*,
      max(c.rang) over w as rang_max,
      -- Étape de chaque entreprise sur ce chantier (la plus avancée de ses paires).
      max(c.rang) over (partition by c.cle, c.company_id) as rang_ent,
      min(case when c.rang = 0 then c.hors_ordre end) over w as hors_min,
      row_number() over o as n,
      first_value(c.company_id) over o as rep
    from utiles c
    window
      w as (partition by c.cle),
      o as (partition by c.cle
            order by c.rang desc, c.actif desc, case when c.rang = 0 then c.hors_ordre end, c.poids desc, c.hors_ordre,
              c.relire desc, c.entre_le, c.company_id)
  ),
  marquees as (
    select
      c.*,
      (c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min) as gagnante,
      ((c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min))
        and c.company_id is not distinct from c.rep as du_rep
    from classees c
  ),
  chantiers as (
    select
      c.cle,
      (array_agg(c.project_id) filter (where c.project_id is not null))[1] as project_id,
      coalesce(
        (array_agg(c.quote_id order by c.n) filter (where c.quote_id is not null and c.du_rep))[1],
        (array_agg(c.quote_id order by c.entre_le desc) filter (where c.quote_id is not null))[1]
      ) as quote_id,
      max(c.rang_max) as rang,
      (array_agg(c.hors) filter (where c.n = 1))[1] as hors,
      (array_agg(c.sous_etat) filter (where c.n = 1))[1] as sous_etat,
      (array_agg(c.blocage order by c.n) filter (where c.du_rep and c.actif and c.blocage is not null))[1] as blocage,
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.gagnante), '{}'::uuid[]) as company_ids,
      min(c.entre_le) filter (where c.gagnante) as entre_le,
      min(c.relance_on) filter (where c.du_rep) as relance_on,
      (array_agg(c.sent_via order by c.n) filter (where c.du_rep and c.sent_via is not null))[1] as sent_via,
      coalesce(sum(c.trous) filter (where c.du_rep), 0)::int as trous,
      coalesce(sum(c.prix_manquants) filter (where c.du_rep), 0)::int as prix_manquants,
      coalesce(bool_or(c.relire and c.actif), false) as a_relire,
      coalesce(bool_or(c.questions and c.actif), false) as questions_a_envoyer,
      coalesce(bool_or(c.attente and c.actif), false) as en_attente_infos,
      coalesce(bool_or(c.a_envoyer and c.actif), false) as devis_a_envoyer,
      coalesce(bool_or(c.a_completer and c.actif), false) as devis_a_completer,
      coalesce(bool_or(c.relance and c.actif), false) as relance_a_faire,
      -- Une lettre ou une offre ouverte (brouillon ou message commun pas parti) d'une entreprise active choisie.
      coalesce(bool_or(c.rang = 2 and c.poids = 2 and c.actif), false) as lettre_ouverte,
      -- La lettre ou l'offre à ouvrir : celle de l'entreprise qui décrit la ligne, à son étape (même règle que le blocage) ;
      -- ce qui lui manque vient de la même lettre.
      (array_agg(c.objet_id order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_id,
      (array_agg(c.objet_sorte order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_sorte,
      (array_agg(c.m_dest order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_dest,
      (array_agg(c.m_fiche order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_fiche,
      (array_agg(c.trous order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_texte,
      -- Entreprises actives choisies pour qui le chantier est encore Nouveau alors qu'il est plus loin pour une autre.
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.actif and c.rang_ent = 1 and c.rang_max > 1),
        '{}'::uuid[]) as encore
    from marquees c
    group by c.cle
  ),
  -- Groupe du Tri de chaque chantier de la file, quel que soit le choix d'entreprises (comme avant : la ligne d'une
  -- entreprise hors de la file, un brouillon écarté par exemple, garde le groupe du chantier).
  groupes as (
    select fi.project_id, max(fi.liasse_regle) as liasse_regle
    from file fi
    group by fi.project_id
  ),
  details as (
    select
      ch.*,
      p.kind as p_kind, p.canton as p_canton, p.commune as p_commune, p.inquiry_end as p_inquiry_end,
      p.offer_deadline as p_offer_deadline,
      coalesce(p.title, a.summary, p.description, p.nature, q.title) as p_titre,
      coalesce(ar.name, nullif(btrim(p.architect), '')) as p_architecte,
      q.client_name as q_client, q.accept_until as q_accept_until, q.works_start_on as q_works_start_on,
      a.size as p_taille,
      q.number as q_numero,
      -- Devis : statut (mêmes mots que le sous-état d'une ligne Devis), montants enregistrés, prix manquants.
      case
        when q.id is null then null
        when qd.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then 'lecture'
        when q.status = 'error' then 'erreur_lecture'
        when q.sent_at is null then case when qd.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end as q_statut,
      coalesce(case when qd.signe_en_ligne then q.accepted_net end, q.outcome_amount, q.total) as q_ht,
      case when qd.signe_en_ligne then q.accepted_gross end as q_ttc,
      qd.prix_manquants as q_prix_manquants,
      mc.nb as mc_nb, mc.depuis as mc_depuis, mc.devis as mc_devis,
      f.liasse_regle as f_liasse_regle,
      qu.prochain as p_questions_on,
      case when p.kind = 'appel_offres' then public.jour_limite(p.offer_deadline) else p.inquiry_end end as fenetre,
      -- Fin suivie (fermeture et « délai passé ») : rail_fin_suivie, jamais affichée comme une fin d'enquête.
      fs.fin as fin_suivie,
      -- Délai fermé : heure limite d'offre passée, fin suivie d'enquête avant aujourd'hui.
      coalesce(case
        when p.kind = 'appel_offres' then p.offer_deadline <= now()
        when p.kind = 'enquete' then fs.fin < v_jour
      end, false) as ferme
    from chantiers ch
    left join public.projects p on p.id = ch.project_id
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    left join public.quotes q on q.id = ch.quote_id
    left join lateral (
      select
        coalesce(q.outcome = 'gagne', false) or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signe_en_ligne,
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants
      where q.id is not null
    ) qd on true
    left join groupes f on f.project_id = ch.project_id
    left join questions qu on qu.project_id = ch.project_id
    -- Messages de clients sans réponse (handled_at nul) sur les devis lus du chantier, entreprises actives choisies.
    left join lateral (
      select count(*)::int as nb, min(qm.created_at) as depuis, (array_agg(q2.id order by qm.created_at, q2.id))[1] as devis
      from public.quotes q2
      join public.quote_messages qm on qm.quote_id = q2.id and qm.handled_at is null
      where q2.status = 'done'
        and (p_companies is null or q2.company_id = any (p_companies))
        and exists (select 1 from actives a where a.id = q2.company_id)
        and case when ch.project_id is not null then q2.project_id = ch.project_id
          else coalesce(q2.group_id, q2.id) = substring(ch.cle from 3)::uuid end
    ) mc on true
    left join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) fs on true
  ),
  -- Gardé dont le délai est passé depuis plus de rail_jours_delai_passe() jours : hors du rail (« délai passé »), plus rien
  -- à y faire. Sauf une enquête sans vraie fin (fin seulement calculée, toutes les enquêtes genevoises) qui a une lettre ou
  -- un message ouvert : draft_readiness et l'envoi d'un message commun la laissent partir, elle reste Gardé (comme dans
  -- « À valider »).
  finales as (
    select
      d.*,
      d.rang = 2 and d.ferme and v_jour - d.fin_suivie > v_delai and (d.fenetre is not null or not d.lettre_ouverte) as expire
    from details d
  ),
  sorties as (
    select
      f.cle, f.project_id, f.quote_id,
      case when f.expire then 0 else f.rang end as r_rang,
      case when f.expire then 'delai_passe' when f.rang = 0 then f.hors end as r_hors,
      f.sous_etat,
      case
        when f.expire then null
        -- Gardé sans lettre, délai fermé : délai passé. Un brouillon dont le délai est fermé le dit déjà (draft_readiness
        -- le refuse) ; un message commun, que l'application laisse partir après le délai, garde le sien.
        when f.rang = 2 and f.ferme and not f.a_relire and (f.blocage is null or f.blocage = 'lettre_a_preparer') then 'delai_passe'
        else f.blocage
      end as r_blocage,
      f.company_ids, coalesce(f.p_kind, 'devis_plans') as r_sorte, f.p_canton, f.p_commune, f.p_titre, f.p_architecte, f.q_client,
      f.p_inquiry_end, f.p_offer_deadline, f.p_questions_on, f.relance_on, f.sent_via, f.entre_le, f.trous, f.prix_manquants,
      f.f_liasse_regle,
      f.fenetre, f.q_accept_until, f.q_works_start_on,
      case when f.rang = 1 and not f.expire then
        case
          when f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre between v_jour and v_jour + 2 then 'offre_urgente'
          else 'un_par_un'
        end
      end as r_tri,
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre <= v_jour + 2 as r_rendre,
      f.a_relire and not f.expire as r_relire,
      f.questions_a_envoyer and not f.expire as r_questions,
      f.en_attente_infos and not f.expire as r_attente,
      f.devis_a_envoyer as r_envoyer,
      f.devis_a_completer as r_completer,
      f.relance_a_faire as r_relance,
      f.p_taille, f.q_numero, f.q_statut, f.q_ht, f.q_ttc, f.q_prix_manquants,
      f.lettre_id, f.lettre_sorte, f.m_dest, f.m_fiche, f.m_texte, f.mc_nb, f.mc_depuis, f.mc_devis,
      case when f.rang > 1 and not f.expire then f.encore else '{}'::uuid[] end as r_encore
    from finales f
  )
  select
    s.cle,
    s.project_id,
    s.quote_id,
    case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
    s.r_hors,
    s.r_rang,
    s.sous_etat,
    s.r_blocage,
    s.company_ids,
    s.r_sorte,
    s.p_canton,
    s.p_commune,
    s.p_titre,
    s.p_architecte,
    s.q_client,
    e.typ,
    e.jour,
    e.instant,
    s.p_inquiry_end,
    s.p_offer_deadline,
    s.p_questions_on,
    s.relance_on,
    s.sent_via,
    s.entre_le,
    s.trous,
    s.prix_manquants,
    s.f_liasse_regle,
    s.r_tri,
    s.r_rendre,
    s.r_relire,
    s.r_questions,
    s.r_attente,
    s.r_envoyer,
    s.r_completer,
    s.r_relance,
    array_remove(array[
      case when s.r_rendre then 'offres_a_rendre' end,
      case when s.r_tri = 'offre_urgente' then 'offres_a_decider' end,
      case when s.r_tri = 'un_par_un' then 'a_trier' end,
      case when s.r_relire then 'a_relire' end,
      case when s.r_questions then 'questions_a_envoyer' end,
      case when s.r_attente then 'en_attente_infos' end,
      case when s.r_envoyer then 'devis_a_envoyer' end,
      case when s.r_completer then 'devis_a_completer' end,
      case when s.r_relance then 'relances' end,
      case when s.r_rendre and s.r_rang = 2 then 'offres_gardees_a_rendre' end,
      case when coalesce(s.mc_nb, 0) > 0 then 'messages_clients' end,
      case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
      s.r_hors
    ], null),
    -- Offre à rendre déjà gardée (le travail est lancé) ; à rendre et Nouveau : pas encore décidée (offres_a_decider).
    s.r_rendre and s.r_rang = 2,
    -- Appel d'offres : jour et heure (Zurich) du délai d'offre, et la prochaine des deux échéances (questions, puis offre).
    case when s.r_sorte = 'appel_offres' then s.fenetre end,
    case when s.r_sorte = 'appel_offres' then
      case when (s.p_offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then '24:00'
        else to_char(s.p_offer_deadline at time zone 'Europe/Zurich', 'HH24:MI') end
    end,
    case when s.r_sorte = 'appel_offres' and s.r_rang in (1, 2) then
      case
        when s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre) then 'questions'
        when s.p_offer_deadline > now() then 'offre'
      end
    end,
    s.p_taille,
    s.q_numero,
    s.q_statut,
    s.q_ht,
    s.q_ttc,
    s.q_prix_manquants,
    s.lettre_id,
    s.lettre_sorte,
    coalesce(s.m_dest, false),
    coalesce(s.m_fiche, 0),
    coalesce(s.m_texte, 0),
    coalesce(s.mc_nb, 0) > 0,
    coalesce(s.mc_nb, 0),
    s.mc_depuis,
    s.mc_devis,
    -- Encore à trier pour une autre entreprise choisie (jamais avec une seule entreprise choisie) : hors de listes, que
    -- l'écran actuel ne connaît pas ; chantiers_page en fait la liste et le nombre « encore_a_trier ».
    cardinality(s.r_encore) > 0,
    s.r_encore
  from sorties s
  -- Prochaine échéance selon l'étape : délai de questions puis d'offre, ou fin d'enquête, avant l'envoi (et hors du rail) ;
  -- relance, puis fin de validité du devis, après ; début des travaux une fois signé.
  left join lateral (
    select x.typ, x.jour, x.instant from (
      select 'questions'::text as typ, s.p_questions_on as jour, null::timestamptz as instant, 1 as o
        where s.r_rang in (1, 2) and s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre)
      union all select 'offre', s.fenetre, s.p_offer_deadline, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'appel_offres' and s.fenetre is not null
      union all select 'fin_enquete', s.fenetre, null, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'enquete' and s.fenetre is not null
      union all select 'relance', s.relance_on, null, 3 where s.r_rang in (3, 4) and s.relance_on is not null
      union all select 'validite', s.q_accept_until, null, 4 where s.r_rang = 4 and s.q_accept_until >= v_jour
      union all select 'fin_enquete', s.fenetre, null, 5 where s.r_rang = 3 and s.r_sorte = 'enquete' and s.fenetre >= v_jour
      union all select 'debut_travaux', s.q_works_start_on, null, 6 where s.r_rang = 5 and s.q_works_start_on is not null
    ) x
    order by x.o
    limit 1
  ) e on true;
end;
$function$
$rail$;
  end if;
  if to_regprocedure('public.chantiers_page(uuid[], text, integer, integer)') is null then
    execute $page$
create function public.chantiers_page(p_companies uuid[] DEFAULT NULL::uuid[], p_liste text DEFAULT NULL::text, p_limite integer DEFAULT 300, p_apres integer DEFAULT 0)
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
    -- Plus loin pour une entreprise, encore à trier pour une autre (colonne encore_a_trier, hors de listes).
    'encore_a_trier'];
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_resultat jsonb;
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

  with
  r as materialized (
    select * from public.chantiers_rail(p_companies)
  ),
  comptes as (
    select k, (select count(*) from r where case when k = 'encore_a_trier' then r.encore_a_trier else k = any (r.listes) end) as n
    from unnest(v_cles) k
  ),
  liste as (
    select r.* from r
    where case
      when p_liste is null then r.etape is not null
      when p_liste = 'encore_a_trier' then r.encore_a_trier
      else p_liste = any (r.listes)
    end
  ),
  -- Pertinence la plus haute (toutes entreprises actives) des chantiers d'un groupe, pour l'ordre des groupes seulement :
  -- project_matches n'est lue que pour les chantiers de la liste « à mettre de côté » ou « lot d'une autre entreprise ».
  pertinence as materialized (
    select m.project_id, max(m.score)::int as score
    from public.project_matches m
    where p_liste in ('en_bloc', 'hors_metier')
      and m.project_id = any (array(select l.project_id from liste l where l.project_id is not null))
    group by m.project_id
  ),
  -- Ordre : les échéances les plus proches d'abord ; dans un groupe à mettre de côté (et les lots d'une autre entreprise),
  -- les plus pertinents, puis les plus gros (taille donnée par l'analyse, puis nombre de logements cité), en tête.
  choix as (
    select l.*, row_number() over (
      order by
        case when p_liste in ('en_bloc', 'hors_metier') then pe.score end desc nulls last,
        case when p_liste in ('en_bloc', 'hors_metier') then case l.taille when 'grand' then 3 when 'moyen' then 2 when 'petit' then 1 end end desc nulls last,
        case when p_liste in ('en_bloc', 'hors_metier') then public.logements_du_texte(an.summary) end desc nulls last,
        l.echeance_on asc nulls last, l.echeance_at asc nulls last, l.entre_le desc nulls last, l.cle) as ord
    from liste l
    left join pertinence pe on pe.project_id = l.project_id
    left join public.project_analyses an on p_liste in ('en_bloc', 'hors_metier') and an.project_id = l.project_id
  ),
  page as (
    select c.* from choix c where c.ord > p_apres and c.ord <= p_apres + p_limite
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
      select q.company_id, null, true from public.quotes q
      where q.project_id = pg.project_id
         or (pg.project_id is null and (q.id = pg.quote_id
           or q.group_id = (select q2.group_id from public.quotes q2 where q2.id = pg.quote_id)))
    ) e
    group by pg.cle, e.company_id
  ),
  -- Pourquoi une entreprise n'est pas cochée (nul : cochée) : inactive ; deja_envoye (elle a déjà un envoi sur ce chantier,
  -- comme le Tri, qui ne coche jamais une entreprise qui a envoyé) ; hors_metier (appel d'offres dont les lots officiels,
  -- tous du bâtiment, ne correspondent à aucun de ses métiers : même test que triage_classee et que l'état « lot d'une autre
  -- entreprise ») ; peu_pertinente (score sous 2, ou aucun). decision : la décision du Tri qui vaut pour elle (la sienne,
  -- sinon celle de tout le chantier si elle est pertinente ; non_retenue : chantier gardé par l'ancien chemin pour d'autres
  -- entreprises cochées),
  -- geste : de quoi l'annuler.
  raisons as (
    select c.cle, c.company_id, c.score, c.objet, co.name, co.is_active,
      -- Même règle que le rail et le résumé : la décision pour tout le chantier ne vaut que pour les entreprises pertinentes
      -- (score 2 ou plus) sans ligne à elles.
      case
        when dz.company_id is not null then dz.decision
        when coalesce(c.score, 0) < 2 then null
        when dz.decision = 'garder' and cardinality(dz.cochees) > 0 then 'non_retenue'
        else dz.decision
      end as decision,
      case when dz.company_id is not null or coalesce(c.score, 0) >= 2 then dz.geste end as geste,
      case
        when not co.is_active then 'inactive'
        when exists (select 1 from public.offer_drafts d where d.project_id = pg.project_id and d.company_id = c.company_id and d.status = 'envoye')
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
    left join lateral (
      select l.company_id, l.decision, l.cochees, l.geste from public.project_company_triage l
      where l.project_id = pg.project_id and (l.company_id = c.company_id or l.company_id is null)
      order by l.company_id nulls last
      limit 1
    ) dz on true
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
  )
  select jsonb_build_object(
    'chiffres', (
      select jsonb_object_agg(c.k, c.n) from comptes c
      where c.k not in ('nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'mis_de_cote', 'ecarte',
        'plus_tard', 'hors_metier', 'clos', 'reserve')
    ) || jsonb_build_object(
      'etapes', (select jsonb_object_agg(c.k, c.n) from comptes c where c.k in ('nouveau', 'garde', 'contacte', 'devis', 'signe')),
      'hors_rail', (select jsonb_object_agg(c.k, c.n) from comptes c
        where c.k in ('perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve')),
      'groupes', (select count(distinct r.liasse_regle) from r where r.hors_rail = 'en_bloc'),
      'groupes_detail', coalesce((
        select jsonb_agg(jsonb_build_object('groupe', g.liasse_regle, 'n', g.n, 'prochaine_echeance', g.prochaine) order by g.liasse_regle)
        from (
          select r.liasse_regle, count(*) as n, min(r.echeance_on) filter (where r.echeance_on >= v_jour) as prochaine
          from r where r.hors_rail = 'en_bloc' group by r.liasse_regle
        ) g
      ), '[]'::jsonb),
      'questions_prochain_delai', (select min(r.questions_on) from r where r.questions_a_envoyer),
      'messages_clients_depuis', (select min(r.message_client_depuis) from r where r.message_client)
    ),
    'jour', v_jour,
    'liste', p_liste,
    'total', (select count(*) from liste),
    'apres', p_apres,
    'suite', (select count(*) from liste) > p_apres + p_limite,
    'lignes', coalesce((
      select jsonb_agg(to_jsonb(pg) - 'ord' || jsonb_build_object(
        'titre_court', public.titre_court(an.summary, pg.commune),
        'lots', case when pg.sorte = 'appel_offres' then public.lots_en_clair(pr.raw) end,
        'logements', public.logements_du_texte(an.summary),
        'entreprises_chantier', coalesce(en.liste, '[]'::jsonb),
        'pertinence_max', en.pertinence_max) order by pg.ord)
      from page pg
      left join entreprises en on en.cle = pg.cle
      left join public.projects pr on pr.id = pg.project_id
      left join public.project_analyses an on an.project_id = pg.project_id
    ), '[]'::jsonb)
  ) into v_resultat;

  return v_resultat;
end;
$function$
$page$;
  end if;
  if to_regprocedure('public.chantiers_chiffres(uuid[])') is null then
    execute $chiffres$
create function public.chantiers_chiffres(p_companies uuid[] default null)
returns jsonb
language sql
stable
set search_path = ''
as $f$
  select public.chantiers_page(p_companies, null, 0, 0) -> 'chiffres';
$f$
$chiffres$;
  end if;
end;
$do$;

revoke execute on function public.chantiers_rail(uuid[]) from public, anon;
grant execute on function public.chantiers_rail(uuid[]) to authenticated, service_role;
revoke execute on function public.chantiers_page(uuid[], text, integer, integer) from public, anon;
grant execute on function public.chantiers_page(uuid[], text, integer, integer) to authenticated, service_role;
revoke execute on function public.chantiers_chiffres(uuid[]) from public, anon;
grant execute on function public.chantiers_chiffres(uuid[]) to authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261115190000';

commit;
