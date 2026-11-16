-- Retrait et registre (lot 13, troisième relecture) : corrections autour de tri_retirer_decision et des visas, sans rien
-- changer d'autre.
--
--   - M3 : les copies qu'un retrait écrit pour les autres entreprises (quand la décision venait d'une ligne pour tout le
--     chantier) ont leur propre origine, « recopie », et chacune un geste neuf : elles ne comptent pas dans les décisions
--     du jour (tri_gestes_du_jour ne lit que l'origine « entreprise ») ; « Annuler » sur la ligne d'une entreprise
--     (tri_annuler_geste de son geste) ne touche qu'elle ; « Annuler la liasse » (undo_liasse, tri_annuler_geste du visa)
--     défait encore les copies faites sous ce visa ;
--   - M4 : un ancien « écarter » de la v3.5 avait mis des lettres de côté et en gardait la liste dans
--     project_triage.undo.drafts : le retrait rend celles de l'entreprise retirée (toutes, pour tout le chantier), et chaque
--     copie garde dans sa ligne les lettres de son entreprise (la trace n'est plus perdue quand le résumé est réécrit) ;
--   - M6, M2 : les messages pour tout le chantier, et l'en-tête de tri_retirer_decision ;
--   - M1 : tri_visas_du_jour, de quoi lire le registre (visas du jour, chantiers restants, ceux qui concernent une
--     entreprise, ancien ou nouveau chemin) sur project_company_triage.liasse : exactement ce que « Annuler la liasse »
--     défait, même après un retrait (le résumé de project_triage, réécrit ou effacé, ne le dit plus) ;
--   - M5 : undo_liasse relit sous ses verrous la liste des chantiers du visa ;
--   - M7 : supprimer une entreprise (en cascade, ses lignes de project_company_triage) refait le résumé de ses chantiers
--     (avant, il pouvait rester « gardé » pour elle seule).
--
-- Change la contrainte d'origine de project_company_triage (une valeur de plus) ; remplace tri_annuler_geste, undo_liasse
-- et tri_retirer_decision (mêmes signatures et réponses) ; ajoute tri_visas_du_jour, un déclencheur et sa fonction. Aucune
-- donnée n'est réécrite.
--
-- Défaire : docs/defaire/20261115220000_retrait_et_registre.sql (avant 20261115210000).

-- ---------------------------------------------------------------------------------------------------------------------
-- M3 : l'origine des copies

alter table public.project_company_triage drop constraint project_company_triage_origine_check;
alter table public.project_company_triage add constraint project_company_triage_origine_check
  check (origine in ('reprise', 'ancien_tri', 'entreprise', 'recopie'));
comment on column public.project_company_triage.origine is
  'reprise, ancien_tri : ancien chemin ; entreprise : un geste (tri_decider, tri_mettre_de_cote, tri_ecarter_sous_note) ; recopie : la copie, pour une autre entreprise, d''une ancienne décision pour tout le chantier, écrite par tri_retirer_decision.';

-- tri_annuler_geste : les copies (origine recopie) s'annulent comme les lignes d'un geste, par leur geste à elles, et avec
-- leur visa ; une copie annulée seule ne marque pas le visa annulé. Le reste est identique à 20261115190000.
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

-- undo_liasse : les copies sous ce visa passent aussi par tri_annuler_geste ; la liste des chantiers est relue sous les
-- verrous (M5). Le reste est identique à 20261115190000.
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

-- ---------------------------------------------------------------------------------------------------------------------
-- tri_retirer_decision (M2, M3, M4, M6)

-- Retire la décision d'une entreprise sur un seul chantier (p_entreprise), ou celle de toutes ses entreprises
-- (p_entreprise nulle : tout le chantier), même quand il a été mis de côté en bloc avec d'autres (visa) : le visa garde
-- ses autres chantiers, et ses autres entreprises sur ce chantier. Le chantier redevient à trier pour elles (Nouveau tant
-- qu'il est ouvert) ; ce n'est pas une annulation qui remet la décision d'avant.
--   - la ligne de l'entreprise est retirée, et ses lettres que cette décision avait mises de côté reprennent leur statut
--     et leur date d'avant (si elles sont encore « ignore ») ;
--   - si sa décision venait d'une ligne pour tout le chantier (ancien Tri, reprise, visa de l'ancien chemin), les autres
--     entreprises actives pour qui elle valait reçoivent chacune sa copie (origine « recopie », un geste neuf chacune, même
--     décision et même visa), puis la ligne pour tout le chantier est retirée. Les lettres que l'ancien Tri (v3.5) avait
--     mises de côté (project_triage.undo.drafts) : celles de l'entreprise retirée reviennent, celles des autres sont
--     gardées dans leur copie (son annulation les rendra) ;
--   - une entreprise désactivée au moment du retrait, ou créée plus tard, n'a pas de copie : elle retrouve le chantier à
--     trier (même règle que pour un écart « pour tout le groupe » de l'ancien Tri, accepté) ;
--   - refusé (55000) si l'entreprise (ou, pour tout le chantier, l'une d'elles) a un envoi, un message commun pas écarté ou
--     un devis sur ce chantier : la décision n'est plus seule à décrire le chantier.
-- Mêmes droits, verrous et codes d'erreur que tri_decider (42501, 22023, P0002) ; le résumé de project_triage est tenu à
-- jour (tri_resumer). Rien à retirer : P0002. Pas d'annulation enregistrée : la décision se reprend par tri_decider.
-- Rend {projet, entreprise, retirees: [{entreprise, decision, pour_tout_le_chantier, geste, liasse}], recopiees (lignes
-- écrites pour les autres entreprises), brouillons_rendus}.
create or replace function public.tri_retirer_decision(p_projet uuid, p_entreprise uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_w public.project_company_triage;
  v_l public.project_company_triage;
  v_w_vaut boolean;
  v_v35 jsonb := '[]'::jsonb;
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
    if p_entreprise is null then
      raise exception 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent.'
        using errcode = '55000';
    end if;
    raise exception 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis pour cette entreprise : sa décision reste.'
      using errcode = '55000';
  end if;

  select * into v_w from public.project_company_triage l where l.project_id = p_projet and l.company_id is null for update;
  v_w_vaut := v_w.id is not null and (p_entreprise is null or case
      when v_w.decision <> 'garder' then true
      when cardinality(v_w.cochees) > 0 then p_entreprise = any (v_w.cochees)
      else public.tri_ancien_garde_pour(p_projet, p_entreprise)
    end);
  -- Les lettres que l'ancien Tri (v3.5) avait mises de côté avec cette décision pour tout le chantier : la liste de son
  -- annulation, tant que la ligne de project_triage est encore celle qu'il a écrite (même heure que la ligne recopiée).
  if v_w_vaut and v_w.origine in ('reprise', 'ancien_tri') then
    select coalesce(jsonb_agg(jsonb_build_object('id', od.id, 'status', e ->> 'status', 'company_id', od.company_id)), '[]'::jsonb)
    into v_v35
    from public.project_triage t
    cross join lateral jsonb_array_elements(case when jsonb_typeof(t.undo -> 'drafts') = 'array' then t.undo -> 'drafts' else '[]'::jsonb end) e
    join public.offer_drafts od on od.id = (e ->> 'id')::uuid
    where t.project_id = p_projet and t.decided_at = v_w.decided_at and e ->> 'status' in ('brouillon', 'pret');
  end if;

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
  if v_w_vaut then
    if p_entreprise is not null then
      insert into public.project_company_triage (
        project_id, company_id, decision, reason, note, cochees, snooze_until, snooze_until_permit, liasse, liasse_regle,
        geste, geste_n, origine, avant, brouillons, decided_by, decided_at
      )
      select p_projet, c.id, v_w.decision, v_w.reason, v_w.note, '{}', v_w.snooze_until, v_w.snooze_until_permit,
        v_w.liasse, v_w.liasse_regle, gen_random_uuid(), 1, 'recopie', null,
        coalesce((select jsonb_agg(jsonb_build_object('id', b.value ->> 'id', 'status', b.value ->> 'status') order by b.value ->> 'id')
                  from jsonb_array_elements(v_v35) b where (b.value ->> 'company_id')::uuid = c.id), '[]'::jsonb),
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
    -- Les lettres de la v3.5 de l'entreprise retirée (toutes, pour tout le chantier) reviennent.
    update public.offer_drafts od set status = b.value ->> 'status'
    from jsonb_array_elements(v_v35) b
    where od.id = (b.value ->> 'id')::uuid and od.status = 'ignore'
      and (p_entreprise is null or (b.value ->> 'company_id')::uuid = p_entreprise);
    get diagnostics v_k = row_count;
    v_rendus := v_rendus + v_k;
    delete from public.project_company_triage l where l.id = v_w.id;
    v_retirees := v_retirees || jsonb_build_array(jsonb_build_object('entreprise', p_entreprise, 'decision', v_w.decision,
      'pour_tout_le_chantier', true, 'geste', v_w.geste, 'liasse', v_w.liasse));
  end if;

  if jsonb_array_length(v_retirees) = 0 then
    if p_entreprise is null then
      raise exception 'rien à retirer : aucune décision sur ce chantier' using errcode = 'P0002';
    end if;
    raise exception 'rien à retirer : aucune décision pour cette entreprise sur ce chantier' using errcode = 'P0002';
  end if;

  perform public.tri_resumer(p_projet);

  return jsonb_build_object('projet', p_projet, 'entreprise', p_entreprise, 'retirees', v_retirees,
    'recopiees', v_recopiees, 'brouillons_rendus', v_rendus);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- M1 : le registre des visas

-- Les visas du jour (p_jour, aujourd'hui par défaut, à Zurich) pas annulés, comme les panneaux du registre, comptés sur
-- project_company_triage.liasse : restants (chantiers qui ont encore une ligne sous ce visa : exactement ceux que
-- « Annuler la liasse » défait, même après un retrait), chantiers (leurs identifiants), concernes (avec une entreprise :
-- ceux de restants où le visa vaut pour elle, et où elle est pertinente, score 2 ou plus, comme project_overview),
-- nouveau_chemin (visa de la v4.0, tri_mettre_de_cote : il ne se défait qu'en entier ; sinon, de l'ancien Tri). Droits de
-- l'appelant (les règles des tables).
create function public.tri_visas_du_jour(p_jour date default null, p_company uuid default null)
returns table (liasse uuid, regle text, n integer, restants integer, chantiers uuid[], concernes integer,
  nouveau_chemin boolean, decided_at timestamptz, decided_by uuid)
language sql
stable
set search_path = ''
as $$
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
$$;

revoke execute on function public.tri_visas_du_jour(date, uuid) from public, anon;
grant execute on function public.tri_visas_du_jour(date, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------------------------
-- M7 : une entreprise supprimée

-- Supprimer une entreprise efface en cascade ses lignes de project_company_triage, sans passer par les fonctions du Tri :
-- le résumé de project_triage de ses chantiers pouvait rester « gardé » pour elle seule. Ce déclencheur, une fois par
-- instruction, refait le résumé (tri_resumer) des chantiers dont une ligne effacée était à une entreprise qui n'existe
-- plus, sous les verrous du Tri (tri_verrouiller, dans l'ordre). Les autres effacements (annulations, retraits) font déjà
-- leur résumé : rien de plus pour eux.
create function public.tri_entreprise_supprimee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_projets uuid[];
  v_p uuid;
begin
  select array_agg(distinct o.project_id order by o.project_id) into v_projets
  from lignes_effacees o
  where o.company_id is not null and not exists (select 1 from public.companies c where c.id = o.company_id)
    and exists (select 1 from public.projects p where p.id = o.project_id);
  if v_projets is not null then
    perform public.tri_verrouiller(v_projets);
    foreach v_p in array v_projets loop
      perform public.tri_resumer(v_p);
    end loop;
  end if;
  return null;
end;
$$;

create trigger project_company_triage_entreprise_supprimee
after delete on public.project_company_triage
referencing old table as lignes_effacees
for each statement execute function public.tri_entreprise_supprimee();

revoke execute on function public.tri_entreprise_supprimee() from public, anon, authenticated, service_role;
