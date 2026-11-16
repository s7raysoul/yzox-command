-- Lot 4 « la lettre et l'offre » : les corrections de la relecture (16.11.2026).
--
--   1. Une offre déposée vaut « Garder » pour son entreprise : offre_deposer écrit la décision par le chemin du Tri
--      (sous ses verrous, puis tri_resumer), avec l'origine 'depot', si l'entreprise n'a pas déjà « Garder » ; « retirer le
--      dépôt » ne la défait pas (« Remettre à trier » le fait). Le chantier sort de Nouveau pour elle
--      (nouveaux_par_entreprise, donc tri_a_trier) ; aucun écart ne touche une offre déposée (tri_decider,
--      tri_ecarter_sous_note, et la contrainte offer_drafts_deposee_pas_ecartee pour tout autre chemin) ; écarter ou
--      reporter l'entreprise est refusé tant que l'offre est déposée.
--   2. attestations_a_renouveler compare chaque attestation avec les offres en préparation et donne la première dont la
--      remise tombe après la fin de validité (pas seulement la remise la plus proche).
--   3. L'attestation en vigueur est la dernière déposée ; sans date de fin, elle est « prete_sans_date » (prête, date à
--      vérifier).
--   4. content_holes : la ligne d'objet s'arrête à la formule d'appel (« Monsieur le Syndic, », « Bonjour Monsieur
--      Martin, ») ; la signature commence après la dernière formule de politesse et s'arrête avant un « P.-S. » ; jamais
--      de lien dans l'objet ; dans le corps, localité, téléphone, e-mail, adresse, numéro postal et fonction ne sont reliés
--      à la carte que si la phrase parle de l'entreprise ; « situé à / sis à l'adresse » n'est pas un e-mail.
--   5. Mineurs : un nouveau dépôt sans p_manques garde ce qui manquait ; la date du dépôt va du jour de création de l'offre
--      à aujourd'hui ; « retirer le dépôt » est refusé quand un résultat est noté ; repris_de_la_carte a une taille limite ;
--      « Est-elle partie ? » ne vaut que pour une lettre encore par e-mail (la marque s'efface quand le canal change).
--
-- Donnée écrite : aucune (le dépôt n'écrit « Garder » qu'à partir de maintenant ; les offres déjà déposées gardent leur
-- décision d'avant). Défaire : docs/defaire/20261116150000_corrections_de_la_relecture.sql.


-- ---------------------------------------------------------------------------------------------------------------------
-- 1. Une offre déposée : elle vaut « Garder », sort de Nouveau, n'est jamais écartée par un geste

alter table public.project_company_triage drop constraint project_company_triage_origine_check;
alter table public.project_company_triage add constraint project_company_triage_origine_check
  check (origine = any (array['reprise', 'ancien_tri', 'entreprise', 'recopie', 'depot']));
alter table public.project_company_triage drop constraint project_company_triage_check2;
alter table public.project_company_triage add constraint project_company_triage_check2
  check (company_id is not null or origine not in ('entreprise', 'depot'));

-- Une offre déposée n'est jamais écartée, par aucun chemin (Tri, « Écarter ce brouillon », écriture directe) : retirer
-- d'abord le dépôt.
alter table public.offer_drafts add constraint offer_drafts_deposee_pas_ecartee check (depose_le is null or status <> 'ignore');

-- Nouveau : une entreprise qui a déposé son offre n'a plus ce chantier à trier.
create or replace view public.nouveaux_par_entreprise with (security_invoker = true) as
 WITH zurich AS (
         SELECT (now() AT TIME ZONE 'Europe/Zurich'::text)::date AS today
        )
 SELECT p.id AS project_id,
    co.id AS company_id,
    p.kind,
    t.decision IS NOT NULL AS revenu,
        CASE
            WHEN t.decision = 'plus_tard'::text AND t.snooze_until IS NOT NULL THEN GREATEST(p.created_at, (t.snooze_until::timestamp without time zone AT TIME ZONE 'Europe/Zurich'::text))
            ELSE p.created_at
        END AS entre_le,
    p.created_at
   FROM public.projects p
     CROSS JOIN zurich z
     JOIN public.companies co ON co.is_active
     LEFT JOIN LATERAL public.tri_decision_de(p.id, co.id) t(ligne, decision, snooze_until, snooze_until_permit, liasse_regle, geste, pour_tout_le_chantier) ON true
     CROSS JOIN LATERAL ( SELECT COALESCE(t.snooze_until_permit AND (p.decision = ANY (ARRAY['Accordé'::text, 'Permis délivré'::text, 'Réalisé'::text])), false) AS permit_due) s
  WHERE (t.decision IS NULL OR t.decision = 'plus_tard'::text AND (t.snooze_until <= z.today OR s.permit_due)) AND (p.kind = 'appel_offres'::text AND p.offer_deadline > now() OR p.kind = 'enquete'::text AND p.inquiry_end >= z.today OR p.kind = 'enquete'::text AND p.inquiry_end IS NULL AND p.published_on >= (z.today - 45) OR s.permit_due OR t.decision = 'plus_tard'::text AND t.liasse_regle = 'sans_contact'::text AND t.snooze_until <= z.today) AND NOT (EXISTS ( SELECT 1
           FROM public.offer_drafts od
          WHERE od.project_id = p.id AND od.company_id = co.id AND (od.status = 'envoye'::text OR od.depose_le IS NOT NULL))) AND NOT (EXISTS ( SELECT 1
           FROM public.project_contacts pc
          WHERE pc.project_id = p.id AND pc.status <> 'ignore'::text AND (co.id = ANY (pc.company_ids)))) AND NOT (EXISTS ( SELECT 1
           FROM public.quotes q
          WHERE q.project_id = p.id AND q.company_id = co.id));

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
    and exists (select 1 from public.project_company_triage l where l.project_id = old.project_id and l.origine in ('entreprise', 'recopie', 'depot'))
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
    -- 20261115260000 : pour un visa, toutes ses lignes « pour tout le chantier », sans condition (le résumé a pu changer
    -- d'heure ou perdre le visa : elles restaient sous le visa sans que rien ne les défasse).
    select l.project_id from public.project_company_triage l
    where v_est_visa and l.company_id is null and l.liasse = p_geste
    union
    -- 20261115220000 : les copies d'une ancienne décision (origine recopie), par leur geste à elles ou, pour un visa, par
    -- leur visa (« Annuler la liasse » les défait avec le reste).
    select l.project_id from public.project_company_triage l
    where l.origine = 'recopie' and (l.geste = p_geste or (v_est_visa and l.liasse = p_geste))
  ) x;
  -- 20261116150000 : le « Garder » écrit par le dépôt d'une offre ne s'annule pas comme un geste.
  if exists (select 1 from public.project_company_triage l where l.geste = p_geste and l.origine = 'depot') then
    raise exception 'Cette décision « Garder » vient du dépôt de l''offre : remettez le chantier à trier pour la défaire.'
      using errcode = '55000';
  end if;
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
  where v_est_visa and l.company_id is null and l.liasse = p_geste and l.project_id = any (v_projets);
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

    v_avant := case when v_l.avant is not null then jsonb_populate_record(null::public.project_company_triage, v_l.avant) end;
    -- 20261115260000 : un état d'avant sous un visa annulé depuis n'est pas remis (le chantier reste à trier).
    if v_l.avant is null
      or (v_avant.liasse is not null and exists (select 1 from public.triage_visas tv where tv.id = v_avant.liasse and tv.annule_at is not null)) then
      delete from public.project_company_triage l where l.id = v_l.id;
    else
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

CREATE OR REPLACE FUNCTION public.tri_decider(p_project_id uuid, p_company_ids uuid[], p_decision text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text, p_snooze_until date DEFAULT NULL::date, p_snooze_permit boolean DEFAULT false, p_sans_ecraser boolean DEFAULT false, p_attendu jsonb DEFAULT NULL::jsonb)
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

  -- 20261116150000 : une entreprise qui a déposé son offre ne s'écarte ni ne se reporte (sans écraser, elle est laissée :
  -- elle n'a plus le chantier à trier).
  if p_decision in ('ecarter', 'plus_tard') and not coalesce(p_sans_ecraser, false) and exists (
      select 1 from public.offer_drafts od where od.project_id = p_project_id and od.company_id = any (v_ids) and od.depose_le is not null) then
    raise exception 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.' using errcode = '55000';
  end if;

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
        where od.project_id = p_project_id and od.company_id = v_cid and od.status in ('brouillon', 'pret') and od.depose_le is null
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
    where od.project_id = any (v_cibles) and od.company_id = p_entreprise and od.status in ('brouillon', 'pret') and od.depose_le is null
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

-- Déposer une offre : la date (du jour où l'offre a été créée à aujourd'hui, en heure suisse), le moyen, ce qui manquait
-- (sans p_manques, un nouveau dépôt garde ce qui avait été dit) ; et « Garder » pour l'entreprise si elle ne l'a pas déjà
-- (origine 'depot'), sous les verrous du Tri, pris avant celui de l'offre (même ordre que tri_decider). Aucune date de
-- relance n'est posée.
create or replace function public.offre_deposer(p_draft uuid, p_par text, p_le timestamptz default null, p_manques jsonb default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.offer_drafts;
  v_projet uuid;
  v_le timestamptz := coalesce(p_le, now());
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_prev public.project_company_triage;
  v_garde boolean := false;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_par is null or p_par not in ('simap', 'poste', 'email', 'en_main') then
    raise exception 'dépôt : simap, poste, email ou en_main' using errcode = '22023';
  end if;
  if (v_le at time zone 'Europe/Zurich')::date > v_jour then
    raise exception 'dépôt : pas une date à venir' using errcode = '22023';
  end if;
  if p_manques is not null and jsonb_typeof(p_manques) <> 'object' then
    raise exception 'dépôt : ce qui manquait est un objet' using errcode = '22023';
  end if;
  select d.project_id into v_projet from public.offer_drafts d where d.id = p_draft;
  if not found then
    raise exception 'offre introuvable' using errcode = 'P0002';
  end if;
  perform public.tri_verrouiller(array[v_projet]);
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if v_d.kind <> 'offre' then
    raise exception 'seule une offre se dépose' using errcode = '22023';
  end if;
  if v_d.status = 'ignore' then
    raise exception 'Cette offre a été écartée : reprenez-la avant de la dire déposée.' using errcode = '55000';
  end if;
  if (v_le at time zone 'Europe/Zurich')::date < (v_d.created_at at time zone 'Europe/Zurich')::date then
    raise exception 'dépôt : pas avant le jour où l''offre a été créée' using errcode = '22023';
  end if;

  update public.offer_drafts d
  set depose_le = v_le, depose_par = p_par, depose_manques = coalesce(p_manques, v_d.depose_manques), depose_by = (select auth.uid())
  where d.id = p_draft;

  -- « Garder » pour l'entreprise, si elle est active et ne l'a pas déjà (sa ligne d'avant est gardée dans avant).
  if exists (select 1 from public.companies c where c.id = v_d.company_id and c.is_active)
    and not exists (select 1 from public.tri_decision_de(v_projet, v_d.company_id) t where t.decision = 'garder') then
    select * into v_prev from public.project_company_triage l
    where l.project_id = v_projet and l.company_id = v_d.company_id for update;
    insert into public.project_company_triage as l (
      project_id, company_id, decision, reason, note, snooze_until, snooze_until_permit, liasse, liasse_regle,
      geste, geste_n, origine, avant, brouillons, decided_by, decided_at
    )
    values (
      v_projet, v_d.company_id, 'garder', null, null, null, false, null, null, gen_random_uuid(), 1, 'depot',
      case when v_prev.id is not null then to_jsonb(v_prev) || jsonb_build_object('avant', v_prev.avant - 'avant') end,
      '[]'::jsonb, (select auth.uid()), now()
    )
    on conflict (project_id, company_id) do update set
      decision = excluded.decision, reason = excluded.reason, note = excluded.note, snooze_until = excluded.snooze_until,
      snooze_until_permit = excluded.snooze_until_permit, liasse = null, liasse_regle = null, geste = excluded.geste,
      geste_n = excluded.geste_n, origine = excluded.origine, avant = excluded.avant, brouillons = excluded.brouillons,
      decided_by = excluded.decided_by, decided_at = excluded.decided_at;
    perform public.tri_resumer(v_projet);
    v_garde := true;
  end if;

  return jsonb_build_object('draft', p_draft, 'depose_le', v_le, 'depose_par', p_par,
    'depose_manques', coalesce(p_manques, v_d.depose_manques), 'deja', v_d.depose_le is not null, 'garde_ecrite', v_garde);
end;
$$;

-- Retirer le dépôt : refusé quand un résultat est noté (réponse, visite, devis, gagné, perdu) ; la décision « Garder »
-- reste.
create or replace function public.offre_retirer_depot(p_draft uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.offer_drafts;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    raise exception 'offre introuvable' using errcode = 'P0002';
  end if;
  if v_d.depose_le is null then
    raise exception 'rien à retirer : cette offre n''est pas déposée' using errcode = 'P0002';
  end if;
  if v_d.outcome in ('reponse', 'visite', 'devis', 'gagne', 'perdu') then
    raise exception 'Un résultat est noté pour cette offre : retirez-le d''abord.' using errcode = '55000';
  end if;
  update public.offer_drafts d
  set depose_le = null, depose_par = null, depose_manques = null, depose_by = null
  where d.id = p_draft;
  return jsonb_build_object('draft', p_draft, 'depose_le_avant', v_d.depose_le, 'depose_par_avant', v_d.depose_par);
end;
$$;


-- ---------------------------------------------------------------------------------------------------------------------
-- 2 et 3. Les attestations : la dernière déposée est en vigueur ; l'accueil compare avec chaque offre en préparation

CREATE OR REPLACE FUNCTION public.attestations_de(p_entreprise uuid, p_date date DEFAULT NULL::date)
 RETURNS TABLE(sorte text, libelle text, ordre integer, etat text, document_id uuid, fichier text, chemin text, valable_jusquau date, jours integer, depose_le timestamp with time zone, depose_par uuid)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (
    select (now() at time zone 'Europe/Zurich')::date as aujourdhui,
      coalesce(p_date, (now() at time zone 'Europe/Zurich')::date) as a_la_date
  ),
  entreprise as (
    select c.id from public.companies c where c.id = p_entreprise and (select public.is_team_member())
  ),
  docs as (
    select d.*,
      row_number() over (partition by case when d.doc_type = 'autre' then d.id::text else d.doc_type end
                         order by d.created_at desc, d.id desc) as rang
    from public.company_documents d
    join entreprise e on e.id = d.company_id
  ),
  meilleurs as (select * from docs where rang = 1),
  sortes as (
    select a.sorte, a.libelle, a.ordre, null::uuid as doc from public.attestations_demandees() a, entreprise
    union all
    select m.doc_type, coalesce(nullif(btrim(m.label), ''), case m.doc_type
        when 'suva' then 'Attestation SUVA' when 'lpp' then 'Attestation LPP' when 'cct' then 'Attestation CCT'
        when 'poursuites' then 'Extrait des poursuites' else 'Autre attestation' end),
      case m.doc_type when 'suva' then 5 when 'lpp' then 6 when 'cct' then 7 when 'poursuites' then 8 else 9 end,
      m.id
    from meilleurs m
    where m.doc_type not in (select a.sorte from public.attestations_demandees() a)
  )
  select s.sorte, s.libelle, s.ordre,
    case
      when m.id is null then 'manque'
      when m.expires_on is null then 'prete_sans_date'
      when m.expires_on >= j.a_la_date then 'prete'
      else 'a_renouveler'
    end,
    m.id, m.file_name, m.storage_path, m.expires_on, m.expires_on - j.aujourdhui, m.created_at, m.uploaded_by
  from sortes s
  cross join jour j
  left join meilleurs m on (s.doc is null and m.doc_type = s.sorte) or m.id = s.doc
  order by s.ordre, s.libelle, m.id;
$function$;

-- Les attestations à renouveler : l'attestation en vigueur (la dernière déposée) de chaque sorte, quand elle expire dans
-- les 30 jours, ou avant la remise d'une offre en préparation (gardée, pas déposée, remise à venir). offre_project_id et
-- offre_remise : la première offre dont la remise tombe après la fin de validité (nulles s'il n'y en a pas).
create or replace function public.attestations_a_renouveler(p_companies uuid[] default null, p_jour date default null)
returns table(entreprise uuid, nom_court text, sorte text, libelle text, document_id uuid, valable_jusquau date, jours integer,
  raison text, offre_project_id uuid, offre_remise timestamptz)
language sql
stable
set search_path = ''
as $$
  with jour as (select coalesce(p_jour, (now() at time zone 'Europe/Zurich')::date) as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.is_team_member())
  ),
  offres as (
    select d.company_id, d.project_id, p.offer_deadline
    from public.offer_drafts d
    join public.projects p on p.id = d.project_id
    join entreprises e on e.id = d.company_id
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and p.offer_deadline > now()
      and exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'garder')
  ),
  docs as (
    select d.*, row_number() over (partition by d.company_id, case when d.doc_type = 'autre' then d.id::text else d.doc_type end
                                   order by d.created_at desc, d.id desc) as rang
    from public.company_documents d
    join entreprises e on e.id = d.company_id
  )
  select e.id, e.nom_court, m.doc_type,
    coalesce((select a.libelle from public.attestations_demandees() a where a.sorte = m.doc_type), nullif(btrim(m.label), ''),
      case m.doc_type when 'suva' then 'Attestation SUVA' when 'lpp' then 'Attestation LPP' when 'cct' then 'Attestation CCT'
        when 'poursuites' then 'Extrait des poursuites' else 'Autre attestation' end),
    m.id, m.expires_on, m.expires_on - j.j,
    case
      when m.expires_on < j.j then 'expiree'
      when m.expires_on <= j.j + 30 then 'dans_30_jours'
      else 'avant_une_offre'
    end,
    o.project_id, o.offer_deadline
  from docs m
  join entreprises e on e.id = m.company_id
  cross join jour j
  left join lateral (
    select o.project_id, o.offer_deadline from offres o
    where o.company_id = m.company_id and (o.offer_deadline at time zone 'Europe/Zurich')::date > m.expires_on
    order by o.offer_deadline, o.project_id
    limit 1
  ) o on true
  where m.rang = 1 and m.expires_on is not null
    and (m.expires_on <= j.j + 30 or o.project_id is not null)
  order by m.expires_on, e.nom_court, m.doc_type;
$$;


-- ---------------------------------------------------------------------------------------------------------------------
-- 4. Les trous : zones et lien à la carte de l'entreprise

-- Les trous d'un contenu : leur zone et le champ de la carte de l'entreprise qu'ils demandent. La base est la seule
-- autorité sur ce qui se remplit depuis la carte (20261116150000) :
--   zone objet     : l'objet de l'e-mail, ou la ligne « Objet : » d'une lettre (jusqu'à la fin de la ligne, ou jusqu'à la
--                    formule d'appel si la lettre tient sur une ligne) : jamais de lien ;
--   zone signature : après la dernière formule de politesse (cordialement, salutations, veuillez agréer…), et avant un
--                    « P.-S. » qui la suivrait : lien libre ;
--   zone corps     : ailleurs (et tous les textes d'une offre) : les libellés qui ne désignent que l'entreprise (raison
--                    sociale, signataire, fonction du signataire, « … de l'entreprise ») sont reliés ; la localité, le
--                    téléphone, l'e-mail, l'adresse, le numéro postal, la fonction ne le sont que sur un signe que la phrase
--                    parle de l'entreprise (« basée à », « établie à », « notre entreprise », « notre adresse », « nous
--                    joindre au », « contactez-nous », « nos coordonnées »…), jamais par défaut.
CREATE OR REPLACE FUNCTION public.content_holes(p_content jsonb, p_kind text, p_canal text DEFAULT NULL::text)
 RETURNS TABLE(champ text, indice integer, rang integer, ordre integer, jeton text, libelle text, contexte text, champ_fiche text, zone text)
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  with trous as materialized (
    select t.ord_champ, t.champ, t.indice, t.texte, g.n::integer as rang,
      regexp_instr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, g.n, 0, 'i') as pos,
      regexp_substr(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, g.n, 'i') as jeton,
      -- La fin de la dernière formule de politesse (0 : aucune).
      case when regexp_count(t.texte, '(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 1, 'i') > 0
        then regexp_instr(t.texte, '(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 1,
               regexp_count(t.texte, '(cordialement|salutations|veuillez agr[ée]er|bien à vous|nos respectueuses|recevez[^.]{0,40}\mnos\M)', 1, 'i'), 1, 'i')
        else 0 end as fin_politesse,
      -- La fin de la ligne d'objet d'une lettre : la fin de sa première ligne, ou la formule d'appel si elle vient avant.
      case when t.champ = 'cover_letter' and t.texte ~* '^\s*objet\s*:' then least(
          coalesce(nullif(strpos(t.texte, E'\n'), 0), length(t.texte) + 1),
          coalesce(nullif(regexp_instr(t.texte, '\m(madame|monsieur|mesdames|messieurs|bonjour|bonsoir|ch[èe]re?s?)\M[^,\n.]{0,60},', 1, 1, 0, 'i'), 0), length(t.texte) + 1))
        else 0 end as fin_objet
    from public.content_texts(p_content, p_kind, p_canal) t
    cross join lateral generate_series(1, regexp_count(t.texte, '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', 1, 'i')) as g(n)
  ),
  lus as materialized (
    select tr.ord_champ, tr.champ, tr.indice, tr.rang, tr.jeton,
      regexp_replace(substr(tr.texte, greatest(1, tr.pos - 60), tr.pos - greatest(1, tr.pos - 60)), '^.*[\n\[\]]', '') as contexte,
      substr(tr.texte, greatest(1, tr.pos - 80), tr.pos - greatest(1, tr.pos - 80)) as avant,
      -- La phrase qui mène au trou (depuis la dernière fin de phrase ou de ligne, sur 160 caractères au plus), sans les
      -- autres trous (le libellé d'un trou voisin, « téléphone de l'entreprise », n'est pas un signe).
      regexp_replace(regexp_replace(substr(tr.texte, greatest(1, tr.pos - 160), tr.pos - greatest(1, tr.pos - 160)), '^.*([.!?]\s|\n)', ''),
        '\[\s*[àaÀA]\s+compl[éeÉE]ter[^\]\n]*\]?', '…', 'gi') as phrase,
      -- regexp_match avec 'i' (substring … from est sensible à la casse : « [À COMPLÉTER : téléphone] » perdrait son libellé)
      nullif(btrim((regexp_match(tr.jeton, '^\[\s*[àaÀA]\s+compl[éeÉE]ter\s*:?\s*([^\]\n]*)', 'i'))[1]), '') as libelle,
      case
        when tr.champ = 'email_subject' then 'objet'
        when tr.champ = 'cover_letter' and tr.fin_objet > 0 and tr.pos < tr.fin_objet then 'objet'
        when tr.champ in ('email_body', 'cover_letter') and tr.fin_politesse > 0 and tr.pos > tr.fin_politesse
          and not exists (select 1 where regexp_instr(tr.texte, '(^|\n)\s*p\.?\s*-?\s*s\.?\s*[:.\-–]', tr.fin_politesse, 1, 0, 'i') between 1 and tr.pos)
          then 'signature'
        else 'corps'
      end as zone
    from trous tr
  ),
  -- libre : la signature, ou le corps quand la phrase dit l'entreprise.
  jugés as (
    select l.*,
      l.zone = 'signature' or (l.zone = 'corps' and l.phrase ~* (
        '\m(bas[ée]e?s?|[ée]tablie?s?|install[ée]e?s?)\s+à'
        || '|\mnotre\s+(entreprise|soci[ée]t[ée]|bureau|atelier|adresse|num[ée]ro|t[ée]l[ée]phone|e-?mail|courriel|si[èe]ge|direction)\M'
        || '|\mnos\s+(coordonn[ée]es|bureaux|locaux)\M'
        || '|\mnous\s+(joindre|contacter|[ée]crire|atteindre|appeler|trouver)\M'
        || '|\m(contactez|[ée]crivez|appelez|joignez)-nous\M'
        || '|\mpouvons\s+[êe]tre\s+(joint|atteint|contact[ée])e?s?\M|\msommes\s+(joignables|atteignables)\M'
        || '|\mde\s+l[''’]entreprise\M')) as libre
    from lus l
  )
  select l.champ, l.indice, l.rang,
    (row_number() over (order by l.ord_champ, l.indice nulls first, l.rang))::integer,
    l.jeton, l.libelle, l.contexte,
    case
      when l.zone = 'objet' then null
      when l.champ in ('email_body', 'cover_letter') and (
          l.libelle ~* '^signature$'
          or l.libelle ~* '(signataire|interlocuteur).*(coordonn|t[ée]l[ée]phone|e-?mail|fonction)'
          or (l.libelle is null and l.avant ~* '(salutations|cordialement)[^\n]{0,40}\n\s*$'))
        then 'signature'
      when l.libelle ~* '^t[ée]l[ée]phone de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(t[ée]l[ée]phone|t[ée]l\.?|num[ée]ro de t[ée]l[ée]phone)$')
        or (l.libre and l.libelle is null and l.contexte ~* '((joindre|atteindre|appeler)\s+au|t[ée]l[ée]phone\s*:?|t[ée]l\.\s*:?)\s*$')
        then 'telephone'
      when l.libelle ~* '^e-?mail de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(e-?mail|adresse e-?mail|courriel)$')
        or (l.libre and l.libelle is null and l.contexte !~* '(situ[ée]e?s?|sise?s?)\s+à\s+l[''’]adresse\s*$'
            and (l.contexte ~* '(e-?mail|courriel)\s*(à|:)?\s*$' or l.contexte ~* 'l[''’]adresse\s*$'))
        then 'email'
      when l.libelle ~* '^localit[ée] de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(localit[ée]|localit[ée] de base|ville)$')
        or (l.libre and l.libelle is null and l.contexte ~* '(bas[ée]e?s?|[ée]tablie?s?)\s+à\s*$')
        then 'localite'
      when l.libelle ~* '^(nom du signataire|signataire)$'
        or (l.libre and l.libelle is null and l.contexte ~* 'signataire\s*:?\s*$')
        then 'signataire'
      when l.libelle ~* '^(raison sociale|raison sociale de l[''’]entreprise|nom de l[''’]entreprise)$'
        or (l.zone = 'signature' and l.libelle ~* '^(nom de la soci[ée]t[ée]|d[ée]nomination)$')
        then 'raison_sociale'
      when l.libelle ~* '^(adresse de l[''’]entreprise|adresse postale de l[''’]entreprise|localit[ée] et adresse de l[''’]entreprise)$'
        or (l.libre and l.libelle ~* '^(adresse|adresse postale|localit[ée] et adresse)$')
        then 'adresse'
      when l.libelle ~* '^(npa|code postal|num[ée]ro postal|npa et localit[ée]|code postal et localit[ée]|num[ée]ro postal et localit[ée]) de l[''’]entreprise$'
        or (l.libre and l.libelle ~* '^(npa|code postal|num[ée]ro postal|npa et localit[ée]|code postal et localit[ée]|num[ée]ro postal et localit[ée])$')
        then 'npa_localite'
      when l.libelle ~* '^(fonction du signataire|titre du signataire)$'
        or (l.libre and l.libelle ~* '^fonction$')
        then 'fonction'
    end,
    l.zone
  from jugés l
  order by 4;
$function$;

alter table public.offer_drafts add constraint offer_drafts_repris_de_la_carte_taille_check
  check (jsonb_array_length(repris_de_la_carte) <= 200 and octet_length(repris_de_la_carte::text) <= 65536);


-- ---------------------------------------------------------------------------------------------------------------------
-- 5. « Est-elle partie ? » : seulement une lettre encore par e-mail

CREATE OR REPLACE FUNCTION public.lettres_et_offres(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.is_team_member())
  ),
  d as materialized (
    select o.*, e.nom_court, p.commune, p.kind as p_kind, p.inquiry_end, p.offer_deadline,
      public.titre_court(an.summary, p.commune) as titre_court,
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'garder') as garde,
      -- La fin du délai : la remise de l'offre, ou la fin du jour de fin d'enquête (minuit à Zurich, le lendemain).
      case when p.kind = 'appel_offres' then p.offer_deadline
        else (p.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich' end as fin
    from public.offer_drafts o
    join entreprises e on e.id = o.company_id
    join public.projects p on p.id = o.project_id
    left join public.project_analyses an on an.project_id = o.project_id
  ),
  rd as materialized (
    select r.* from public.draft_readiness((select j from jour)) r where r.company_id in (select id from entreprises)
  ),
  lignes as (
    -- Est-elle partie ?
    select 'est_elle_partie'::text as famille, 2 as famille_ordre, d.id as draft_id,
      coalesce(case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end, d.sent_at) as urgence,
      case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme
    from d
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and ((d.status in ('brouillon', 'pret') and d.ouverte_messagerie_le is not null and coalesce(d.channel, 'email') = 'email')
        or (d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'))
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret'
      and d.outcome is distinct from 'pas_joint'
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and (d.ouverte_messagerie_le is null or coalesce(d.channel, 'email') <> 'email')
      and not (d.channel = 'courrier' and d.status = 'pret')
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Offres à préparer.
    select 'offres_a_preparer', 3, d.id, d.offer_deadline, null, false
    from d
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
    union all
    -- À relancer aujourd'hui.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.sent_at, d.depose_le), null, false
    from d
    where ((d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') or d.depose_le is not null)
      and not d.group_member
      and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
      and (d.next_action_on <= (select j from jour)
        or exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider'))
      and not (d.kind = 'offre' and d.depose_le is null and d.offer_deadline > now() and d.garde)
    union all
    -- 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, le chantier
    -- reste gardé ; la date de rappel (next_action_on) est aujourd'hui ou passée, ou pas encore choisie.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.outcome_updated_at, d.updated_at), null, false
    from d
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.outcome = 'pas_joint' and d.garde
      and (d.next_action_on is null or d.next_action_on <= (select j from jour))
  )
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    rd.letter_ready, coalesce(rd.holes, 0), coalesce(rd.missing_recipient, false), coalesce(rd.fiche_manques, 0),
    coalesce(rd.empty_text, false),
    case when rd.draft_id is not null then array_remove(array[
      case when rd.missing_recipient then 'destinataire' end,
      case when rd.empty_text then 'texte' end,
      case when rd.holes > 0 then 'trous' end,
      case when rd.fiche_manques > 0 then 'fiche' end], null) end,
    l.ouverte_le, l.envoi_non_confirme,
    case when d.kind = 'offre' then d.offer_deadline end,
    case when d.kind = 'offre' then case td.status when 'done' then 'lu' when 'processing' then 'en_lecture' when 'error' then 'erreur'
      else 'a_deposer' end end,
    case when d.kind = 'offre' then case es.status when 'done' then 'chiffre' when 'processing' then 'en_lecture'
      when 'error' then 'erreur' else 'aucun' end end,
    case when es.status = 'done' then jsonb_array_length(es.positions) end,
    case when es.status = 'done' then (select count(*)::integer from jsonb_array_elements(es.positions) x
                                       where coalesce(x ->> 'unit_price', '') = '') end,
    pc.n, pc.sortes,
    case when d.kind = 'offre' then d.status = 'envoye' end,
    case when l.famille = 'a_relancer' then d.next_action_on end,
    case when l.famille = 'a_relancer' then exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider') end,
    case when d.status = 'envoye' then d.sent_at end,
    case when d.status = 'envoye' then d.sent_via end,
    d.depose_le, d.outcome,
    case when l.famille = 'a_relancer' then case when d.outcome = 'pas_joint' and d.status in ('brouillon', 'pret') then 'rappel' else 'relance' end end
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select count(*)::integer as n, array_agg(a.sorte order by a.ordre) as sortes
    from public.attestations_de(d.company_id, (d.offer_deadline at time zone 'Europe/Zurich')::date) a
    where l.famille = 'offres_a_preparer' and a.etat in ('manque', 'a_renouveler') and a.sorte in (select s.sorte from public.attestations_demandees() s)
  ) pc on l.famille = 'offres_a_preparer'
  order by l.famille_ordre, 3;
$function$;

-- « Ouvrir dans ma messagerie » : seulement une lettre encore par e-mail (ou sans canal) ; retirer la marque reste permis.
create or replace function public.lettre_ouverte_messagerie(p_draft uuid, p_ouverte boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_d public.offer_drafts;
  v_le timestamptz;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_ouverte is null then
    raise exception 'ouverte : vrai ou faux' using errcode = '22023';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    raise exception 'lettre introuvable' using errcode = 'P0002';
  end if;
  if p_ouverte then
    if v_d.status = 'envoye' then
      raise exception 'Cette lettre est déjà partie.' using errcode = '55000';
    end if;
    if v_d.status = 'ignore' then
      raise exception 'Cette lettre a été écartée.' using errcode = '55000';
    end if;
    if coalesce(v_d.channel, 'email') <> 'email' then
      raise exception 'Cette lettre ne part pas par e-mail.' using errcode = '55000';
    end if;
    v_le := coalesce(v_d.ouverte_messagerie_le, now());
  end if;
  update public.offer_drafts d set ouverte_messagerie_le = v_le where d.id = p_draft;
  return jsonb_build_object('draft', p_draft, 'ouverte_messagerie_le', v_le,
    'deja', p_ouverte and v_d.ouverte_messagerie_le is not null);
end;
$$;

-- Le canal d'une lettre change (e-mail vers courrier ou téléphone, ou l'inverse) : la marque « ouverte dans ma
-- messagerie » s'efface, « Est-elle partie ? » ne la demande plus.
create function public.offer_drafts_ouverte_selon_canal()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.ouverte_messagerie_le is not null and coalesce(new.channel, 'email') is distinct from coalesce(old.channel, 'email') then
    new.ouverte_messagerie_le := null;
  end if;
  return new;
end;
$$;

create trigger offer_drafts_ouverte_selon_canal
  before update of channel on public.offer_drafts
  for each row execute function public.offer_drafts_ouverte_selon_canal();
