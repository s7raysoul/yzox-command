-- Défaire la migration 20261115220000_retrait_et_registre (v4.0), en une seule transaction : tri_annuler_geste, undo_liasse
-- et tri_retirer_decision reprennent leur définition de 20261115190000, la contrainte d'origine de project_company_triage
-- la sienne ; tri_visas_du_jour et le déclencheur d'entreprise supprimée sont retirés, puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Données : les copies écrites par un retrait depuis la mise à jour (origine « recopie ») prennent l'origine
-- « entreprise », comme avant cette migration (la contrainte d'avant ne connaît pas « recopie ») : aucune décision n'est
-- perdue ; elles comptent alors de nouveau comme des gestes (défauts M3 d'avant).
--
-- Ordre pour défaire toute la v4.0 : 20261115260000, 20261115250000, 20261115240000, 20261115230000, puis ce script, puis 20261115210000, 20261115200000, 20261115190000,
-- 20261115180000, 20261115170000, 20261115160000, 20261115150000, 20261115140000, 20261115120000, 20261115110000,
-- 20261115100000. Lancé quand une migration plus récente est en place, il s'arrête sur une erreur claire, sans rien changer.
--
-- Quand : seulement APRÈS avoir republié un code qui n'appelle pas tri_visas_du_jour.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115220000_retrait_et_registre.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115220000_retrait_et_registre.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il ne change rien.

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115220000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115220000') then
    raise exception 'une migration plus récente que 20261115220000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115220000') then
    raise exception '20261115220000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115220000') then
    raise exception 'une migration plus récente que 20261115220000 est en place : défaites-la d''abord';
  end if;
end;
$$;

drop trigger if exists project_company_triage_entreprise_supprimee on public.project_company_triage;
drop function if exists public.tri_entreprise_supprimee();
drop function if exists public.tri_visas_du_jour(date, uuid);

-- Les fonctions de 20261115190000.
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

CREATE OR REPLACE FUNCTION public.tri_retirer_decision(p_projet uuid, p_entreprise uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_w public.project_company_triage;
  v_l public.project_company_triage;
  v_retirees jsonb := '[]'::jsonb;
  v_recopiees integer := 0;
  v_rendus integer := 0;
  v_k integer;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_projet is null then
    raise exception 'un chantier' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_projet) then
    raise exception 'chantier introuvable' using errcode = 'P0002';
  end if;
  if p_entreprise is not null then
    if not exists (select 1 from public.companies c where c.id = p_entreprise) then
      raise exception 'entreprise introuvable' using errcode = 'P0002';
    end if;
    if not (select c.is_active from public.companies c where c.id = p_entreprise) then
      raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
    end if;
  end if;

  perform public.tri_verrouiller(array[p_projet]);

  if exists (select 1 from public.offer_drafts d where d.project_id = p_projet and d.status = 'envoye'
               and (p_entreprise is null or d.company_id = p_entreprise))
    or exists (select 1 from public.project_contacts pc where pc.project_id = p_projet and pc.status <> 'ignore'
                 and (p_entreprise is null or p_entreprise = any (pc.company_ids)))
    or exists (select 1 from public.quotes q where q.project_id = p_projet and (p_entreprise is null or q.company_id = p_entreprise)) then
    raise exception 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis pour cette entreprise : sa décision reste.'
      using errcode = '55000';
  end if;

  select * into v_w from public.project_company_triage l where l.project_id = p_projet and l.company_id is null for update;

  -- Les lignes d'entreprise retirées : la sienne, ou toutes pour tout le chantier.
  for v_l in
    select * from public.project_company_triage l
    where l.project_id = p_projet and l.company_id is not null and (p_entreprise is null or l.company_id = p_entreprise)
    order by l.company_id
    for update
  loop
    perform set_config('erigo.tri_rendre', 'on', true);
    update public.offer_drafts od set status = b.status, updated_at = coalesce(b.updated_at, now())
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status, (e ->> 'updated_at')::timestamptz as updated_at
          from jsonb_array_elements(v_l.brouillons) e) b
    where od.id = b.id and od.status = 'ignore' and b.status in ('brouillon', 'pret');
    get diagnostics v_k = row_count;
    perform set_config('erigo.tri_rendre', 'off', true);
    v_rendus := v_rendus + v_k;
    delete from public.project_company_triage l where l.id = v_l.id;
    v_retirees := v_retirees || jsonb_build_array(jsonb_build_object('entreprise', v_l.company_id, 'decision', v_l.decision,
      'pour_tout_le_chantier', false, 'geste', v_l.geste, 'liasse', v_l.liasse));
  end loop;

  -- La ligne pour tout le chantier, si elle vaut pour l'entreprise (sinon, sa ligne retirée, elle la reprendrait) : retirée,
  -- après une copie pour chaque autre entreprise active pour qui elle vaut ; pour tout le chantier, retirée.
  if v_w.id is not null and (p_entreprise is null or case
      when v_w.decision <> 'garder' then true
      when cardinality(v_w.cochees) > 0 then p_entreprise = any (v_w.cochees)
      else public.tri_ancien_garde_pour(p_projet, p_entreprise)
    end) then
    if p_entreprise is not null then
      -- Les autres entreprises actives pour qui elle valait gardent cette décision, chacune sur sa ligne.
      insert into public.project_company_triage (
        project_id, company_id, decision, reason, note, cochees, snooze_until, snooze_until_permit, liasse, liasse_regle,
        geste, geste_n, origine, avant, brouillons, decided_by, decided_at
      )
      select p_projet, c.id, v_w.decision, v_w.reason, v_w.note, '{}', v_w.snooze_until, v_w.snooze_until_permit,
        v_w.liasse, v_w.liasse_regle, v_w.geste, 1, 'entreprise', null, '[]'::jsonb,
        case when exists (select 1 from auth.users u where u.id = v_w.decided_by) then v_w.decided_by end, v_w.decided_at
      from public.companies c
      where c.is_active and c.id <> p_entreprise
        and not exists (select 1 from public.project_company_triage o where o.project_id = p_projet and o.company_id = c.id)
        and case
          when v_w.decision <> 'garder' then true
          when cardinality(v_w.cochees) > 0 then c.id = any (v_w.cochees)
          else public.tri_ancien_garde_pour(p_projet, c.id)
        end;
      get diagnostics v_recopiees = row_count;
    end if;
    delete from public.project_company_triage l where l.id = v_w.id;
    v_retirees := v_retirees || jsonb_build_array(jsonb_build_object('entreprise', p_entreprise, 'decision', v_w.decision,
      'pour_tout_le_chantier', true, 'geste', v_w.geste, 'liasse', v_w.liasse));
  end if;

  if jsonb_array_length(v_retirees) = 0 then
    raise exception 'rien à retirer : aucune décision pour cette entreprise sur ce chantier' using errcode = 'P0002';
  end if;

  perform public.tri_resumer(p_projet);

  return jsonb_build_object('projet', p_projet, 'entreprise', p_entreprise, 'retirees', v_retirees,
    'recopiees', v_recopiees, 'brouillons_rendus', v_rendus);
end;
$function$;

-- La contrainte d'origine d'avant (les copies redeviennent des lignes d'entreprise).
update public.project_company_triage set origine = 'entreprise' where origine = 'recopie';
alter table public.project_company_triage drop constraint if exists project_company_triage_origine_check;
alter table public.project_company_triage add constraint project_company_triage_origine_check
  check (origine in ('reprise', 'ancien_tri', 'entreprise'));
comment on column public.project_company_triage.origine is null;

delete from supabase_migrations.schema_migrations where version = '20261115220000';

commit;
