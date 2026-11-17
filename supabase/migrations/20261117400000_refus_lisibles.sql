-- Refus lisibles (17.11.2026, voie A de maquettes/deploiement-notes/refus-de-la-base.md). Produite par
-- scripts/refus-lisibles.mjs à partir des définitions en vigueur (base essai_refus) : ne pas l'éditer à la main, la régénérer.
--
-- PostgREST rend un 55000 ou un P0002 en 500, et avale un 500 au message accentué (« Something went wrong », sans code).
-- Chaque refus 55000 (un état : 409) et P0002 (introuvable : 404) passe par public.refuser, qui lève SQLSTATE 'PGRST' :
-- même code, même message dans le corps, statut 4xx. Le reste de chaque fonction est repris tel quel. Les refus déjà en
-- 4xx (22023, 42501, 23505, YZ0xx, P0001) ne changent pas. 73 refus dans 31 fonctions :
--
--   P0002 → 404  bordereau_confirmer : chiffrage introuvable
--   55000 → 409  bordereau_confirmer : L'offre est déposée : son chiffrage ne se relance plus.
--   55000 → 409  bordereau_confirmer : Le chiffrage n'est pas prêt : relancez-le avant de confirmer la colonne.
--   P0002 → 404  bordereau_confirmer : feuille introuvable dans la lecture du bordereau
--   P0002 → 404  bordereau_telecharge : chiffrage introuvable
--   55000 → 409  bordereau_telecharge : L'offre est déposée : son chiffrage ne se relance plus.
--   P0002 → 404  chiffrage_reserver : chantier ou entreprise introuvable
--   55000 → 409  estimates_offre_deposee : L'offre est déposée : son chiffrage ne se relance plus.
--   55000 → 409  follow_ups_lettre_partie : Cette lettre n'est pas partie (ou personne n'a répondu au téléphone) : pas de relance écrite, rappelez.
--   P0002 → 404  lettre_exportee_remettre : lettre introuvable
--   P0002 → 404  lettre_exportee : lettre introuvable
--   P0002 → 404  lettre_imprimee : lettre introuvable
--   55000 → 409  lettre_imprimee : Cette lettre ne part pas par la poste.
--   P0002 → 404  lettre_ouverte_messagerie : lettre introuvable
--   55000 → 409  lettre_ouverte_messagerie : Cette lettre est déjà partie.
--   55000 → 409  lettre_ouverte_messagerie : Cette lettre a été écartée.
--   55000 → 409  lettre_ouverte_messagerie : Cette lettre ne part pas par e-mail.
--   55000 → 409  offer_drafts_depart_garde : Cette lettre est partie : sa mise en page et sa date ne changent plus.
--   55000 → 409  offer_drafts_depot_garde : L'offre de cette entreprise est déposée : retirez d'abord le dépôt.
--   55000 → 409  offer_drafts_depot_garde : L'offre de cette entreprise est déposée : elle ne change ni de chantier ni d'entreprise.
--   55000 → 409  offer_drafts_relance_garde : Cette lettre porte une deuxième lettre postée : elle ne se supprime pas.
--   P0002 → 404  offre_deposer : offre introuvable
--   55000 → 409  offre_deposer : Cette offre a été écartée : reprenez-la avant de la dire déposée.
--   P0002 → 404  offre_retirer_depot : offre introuvable
--   P0002 → 404  offre_retirer_depot : rien à retirer : cette offre n'est pas déposée
--   55000 → 409  offre_retirer_depot : Un résultat est noté pour cette offre : retirez-le d'abord.
--   55000 → 409  project_triage_verrou : Ce chantier a des décisions prises pour une seule entreprise : annulez-les d'abord.
--   P0002 → 404  regler_collecte_du_matin : auteur introuvable
--   P0002 → 404  relance_postale_imprimee : relance introuvable
--   55000 → 409  relance_postale_imprimee : Cette relance est annulée : le suivi de la lettre est terminé.
--   55000 → 409  relance_postale_imprimee : Le suivi de cette lettre est terminé : pas de relance.
--   55000 → 409  relance_postale_imprimee : (message calculé : v_manque)
--   P0002 → 404  relance_postale_modifier : relance introuvable
--   55000 → 409  relance_postale_modifier : Cette relance est postée : elle ne change plus.
--   55000 → 409  relance_postale_modifier : Cette relance est annulée : le suivi de la lettre est terminé.
--   P0002 → 404  relance_postale_postee : relance introuvable
--   55000 → 409  relance_postale_postee : Cette relance est déjà notée postée.
--   55000 → 409  relance_postale_postee : Cette relance est annulée : le suivi de la lettre est terminé.
--   55000 → 409  relance_postale_postee : Le suivi de cette lettre est terminé : pas de relance.
--   55000 → 409  relance_postale_postee : (message calculé : v_manque)
--   55000 → 409  relance_postale_postee : Imprimez-la d'abord : le texte a changé depuis l'impression.
--   P0002 → 404  relance_postale_preparer : lettre introuvable
--   55000 → 409  relance_postale_preparer : Cette lettre n'est pas partie par la poste : pas de relance par la poste.
--   55000 → 409  relance_postale_preparer : Le suivi de cette lettre est terminé : pas de relance.
--   55000 → 409  relance_postale_preparer : Une relance par la poste est déjà en préparation pour cette lettre.
--   P0002 → 404  relance_postale_retirer : relance introuvable
--   55000 → 409  relance_postale_retirer : Cette relance est postée : elle ne se retire plus.
--   55000 → 409  relances_postales_garde : Cette relance est postée : elle ne change plus.
--   55000 → 409  relances_postales_garde : Cette relance est annulée : le suivi de la lettre est terminé.
--   55000 → 409  relances_postales_suppression_garde : Cette relance est postée : elle ne se supprime pas.
--   P0002 → 404  serie_choisir : chantier ou entreprise introuvable
--   55000 → 409  serie_choisir : L'offre est déposée : son chiffrage ne se relance plus.
--   P0002 → 404  serie_choisir : série introuvable pour ce chantier
--   P0002 → 404  serie_choisir : offre introuvable pour cette entreprise sur ce chantier
--   55000 → 409  tri_annuler_geste : Cette décision « Garder » vient du dépôt de l'offre : retirez d'abord le dépôt, puis remettez le chantier à trier.
--   P0002 → 404  tri_annuler_geste : rien à annuler : ce geste est déjà défait ou remplacé
--   55000 → 409  tri_annuler_geste : (message calculé : v_refus)
--   P0002 → 404  tri_annuler_geste : rien à annuler : ce geste est déjà défait ou remplacé
--   P0002 → 404  tri_compter_sous_note : entreprise introuvable
--   P0002 → 404  tri_decider : entreprise introuvable
--   P0002 → 404  tri_decider : chantier introuvable
--   55000 → 409  tri_decider : L'offre de cette entreprise est déposée : retirez d'abord le dépôt.
--   P0002 → 404  tri_ecarter_sous_note : entreprise introuvable
--   P0002 → 404  tri_mettre_de_cote : entreprise introuvable
--   P0002 → 404  tri_retirer_decision : chantier introuvable
--   P0002 → 404  tri_retirer_decision : entreprise introuvable
--   55000 → 409  tri_retirer_decision : Une offre de ce chantier est déposée : retirez d'abord le dépôt.
--   55000 → 409  tri_retirer_decision : L'offre de cette entreprise est déposée : retirez d'abord le dépôt.
--   55000 → 409  tri_retirer_decision : Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent.
--   55000 → 409  tri_retirer_decision : Ce chantier a déjà une lettre envoyée, un message commun ou un devis pour cette entreprise : sa décision reste.
--   P0002 → 404  tri_retirer_decision : rien à retirer : aucune décision sur ce chantier
--   P0002 → 404  tri_retirer_decision : rien à retirer : aucune décision pour cette entreprise sur ce chantier
--   P0002 → 404  undo_liasse : visa introuvable
--
-- Pour l'application : error.code et error.message ne changent pas. En SQL (tests, psql), le code d'erreur devient PGRST
-- et le message un JSON { code, message } : lire le code et le message dans le JSON. Défaire :
-- docs/defaire/20261117400000_refus_lisibles.sql.

-- La garde contre le décalage : chaque fonction doit être exactement celle d'où la migration a été produite (empreinte md5
-- de pg_get_functiondef) ; sinon rien ne s'applique : relancer « node scripts/refus-lisibles.mjs » sur une copie à jour.
do $$
declare
  v record;
  v_ecarts text[] := '{}';
begin
  for v in select * from (values
    ('bordereau_confirmer(uuid,integer,text,text,timestamp with time zone)', '0bcfcd499ec00d8921af2d9d5e38fcca'),
    ('bordereau_telecharge(uuid,integer,integer)', '3185a5ac40d7d93216a74ea473e1ce26'),
    ('chiffrage_reserver(uuid,uuid,text)', 'f0a0854891c5b511040ef09f89c290ef'),
    ('estimates_offre_deposee()', 'c9c932bae6186ec7605a05fb14549f82'),
    ('follow_ups_lettre_partie()', '33da0c8dbaf8690ec0fe2c5f0afeb500'),
    ('lettre_exportee_remettre(uuid,timestamp with time zone)', '613835e45ec862f1d89e24a3aefa6e7d'),
    ('lettre_exportee(uuid)', 'f53fa9960918e9b1fa993310b0deae51'),
    ('lettre_imprimee(uuid)', '25453a956c246531878b985cade704d1'),
    ('lettre_ouverte_messagerie(uuid,boolean)', '06ef459481f9f7a4498ab48543a78690'),
    ('offer_drafts_depart_garde()', 'b0178b934d0d9e45f71b4b5bbced1ea0'),
    ('offer_drafts_depot_garde()', 'fbe4348acf7b9b42487c1eb271d65da5'),
    ('offer_drafts_relance_garde()', '37ce06a9bfab45cb32fcd50f0036896e'),
    ('offre_deposer(uuid,text,timestamp with time zone,jsonb)', 'db18f6449ebabf4ce55156da4a520f92'),
    ('offre_retirer_depot(uuid)', 'c2943a08116db33511bdc70ddf497adb'),
    ('project_triage_verrou()', '6c9b8da76726dc0a86d0551de16d4e0b'),
    ('regler_collecte_du_matin(boolean,uuid)', '73021a47b89ec8f949adc0275bd1d312'),
    ('relance_postale_imprimee(uuid,text,text)', 'cc1a008f4e85d26d8ddd2792d9f0150a'),
    ('relance_postale_modifier(uuid,jsonb)', '3db23c61cb2101ee1dbfe1b51b4fb1b7'),
    ('relance_postale_postee(uuid,date)', '299365bcd06304c7e1a858fb75cb2486'),
    ('relance_postale_preparer(uuid,text,text)', '994c0634be054a08ef04781d35ae1717'),
    ('relance_postale_retirer(uuid)', 'a944deeb9d558dc02553fd7b9411a425'),
    ('relances_postales_garde()', '06eab39ad7f3ce13f6ce420685b4e7ab'),
    ('relances_postales_suppression_garde()', 'b1e951ad16396387b0c2c512703c2d0a'),
    ('serie_choisir(uuid,uuid,uuid)', '4b11cb46225b0160bd7cdb511bfed959'),
    ('tri_annuler_geste(uuid)', '98690baf42b10c73e100c9547ec58228'),
    ('tri_compter_sous_note(uuid,integer)', 'ff0a392a234b9165f7c9a52bd5b5aab0'),
    ('tri_decider(uuid,uuid[],text,text,text,date,boolean,boolean,jsonb)', '2154af600bf82a76c89fa85c0f0f8bb9'),
    ('tri_ecarter_sous_note(uuid,integer,text)', 'ff832dcbc1ce20ee978ea2dc82f5febb'),
    ('tri_mettre_de_cote(text,uuid[],uuid[])', '633db63d741510ed2888f3370ca2e738'),
    ('tri_retirer_decision(uuid,uuid)', 'b859733ff14e33943c53954117c1aeb8'),
    ('undo_liasse(uuid)', '54812b3a14eac16f4d8cacce1873f262')
  ) as x(fn, empreinte) loop
    if to_regprocedure('public.' || v.fn) is null then
      v_ecarts := v_ecarts || (v.fn || ' (absente)');
    elsif md5(pg_get_functiondef(to_regprocedure('public.' || v.fn))) <> v.empreinte then
      v_ecarts := v_ecarts || (v.fn || ' (changée)');
    end if;
  end loop;
  if cardinality(v_ecarts) > 0 then
    raise exception 'refus lisibles : % fonction(s) ont changé depuis la production de la migration : % ; régénérez-la', cardinality(v_ecarts), array_to_string(v_ecarts, ', ');
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.prosrc ~* 'errcode\s*=\s*''(55000|P0002|object_not_in_prerequisite_state|no_data_found)''|raise\s+(exception\s+)?sqlstate\s+''(55000|P0002)''|raise\s+(exception\s+)?(object_not_in_prerequisite_state|no_data_found)\M'
               -- Par oid (to_regprocedure qualifié), jamais par le texte de regprocedure, qui dépend du search_path.
               and p.oid not in (select to_regprocedure('public.' || x.fn)
                                 from unnest(array['bordereau_confirmer(uuid,integer,text,text,timestamp with time zone)', 'bordereau_telecharge(uuid,integer,integer)', 'chiffrage_reserver(uuid,uuid,text)', 'estimates_offre_deposee()', 'follow_ups_lettre_partie()', 'lettre_exportee_remettre(uuid,timestamp with time zone)', 'lettre_exportee(uuid)', 'lettre_imprimee(uuid)', 'lettre_ouverte_messagerie(uuid,boolean)', 'offer_drafts_depart_garde()', 'offer_drafts_depot_garde()', 'offer_drafts_relance_garde()', 'offre_deposer(uuid,text,timestamp with time zone,jsonb)', 'offre_retirer_depot(uuid)', 'project_triage_verrou()', 'regler_collecte_du_matin(boolean,uuid)', 'relance_postale_imprimee(uuid,text,text)', 'relance_postale_modifier(uuid,jsonb)', 'relance_postale_postee(uuid,date)', 'relance_postale_preparer(uuid,text,text)', 'relance_postale_retirer(uuid)', 'relances_postales_garde()', 'relances_postales_suppression_garde()', 'serie_choisir(uuid,uuid,uuid)', 'tri_annuler_geste(uuid)', 'tri_compter_sous_note(uuid,integer)', 'tri_decider(uuid,uuid[],text,text,text,date,boolean,boolean,jsonb)', 'tri_ecarter_sous_note(uuid,integer,text)', 'tri_mettre_de_cote(text,uuid[],uuid[])', 'tri_retirer_decision(uuid,uuid)', 'undo_liasse(uuid)']) as x(fn))) then
    raise exception 'refus lisibles : une fonction nouvelle lève un 55000/P0002 : régénérez la migration';
  end if;
end;
$$;

-- Le refus d'une règle métier, toujours en 4xx : RAISE SQLSTATE 'PGRST' (PostgREST v12 et plus) rend le statut choisi et
-- le corps { code, message } tels quels ; un 5xx accentué serait avalé par PostgREST (« Something went wrong »).
create function public.refuser(p_code text, p_message text, p_statut integer)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_code is null or p_code !~ '^[0-9A-Z]{5}$' or p_statut is null or p_statut not between 400 and 499 then
    raise exception 'refuser : un code de cinq caractères et un statut de 400 à 499' using errcode = '22023';
  end if;
  raise sqlstate 'PGRST' using
    message = json_build_object('code', p_code, 'message', coalesce(p_message, ''), 'details', null, 'hint', null)::text,
    detail = json_build_object('status', p_statut, 'headers', json_build_object())::text;
end;
$$;
revoke execute on function public.refuser(text, text, integer) from public, anon;
grant execute on function public.refuser(text, text, integer) to authenticated, service_role;

-- bordereau_confirmer(uuid,integer,text,text,timestamp with time zone) : 4 refus
CREATE OR REPLACE FUNCTION public.bordereau_confirmer(p_estimate uuid, p_feuille integer, p_reponse text, p_empreinte text, p_lu timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_e public.estimates;
  v_nom text;
  v_lue_le text;
  v_feuilles jsonb := '[]'::jsonb;
  v_conf jsonb;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_reponse is null or p_reponse not in ('oui', 'non') then
    raise exception 'réponse : oui ou non' using errcode = '22023';
  end if;
  if p_empreinte is null or p_empreinte !~ '^[0-9a-f]{64}$' then
    raise exception 'empreinte de l''aperçu : sha256 en hexadécimal' using errcode = '22023';
  end if;
  select * into v_e from public.estimates e where e.id = p_estimate for update;
  if not found then
    perform public.refuser('P0002', 'chiffrage introuvable', 404);
  end if;
  if exists (select 1 from public.offer_drafts d where d.project_id = v_e.project_id and d.company_id = v_e.company_id
             and d.kind = 'offre' and d.depose_le is not null) then
    perform public.refuser('55000', 'L''offre est déposée : son chiffrage ne se relance plus.', 409);
  end if;
  if p_lu is not null and v_e.updated_at is distinct from p_lu then
    raise exception 'Le chiffrage a été refait entre-temps : rechargez la page.' using errcode = 'YZ003';
  end if;
  if v_e.status <> 'done' or v_e.lecture is null then
    perform public.refuser('55000', 'Le chiffrage n''est pas prêt : relancez-le avant de confirmer la colonne.', 409);
  end if;
  select f ->> 'nom' into v_nom
  from jsonb_array_elements(case when jsonb_typeof(v_e.lecture -> 'feuilles') = 'array' then v_e.lecture -> 'feuilles' else '[]'::jsonb end) f
  where jsonb_typeof(f -> 'rang') = 'number' and (f ->> 'rang')::numeric = p_feuille
  limit 1;
  if v_nom is null then
    perform public.refuser('P0002', 'feuille introuvable dans la lecture du bordereau', 404);
  end if;
  v_lue_le := v_e.lecture ->> 'lue_le';
  -- Les réponses gardées pour ce même aperçu et cette même lecture, sans celle de cette feuille.
  if v_e.confirmation ->> 'empreinte' = p_empreinte and (v_e.confirmation ->> 'lecture_lue_le') is not distinct from v_lue_le
     and jsonb_typeof(v_e.confirmation -> 'feuilles') = 'array' then
    select coalesce(jsonb_agg(f), '[]'::jsonb) into v_feuilles
    from jsonb_array_elements(v_e.confirmation -> 'feuilles') f where (f ->> 'rang')::numeric is distinct from p_feuille;
  end if;
  select jsonb_agg(f order by (f ->> 'rang')::numeric) into v_feuilles
  from jsonb_array_elements(v_feuilles || jsonb_build_array(jsonb_build_object('rang', p_feuille, 'nom', v_nom, 'reponse', p_reponse,
    'par', (select auth.uid()), 'le', now()))) f;
  v_conf := jsonb_build_object('version', 1, 'empreinte', p_empreinte, 'lecture_lue_le', v_lue_le, 'feuilles', v_feuilles);
  update public.estimates e set confirmation = v_conf where e.id = p_estimate;
  return jsonb_build_object('estimate', p_estimate, 'confirmation', v_conf, 'updated_at', v_e.updated_at);
end;
$function$
;

-- bordereau_telecharge(uuid,integer,integer) : 2 refus
CREATE OR REPLACE FUNCTION public.bordereau_telecharge(p_estimate uuid, p_prix integer, p_version integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_e public.estimates;
  v_le timestamptz := now();
  v_version integer;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_prix is null or p_prix < 0 then
    raise exception 'bordereau_telecharge : un nombre de prix, 0 ou plus' using errcode = '22023';
  end if;
  if p_version is not null and p_version < 1 then
    raise exception 'bordereau_telecharge : une version de 1 ou plus' using errcode = '22023';
  end if;
  select * into v_e from public.estimates e where e.id = p_estimate for update;
  if not found then
    perform public.refuser('P0002', 'chiffrage introuvable', 404);
  end if;
  if exists (select 1 from public.offer_drafts d where d.project_id = v_e.project_id and d.company_id = v_e.company_id
             and d.kind = 'offre' and d.depose_le is not null) then
    perform public.refuser('55000', 'L''offre est déposée : son chiffrage ne se relance plus.', 409);
  end if;
  v_version := least(coalesce(p_version, v_e.version), v_e.version);
  update public.estimates e
  set bordereau_telecharge_le = v_le, bordereau_telecharge_prix = p_prix, bordereau_telecharge_version = v_version
  where e.id = p_estimate;
  return jsonb_build_object('estimate', p_estimate, 'telecharge_le', v_le, 'prix', p_prix, 'version', v_version,
    'perime', v_version < v_e.version);
end;
$function$
;

-- chiffrage_reserver(uuid,uuid,text) : 1 refus
CREATE OR REPLACE FUNCTION public.chiffrage_reserver(p_project uuid, p_company uuid, p_serie_empreinte text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_e public.estimates;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if p_serie_empreinte is not null and p_serie_empreinte !~ '^[0-9a-f]{64}$' then
    raise exception 'empreinte de la série : sha256 en hexadécimal' using errcode = '22023';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project) or not exists (select 1 from public.companies c where c.id = p_company) then
    perform public.refuser('P0002', 'chantier ou entreprise introuvable', 404);
  end if;
  perform pg_advisory_xact_lock(7314, hashtext(p_project::text || '/' || p_company::text));
  if exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company
             and d.kind = 'offre' and d.depose_le is not null) then
    return false;
  end if;
  if exists (select 1 from public.projects p where p.id = p_project and p.offer_deadline is not null and p.offer_deadline <= now()) then
    return false;
  end if;
  -- 20261116250000 : l'entreprise a choisi une série : on ne chiffre que celle-là.
  if p_serie_empreinte is not null and exists (
      select 1 from public.dossier_series_choix c join public.dossier_series s on s.id = c.serie_id
      where c.project_id = p_project and c.company_id = p_company and s.empreinte <> p_serie_empreinte) then
    return false;
  end if;
  select * into v_e from public.estimates e where e.project_id = p_project and e.company_id = p_company for update;
  if found and v_e.status = 'processing' and coalesce(v_e.reserve_le, v_e.updated_at) > now() - public.chiffrage_delai() then
    return false;
  end if;
  insert into public.estimates as e (project_id, company_id, status, error, reserve_le, reserve_empreinte, created_by)
  values (p_project, p_company, 'processing', null, now(), p_serie_empreinte, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set status = 'processing', error = null, reserve_le = now(), reserve_empreinte = excluded.reserve_empreinte;
  return true;
end;
$function$
;

-- estimates_offre_deposee() : 1 refus
CREATE OR REPLACE FUNCTION public.estimates_offre_deposee()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_p uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
  v_c uuid := case when tg_op = 'DELETE' then old.company_id else new.company_id end;
begin
  if not exists (select 1 from public.offer_drafts d
                 where d.kind = 'offre' and d.depose_le is not null
                   and ((d.project_id = v_p and d.company_id = v_c)
                     or (tg_op = 'UPDATE' and d.project_id = old.project_id and d.company_id = old.company_id))) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  -- 20261116190000 : pour une offre déposée, seules passent la suppression en cascade (chantier ou entreprise supprimés)
  -- et la mise à vide de serie_id ou created_by quand la série ou l'auteur n'existent plus.
  if tg_op = 'DELETE' and (not exists (select 1 from public.projects p where p.id = old.project_id)
                           or not exists (select 1 from public.companies c where c.id = old.company_id)) then
    return old;
  end if;
  if tg_op = 'UPDATE'
    -- 20261116200000 : la confirmation du bordereau peut seulement être vidée (elle l'est avec la série).
    and (to_jsonb(new) - 'serie_id' - 'created_by' - 'updated_at' - 'confirmation') = (to_jsonb(old) - 'serie_id' - 'created_by' - 'updated_at' - 'confirmation')
    and (to_jsonb(new) -> 'confirmation' is not distinct from to_jsonb(old) -> 'confirmation' or new.confirmation is null)
    and (new.serie_id is not distinct from old.serie_id
      or (new.serie_id is null and not exists (select 1 from public.dossier_series s where s.id = old.serie_id)))
    and (new.created_by is not distinct from old.created_by
      or (new.created_by is null and not exists (select 1 from auth.users u where u.id = old.created_by))) then
    return new;
  end if;
  perform public.refuser('55000', 'L''offre est déposée : son chiffrage ne se relance plus.', 409);
end;
$function$
;

-- follow_ups_lettre_partie() : 1 refus
CREATE OR REPLACE FUNCTION public.follow_ups_lettre_partie()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.draft_id is not null and exists (
      select 1 from public.offer_drafts d where d.id = new.draft_id and (d.status <> 'envoye' or d.outcome = 'pas_joint')) then
    perform public.refuser('55000', 'Cette lettre n''est pas partie (ou personne n''a répondu au téléphone) : pas de relance écrite, rappelez.', 409);
  end if;
  return new;
end;
$function$
;

-- lettre_exportee_remettre(uuid,timestamp with time zone) : 1 refus
CREATE OR REPLACE FUNCTION public.lettre_exportee_remettre(p_draft uuid, p_le timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_d public.offer_drafts;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'réservé au serveur' using errcode = '42501';
  end if;
  if p_le is null or p_le > now() then
    raise exception 'date du premier export : une date passée' using errcode = '22023';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    perform public.refuser('P0002', 'lettre introuvable', 404);
  end if;
  perform set_config('erigo.tri_rendre', 'on', true);
  update public.offer_drafts d set exportee_le = least(coalesce(d.exportee_le, p_le), p_le) where d.id = p_draft;
  perform set_config('erigo.tri_rendre', 'off', true);
  return jsonb_build_object('draft', p_draft, 'exportee_le', least(coalesce(v_d.exportee_le, p_le), p_le));
end;
$function$
;

-- lettre_exportee(uuid) : 1 refus
CREATE OR REPLACE FUNCTION public.lettre_exportee(p_draft uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_d public.offer_drafts;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    perform public.refuser('P0002', 'lettre introuvable', 404);
  end if;
  if v_d.exportee_le is null then
    perform set_config('erigo.tri_rendre', 'on', true);
    update public.offer_drafts d set exportee_le = now() where d.id = p_draft;
    perform set_config('erigo.tri_rendre', 'off', true);
  end if;
  return jsonb_build_object('draft', p_draft, 'exportee_le', coalesce(v_d.exportee_le, now()), 'deja', v_d.exportee_le is not null);
end;
$function$
;

-- lettre_imprimee(uuid) : 2 refus
CREATE OR REPLACE FUNCTION public.lettre_imprimee(p_draft uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_d public.offer_drafts;
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    perform public.refuser('P0002', 'lettre introuvable', 404);
  end if;
  -- Partie : rien ne change ; la date figée est rendue (le PDF la reprend).
  if v_d.status = 'envoye' then
    return jsonb_build_object('draft', v_d.id, 'imprimee_le', v_d.lettre_imprimee_le, 'date_lettre', v_d.depart_date_lettre);
  end if;
  if v_d.channel is distinct from 'courrier' then
    perform public.refuser('55000', 'Cette lettre ne part pas par la poste.', 409);
  end if;
  update public.offer_drafts d set lettre_imprimee_le = now() where d.id = p_draft returning * into v_d;
  return jsonb_build_object('draft', v_d.id, 'imprimee_le', v_d.lettre_imprimee_le,
    'date_lettre', (v_d.lettre_imprimee_le at time zone 'Europe/Zurich')::date);
end;
$function$
;

-- lettre_ouverte_messagerie(uuid,boolean) : 4 refus
CREATE OR REPLACE FUNCTION public.lettre_ouverte_messagerie(p_draft uuid, p_ouverte boolean DEFAULT true)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    perform public.refuser('P0002', 'lettre introuvable', 404);
  end if;
  if p_ouverte then
    if v_d.status = 'envoye' then
      perform public.refuser('55000', 'Cette lettre est déjà partie.', 409);
    end if;
    if v_d.status = 'ignore' then
      perform public.refuser('55000', 'Cette lettre a été écartée.', 409);
    end if;
    if coalesce(v_d.channel, 'email') <> 'email' then
      perform public.refuser('55000', 'Cette lettre ne part pas par e-mail.', 409);
    end if;
    v_le := coalesce(v_d.ouverte_messagerie_le, now());
  end if;
  update public.offer_drafts d set ouverte_messagerie_le = v_le where d.id = p_draft;
  return jsonb_build_object('draft', p_draft, 'ouverte_messagerie_le', v_le,
    'deja', p_ouverte and v_d.ouverte_messagerie_le is not null);
end;
$function$
;

-- offer_drafts_depart_garde() : 1 refus
CREATE OR REPLACE FUNCTION public.offer_drafts_depart_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_api boolean := current_user in ('authenticated', 'anon', 'service_role');
begin
  -- L'impression ne se note que par lettre_imprimee (un membre ne l'écrit pas à la main).
  if current_user in ('authenticated', 'anon')
     and ((tg_op = 'INSERT' and new.lettre_imprimee_le is not null)
       or (tg_op = 'UPDATE' and new.lettre_imprimee_le is distinct from old.lettre_imprimee_le)) then
    raise exception 'L''impression d''une lettre se note par lettre_imprimee.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    if v_api then
      new.depart_date_lettre := case when new.status = 'envoye' then
        (coalesce(case when new.channel = 'courrier' then new.lettre_imprimee_le end, new.sent_at, now()) at time zone 'Europe/Zurich')::date end;
    end if;
    return new;
  end if;
  if old.status = 'envoye' and new.status = 'envoye' then
    -- Partie : sa mise en page et sa date ne changent plus (même pour le serveur ; les migrations le peuvent).
    if v_api and (new.depart_appel, new.depart_politesse, new.depart_date_lettre, new.lettre_imprimee_le)
                 is distinct from (old.depart_appel, old.depart_politesse, old.depart_date_lettre, old.lettre_imprimee_le) then
      perform public.refuser('55000', 'Cette lettre est partie : sa mise en page et sa date ne changent plus.', 409);
    end if;
  elsif new.status = 'envoye' then
    -- Le départ : la date de la lettre, celle de la dernière impression (par la poste), sinon du départ.
    new.depart_date_lettre :=
      (coalesce(case when new.channel = 'courrier' then new.lettre_imprimee_le end, new.sent_at, now()) at time zone 'Europe/Zurich')::date;
  elsif v_api then
    -- Pas partie (ou plus partie) : pas de date de départ.
    new.depart_date_lettre := null;
  end if;
  return new;
end;
$function$
;

-- offer_drafts_depot_garde() : 2 refus
CREATE OR REPLACE FUNCTION public.offer_drafts_depot_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'DELETE' then
    if old.depose_le is not null
      and exists (select 1 from public.projects p where p.id = old.project_id)
      and exists (select 1 from public.companies c where c.id = old.company_id) then
      perform public.refuser('55000', 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', 409);
    end if;
    return old;
  end if;
  if current_user in ('authenticated', 'anon', 'service_role')
    and (case when tg_op = 'INSERT' then new.depose_le is not null or new.depose_par is not null or new.depose_manques is not null
                                          or new.depose_by is not null
              else (new.depose_le, new.depose_par, new.depose_manques, new.depose_by)
                   is distinct from (old.depose_le, old.depose_par, old.depose_manques, old.depose_by) end) then
    raise exception 'Le dépôt d''une offre ne s''écrit que par « Offre déposée » ou « Retirer le dépôt ».' using errcode = '42501';
  end if;
  -- 20261116200000 : la date du premier export ne s'écrit que par lettre_exportee.
  if current_user in ('authenticated', 'anon', 'service_role')
    and (case when tg_op = 'INSERT' then new.exportee_le is not null else new.exportee_le is distinct from old.exportee_le end) then
    raise exception 'L''export d''une lettre ne se note que par « Exporter en Word ».' using errcode = '42501';
  end if;
  -- 20261116200000 : une offre déposée ne change ni de chantier, ni d'entreprise, ni de sorte.
  if tg_op = 'UPDATE' and old.depose_le is not null and current_user in ('authenticated', 'anon', 'service_role')
    and (new.project_id, new.company_id, new.kind) is distinct from (old.project_id, old.company_id, old.kind) then
    perform public.refuser('55000', 'L''offre de cette entreprise est déposée : elle ne change ni de chantier ni d''entreprise.', 409);
  end if;
  return new;
end;
$function$
;

-- offer_drafts_relance_garde() : 1 refus
CREATE OR REPLACE FUNCTION public.offer_drafts_relance_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.relances_postales r where r.draft_id = old.id and r.statut = 'postee')
     and exists (select 1 from public.projects p where p.id = old.project_id)
     and exists (select 1 from public.companies c where c.id = old.company_id) then
    perform public.refuser('55000', 'Cette lettre porte une deuxième lettre postée : elle ne se supprime pas.', 409);
  end if;
  return old;
end;
$function$
;

-- offre_deposer(uuid,text,timestamp with time zone,jsonb) : 2 refus
CREATE OR REPLACE FUNCTION public.offre_deposer(p_draft uuid, p_par text, p_le timestamp with time zone DEFAULT NULL::timestamp with time zone, p_manques jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- 20261116190000 : ni demain ni plus tard aujourd'hui (une minute de marge pour l'horloge de l'appareil).
  if v_le > now() + interval '1 minute' or (v_le at time zone 'Europe/Zurich')::date > v_jour then
    raise exception 'dépôt : pas une date à venir' using errcode = '22023';
  end if;
  if p_manques is not null and jsonb_typeof(p_manques) <> 'object' then
    raise exception 'dépôt : ce qui manquait est un objet' using errcode = '22023';
  end if;
  select d.project_id into v_projet from public.offer_drafts d where d.id = p_draft;
  if not found then
    perform public.refuser('P0002', 'offre introuvable', 404);
  end if;
  perform public.tri_verrouiller(array[v_projet]);
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if v_d.kind <> 'offre' then
    raise exception 'seule une offre se dépose' using errcode = '22023';
  end if;
  if v_d.status = 'ignore' then
    perform public.refuser('55000', 'Cette offre a été écartée : reprenez-la avant de la dire déposée.', 409);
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
$function$
;

-- offre_retirer_depot(uuid) : 3 refus
CREATE OR REPLACE FUNCTION public.offre_retirer_depot(p_draft uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_d public.offer_drafts;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    perform public.refuser('P0002', 'offre introuvable', 404);
  end if;
  if v_d.depose_le is null then
    perform public.refuser('P0002', 'rien à retirer : cette offre n''est pas déposée', 404);
  end if;
  if v_d.outcome in ('reponse', 'visite', 'devis', 'gagne', 'perdu') then
    perform public.refuser('55000', 'Un résultat est noté pour cette offre : retirez-le d''abord.', 409);
  end if;
  update public.offer_drafts d
  set depose_le = null, depose_par = null, depose_manques = null, depose_by = null
  where d.id = p_draft;
  return jsonb_build_object('draft', p_draft, 'depose_le_avant', v_d.depose_le, 'depose_par_avant', v_d.depose_par);
end;
$function$
;

-- project_triage_verrou() : 1 refus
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
    perform public.refuser('55000', 'Ce chantier a des décisions prises pour une seule entreprise : annulez-les d''abord.', 409);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    perform pg_advisory_xact_lock(7313, public.tri_paquet(new.project_id));
    return new;
  end if;
  return old;
end;
$function$
;

-- regler_collecte_du_matin(boolean,uuid) : 1 refus
CREATE OR REPLACE FUNCTION public.regler_collecte_du_matin(p_active boolean, p_auteur uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v public.app_settings;
begin
  if p_active is null then
    raise exception 'la position de l''interrupteur est obligatoire' using errcode = '22023';
  end if;
  if p_auteur is null then
    raise exception 'l''auteur du changement est obligatoire' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_auteur) then
    perform public.refuser('P0002', 'auteur introuvable', 404);
  end if;
  perform set_config('erigo.collecte_regle', 'on', true);
  -- Modifier d'abord, insérer seulement si la ligne unique manque (un « upsert » passerait la ligne proposée par le
  -- déclencheur d'insertion, qui viderait l'auteur d'une position « active »).
  update public.app_settings a set daily_collect_enabled = p_active, daily_collect_changed_by = p_auteur
  where a.id
  returning a.* into v;
  if not found then
    insert into public.app_settings as a (id, daily_collect_enabled, daily_collect_changed_by)
    values (true, p_active, p_auteur)
    on conflict (id) do nothing
    returning a.* into v;
    if not found then
      update public.app_settings a set daily_collect_enabled = p_active, daily_collect_changed_by = p_auteur
      where a.id
      returning a.* into v;
    end if;
  end if;
  perform set_config('erigo.collecte_regle', 'off', true);
  return jsonb_build_object('active', v.daily_collect_enabled, 'changed_at', v.daily_collect_changed_at,
    'changed_by', v.daily_collect_changed_by);
end;
$function$
;

-- relance_postale_imprimee(uuid,text,text) : 4 refus
CREATE OR REPLACE FUNCTION public.relance_postale_imprimee(p_relance uuid, p_appel text DEFAULT NULL::text, p_politesse text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_r public.relances_postales;
  v_manque text;
begin
  perform public.relance_postale_equipe();
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    perform public.refuser('P0002', 'relance introuvable', 404);
  end if;
  if v_r.statut = 'annulee' then
    perform public.refuser('55000', 'Cette relance est annulée : le suivi de la lettre est terminé.', 409);
  end if;
  if v_r.statut = 'preparation' then
    -- 20261117340000 : pas de deuxième lettre pour un suivi terminé (comme relance_postale_preparer).
    if exists (select 1 from public.offer_drafts d where d.id = v_r.draft_id and d.outcome in ('gagne', 'perdu')) then
      perform public.refuser('55000', 'Le suivi de cette lettre est terminé : pas de relance.', 409);
    end if;
    v_manque := public.relance_postale_manque(v_r.id);
    if v_manque is not null then
      perform public.refuser('55000', coalesce((v_manque)::text, ''), 409);
    end if;
    update public.relances_postales r
    set imprimee_le = now(), date_lettre = (now() at time zone 'Europe/Zurich')::date,
      formule_appel = coalesce(nullif(btrim(p_appel), ''), r.formule_appel),
      formule_politesse = coalesce(nullif(btrim(p_politesse), ''), r.formule_politesse)
    where r.id = p_relance
    returning * into v_r;
  end if;
  return jsonb_build_object('id', v_r.id, 'statut', v_r.statut, 'date_lettre', v_r.date_lettre, 'imprimee_le', v_r.imprimee_le,
    'formule_appel', v_r.formule_appel, 'formule_politesse', v_r.formule_politesse);
end;
$function$
;

-- relance_postale_modifier(uuid,jsonb) : 3 refus
CREATE OR REPLACE FUNCTION public.relance_postale_modifier(p_relance uuid, p_modifs jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_r public.relances_postales;
  v_n public.relances_postales;
  k text;
begin
  perform public.relance_postale_equipe();
  if p_modifs is null or jsonb_typeof(p_modifs) <> 'object' or exists (
       select 1 from jsonb_each(p_modifs) e
       where e.key not in ('texte', 'objet', 'recipient_civilite', 'recipient_name', 'recipient_address')
          or jsonb_typeof(e.value) not in ('string', 'null')) then
    raise exception 'relance_postale_modifier : texte, objet, recipient_civilite, recipient_name, recipient_address (texte ou null)' using errcode = '22023';
  end if;
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    perform public.refuser('P0002', 'relance introuvable', 404);
  end if;
  if v_r.statut = 'postee' then
    perform public.refuser('55000', 'Cette relance est postée : elle ne change plus.', 409);
  end if;
  -- 20261117340000 : une relance annulée (suivi terminé) ne change plus.
  if v_r.statut = 'annulee' then
    perform public.refuser('55000', 'Cette relance est annulée : le suivi de la lettre est terminé.', 409);
  end if;
  v_n := v_r;
  foreach k in array array(select jsonb_object_keys(p_modifs)) loop
    case k
      when 'texte' then
        if char_length(btrim(coalesce(p_modifs ->> k, ''))) not between 1 and 20000 then
          raise exception 'relance_postale_modifier : le texte ne se vide pas (20 000 caractères au plus)' using errcode = '22023';
        end if;
        v_n.texte := p_modifs ->> k;
      when 'objet' then
        if char_length(coalesce(p_modifs ->> k, '')) > 300 then
          raise exception 'relance_postale_modifier : un objet de 300 caractères au plus' using errcode = '22023';
        end if;
        v_n.objet := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_civilite' then v_n.recipient_civilite := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_name' then v_n.recipient_name := nullif(btrim(p_modifs ->> k), '');
      when 'recipient_address' then v_n.recipient_address := nullif(btrim(p_modifs ->> k), '');
    end case;
  end loop;
  if (v_n.texte, v_n.objet, v_n.recipient_civilite, v_n.recipient_name, v_n.recipient_address)
     is distinct from (v_r.texte, v_r.objet, v_r.recipient_civilite, v_r.recipient_name, v_r.recipient_address) then
    update public.relances_postales r
    set texte = v_n.texte, objet = v_n.objet, recipient_civilite = v_n.recipient_civilite, recipient_name = v_n.recipient_name,
      recipient_address = v_n.recipient_address, imprimee_le = null
    where r.id = p_relance
    returning * into v_n;
  else
    v_n := v_r;
  end if;
  return jsonb_build_object('id', v_n.id, 'statut', v_n.statut, 'imprimee_le', v_n.imprimee_le);
end;
$function$
;

-- relance_postale_postee(uuid,date) : 6 refus
CREATE OR REPLACE FUNCTION public.relance_postale_postee(p_relance uuid, p_prochaine date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_r public.relances_postales;
  v_manque text;
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_prochaine date;
begin
  perform public.relance_postale_equipe();
  if p_prochaine is not null and p_prochaine not between v_jour + 1 and v_jour + 180 then
    raise exception 'relance_postale_postee : une date de relance entre demain et dans 180 jours' using errcode = '22023';
  end if;
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    perform public.refuser('P0002', 'relance introuvable', 404);
  end if;
  if v_r.statut = 'postee' then
    perform public.refuser('55000', 'Cette relance est déjà notée postée.', 409);
  end if;
  if v_r.statut = 'annulee' then
    perform public.refuser('55000', 'Cette relance est annulée : le suivi de la lettre est terminé.', 409);
  end if;
  -- 20261117340000 : pas de relance (ni de prochaine date) pour un suivi terminé.
  if exists (select 1 from public.offer_drafts d where d.id = v_r.draft_id and d.outcome in ('gagne', 'perdu')) then
    perform public.refuser('55000', 'Le suivi de cette lettre est terminé : pas de relance.', 409);
  end if;
  v_manque := public.relance_postale_manque(v_r.id);
  if v_manque is not null then
    perform public.refuser('55000', coalesce((v_manque)::text, ''), 409);
  end if;
  -- 20261117340000 : ce qui part est ce qui a été imprimé (une correction depuis l'impression remet imprimee_le à nul).
  if v_r.imprimee_le is null then
    perform public.refuser('55000', 'Imprimez-la d''abord : le texte a changé depuis l''impression.', 409);
  end if;
  v_prochaine := coalesce(p_prochaine, v_jour + 10);
  if p_prochaine is null then
    v_prochaine := v_prochaine + case extract(isodow from v_prochaine) when 6 then 2 when 7 then 1 else 0 end;
  end if;
  update public.relances_postales r
  set statut = 'postee', postee_le = now(), postee_par = (select auth.uid()), date_lettre = coalesce(r.date_lettre, v_jour),
    prochaine_relance_le = v_prochaine
  where r.id = p_relance
  returning * into v_r;
  update public.offer_drafts d set next_action_on = v_prochaine where d.id = v_r.draft_id;
  return jsonb_build_object('id', v_r.id, 'postee_le', v_r.postee_le, 'date_lettre', v_r.date_lettre, 'prochaine_relance_le', v_r.prochaine_relance_le);
end;
$function$
;

-- relance_postale_preparer(uuid,text,text) : 4 refus
CREATE OR REPLACE FUNCTION public.relance_postale_preparer(p_draft uuid, p_texte text, p_objet text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_d public.offer_drafts;
  v_r public.relances_postales;
begin
  perform public.relance_postale_equipe();
  if p_texte is null or char_length(btrim(p_texte)) not between 1 and 20000
     or (p_objet is not null and char_length(p_objet) > 300) then
    raise exception 'relance_postale_preparer : un texte (1 à 20 000 caractères), un objet de 300 au plus' using errcode = '22023';
  end if;
  select * into v_d from public.offer_drafts d where d.id = p_draft for update;
  if not found then
    perform public.refuser('P0002', 'lettre introuvable', 404);
  end if;
  if v_d.kind <> 'prise_de_contact' or v_d.status <> 'envoye' or v_d.sent_via is distinct from 'courrier' or v_d.group_member then
    perform public.refuser('55000', 'Cette lettre n''est pas partie par la poste : pas de relance par la poste.', 409);
  end if;
  if v_d.outcome in ('gagne', 'perdu') then
    perform public.refuser('55000', 'Le suivi de cette lettre est terminé : pas de relance.', 409);
  end if;
  if exists (select 1 from public.relances_postales r where r.draft_id = p_draft and r.statut = 'preparation') then
    perform public.refuser('55000', 'Une relance par la poste est déjà en préparation pour cette lettre.', 409);
  end if;
  insert into public.relances_postales (draft_id, rang, objet, texte, recipient_civilite, recipient_name, recipient_address, prepare_par)
  values (p_draft, coalesce((select max(r.rang) from public.relances_postales r where r.draft_id = p_draft), 0) + 1,
    nullif(btrim(p_objet), ''), p_texte, v_d.recipient_civilite, v_d.recipient_name, v_d.recipient_address, (select auth.uid()))
  returning * into v_r;
  return jsonb_build_object('id', v_r.id, 'draft', v_r.draft_id, 'rang', v_r.rang, 'statut', v_r.statut);
end;
$function$
;

-- relance_postale_retirer(uuid) : 2 refus
CREATE OR REPLACE FUNCTION public.relance_postale_retirer(p_relance uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_r public.relances_postales;
begin
  perform public.relance_postale_equipe();
  select * into v_r from public.relances_postales r where r.id = p_relance for update;
  if not found then
    perform public.refuser('P0002', 'relance introuvable', 404);
  end if;
  if v_r.statut = 'postee' then
    perform public.refuser('55000', 'Cette relance est postée : elle ne se retire plus.', 409);
  end if;
  delete from public.relances_postales r where r.id = p_relance;
  return jsonb_build_object('id', p_relance, 'retiree', true);
end;
$function$
;

-- relances_postales_garde() : 2 refus
CREATE OR REPLACE FUNCTION public.relances_postales_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.statut = 'postee' then
    perform public.refuser('55000', 'Cette relance est postée : elle ne change plus.', 409);
  end if;
  -- 20261117340000 : annulée d'office (suivi terminé), elle reste telle quelle.
  if old.statut = 'annulee' then
    perform public.refuser('55000', 'Cette relance est annulée : le suivi de la lettre est terminé.', 409);
  end if;
  new.updated_at := now();
  return new;
end;
$function$
;

-- relances_postales_suppression_garde() : 1 refus
CREATE OR REPLACE FUNCTION public.relances_postales_suppression_garde()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.statut = 'postee' and exists (select 1 from public.offer_drafts d where d.id = old.draft_id) then
    perform public.refuser('55000', 'Cette relance est postée : elle ne se supprime pas.', 409);
  end if;
  return old;
end;
$function$
;

-- serie_choisir(uuid,uuid,uuid) : 4 refus
CREATE OR REPLACE FUNCTION public.serie_choisir(p_project uuid, p_company uuid, p_serie uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_le timestamptz := now();
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project)
     or not exists (select 1 from public.companies c where c.id = p_company and c.is_active) then
    perform public.refuser('P0002', 'chantier ou entreprise introuvable', 404);
  end if;
  -- 20261116260000 : le verrou de chiffrage_reserver (même clé, au même endroit : après les vérifications d'existence, avant
  -- toute lecture de l'offre ou du choix) : un choix ne passe plus entre la vérification et la réservation d'un chiffrage.
  perform pg_advisory_xact_lock(7314, hashtext(p_project::text || '/' || p_company::text));
  if exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company
             and d.kind = 'offre' and d.depose_le is not null) then
    perform public.refuser('55000', 'L''offre est déposée : son chiffrage ne se relance plus.', 409);
  end if;
  if p_serie is null then
    delete from public.dossier_series_choix c where c.project_id = p_project and c.company_id = p_company;
    return jsonb_build_object('project', p_project, 'company', p_company, 'serie', null, 'retire', found);
  end if;
  -- 20261117340000 : une série ajoutée depuis l'offre d'une autre entreprise n'existe pas pour celle-ci.
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.project_id = p_project
                 and (s.company_id is null or s.company_id = p_company)) then
    perform public.refuser('P0002', 'série introuvable pour ce chantier', 404);
  end if;
  -- 20261116260000 : seulement une série lisible (comme serieRetenuePour), et pour une entreprise qui a une offre sur ce
  -- chantier (le choix ne sert qu'à son offre). Retirer un choix (p_serie nul, plus haut) reste permis.
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.lisible) then
    raise exception 'cette série ne se lit pas : elle ne peut pas être chiffrée' using errcode = '22023';
  end if;
  if not exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company and d.kind = 'offre') then
    perform public.refuser('P0002', 'offre introuvable pour cette entreprise sur ce chantier', 404);
  end if;
  insert into public.dossier_series_choix as c (project_id, company_id, serie_id, choisie_le, choisie_par)
  values (p_project, p_company, p_serie, v_le, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set serie_id = excluded.serie_id, choisie_le = excluded.choisie_le, choisie_par = excluded.choisie_par;
  return jsonb_build_object('project', p_project, 'company', p_company, 'serie', p_serie, 'choisie_le', v_le);
end;
$function$
;

-- tri_annuler_geste(uuid) : 4 refus
CREATE OR REPLACE FUNCTION public.tri_annuler_geste(p_geste uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_refus text;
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
    perform public.refuser('55000', 'Cette décision « Garder » vient du dépôt de l''offre : retirez d''abord le dépôt, puis remettez le chantier à trier.', 409);
  end if;
  if v_projets is null then
    if exists (select 1 from public.project_company_triage l where l.geste = p_geste) then
      raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
    end if;
    perform public.refuser('P0002', 'rien à annuler : ce geste est déjà défait ou remplacé', 404);
  end if;
  -- Des lignes de l'ancien chemin à ce geste : seulement pour un visa (voir plus haut), jamais pour un geste de tri_decider.
  if exists (select 1 from public.project_company_triage l where l.geste = p_geste and l.origine not in ('entreprise', 'recopie'))
    and not v_est_visa then
    raise exception 'décision de l''ancien Tri : elle s''annule depuis la fiche du chantier' using errcode = '22023';
  end if;

  perform public.tri_verrouiller(v_projets);

  -- 20261116190000, déplacé sous les verrous par 20261116200000 : rien ne s'annule pour une entreprise dont l'offre est
  -- déposée (un geste plus ancien que le dépôt la ferait repasser en « plus tard » ou à trier) ; le refus nomme le
  -- chantier et l'entreprise.
  select format('L''offre de %s est déposée sur le chantier de %s : retirez d''abord le dépôt.',
           coalesce(c.short_name, c.name), coalesce(p.commune, 'ce chantier'))
  into v_refus
  from public.project_company_triage l
  join public.offer_drafts d on d.project_id = l.project_id and d.depose_le is not null
    and (l.company_id is null or d.company_id = l.company_id)
  join public.companies c on c.id = d.company_id
  join public.projects p on p.id = d.project_id
  where l.geste = p_geste or l.liasse = p_geste
  order by p.commune, c.name
  limit 1;
  if v_refus is not null then
    perform public.refuser('55000', coalesce((v_refus)::text, ''), 409);
  end if;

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
    perform public.refuser('P0002', 'rien à annuler : ce geste est déjà défait ou remplacé', 404);
  end if;

  for v_l in
    select * from public.project_company_triage l
    where (l.geste = p_geste and l.origine in ('entreprise', 'recopie')) or (v_est_visa and l.liasse = p_geste and l.origine = 'recopie')
    order by l.project_id, l.company_id
    for update
  loop
    -- Lot 13 : le statut et la date de mise à jour d'avant (gardée par le geste ; sans elle, l'heure de l'annulation).
    perform set_config('erigo.tri_rendre', 'on', true);
    -- 20261116200000 : l'ancienne date seulement si la lettre porte encore la date posée par l'écart (ecart_le, gardée
    -- par l'écart ; pour un écart d'avant cette migration, l'heure de la décision) ; sinon la date actuelle reste : une
    -- lettre retouchée pendant l'écart n'est jamais « jamais touchée ».
    update public.offer_drafts od set status = b.status,
      updated_at = case when od.updated_at = coalesce(b.ecart_le, v_l.decided_at) then coalesce(b.updated_at, now()) else od.updated_at end
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status, (e ->> 'updated_at')::timestamptz as updated_at,
            (e ->> 'ecart_le')::timestamptz as ecart_le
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
$function$
;

-- tri_compter_sous_note(uuid,integer) : 1 refus
CREATE OR REPLACE FUNCTION public.tri_compter_sous_note(p_entreprise uuid, p_note integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_projets uuid[];
  v_notes integer[];
  v_brouillons text[];
  v_nb integer;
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
  if not exists (select 1 from public.companies c where c.id = p_entreprise) then
    perform public.refuser('P0002', 'entreprise introuvable', 404);
  end if;
  if not (select c.is_active from public.companies c where c.id = p_entreprise) then
    raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
  end if;

  select array_agg(c.project_id order by c.project_id), array_agg(c.note order by c.project_id),
    array_agg(array_to_string(c.brouillons, ',') order by c.project_id), coalesce(sum(cardinality(c.brouillons)), 0)
  into v_projets, v_notes, v_brouillons, v_nb
  from public.tri_cibles_sous_note(p_entreprise, p_note) c;

  return jsonb_build_object(
    'entreprise', p_entreprise,
    'note', p_note,
    'total', coalesce(cardinality(v_projets), 0),
    'brouillons', v_nb,
    'par_note', (select jsonb_object_agg(k::text, (select count(*) from unnest(coalesce(v_notes, '{}')) x where x = k) order by k)
                 from generate_series(0, p_note - 1) k),
    'empreinte', public.tri_empreinte_cibles(coalesce(v_projets, '{}'), coalesce(v_notes, '{}'), coalesce(v_brouillons, '{}')));
end;
$function$
;

-- tri_decider(uuid,uuid[],text,text,text,date,boolean,boolean,jsonb) : 3 refus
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
    perform public.refuser('P0002', 'entreprise introuvable', 404);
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
    perform public.refuser('P0002', 'chantier introuvable', 404);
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
    perform public.refuser('55000', 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', 409);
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
        returning a.id, a.status, a.updated_at, od.updated_at as ecart_le
      )
      -- 20261116200000 : la date d'avant et celle que l'écart pose (ecart_le) : l'annulation ne rend la première que si la
      -- lettre porte encore la seconde.
      select coalesce(jsonb_agg(jsonb_build_object('id', mis.id, 'status', mis.status, 'updated_at', mis.updated_at, 'ecart_le', mis.ecart_le) order by mis.id), '[]'::jsonb)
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
$function$
;

-- tri_ecarter_sous_note(uuid,integer,text) : 1 refus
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
    perform public.refuser('P0002', 'entreprise introuvable', 404);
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
    returning av.id, av.project_id, av.status, av.updated_at, od.updated_at as ecart_le
  ),
  par_chantier as (
    select m.project_id,
      -- 20261116200000 : et la date que l'écart pose (ecart_le).
      jsonb_agg(jsonb_build_object('id', m.id, 'status', m.status, 'updated_at', m.updated_at, 'ecart_le', m.ecart_le) order by m.id) as brouillons,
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
$function$
;

-- tri_mettre_de_cote(text,uuid[],uuid[]) : 1 refus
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
$function$
;

-- tri_retirer_decision(uuid,uuid) : 8 refus
CREATE OR REPLACE FUNCTION public.tri_retirer_decision(p_projet uuid, p_entreprise uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    perform public.refuser('P0002', 'chantier introuvable', 404);
  end if;
  if p_entreprise is not null then
    if not exists (select 1 from public.companies c where c.id = p_entreprise) then
      perform public.refuser('P0002', 'entreprise introuvable', 404);
    end if;
    if not (select c.is_active from public.companies c where c.id = p_entreprise) then
      raise exception 'entreprise désactivée : rien à décider pour elle' using errcode = '22023';
    end if;
  end if;

  perform public.tri_verrouiller(array[p_projet]);

  -- 20261116190000 : une offre déposée garde sa décision : « Remettre à trier » attend que le dépôt soit retiré.
  if exists (select 1 from public.offer_drafts d where d.project_id = p_projet and d.depose_le is not null
               and (p_entreprise is null or d.company_id = p_entreprise)) then
    if p_entreprise is null then
      perform public.refuser('55000', 'Une offre de ce chantier est déposée : retirez d''abord le dépôt.', 409);
    end if;
    perform public.refuser('55000', 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', 409);
  end if;

  if exists (select 1 from public.offer_drafts d where d.project_id = p_projet and d.status = 'envoye'
               and (p_entreprise is null or d.company_id = p_entreprise))
    or exists (select 1 from public.project_contacts pc where pc.project_id = p_projet and pc.status <> 'ignore'
                 and (p_entreprise is null or p_entreprise = any (pc.company_ids)))
    or exists (select 1 from public.quotes q where q.project_id = p_projet and (p_entreprise is null or q.company_id = p_entreprise)) then
    if p_entreprise is null then
      perform public.refuser('55000', 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent.', 409);
    end if;
    perform public.refuser('55000', 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis pour cette entreprise : sa décision reste.', 409);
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
    -- 20261116200000 : l'ancienne date seulement si la lettre porte encore la date posée par l'écart (ecart_le, gardée
    -- par l'écart ; pour un écart d'avant cette migration, l'heure de la décision) ; sinon la date actuelle reste : une
    -- lettre retouchée pendant l'écart n'est jamais « jamais touchée ».
    update public.offer_drafts od set status = b.status,
      updated_at = case when od.updated_at = coalesce(b.ecart_le, v_l.decided_at) then coalesce(b.updated_at, now()) else od.updated_at end
    from (select (e ->> 'id')::uuid as id, e ->> 'status' as status, (e ->> 'updated_at')::timestamptz as updated_at,
            (e ->> 'ecart_le')::timestamptz as ecart_le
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
      perform public.refuser('P0002', 'rien à retirer : aucune décision sur ce chantier', 404);
    end if;
    perform public.refuser('P0002', 'rien à retirer : aucune décision pour cette entreprise sur ce chantier', 404);
  end if;

  perform public.tri_resumer(p_projet);

  return jsonb_build_object('projet', p_projet, 'entreprise', p_entreprise, 'retirees', v_retirees,
    'recopiees', v_recopiees, 'brouillons_rendus', v_rendus);
end;
$function$
;

-- undo_liasse(uuid) : 1 refus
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
$function$
;
