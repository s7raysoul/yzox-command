-- Essais de la migration 20261115190000 (tout montrer, trié par note) sur la base locale, sans rien y laisser : transaction
-- annulée, une seule photo de la base. D'abord les règles sur les vrais avis (pagination, « chaque nombre égale sa liste »,
-- Nouveau sans seuil, le geste en bloc voit exactement la liste Nouveau), puis des cas « [Essai] » : entreprises aux codes
-- 9961, 9962 et 9963 qu'aucune vraie entreprise ni l'IA n'utilisent, comptes, chantiers et tâches factices. Rien n'est
-- écrit pour une vraie entreprise hors de la transaction.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/tout_montrer.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 20261117560000 (ménage élargi) : la vue triage_classee est retirée. Cet essai pose des états de l'ancien Tri comme
-- decide_liasse les écrivait : sa file classée, recopiée ici telle qu'elle était (définition de 20261115150000), le temps
-- de la transaction.
create temp view triage_classee as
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
               FROM public.offer_drafts od
              WHERE od.project_id = c.project_id AND (od.status = ANY (ARRAY['brouillon'::text, 'pret'::text])))) THEN NULL::text
            WHEN c.kind = 'appel_offres'::text AND cardinality(p.lots_cfc) > 0 AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) l(code)
              WHERE "left"(l.code, 1) <> '2'::text)) AND NOT (EXISTS ( SELECT 1
               FROM unnest(p.lots_cfc) lot(code)
                 CROSS JOIN unnest(c.company_ids) cid(id)
                 JOIN public.companies co ON co.id = cid.id
                 CROSS JOIN LATERAL unnest(co.cfc_codes) metier(code)
                 CROSS JOIN LATERAL ( SELECT replace(lot.code, '.'::text, ''::text) AS l,
                        regexp_replace(metier.code, '\D'::text, ''::text, 'g'::text) AS m) d
              WHERE length(d.m) >= 2 AND (d.l ~~ (d.m || '%'::text) OR d.m ~~ (d.l || '%'::text)))) THEN 'autre_metier'::text
            WHEN p.architect ~* '(clima|chauffage|sanitaire|charpente|couverture|ferblant|[eé]nergie|groupe e( |$)|sun energy|construction bois|installat)'::text THEN 'installateur'::text
            WHEN c.kind = 'enquete'::text AND NOT (c.has_email OR c.has_phone OR c.has_architect_address OR c.has_applicant_address OR c.has_architect_name) THEN 'sans_contact'::text
            ELSE NULL::text
        END AS liasse_regle
   FROM public.triage_candidates c
     JOIN public.projects p ON p.id = c.project_id;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

-- La structure : signatures, colonnes ajoutées en fin, droits.
do $$
begin
  assert (select string_agg(x, ',' order by o) from unnest(
            (select proargnames from pg_proc where oid = 'public.chantiers_rail(uuid[])'::regprocedure)) with ordinality t(x, o) where o > 55)
    = 'message_client_devis,encore_a_trier,encore_a_trier_pour,note_tri,fin_proche,nouveau_du_matin', 'rail : trois colonnes en fin';
  assert pg_get_function_result('public.chantiers_rail(uuid[])'::regprocedure)
    = pg_get_function_result('public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean, timestamptz)'::regprocedure), 'rail partiel : mêmes colonnes';
  assert to_regprocedure('public.chantiers_page(uuid[], text, integer, integer)') is null
    and to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text)') is null
    and to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean)') is null, 'page : une seule signature';
  assert to_regprocedure('public.chantiers_chiffres(uuid[])') is null, 'nombres : l''ancienne signature n''existe plus';
  assert to_regprocedure('public.tri_ecarter_sous_note(uuid, integer)') is null, 'écarter : avec l''empreinte seulement';
  assert (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.nouveaux_par_entreprise'::regclass),
    'nouveaux_par_entreprise : droits de l''appelant';
  assert has_table_privilege('authenticated', 'public.nouveaux_par_entreprise', 'select')
    and has_table_privilege('service_role', 'public.nouveaux_par_entreprise', 'select')
    and not has_table_privilege('authenticated', 'public.nouveaux_par_entreprise', 'insert')
    and not has_table_privilege('anon', 'public.nouveaux_par_entreprise', 'select'), 'vue : lecture pour l''équipe et le serveur';
  assert has_function_privilege('authenticated', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)', 'execute')
    and has_function_privilege('service_role', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)', 'execute'), 'page : droits';
  assert has_function_privilege('service_role', 'public.chantiers_chiffres(uuid[], integer, timestamptz)', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_chiffres(uuid[], integer, timestamptz)', 'execute'), 'nombres : droits';
  assert has_function_privilege('authenticated', 'public.chantiers_rail(uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_rail(uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean, timestamptz)', 'execute'), 'rail : droits';
  assert has_function_privilege('authenticated', 'public.notes_des_chantiers(uuid[], uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.notes_des_chantiers(uuid[], uuid[])', 'execute'), 'notes des chantiers : droits';
  -- Le geste : l'équipe connectée seulement, security definer, search_path vide (comme tri_decider) ; ses cibles : personne.
  assert has_function_privilege('authenticated', 'public.tri_ecarter_sous_note(uuid, integer, text)', 'execute')
    and not has_function_privilege('service_role', 'public.tri_ecarter_sous_note(uuid, integer, text)', 'execute')
    and not has_function_privilege('anon', 'public.tri_ecarter_sous_note(uuid, integer, text)', 'execute'), 'écarter sous une note : droits';
  assert has_function_privilege('authenticated', 'public.tri_compter_sous_note(uuid, integer)', 'execute')
    and not has_function_privilege('service_role', 'public.tri_compter_sous_note(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.tri_compter_sous_note(uuid, integer)', 'execute'), 'compter sous une note : droits';
  assert not has_function_privilege('authenticated', 'public.tri_cibles_sous_note(uuid, integer)', 'execute')
    and not has_function_privilege('service_role', 'public.tri_cibles_sous_note(uuid, integer)', 'execute'), 'cibles : interne';
  assert not has_function_privilege('authenticated', 'public.offer_drafts_updated_at()', 'execute'), 'date des brouillons : interne';
  assert has_function_privilege('authenticated', 'public.tri_retirer_decision(uuid, uuid)', 'execute')
    and not has_function_privilege('service_role', 'public.tri_retirer_decision(uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.tri_retirer_decision(uuid, uuid)', 'execute')
    and (select prosecdef and proconfig @> array['search_path=""'] from pg_proc
         where oid = 'public.tri_retirer_decision(uuid, uuid)'::regprocedure), 'retirer : droits';
  assert (select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
          where oid in ('public.tri_ecarter_sous_note(uuid, integer, text)'::regprocedure,
                        'public.tri_compter_sous_note(uuid, integer)'::regprocedure)), 'geste et compte : security definer, search_path vide';
  assert (select bool_and(proconfig @> array['search_path=""']) from pg_proc
          where oid in ('public.chantiers_rail(uuid[])'::regprocedure, 'public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean, timestamptz)'::regprocedure,
            'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'::regprocedure,
            'public.chantiers_chiffres(uuid[], integer, timestamptz)'::regprocedure, 'public.notes_des_chantiers(uuid[], uuid[])'::regprocedure,
            'public.debut_derniere_collecte()'::regprocedure, 'public.tri_ancien_garde_pour(uuid, uuid)'::regprocedure)), 'lectures : search_path vide';
  assert (select not prosecdef from pg_proc where oid = 'public.tri_decision_de(uuid, uuid)'::regprocedure), 'tri_decision_de : droits de l''appelant';
  assert (select tgfoid = 'public.offer_drafts_updated_at()'::regprocedure from pg_trigger
          where tgrelid = 'public.offer_drafts'::regclass and tgname = 'offer_drafts_updated_at'), 'déclencheur de date des brouillons';
end;
$$;

-- Les rails des vrais avis, lus une fois par choix d'entreprises (toutes, puis chacune).
create temp table t_r on commit drop as
select null::uuid as sel, x.* from public.chantiers_rail(null) x;
insert into t_r select c.id, x.* from public.companies c cross join lateral public.chantiers_rail(array[c.id]) x where c.is_active;
grant select on t_r to authenticated;

-- Lecture courte : toutes les clés d'une liste, page après page (200 lignes), dans l'ordre rendu.
create function pg_temp.parcourir(sel uuid[], liste text, note_min integer) returns table (n integer, cle text, note integer, k timestamptz)
language plpgsql as $f$
declare
  v_apres integer := 0;
  v_page jsonb;
  v_i integer := 0;
  l jsonb;
begin
  loop
    v_page := public.chantiers_page(sel, liste, 200, v_apres, note_min, null, false);
    for l in select value from jsonb_array_elements(v_page -> 'lignes') loop
      v_i := v_i + 1;
      n := v_i; cle := l ->> 'cle'; note := (l ->> 'note_tri')::int;
      -- La vraie échéance de l'avis (20261115240000) : heure limite de l'offre, ou fin de la journée de fin d'enquête.
      k := case l ->> 'sorte' when 'appel_offres' then (l ->> 'offer_deadline')::timestamptz
             when 'enquete' then ((l ->> 'inquiry_end')::date + 1)::timestamp at time zone 'Europe/Zurich' end;
      return next;
    end loop;
    exit when not (v_page ->> 'suite')::boolean;
    v_apres := v_apres + 200;
  end loop;
end;
$f$;

-- Sur les vrais avis : la pagination suit l'ordre (note décroissante) sans trou ni doublon, et rend toute la liste.
-- 20261117340000 : un avis pas encore noté (note du tri nulle) reste montré et compté sous une note minimale, comme
-- chantiers_page le fait (« tout montrer ») : le rail attendu le garde aussi.
do $$
declare
  v_total integer;
  v_lu integer;
  v_distinct integer;
  v_desordre integer;
  v_echeances integer;
  v_ent uuid := (select c.id from public.companies c where c.is_active order by c.name limit 1);
  t record;
begin
  for t in select * from (values (null::uuid, null::text, null::integer), (null, 'nouveau', 3), (v_ent, 'a_trier', 2))
           as x(sel, liste, note_min)
  loop
    select count(*), count(distinct p.cle), count(*) filter (where p.note > lag_note),
      -- À note égale, la vraie échéance monte (sans échéance en dernier).
      count(*) filter (where coalesce(p.note, -1) = lag_note and ((p.k < lag_k) or (p.k is not null and lag_k is null and lag_n is not null)))
    into v_lu, v_distinct, v_desordre, v_echeances
    from (select x.*, lag(coalesce(x.note, -1)) over (order by x.n) as lag_note, lag(x.k) over (order by x.n) as lag_k,
            lag(x.n) over (order by x.n) as lag_n
          from pg_temp.parcourir(case when t.sel is null then null else array[t.sel] end, t.liste, t.note_min) x) p;
    select count(*) into v_total from t_r r
    where r.sel is not distinct from t.sel
      and case when t.liste is null then r.etape is not null else t.liste = any (r.listes) end
      and (t.note_min is null or r.rang <> 1 or (r.note_tri is null or r.note_tri >= t.note_min));
    assert v_lu = v_total and v_distinct = v_total, format('pagination %s %s %s : %s lues, %s distinctes, %s dans le rail',
      t.sel, t.liste, t.note_min, v_lu, v_distinct, v_total);
    assert v_desordre = 0, format('pagination %s %s : note du tri décroissante', t.sel, t.liste);
    assert v_echeances = 0, format('pagination %s %s : à note égale, la vraie échéance la plus proche d''abord (%s écarts)', t.sel, t.liste, v_echeances);
  end loop;
end;
$$;

-- Sur les vrais avis : chaque nombre égale sa liste (toutes les entreprises et chacune, avec et sans note minimale) ;
-- Nouveau égale la somme de sa répartition par note ; une liste des étapes 2 à 5 ou hors du rail lue sans les nombres
-- (sans traverser Nouveau) a le même total que son nombre.
do $$
declare
  v_ch jsonb;
  v_k text;
  v_sel uuid;
  v_min integer;
  v_listes constant text[] := array['offres_a_rendre', 'offres_a_decider', 'a_trier', 'a_relire', 'questions_a_envoyer',
    'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients', 'en_bloc'];
  v_avancees constant text[] := array['a_relire', 'questions_a_envoyer', 'en_attente_infos', 'devis_a_envoyer',
    'devis_a_completer', 'relances', 'offres_gardees_a_rendre', 'messages_clients', 'garde', 'contacte', 'devis', 'signe',
    'perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'clos', 'encore_a_trier'];
  v_toutes jsonb;
  v_trois jsonb;
begin
  for v_sel in select null::uuid union all (select c.id from public.companies c where c.is_active order by c.name) loop
    foreach v_min in array array[-1, 3] loop
      v_ch := public.chantiers_chiffres(case when v_sel is null then null else array[v_sel] end, nullif(v_min, -1));
      if v_sel is null and v_min = -1 then v_toutes := v_ch; end if;
      if v_sel is null and v_min = 3 then v_trois := v_ch; end if;
      foreach v_k in array v_listes loop
        assert (v_ch ->> v_k)::int = (select count(*) from t_r r where r.sel is not distinct from v_sel and v_k = any (r.listes)
                                        and (v_min = -1 or r.rang <> 1 or (r.note_tri is null or r.note_tri >= v_min))),
          format('%s, note min %s : nombre %s', v_sel, v_min, v_k);
      end loop;
      foreach v_k in array array['nouveau', 'garde', 'contacte', 'devis', 'signe'] loop
        assert (v_ch -> 'etapes' ->> v_k)::int = (select count(*) from t_r r where r.sel is not distinct from v_sel and r.etape = v_k
                                                    and (v_min = -1 or r.rang <> 1 or (r.note_tri is null or r.note_tri >= v_min))),
          format('%s, note min %s : étape %s', v_sel, v_min, v_k);
      end loop;
      foreach v_k in array array['perdu', 'delai_passe', 'mis_de_cote', 'ecarte', 'plus_tard', 'en_bloc', 'hors_metier', 'clos', 'reserve'] loop
        assert (v_ch -> 'hors_rail' ->> v_k)::int = (select count(*) from t_r r where r.sel is not distinct from v_sel and r.hors_rail = v_k),
          format('%s, note min %s : hors du rail %s', v_sel, v_min, v_k);
      end loop;
      assert (v_ch ->> 'fin_proche')::int = (select count(*) from t_r r where r.sel is not distinct from v_sel and r.fin_proche
                                               and (v_min = -1 or r.rang <> 1 or (r.note_tri is null or r.note_tri >= v_min))), 'fin proche';
      assert (v_ch ->> 'nouveaux_du_matin')::int = (select count(*) from t_r r where r.sel is not distinct from v_sel and r.nouveau_du_matin
                                                      and (v_min = -1 or (r.note_tri is null or r.note_tri >= v_min))), 'arrivés du matin';
      assert (select sum(value::int) from jsonb_each_text(v_ch -> 'nouveau_par_note')) + (v_ch ->> 'nouveau_sans_note')::int
        = (v_ch -> 'etapes' ->> 'nouveau')::int, format('%s : Nouveau = somme de sa répartition par note et des sans note', v_sel);
      assert (select sum(value::int) from jsonb_each_text(v_ch -> 'nouveaux_du_matin_par_note')) + (v_ch ->> 'nouveaux_du_matin_sans_note')::int
        = (v_ch ->> 'nouveaux_du_matin')::int, format('%s : arrivés du matin = somme par note et sans note', v_sel);
      assert (v_ch ->> 'offres_a_decider')::int + (v_ch ->> 'a_trier')::int = (v_ch -> 'etapes' ->> 'nouveau')::int,
        format('%s : Nouveau = à décider + à trier', v_sel);
      assert (v_ch -> 'hors_rail' ->> 'reserve')::int = 0 and (v_ch -> 'hors_rail' ->> 'en_bloc')::int = 0
        and (v_ch -> 'hors_rail' ->> 'hors_metier')::int = 0 and (v_ch ->> 'en_bloc')::int = 0
        and (v_ch ->> 'groupes')::int = 0 and v_ch -> 'groupes_detail' = '[]'::jsonb, 'plus de réserve ni de groupe';
    end loop;
    if v_sel is not null then
      assert (public.chantiers_chiffres(array[v_sel]) ->> 'encore_a_trier')::int = 0, 'jamais « encore à trier » avec une seule entreprise';
    end if;
  end loop;
  -- La page, liste par liste : Nouveau et les étapes par la page complète ; les autres sans les nombres, sans Nouveau.
  foreach v_k in array array['nouveau', 'nouveaux_du_matin', 'fin_proche'] loop
    assert (public.chantiers_page(null, v_k, 0, 0) ->> 'total')::int
      = coalesce((v_toutes -> 'etapes' ->> v_k)::int, (v_toutes ->> v_k)::int), format('page complète : %s', v_k);
  end loop;
  foreach v_k in array v_avancees loop
    assert (public.chantiers_page(null, v_k, 0, 0, null, null, false) ->> 'total')::int
      = coalesce((v_toutes -> 'etapes' ->> v_k)::int, (v_toutes -> 'hors_rail' ->> v_k)::int, (v_toutes ->> v_k)::int),
      format('liste sans Nouveau : %s', v_k);
  end loop;
  assert public.chantiers_page(null, 'garde', 0, 0, null, null, false) -> 'chiffres' = 'null'::jsonb, 'sans les nombres : chiffres nul';
  assert (select bool_and(case when k::int >= 3 then (v_trois -> 'nouveau_par_note' ->> k)::int = (v_toutes -> 'nouveau_par_note' ->> k)::int
                               else (v_trois -> 'nouveau_par_note' ->> k)::int = 0 end)
          from jsonb_object_keys(v_toutes -> 'nouveau_par_note') k), 'note minimale 3 : les notes 3 à 5 restent, 0 à 2 disparaissent';
  assert (v_trois ->> 'note_min')::int = 3 and v_toutes -> 'note_min' = 'null'::jsonb, 'note minimale rendue';
end;
$$;

-- Sur les vrais avis : Nouveau sans seuil. Pour chaque entreprise, sa liste Nouveau est exactement nouveaux_par_entreprise
-- (point 1 de la relecture : ni devis, ni envoi en cours, ni message, ni décision) ; avec toutes, un chantier qu'une
-- entreprise n'a pas décidé est Nouveau, ou plus loin et « encore à trier » ; la note du tri est la meilleure note des
-- entreprises qui n'ont pas décidé.
do $$
declare
  v_sel uuid;
  v_n integer;
begin
  for v_sel in select c.id from public.companies c where c.is_active order by c.name loop
    select count(*) into v_n
    from (select f.project_id from public.nouveaux_par_entreprise f where f.company_id = v_sel) f
    full join (select r.project_id from t_r r where r.sel = v_sel and r.rang = 1) r on r.project_id = f.project_id
    where f.project_id is null or r.project_id is null;
    assert v_n = 0, format('%s : %s écarts entre sa liste Nouveau et nouveaux_par_entreprise', v_sel, v_n);
  end loop;
  select count(*) into v_n
  from (select distinct f.project_id from public.nouveaux_par_entreprise f) f
  left join t_r r on r.sel is null and r.project_id = f.project_id
  where r.cle is null or not (r.rang = 1 or (r.rang > 1 and r.encore_a_trier));
  assert v_n = 0, format('toutes : %s chantiers à trier ni Nouveau ni « encore à trier »', v_n);
  select count(*) into v_n
  from t_r r
  where r.sel is null and r.rang = 1
    and r.note_tri is distinct from (
      select max(n.note) from public.nouveaux_par_entreprise f
      join public.notes_par_entreprise n on n.project_id = f.project_id and n.company_id = f.company_id
      where f.project_id = r.project_id);
  assert v_n = 0, format('toutes : %s notes du tri différentes de la meilleure note des entreprises qui n''ont pas décidé', v_n);
  -- Point 3 : chaque ancienne décision pour tout le chantier donne une ligne à chaque entreprise active (sauf celles qu'un
  -- ancien « garder » ne retenait pas, qui ont le chantier à trier ou fermé).
  select count(*) into v_n
  from public.project_company_triage l
  cross join public.companies c
  where l.company_id is null and l.decision <> 'garder' and c.is_active
    and not exists (select 1 from public.project_company_triage o where o.project_id = l.project_id and o.company_id = c.id)
    and not exists (select 1 from t_r r where r.sel = c.id and r.project_id = l.project_id);
  assert v_n = 0, format('%s paires (ancienne décision, entreprise) sans ligne', v_n);
end;
$$;

-- Comptes : un membre de l'équipe et un utilisateur sans profil (non membre).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000b001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tout-1@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a40000-0000-4000-8000-00000000b003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tout-3@exemple.local', '{"full_name":"[Essai] Non membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000b001';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000b003';

-- Point 1 sur les vrais avis : le compte « sous 5 » de chaque entreprise égale sa liste Nouveau, note par note (0 à 4).
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  v_sel uuid;
  v_c jsonb;
begin
  for v_sel in select c.id from public.companies c where c.is_active order by c.name loop
    v_c := public.tri_compter_sous_note(v_sel, 5);
    assert (select bool_and((v_c -> 'par_note' ->> k::text)::int
                            = (select count(*) from t_r r where r.sel = v_sel and r.rang = 1 and r.note_tri = k))
            from generate_series(0, 4) k), format('%s : compte sous 5 = liste Nouveau, note par note : %s', v_sel, v_c);
    assert (v_c ->> 'total')::int = (select count(*) from t_r r where r.sel = v_sel and r.rang = 1 and r.note_tri < 5),
      format('%s : total sous 5', v_sel);
  end loop;
end;
$$;
reset role;

-- Entreprises : A (9961), B (9961, 9962), C (9963), D (9961, désactivée).
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000031a0', '[Essai] A', '[Essai] A', '{9961}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000031b0', '[Essai] B', null, '{9961,9962}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000031c0', '[Essai] C', '[Essai] C', '{9963}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000031d0', '[Essai] D', '[Essai] D', '{9961}', '{VD}', false);

-- La collecte du matin d'aujourd'hui (fonction planifiée, minuit et une seconde à Zurich ; les tâches du matin
-- d'aujourd'hui déjà en base sont retirées, dans la transaction seulement) ; après elle, une collecte d'une seule source et
-- un « Lancer la collecte » : ni l'une ni l'autre n'est une collecte complète du matin ; hier, un matin arrêté.
delete from public.jobs where type = 'daily' and payload ->> 'matin' = 'true'
  and created_at >= (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich';
insert into public.jobs (type, status, payload, result, created_at) values
  ('daily', 'done', '{"matin": true}', '{"started": []}', (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich' + interval '1 second'),
  ('collect', 'done', '{"sources": ["simap"]}', '{}', now()),
  ('daily', 'done', '{}', '{}', now()),
  ('daily', 'done', '{"matin": true}', '{"skipped": "Collecte arrêtée"}', (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich' - interval '19 hours');

-- Chantiers (créés maintenant, sauf P9) : enquêtes ouvertes (fin dans 20 jours) du métier 9961, sauf P2 (9963) ; P3 et P4
-- appels d'offres (délai dans 5 et 10 jours) ; P5 et P16 enquêtes finies avant-hier.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end, offer_deadline, created_at)
select x.id::uuid, x.source, '[Essai] ' || x.ref, x.kind, 'VD', 'Vevey', '[Essai] ' || x.ref, 'Bureau Essai SA',
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + x.jours end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + make_interval(days => x.jours)) at time zone 'Europe/Zurich' end,
  case when x.ref like 'P9 %' then (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich' - interval '3 hours' else now() end
from (values
  ('00000000-0000-4000-8000-000000003201', 'P1 métier de A et B', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003202', 'P2 métier de C', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003203', 'P3 appel d''offres dans 5 jours', 'simap', 'appel_offres', 5),
  ('00000000-0000-4000-8000-000000003204', 'P4 appel d''offres dans 10 jours', 'simap', 'appel_offres', 10),
  ('00000000-0000-4000-8000-000000003205', 'P5 enquête finie', 'vd_camac', 'enquete', -2),
  ('00000000-0000-4000-8000-000000003206', 'P6 brouillon d''office', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003207', 'P7 envoi en cours', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003208', 'P8 écarté pour tout le chantier', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003209', 'P9 arrivé avant la collecte du matin', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003210', 'P10 message commun', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003211', 'P11 plus tard revenu', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003212', 'P12 devis de A', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003214', 'P14 ancien garder sans entreprise cochée', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003215', 'P15 ancien garder pour A, lettre de B', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003216', 'P16 enquête finie, écartée pour tout le chantier', 'vd_camac', 'enquete', -2),
  ('00000000-0000-4000-8000-000000003219', 'P19 envoi en cours, enquête finie il y a 20 jours', 'vd_camac', 'enquete', -20),
  ('00000000-0000-4000-8000-000000003220', 'P20 visa sans personne à joindre', 'vd_camac', 'enquete', 20),
  ('00000000-0000-4000-8000-000000003221', 'P21 visa sans personne à joindre', 'vd_camac', 'enquete', 20)
) as x(id, ref, source, kind, jours);
-- P20 et P21 : personne à joindre (ni architecte, ni adresse) : le groupe « sans personne à joindre » de l'ancien Tri.
update public.projects set architect = null
where id in ('00000000-0000-4000-8000-000000003220', '00000000-0000-4000-8000-000000003221');

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit',
  case when p.id = '00000000-0000-4000-8000-000000003202' then '[{"cfc": "9963", "confidence": "haute"}]'::jsonb
    else '[{"cfc": "9961", "confidence": "haute"}]'::jsonb end,
  '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000032%';

-- P6 : un brouillon de A préparé d'office, sans décision. P7 : une lettre de A partie sans confirmation. P1 : une lettre prête
-- de C, modifiée il y a trois jours (écarter sous une note la met de côté, l'annulation la rend avec sa date). P15 : une
-- lettre de B. P8 et P16 : écartés pour tout le chantier (ancien chemin) ; P14 : gardé pour tout le chantier, sans
-- entreprise cochée ; P15 : gardé pour A seule (la reprise a écrit la ligne de A). P10 : un message commun pour A. P11 :
-- « plus tard » de C revenu (sa date passée). P12 : un devis de A.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email, send_error, sent_at, updated_at) values
  ('00000000-0000-4000-8000-0000000033d6', '00000000-0000-4000-8000-000000003206', '00000000-0000-4000-8000-0000000031a0',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid', null, null, now()),
  ('00000000-0000-4000-8000-0000000033d7', '00000000-0000-4000-8000-000000003207', '00000000-0000-4000-8000-0000000031a0',
   'prise_de_contact', 'envoye', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid',
   'Envoi en cours', now(), now()),
  ('00000000-0000-4000-8000-0000000033d1', '00000000-0000-4000-8000-000000003201', '00000000-0000-4000-8000-0000000031c0',
   'prise_de_contact', 'pret', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid', null, null,
   ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000033f5', '00000000-0000-4000-8000-000000003215', '00000000-0000-4000-8000-0000000031b0',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid', null, null, now()),
  -- P14 : une lettre écartée de C (une pièce écartée ne compte pas pour l'ancien « garder ») ; P19 : un envoi de A pas confirmé.
  ('00000000-0000-4000-8000-0000000033c4', '00000000-0000-4000-8000-000000003214', '00000000-0000-4000-8000-0000000031c0',
   'prise_de_contact', 'ignore', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid', null, null, now()),
  ('00000000-0000-4000-8000-0000000033a9', '00000000-0000-4000-8000-000000003219', '00000000-0000-4000-8000-0000000031a0',
   'prise_de_contact', 'envoye', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid',
   'Envoi en cours', ((now() at time zone 'Europe/Zurich') - interval '25 days') at time zone 'Europe/Zurich', ((now() at time zone 'Europe/Zurich') - interval '25 days') at time zone 'Europe/Zurich');
insert into public.project_company_triage (project_id, company_id, decision, reason, cochees, geste, origine, decided_by) values
  ('00000000-0000-4000-8000-000000003208', null, 'ecarter', 'trop_loin', '{}', gen_random_uuid(), 'reprise', null),
  ('00000000-0000-4000-8000-000000003216', null, 'ecarter', 'trop_loin', '{}', gen_random_uuid(), 'reprise', null),
  ('00000000-0000-4000-8000-000000003214', null, 'garder', null, '{}', gen_random_uuid(), 'reprise', null),
  ('00000000-0000-4000-8000-000000003215', null, 'garder', null, '{00000000-0000-4000-8000-0000000031a0}', gen_random_uuid(), 'reprise', null),
  ('00000000-0000-4000-8000-000000003215', '00000000-0000-4000-8000-0000000031a0', 'garder', null, '{}', gen_random_uuid(), 'reprise', null);
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, geste, origine, decided_by) values
  ('00000000-0000-4000-8000-000000003211', '00000000-0000-4000-8000-0000000031c0', 'plus_tard',
   (now() at time zone 'Europe/Zurich')::date - 1, gen_random_uuid(), 'entreprise', null);
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, status, content)
values ('00000000-0000-4000-8000-0000000034a0', '00000000-0000-4000-8000-000000003210', '00000000-0000-4000-8000-0000000031a0',
  '{00000000-0000-4000-8000-0000000031a0}', 'email', 'preparation', '{}'::jsonb);
insert into public.quotes (id, company_id, project_id, title, client_name, description, status, positions, total) values
  ('00000000-0000-4000-8000-0000000035b2', '00000000-0000-4000-8000-0000000031a0', '00000000-0000-4000-8000-000000003212',
   '[Essai] Devis P12', '[Essai] Client', '[Essai]', 'done', '[{"designation": "[Essai] a", "quantity": 1, "unit_price": null}]', 0);

-- Lecture courte : l'étape (ou l'état hors du rail) d'un chantier pour un choix d'entreprises.
create function pg_temp.etape(p uuid, sel uuid[]) returns text language sql as $f$
  select coalesce(r.etape, r.hors_rail) from public.chantiers_rail(sel) r where r.project_id = p
$f$;

-- Nouveau sans seuil, Gardé par décision, Contacté par envoi confirmé, note du tri, fin proche, arrivés du matin, et les
-- points 1, 3 et 4 de la relecture.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000031a0';
  b constant uuid := '00000000-0000-4000-8000-0000000031b0';
  c constant uuid := '00000000-0000-4000-8000-0000000031c0';
  d constant uuid := '00000000-0000-4000-8000-0000000031d0';
  r record;
  j jsonb;
begin
  -- La note de l'IA : 9961 haute vaut 5 pour A et B, et moins de 3 pour C ; l'inverse sur P2.
  assert (select note from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000003201' and company_id = a) = 5,
    'note : A, P1';
  assert (select note from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000003201' and company_id = c) < 3,
    'note : C, P1';
  assert (select note from public.notes_par_entreprise where project_id = '00000000-0000-4000-8000-000000003202' and company_id = c) = 5,
    'note : C, P2';
  -- Chaque entreprise active, quelle que soit sa note, a P1 et P2 à trier ; jamais l'entreprise désactivée.
  assert (select count(*) from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003201')
    = (select count(*) from public.companies where is_active), 'P1 : à trier pour chaque entreprise active';
  assert not exists (select 1 from public.nouveaux_par_entreprise where company_id = d), 'entreprise désactivée : rien à trier';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003202', array[a]) = 'nouveau', 'P2 : Nouveau pour A, même notée bas';
  select * into r from public.chantiers_rail(array[a, c]) x where x.project_id = '00000000-0000-4000-8000-000000003202';
  assert r.note_tri = 5 and r.sous_etat = 'propose', 'P2 : note du tri, la meilleure des entreprises choisies';
  select * into r from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003202';
  assert r.note_tri < 3, 'P2 : la note de A seule';
  -- Fin proche : un appel d'offres dans 5 jours oui, dans 10 non, une enquête jamais.
  assert (select fin_proche from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003203'), 'P3 : fin proche';
  assert not (select fin_proche from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003204'), 'P4 : pas encore';
  assert not (select fin_proche from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003201'), 'P1 : enquête';
  -- Arrivés depuis la collecte complète de ce matin, faite (ni la collecte d'une source, ni « Lancer la collecte », ni le
  -- matin arrêté d'hier ne comptent) : P1 oui, P9 (créé hier soir) non ; sa date est rendue (20261115240000 : « du matin »
  -- seulement pour la collecte de ce matin, essayé en détail dans nouveaux_depuis.sql).
  assert public.debut_derniere_collecte() = (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich' + interval '1 second',
    'collecte du matin : celle de ce matin';
  assert (select etat from public.collecte_du_matin()) = 'faite', 'collecte du matin : faite';
  assert (select nouveau_du_matin from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003201'), 'P1 : du matin';
  assert not (select nouveau_du_matin from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003209'), 'P9 : d''avant';
  j := public.chantiers_chiffres(array[a]);
  assert (j ->> 'derniere_collecte')::timestamptz = (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich' + interval '1 second'
    and (j ->> 'derniere_collecte_jour')::date = (now() at time zone 'Europe/Zurich')::date and j ->> 'collecte_du_matin' = 'faite',
    'collecte du matin : date et état rendus';
  -- P5 fini : Clos pour chaque entreprise active, même peu notée.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003205', array[c]) = 'clos', 'P5 : clos pour C';
  -- P6 : le brouillon préparé d'office ne garde pas le chantier ; il est sur la ligne (point 4).
  assert pg_temp.etape('00000000-0000-4000-8000-000000003206', array[a]) = 'nouveau', 'P6 : brouillon d''office, Nouveau';
  -- Point 1 : P7, l'envoi pas confirmé de A, n'est ni Contacté ni Nouveau : Gardé (envoi en cours), hors de la file.
  select * into r from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003207';
  assert r.etape = 'garde' and r.sous_etat = 'envoi_en_cours' and r.blocage is null and r.lettre_id = '00000000-0000-4000-8000-0000000033d7',
    format('P7 : %s', row_to_json(r));
  assert not exists (select 1 from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003207' and company_id = a),
    'P7 : plus à trier pour A';
  -- Point 1 : P12, le devis de A : Devis pour A, hors de sa file ; Nouveau pour B.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003212', array[a]) = 'devis', 'P12 : Devis pour A';
  assert not exists (select 1 from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003212' and company_id = a),
    'P12 : plus à trier pour A';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003212', array[b]) = 'nouveau', 'P12 : Nouveau pour B';
  -- Point 3 : P8, écarté pour tout le chantier : écarté pour toutes les entreprises actives, même C, peu pertinente ; la
  -- page du chantier rend sa ligne à C.
  assert not exists (select 1 from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003208'),
    'P8 : décidé pour tout le chantier';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003208', array[a]) = 'ecarte'
    and pg_temp.etape('00000000-0000-4000-8000-000000003208', array[c]) = 'ecarte', 'P8 : écarté pour A et pour C';
  assert (public.chantiers_page(array[c], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000003208') ->> 'total')::int = 1,
    'P8 : la page du chantier, pour C';
  -- P16, fini et écarté pour tout le chantier : écarté pour C aussi (pas clos).
  assert pg_temp.etape('00000000-0000-4000-8000-000000003216', array[c]) = 'ecarte', 'P16 : écarté pour C';
  -- Point 3 : P14, ancien « garder » sans entreprise cochée : gardé pour A et B (pertinentes), à trier pour C.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003214', array[a]) = 'garde'
    and pg_temp.etape('00000000-0000-4000-8000-000000003214', array[b]) = 'garde', 'P14 : gardé pour les pertinentes';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003214', array[c]) = 'nouveau', 'P14 : à trier pour C';
  -- Point 4 : P15, ancien « garder » pour A seule, lettre de B sans décision : Nouveau pour B, sa lettre sur la ligne ;
  -- Nouveau pour C ; Gardé pour A.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003215', array[a]) = 'garde', 'P15 : gardé pour A';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003215', array[b]) = 'nouveau'
    and pg_temp.etape('00000000-0000-4000-8000-000000003215', array[c]) = 'nouveau', 'P15 : à trier pour B et C';
  j := public.chantiers_page(array[b], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000003215');
  assert (j ->> 'total')::int = 1 and j -> 'lignes' -> 0 -> 'brouillons' @> '[{"id": "00000000-0000-4000-8000-0000000033f5"}]'::jsonb,
    format('P15 : la lettre de B sur la ligne : %s', j -> 'lignes' -> 0 -> 'brouillons');
  assert (select e ->> 'decision' from jsonb_array_elements(j -> 'lignes' -> 0 -> 'entreprises_chantier') e where e ->> 'id' = b::text) is null
    and (select e ->> 'decision' from jsonb_array_elements(j -> 'lignes' -> 0 -> 'entreprises_chantier') e where e ->> 'id' = a::text) = 'garder',
    'P15 : décisions par entreprise';
  -- P10 : A est dans le message commun, les autres restent à trier ; avec toutes : Gardé, encore à trier pour les autres.
  assert not exists (select 1 from public.nouveaux_par_entreprise where project_id = '00000000-0000-4000-8000-000000003210' and company_id = a),
    'P10 : rien à trier pour A';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003210', array[b]) = 'nouveau', 'P10 : Nouveau pour B';
  select * into r from public.chantiers_rail(array[a, b, c]) x where x.project_id = '00000000-0000-4000-8000-000000003210';
  assert r.etape = 'garde' and r.encore_a_trier and r.encore_a_trier_pour @> array[b, c] and r.note_tri = 5,
    'P10 : Gardé, encore à trier pour B et C, note du tri de B';
  -- P11 : le « plus tard » de C revenu est Nouveau pour C.
  select * into r from public.chantiers_rail(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000003211';
  assert r.etape = 'nouveau' and r.sous_etat = 'revenu', 'P11 : plus tard revenu';
  -- P14 : la lettre écartée de C ne compte pas comme une pièce : l'ancien « garder » ne vaut pas pour C.
  assert not public.tri_ancien_garde_pour('00000000-0000-4000-8000-000000003214', c), 'P14 : pièce écartée, pas gardé pour C';
  -- P19 : un envoi pas confirmé n'expire jamais : Gardé, ni « Délai passé » ni blocage, même 20 jours après la fin.
  select * into r from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000003219';
  assert r.etape = 'garde' and r.hors_rail is null and r.sous_etat = 'envoi_en_cours' and r.blocage is null, format('P19 : %s', row_to_json(r));
end;
$$;

-- Les écritures : un membre connecté.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null

-- Gardé par décision ; la page d'un chantier.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000031a0';
  j jsonb;
begin
  perform public.tri_decider('00000000-0000-4000-8000-000000003206', array[a], 'garder');
  assert pg_temp.etape('00000000-0000-4000-8000-000000003206', array[a]) = 'garde', 'P6 : gardé par décision';
  assert (select sous_etat <> 'a_preparer' and blocage is distinct from 'lettre_a_preparer' from public.chantiers_rail(array[a]) x
          where x.project_id = '00000000-0000-4000-8000-000000003206'), 'P6 : son brouillon décrit la ligne';

  -- La page d'un chantier : la ligne seule, sans les nombres, avec les notes, les décisions, les brouillons et les devis.
  j := public.chantiers_page(array[a], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000003206');
  assert (j ->> 'total')::int = 1 and jsonb_array_length(j -> 'lignes') = 1 and j -> 'chiffres' = 'null'::jsonb, 'page d''un chantier : une ligne, sans nombres';
  assert j -> 'lignes' -> 0 ->> 'cle' = 'p:00000000-0000-4000-8000-000000003206', 'page d''un chantier : la bonne';
  assert jsonb_array_length(j -> 'lignes' -> 0 -> 'notes') = (select count(*) from public.companies where is_active),
    'notes : chaque entreprise active';
  assert (select bool_and((e ->> 'choisie')::boolean = (e ->> 'entreprise' = a::text))
          from jsonb_array_elements(j -> 'lignes' -> 0 -> 'notes') e), 'notes : choisie';
  assert (select string_agg(e ->> 'nom_court', '|' order by o) from jsonb_array_elements(j -> 'lignes' -> 0 -> 'notes') with ordinality x(e, o))
    = (select string_agg(coalesce(short_name, name), '|' order by name, id) from public.companies where is_active), 'notes : ordre des entreprises';
  assert (select e ->> 'raison' is not null and (e ->> 'note')::int = 5 from jsonb_array_elements(j -> 'lignes' -> 0 -> 'notes') e
          where e ->> 'entreprise' = a::text), 'notes : note et raison de A';
  assert jsonb_array_length(j -> 'lignes' -> 0 -> 'decisions') = 1
    and j -> 'lignes' -> 0 -> 'decisions' -> 0 ->> 'decision' = 'garder', 'décisions : la ligne de A';
  assert j -> 'lignes' -> 0 -> 'brouillons' -> 0 ->> 'id' = '00000000-0000-4000-8000-0000000033d6'
    and not (j -> 'lignes' -> 0 -> 'brouillons' -> 0 ->> 'envoi_en_cours')::boolean, 'brouillons : celui de A';
  assert j -> 'lignes' -> 0 -> 'devis' = '[]'::jsonb, 'devis : aucun';
  j := public.chantiers_page(array[a], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000003207');
  assert (j -> 'lignes' -> 0 -> 'brouillons' -> 0 ->> 'envoi_en_cours')::boolean, 'brouillons : envoi en cours dit';
  j := public.chantiers_page(array[a], null, 50, 0, null, 'p:00000000-0000-4000-8000-000000003212');
  assert j -> 'lignes' -> 0 -> 'devis' -> 0 ->> 'id' = '00000000-0000-4000-8000-0000000035b2', 'devis : celui de A';
  -- Un chantier demandé par sa clé est rendu, même sous la note minimale (P2 : moins de 3 pour A).
  assert (public.chantiers_page(array[a], null, 50, 0, 5, 'p:00000000-0000-4000-8000-000000003202') ->> 'total')::int = 1,
    'page d''un chantier : la note minimale ne compte pas';
  assert (public.chantiers_page(array[a], null, 50, 0, null, 'p:00000000-0000-4000-8000-0000000032ff') ->> 'total')::int = 0,
    'page d''un chantier inconnu : vide';
  -- Paramètres refusés.
  begin
    perform public.chantiers_page(null, 'nouveau', 50, 0, null, 'p:00000000-0000-4000-8000-000000003206');
    assert false, 'chantier et liste ensemble';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.chantiers_page(null, null, 50, 0, null, 'x:1');
    assert false, 'clé abîmée';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.chantiers_page(null, null, 50, 0, 6);
    assert false, 'note minimale 6';
  exception when invalid_parameter_value then null;
  end;
  assert (select count(*) from public.notes_des_chantiers(array['00000000-0000-4000-8000-000000003201'::uuid], array[a])) = 1,
    'notes_des_chantiers : un chantier, une entreprise';
end;
$$;

reset role;
-- L'envoi confirmé (send_error vidé par src/offers/send.ts) : Contacté.
update public.offer_drafts set send_error = null where id = '00000000-0000-4000-8000-0000000033d7';
do $$
begin
  assert pg_temp.etape('00000000-0000-4000-8000-000000003207', array['00000000-0000-4000-8000-0000000031a0'::uuid]) = 'contacte',
    'P7 : envoi confirmé, Contacté';
end;
$$;

-- Le test des verrous exige plus de 300 avis sous la note 3 pour C. Les avis réels expirent.
-- Ces enquêtes du métier de A et B, hors du métier de C, disparaissent au rollback comme les autres essais.
with ajoutes as (
  insert into public.projects (source, source_ref, kind, canton, commune, title, inquiry_end)
  select 'vd_camac', '[Essai] volume ' || n, 'enquete', 'VD', 'Vevey', '[Essai] volume ' || n,
    (now() at time zone 'Europe/Zurich')::date + 20
  from generate_series(1, 301) n
  returning id
)
insert into public.project_analyses (project_id, summary, size, trades, model)
select id, '[Essai]', 'petit', '[{"cfc": "9961", "confidence": "haute"}]'::jsonb, '[Essai]' from ajoutes;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null

-- Écarter tout ce qui est sous une note (points 2 et 6), puis l'annuler, au-delà des 256 paquets de verrous.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000031c0';
  d constant uuid := '00000000-0000-4000-8000-0000000031d0';
  v_avant jsonb := public.chantiers_chiffres(array[c]);
  v_compte jsonb := public.tri_compter_sous_note(c, 3);
  v_attendu integer;
  v_verrous integer;
  j jsonb;
  v_r jsonb;
  v_apres jsonb;
begin
  select count(*) into v_attendu
  from public.nouveaux_par_entreprise f
  join public.notes_par_entreprise n on n.project_id = f.project_id and n.company_id = f.company_id
  where f.company_id = c and n.note < 3;
  assert (v_compte ->> 'total')::int = v_attendu and v_attendu > 300, format('compter : %s, attendu %s', v_compte ->> 'total', v_attendu);
  assert (select array_agg(k order by k) from jsonb_object_keys(v_compte -> 'par_note') k) = array['0', '1', '2'], 'compter : notes 0 à 2';
  assert (v_compte ->> 'brouillons')::int = 1 and v_compte ->> 'empreinte' ~ '^[0-9a-f]{32}$', 'compter : la lettre de C, et l''empreinte';
  assert (select bool_and((v_compte -> 'par_note' ->> k)::int = (v_avant -> 'nouveau_par_note' ->> k)::int) from unnest(array['0', '1', '2']) k),
    'compter : comme la répartition de Nouveau';

  -- Une empreinte qui n'est pas celle de l'ensemble : refusé (YZ001, jamais 40001 que l'API relancerait), rien d'écrit.
  begin
    perform public.tri_ecarter_sous_note(c, 3, md5('autre chose'));
    assert false, 'empreinte fausse';
  exception when sqlstate 'YZ001' then null;
  end;
  assert not exists (select 1 from public.project_company_triage where company_id = c and decision = 'ecarter'), 'refusé : rien d''écrit';
  begin
    perform public.tri_ecarter_sous_note(c, 3, null);
    assert false, 'sans empreinte';
  exception when invalid_parameter_value then null;
  end;

  j := public.tri_ecarter_sous_note(c, 3, v_compte ->> 'empreinte');
  select count(*) into v_verrous from pg_locks where pid = pg_backend_pid() and locktype = 'advisory';
  assert v_verrous <= 257, format('verrous consultatifs : %s pour %s chantiers', v_verrous, v_attendu);
  assert (j ->> 'n')::int = v_attendu and j ->> 'geste' is not null and (j ->> 'brouillons_ecartes')::int = 1,
    format('écarter : %s lignes, %s brouillons', j ->> 'n', j ->> 'brouillons_ecartes');
  assert j -> 'par_note' = v_compte -> 'par_note', 'écarter : la même répartition que compter';
  assert (select count(*) = v_attendu and bool_and(geste_n = v_attendu and decision = 'ecarter' and reason = 'autre'
            and note = 'Écarté en bloc le ' || to_char((now() at time zone 'Europe/Zurich')::date, 'DD.MM.YYYY') || ' : notes sous 3'
            and origine = 'entreprise' and decided_by = 'e5a40000-0000-4000-8000-00000000b001')
          from public.project_company_triage where geste = (j ->> 'geste')::uuid), 'écarter : un geste, sa trace';
  assert (select avant ->> 'decision' from public.project_company_triage
          where project_id = '00000000-0000-4000-8000-000000003211' and company_id = c) = 'plus_tard', 'écarter : ligne d''avant gardée';
  assert (select status = 'ignore' and updated_at = now() from public.offer_drafts where id = '00000000-0000-4000-8000-0000000033d1'),
    'écarter : brouillon mis de côté, daté';
  v_apres := public.chantiers_chiffres(array[c]);
  assert (select bool_and((v_apres -> 'nouveau_par_note' ->> k)::int = case when k::int < 3 then 0 else (v_avant -> 'nouveau_par_note' ->> k)::int end)
          from unnest(array['0', '1', '2', '3', '4', '5']) k), 'écarter : notes 0 à 2 vidées, le reste intact';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003202', array[c]) = 'nouveau', 'écarter : P2 reste Nouveau';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003201', array[c]) = 'ecarte', 'écarter : P1 écarté pour C';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003201', array['00000000-0000-4000-8000-0000000031a0'::uuid]) = 'nouveau',
    'écarter : P1 reste Nouveau pour A';
  -- Plus rien sous 3 : le compte est vide, et le geste vide rend toutes les notes à 0 (pas de règle permanente).
  v_r := public.tri_compter_sous_note(c, 3);
  assert (v_r ->> 'total')::int = 0 and v_r -> 'par_note' = '{"0": 0, "1": 0, "2": 0}'::jsonb, 'compter après : vide';
  v_r := public.tri_ecarter_sous_note(c, 3, v_r ->> 'empreinte');
  assert (v_r ->> 'n')::int = 0 and v_r ->> 'geste' is null and v_r -> 'par_note' = '{"0": 0, "1": 0, "2": 0}'::jsonb, 'écarter vide : notes à 0';

  -- Annuler le geste : tout revient (le « plus tard » revenu, le brouillon et sa date, les nombres).
  v_r := public.tri_annuler_geste((j ->> 'geste')::uuid);
  assert (v_r ->> 'n')::int = v_attendu and (v_r ->> 'brouillons_rendus')::int = 1, format('annuler : tout le geste (%s, attendu %s)', v_r - 'chantiers', v_attendu);
  select count(*) into v_verrous from pg_locks where pid = pg_backend_pid() and locktype = 'advisory';
  assert v_verrous <= 257, format('verrous consultatifs après l''annulation : %s', v_verrous);
  assert (select decision from public.project_company_triage
          where project_id = '00000000-0000-4000-8000-000000003211' and company_id = c) = 'plus_tard', 'annuler : plus tard rendu';
  assert (select status = 'pret' and updated_at = ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich' from public.offer_drafts where id = '00000000-0000-4000-8000-0000000033d1'),
    'annuler : brouillon rendu avec sa date d''avant';
  v_apres := public.chantiers_chiffres(array[c]);
  assert v_apres -> 'nouveau_par_note' = v_avant -> 'nouveau_par_note' and v_apres -> 'etapes' = v_avant -> 'etapes',
    'annuler : les nombres d''avant';

  -- Contrôles et codes d'erreur de tri_decider.
  begin
    perform public.tri_ecarter_sous_note(c, 0, v_compte ->> 'empreinte');
    assert false, 'note 0';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_compter_sous_note(c, 6);
    assert false, 'note 6';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_ecarter_sous_note(null, 2, v_compte ->> 'empreinte');
    assert false, 'sans entreprise';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_ecarter_sous_note('00000000-0000-4000-8000-0000000031ff', 2, v_compte ->> 'empreinte');
    assert false, 'entreprise inconnue';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
  begin
    perform public.tri_ecarter_sous_note(d, 2, v_compte ->> 'empreinte');
    assert false, 'entreprise désactivée';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- Point 2 : l'ensemble change entre le compte et le geste (un avis arrive) : refusé, rien d'écrit.
do $$
begin
  perform set_config('essai.empreinte', public.tri_compter_sous_note('00000000-0000-4000-8000-0000000031c0', 3) ->> 'empreinte', true);
end;
$$;
reset role;
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
values ('00000000-0000-4000-8000-0000000032a1', 'vd_camac', '[Essai] P17 arrivé entre le compte et le geste', 'enquete', 'VD', 'Vevey',
  '[Essai] P17 arrivé entre le compte et le geste', (now() at time zone 'Europe/Zurich')::date + 20),
  ('00000000-0000-4000-8000-0000000032a2', 'vd_camac', '[Essai] P18 pas encore lu par l''IA', 'enquete', 'VD', 'Vevey',
  '[Essai] P18 pas encore lu par l''IA', (now() at time zone 'Europe/Zurich')::date + 20);
insert into public.project_analyses (project_id, summary, size, trades, model)
values ('00000000-0000-4000-8000-0000000032a1', '[Essai]', 'petit', '[{"cfc": "9961", "confidence": "haute"}]', '[Essai]');
-- P18, pas encore lu par l'IA : Nouveau pour C, sans note ; compté à part, jamais visé par le geste en bloc.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000031c0';
begin
  assert (select etape = 'nouveau' and note_tri is null from public.chantiers_rail(array[c]) x
          where x.project_id = '00000000-0000-4000-8000-0000000032a2'), 'P18 : Nouveau, sans note';
  assert (public.chantiers_chiffres(array[c]) ->> 'nouveau_sans_note')::int >= 1, 'P18 : compté sans note';
  assert not exists (select 1 from public.tri_cibles_sous_note(c, 5) x where x.project_id = '00000000-0000-4000-8000-0000000032a2'),
    'P18 : pas une cible du geste';
  -- Avec une note minimale, l'avis sans note reste visible, et compté à part.
  assert exists (select 1 from jsonb_array_elements(public.chantiers_page(array[c], 'nouveau', 500, 0, 3) -> 'lignes') l
                 where l ->> 'project_id' = '00000000-0000-4000-8000-0000000032a2'), 'P18 : visible sous une note minimale';
  assert (public.chantiers_chiffres(array[c], 3) ->> 'nouveau_sans_note')::int = (public.chantiers_chiffres(array[c]) ->> 'nouveau_sans_note')::int,
    'P18 : sans note, avec ou sans note minimale';
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin
    perform public.tri_ecarter_sous_note('00000000-0000-4000-8000-0000000031c0', 3, current_setting('essai.empreinte'));
    assert false, 'liste changée';
  exception when sqlstate 'YZ001' then
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'La liste a changé : relisez le nombre avant d''écarter.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  assert not exists (select 1 from public.project_company_triage where company_id = '00000000-0000-4000-8000-0000000031c0' and decision = 'ecarter'),
    'liste changée : rien d''écrit';
end;
$$;

-- Retirer une décision (lot 11, étape 2). D'abord un visa de l'ancien chemin sur P20 et P21 (decide_liasse, comme l'ancien
-- Tri), puis les gestes d'un membre.
reset role;
-- 20261117560000 : decide_liasse (viser une liasse de l'ancien Tri) est retirée ; des visas qu'elle a posés restent dans la base.
-- Sa copie (pg_temp.poser_un_visa, telle qu'avant), appelée par le propriétaire de la base, les pose ici comme elle les écrivait.
create function pg_temp.poser_un_visa(p_regle text, p_project_ids uuid[], p_today date)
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
  from pg_temp.triage_classee c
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
select set_config('essai.visa', pg_temp.poser_un_visa('sans_contact',
  array['00000000-0000-4000-8000-000000003220', '00000000-0000-4000-8000-000000003221']::uuid[],
  (now() at time zone 'Europe/Zurich')::date) ->> 'liasse', true) \g /dev/null
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000031a0';
  b constant uuid := '00000000-0000-4000-8000-0000000031b0';
  c constant uuid := '00000000-0000-4000-8000-0000000031c0';
  d constant uuid := '00000000-0000-4000-8000-0000000031d0';
  v uuid := current_setting('essai.visa')::uuid;
  j jsonb;
begin
  -- Sa propre décision (P6, gardé par A plus haut) : retirée, A l'a de nouveau à trier ; une deuxième fois : rien à retirer.
  j := public.tri_retirer_decision('00000000-0000-4000-8000-000000003206', a);
  assert jsonb_array_length(j -> 'retirees') = 1 and (j ->> 'recopiees')::int = 0, format('P6 : %s', j);
  assert pg_temp.etape('00000000-0000-4000-8000-000000003206', array[a]) = 'nouveau', 'P6 : de nouveau à trier pour A';
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000003206', a);
    assert false, 'P6 : rien à retirer';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
  -- Une décision qui avait mis une lettre de côté : la lettre revient, avec sa date d'avant.
  perform public.tri_decider('00000000-0000-4000-8000-000000003201', array[c], 'ecarter', 'autre');
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000033d1') = 'ignore', 'P1 : lettre de C mise de côté';
  j := public.tri_retirer_decision('00000000-0000-4000-8000-000000003201', c);
  assert (j ->> 'brouillons_rendus')::int = 1, format('P1 : %s', j);
  assert (select status = 'pret' and updated_at = ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich' from public.offer_drafts where id = '00000000-0000-4000-8000-0000000033d1'),
    'P1 : lettre rendue avec sa date';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003201', array[c]) = 'nouveau', 'P1 : de nouveau à trier pour C';

  -- Le visa : P20 et P21 mis de côté pour toutes les entreprises ; A retire sa décision sur P20 seul.
  assert pg_temp.etape('00000000-0000-4000-8000-000000003220', array[a]) = 'mis_de_cote'
    and pg_temp.etape('00000000-0000-4000-8000-000000003221', array[a]) = 'mis_de_cote', 'visa : mis de côté';
  assert (select count(*) from public.project_triage where liasse = v and decided_at = (select decided_at from public.triage_visas where id = v)) = 2,
    'visa : deux chantiers restants au registre';
  j := public.tri_retirer_decision('00000000-0000-4000-8000-000000003220', a);
  assert (j ->> 'recopiees')::int = (select count(*) from public.companies where is_active) - 1
    and (j -> 'retirees' -> 0 ->> 'pour_tout_le_chantier')::boolean, format('visa, P20 : %s', j);
  assert pg_temp.etape('00000000-0000-4000-8000-000000003220', array[a]) = 'nouveau', 'visa, P20 : à trier pour A';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003220', array[b]) = 'mis_de_cote'
    and pg_temp.etape('00000000-0000-4000-8000-000000003220', array[c]) = 'mis_de_cote', 'visa, P20 : toujours de côté pour B et C';
  assert pg_temp.etape('00000000-0000-4000-8000-000000003221', array[a]) = 'mis_de_cote', 'visa : P21 ne bouge pas';
  -- Le registre : le visa garde son nombre (n, 2 chantiers) ; restants passe à 1 (P20 n'est plus sous le visa pour toutes).
  assert (select n from public.triage_visas where id = v) = 2
    and (select count(*) from public.project_triage where liasse = v and decided_at = (select decided_at from public.triage_visas where id = v)) = 1,
    'visa : n inchangé, un chantier restant';
  assert not exists (select 1 from public.project_triage where project_id = '00000000-0000-4000-8000-000000003220'),
    'visa, P20 : pas de résumé tant que A n''a pas décidé';
  -- (« Annuler la liasse », undo_liasse, est retirée par 20261117560000 : son essai est parti avec elle.)

  -- Tout le chantier (P15 : ancien « garder » pour A, et sa ligne) : toutes les décisions retirées.
  j := public.tri_retirer_decision('00000000-0000-4000-8000-000000003215', null);
  assert jsonb_array_length(j -> 'retirees') = 2 and not exists (select 1 from public.project_company_triage
    where project_id = '00000000-0000-4000-8000-000000003215'), format('P15 : %s', j);
  assert pg_temp.etape('00000000-0000-4000-8000-000000003215', array[a]) = 'nouveau', 'P15 : à trier pour A';

  -- Refus : un envoi (P7, A), un devis (P12, A), un message commun (P10, A) : 55000 ; désactivée : 22023 ; introuvable : P0002.
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000003207', a);
    assert false, 'P7 : envoi';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000003212', a);
    assert false, 'P12 : devis';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000003210', null);
    assert false, 'P10 : message commun';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000003208', d);
    assert false, 'entreprise désactivée';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-0000000032ff', a);
    assert false, 'chantier introuvable';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
  begin
    perform public.tri_retirer_decision(null, a);
    assert false, 'sans chantier';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- Hors de l'équipe : refusé, rien d'écrit.
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000b003","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin
    perform public.tri_ecarter_sous_note('00000000-0000-4000-8000-0000000031c0', 3, md5(''));
    assert false, 'non membre : écarter';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.tri_compter_sous_note('00000000-0000-4000-8000-0000000031c0', 3);
    assert false, 'non membre : compter';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.tri_retirer_decision('00000000-0000-4000-8000-000000003208', '00000000-0000-4000-8000-0000000031a0');
    assert false, 'non membre : retirer';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

rollback;

\echo 'tout_montrer : tous les essais passent'
