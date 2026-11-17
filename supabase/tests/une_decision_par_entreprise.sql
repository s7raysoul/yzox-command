-- Essais de la migration 20261115150000 (une décision par entreprise) sur la base locale, sans rien y laisser : transaction
-- annulée, une seule photo de la base. Entreprises, comptes et chantiers factices « [Essai] », aux codes 9911, 9912 et 9913
-- qu'aucune vraie entreprise ni l'IA n'utilisent ; aucune vraie entreprise n'est touchée.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/une_decision_par_entreprise.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

-- La structure : table, règles d'accès, déclencheur, vue, droits, colonnes ajoutées en fin.
do $$
begin
  assert (select relrowsecurity from pg_class where oid = 'public.project_company_triage'::regclass), 'RLS de la table';
  assert not exists (
    select 1 from pg_policy p
    where p.polrelid = 'public.project_company_triage'::regclass
      and (p.polroles <> array['authenticated'::regrole]::oid[]
        or coalesce(pg_get_expr(p.polqual, p.polrelid), pg_get_expr(p.polwithcheck, p.polrelid)) not like '%is_team_member()%')
  ), 'règle de lecture : l''équipe connectée';
  assert exists (select 1 from pg_trigger where tgrelid = 'public.project_triage'::regclass and tgname = 'project_triage_recopie'),
    'déclencheur de recopie';
  assert (select reloptions @> array['security_invoker=true'] from pg_class where oid = 'public.tri_par_entreprise'::regclass),
    'tri_par_entreprise : security_invoker';
  assert not has_function_privilege('anon', 'public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb)', 'execute'), 'anon : tri_decider';
  assert not has_function_privilege('anon', 'public.tri_annuler_geste(uuid)', 'execute'), 'anon : tri_annuler_geste';
  assert not has_function_privilege('anon', 'public.tri_mettre_de_cote(text, uuid[], uuid[])', 'execute'), 'anon : tri_mettre_de_cote';
  -- Les fonctions internes ne s'appellent pas de l'extérieur, même par l'équipe ; les écritures, si.
  assert not has_function_privilege('authenticated', 'public.tri_recopier(public.project_triage, text)', 'execute'), 'équipe : tri_recopier';
  assert not has_function_privilege('authenticated', 'public.tri_resumer(uuid)', 'execute'), 'équipe : tri_resumer';
  assert not has_function_privilege('authenticated', 'public.tri_verrouiller(uuid[])', 'execute'), 'équipe : tri_verrouiller';
  assert not has_function_privilege('service_role', 'public.tri_resumer(uuid)', 'execute'), 'serveur : tri_resumer';
  -- Les écritures exigent un membre connecté : la clé de service n'y a pas droit.
  assert not has_function_privilege('service_role', 'public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb)', 'execute'), 'serveur : tri_decider';
  assert not has_function_privilege('service_role', 'public.tri_mettre_de_cote(text, uuid[], uuid[])', 'execute'), 'serveur : tri_mettre_de_cote';
  assert not has_function_privilege('service_role', 'public.tri_annuler_geste(uuid)', 'execute'), 'serveur : tri_annuler_geste';
  -- La table se lit par l'équipe, ne s'écrit pas directement ; rien pour les visiteurs, ni sur la table ni sur la vue.
  assert has_table_privilege('authenticated', 'public.project_company_triage', 'select'), 'équipe : lecture';
  assert not has_table_privilege('authenticated', 'public.project_company_triage', 'insert')
    and not has_table_privilege('authenticated', 'public.project_company_triage', 'update')
    and not has_table_privilege('authenticated', 'public.project_company_triage', 'delete'), 'équipe : aucune écriture directe';
  assert not has_table_privilege('anon', 'public.project_company_triage', 'select')
    and not has_table_privilege('anon', 'public.tri_par_entreprise', 'select'), 'visiteurs : rien';
  assert (select count(*) from pg_policy where polrelid = 'public.project_company_triage'::regclass) = 1, 'une seule règle : la lecture';
  -- Tour 3 : la clé de service non plus n'écrit pas directement ; l'origine n'a pas de valeur par défaut ; la vue de la file
  -- se lit seulement.
  assert not has_table_privilege('service_role', 'public.project_company_triage', 'insert')
    and not has_table_privilege('service_role', 'public.project_company_triage', 'update')
    and not has_table_privilege('service_role', 'public.project_company_triage', 'delete')
    and has_table_privilege('service_role', 'public.project_company_triage', 'select'), 'serveur : lecture seule';
  assert (select column_default is null from information_schema.columns
          where table_schema = 'public' and table_name = 'project_company_triage' and column_name = 'origine'), 'origine sans défaut';
  assert has_table_privilege('authenticated', 'public.tri_par_entreprise', 'select')
    and not has_table_privilege('authenticated', 'public.tri_par_entreprise', 'insert')
    and not has_table_privilege('authenticated', 'public.tri_par_entreprise', 'update')
    and not has_table_privilege('authenticated', 'public.tri_par_entreprise', 'delete')
    and not has_table_privilege('authenticated', 'public.tri_par_entreprise', 'truncate'), 'vue de la file : lecture seule';
  assert (select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
          where oid in ('public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb)'::regprocedure,
            'public.tri_mettre_de_cote(text, uuid[], uuid[])'::regprocedure, 'public.tri_annuler_geste(uuid)'::regprocedure)),
    'écritures : security definer, search_path vide';
  assert exists (select 1 from pg_trigger where tgrelid = 'public.project_triage'::regclass and tgname = 'project_triage_verrou'
                 and (tgtype & 2) = 2), 'verrou du chantier : déclencheur BEFORE';
  assert not has_function_privilege('anon', 'public.chantiers_rail(uuid[])', 'execute'), 'anon : chantiers_rail';
  assert has_function_privilege('authenticated', 'public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb)', 'execute'), 'équipe : tri_decider';
  -- Les colonnes d'avant gardent leur ordre ; deux s'ajoutent en fin.
  assert (select string_agg(x, ',' order by o) from unnest(
            (select proargnames from pg_proc where oid = 'public.chantiers_rail(uuid[])'::regprocedure)) with ordinality t(x, o) where o > 55)
    = 'message_client_devis,encore_a_trier,encore_a_trier_pour,note_tri,fin_proche,nouveau_du_matin',
    'chantiers_rail : colonnes ajoutées en fin (lot 11, puis lot 13)';
  -- La reprise : chaque décision de project_triage a sa ligne pour tout le chantier. Seulement sur les chantiers que le
  -- nouveau chemin n'a pas touchés (sans ligne d'entreprise) : ailleurs, project_triage est le résumé (tri_resumer),
  -- qui n'a pas de ligne pour tout le chantier ; l'essai ne dépend ainsi pas des décisions que d'autres essais posent.
  assert (select count(*) from public.project_triage t
          where not exists (select 1 from public.project_company_triage o where o.project_id = t.project_id and o.origine = 'entreprise'))
    = (select count(*) from public.project_company_triage w
       where w.company_id is null
         and not exists (select 1 from public.project_company_triage o where o.project_id = w.project_id and o.origine = 'entreprise')),
    'reprise : une ligne par décision';
end;
$$;

-- Comptes : deux membres de l'équipe et un utilisateur sans profil (non membre).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tri-1@exemple.local', '{"full_name":"[Essai] Membre un"}'),
  ('e5a40000-0000-4000-8000-00000000a002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tri-2@exemple.local', '{"full_name":"[Essai] Membre deux"}'),
  ('e5a40000-0000-4000-8000-00000000a003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tri-3@exemple.local', '{"full_name":"[Essai] Non membre"}'),
  -- 20261117110000 : seul un administrateur supprime une entreprise (M2).
  ('e5a40000-0000-4000-8000-00000000a006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tri-6@exemple.local', '{"full_name":"[Essai] Administrateur"}');
update public.profiles set role = 'membre' where id in ('e5a40000-0000-4000-8000-00000000a001', 'e5a40000-0000-4000-8000-00000000a002');
update public.profiles set role = 'admin' where id = 'e5a40000-0000-4000-8000-00000000a006';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000a003';

-- Entreprises : A (9911), B (9911, 9912), C (9913).
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000021a0', '[Essai] A', '{9911}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000021b0', '[Essai] B', '{9911,9912}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000021c0', '[Essai] C', '{9913}', '{VD}', true);

-- Chantiers : enquêtes du jour (créées maintenant, fin dans 20 jours), pertinentes pour A et B (9911), sauf T7 (9913 : C seule).
-- T8a et T8b sans personne à joindre (ni architecte ni adresse) : groupe du Tri « sans_contact ».
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref, x.archi,
  (now() at time zone 'Europe/Zurich')::date + 20
from (values
  ('00000000-0000-4000-8000-000000002201', 'T1 gardé pour A seule', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002202', 'T2 geste groupé annulé', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002203', 'T3 une entreprise changée', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002204', 'T4 ancien chemin', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002251', 'T5a reprise gardé', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002252', 'T5b reprise écarté', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002253', 'T5c reprise plus tard', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002206', 'T6 deux personnes', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002207', 'T7 entreprise désactivée', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000002281', 'T8a sans personne à joindre', null),
  ('00000000-0000-4000-8000-000000002282', 'T8b sans personne à joindre', null)
) as x(id, ref, archi);

insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit',
  case when p.id = '00000000-0000-4000-8000-000000002207' then '[{"cfc": "9913", "confidence": "haute"}]'::jsonb
    else '[{"cfc": "9911", "confidence": "haute"}]'::jsonb end,
  '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000022%';

-- Un brouillon de B sur T2 (écarter le met de côté, l'annulation le rend).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-0000000023d2', '00000000-0000-4000-8000-000000002202', '00000000-0000-4000-8000-0000000021b0',
   'prise_de_contact', 'brouillon', '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid');

-- Reprise : trois décisions de l'ancien chemin posées sans le déclencheur (comme avant la migration), puis reprises comme
-- le fait la migration.
select set_config('erigo.tri_resume', 'on', true);
insert into public.project_triage (project_id, decision, company_ids, reason, snooze_until) values
  ('00000000-0000-4000-8000-000000002251', 'garder', '{00000000-0000-4000-8000-0000000021a0}', null, null),
  ('00000000-0000-4000-8000-000000002252', 'ecarter', '{00000000-0000-4000-8000-0000000021a0,00000000-0000-4000-8000-0000000021b0}', 'trop_loin', null),
  ('00000000-0000-4000-8000-000000002253', 'plus_tard', '{00000000-0000-4000-8000-0000000021a0,00000000-0000-4000-8000-0000000021b0}', null,
   (now() at time zone 'Europe/Zurich')::date + 30);
select set_config('erigo.tri_resume', 'off', true);
do $$
begin
  assert not exists (select 1 from public.project_company_triage where project_id::text like '00000000-0000-4000-8000-00000000225%'),
    'résumé : pas recopié';
end;
$$;
select public.tri_recopier(t, 'reprise') from public.project_triage t where t.project_id::text like '00000000-0000-4000-8000-00000000225%';

-- Lecture courte : l'étape (ou l'état hors du rail) d'un chantier pour un choix d'entreprises.
create function pg_temp.etape(p uuid, sel uuid[]) returns text language sql as $f$
  select coalesce(r.etape, r.hors_rail) from public.chantiers_rail(sel) r where r.project_id = p
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  t5a constant uuid := '00000000-0000-4000-8000-000000002251';
  t5b constant uuid := '00000000-0000-4000-8000-000000002252';
  t5c constant uuid := '00000000-0000-4000-8000-000000002253';
  r jsonb;
begin
  -- Reprise des trois sortes de décisions : l'écran d'avant, entreprise par entreprise.
  assert (select count(*) from public.project_company_triage where project_id = t5a) = 2, 'reprise gardé : pour tout le chantier et pour A';
  assert (select bool_and(origine = 'reprise') from public.project_company_triage where project_id in (t5a, t5b, t5c)), 'marque reprise';
  assert pg_temp.etape(t5a, array[a]) = 'garde', 'reprise gardé : Gardé pour A';
  -- Lot 13 (relecture, point 3) : l'ancien « garder » pour A seule ne cache pas le chantier à B, qui l'a à trier.
  assert pg_temp.etape(t5a, array[b]) = 'nouveau', 'reprise gardé : B non retenue, à trier';
  assert pg_temp.etape(t5a, null) = 'garde', 'reprise gardé : Gardé pour toutes';
  assert pg_temp.etape(t5b, array[a]) = 'ecarte' and pg_temp.etape(t5b, array[b]) = 'ecarte', 'reprise écarté : pour A et B';
  assert pg_temp.etape(t5c, array[a]) = 'plus_tard' and pg_temp.etape(t5c, array[b]) = 'plus_tard', 'reprise plus tard : pour A et B';
  assert not exists (select 1 from public.tri_par_entreprise where project_id in (t5a, t5b, t5c)), 'reprise : plus dans la file';
  -- Une décision reprise s'annule par l'ancien chemin.
  begin
    perform public.tri_annuler_geste((select geste from public.project_company_triage where project_id = t5b));
    assert false, 'annuler une décision reprise : refusé';
  exception when invalid_parameter_value then null;
  end;

  -- Les refus.
  begin
    perform public.tri_decider(t5b, array[a], 'ecarter');
    assert false, 'écarter sans motif';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_decider(t5b, array[a], 'plus_tard', null, null, (now() at time zone 'Europe/Zurich')::date);
    assert false, 'plus tard aujourd''hui';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_decider(t5b, array[a], 'garder', 'trop_loin');
    assert false, 'garder avec un motif';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_decider(t5b, '{}', 'garder');
    assert false, 'garder sans entreprise';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.tri_decider(t5b, array['00000000-0000-4000-8000-0000000021ff'::uuid], 'garder');
    assert false, 'entreprise inconnue';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
end;
$$;

-- 1. Garder pour A seule : le chantier reste à trier pour B.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  t1 constant uuid := '00000000-0000-4000-8000-000000002201';
  r jsonb;
  ligne jsonb;
begin
  assert pg_temp.etape(t1, array[a]) = 'nouveau' and pg_temp.etape(t1, array[b]) = 'nouveau', 'T1 : Nouveau pour A et B';
  r := public.tri_decider(t1, array[a], 'garder');
  assert jsonb_array_length(r -> 'lignes') = 1 and r -> 'lignes' -> 0 ->> 'avant' is null, 'T1 : une ligne, sans décision d''avant';
  assert pg_temp.etape(t1, array[a]) = 'garde', 'T1 : Gardé pour A';
  assert pg_temp.etape(t1, array[b]) = 'nouveau', 'T1 : encore Nouveau pour B';
  assert (select 'a_trier' = any (x.listes) from public.chantiers_rail(array[b]) x where x.project_id = t1), 'T1 : à trier pour B';
  assert exists (select 1 from public.tri_par_entreprise where project_id = t1 and company_id = b), 'T1 : dans la file de B';
  assert not exists (select 1 from public.tri_par_entreprise where project_id = t1 and company_id = a), 'T1 : plus dans la file de A';
  -- Avec toutes : l'étape la plus avancée, et « encore à trier pour B » (lot 13 : et pour toute autre entreprise active qui
  -- n'en a rien décidé, quelle que soit sa note ; jamais pour A).
  assert (select x.etape = 'garde' and x.encore_a_trier and x.encore_a_trier_pour @> array[b] and not (a = any (x.encore_a_trier_pour))
          from public.chantiers_rail() x where x.project_id = t1), 'T1 : Gardé pour toutes, encore à trier pour B';
  assert (select x.encore_a_trier_pour = '{}' from public.chantiers_rail(array[a]) x where x.project_id = t1), 'T1 : rien de plus avec A seule';
  assert exists (select 1 from jsonb_array_elements(public.chantiers_page(null, 'encore_a_trier', 500, 0) -> 'lignes') l
                 where l ->> 'project_id' = t1::text), 'T1 : dans la liste encore_a_trier';
  -- Chaque entreprise du chantier porte sa décision.
  select l into ligne from jsonb_array_elements(public.chantiers_page(null, 'garde', 500, 0) -> 'lignes') l where l ->> 'project_id' = t1::text;
  assert (select e ->> 'decision' from jsonb_array_elements(ligne -> 'entreprises_chantier') e where e ->> 'id' = a::text) = 'garder',
    'T1 : décision de A';
  assert (select e ->> 'decision' from jsonb_array_elements(ligne -> 'entreprises_chantier') e where e ->> 'id' = b::text) is null,
    'T1 : B sans décision';
  -- Le résumé que lit l'ancien chemin.
  assert (select decision = 'garder' and company_ids = array[a] and undo is null from public.project_triage where project_id = t1),
    'T1 : résumé « garder » pour A';
end;
$$;

-- 2. Geste groupé, puis annulation entière (brouillon mis de côté puis rendu).
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  t2 constant uuid := '00000000-0000-4000-8000-000000002202';
  r jsonb;
  u jsonb;
begin
  r := public.tri_decider(t2, array[b, a, a], 'ecarter', 'trop_loin', '  [Essai] trop loin  ');
  assert jsonb_array_length(r -> 'lignes') = 2, 'T2 : deux lignes, doublon retiré';
  assert (select count(distinct geste) = 1 and min(geste_n) = 2 from public.project_company_triage where project_id = t2), 'T2 : un seul geste';
  assert (select note from public.project_company_triage where project_id = t2 and company_id = a) = '[Essai] trop loin', 'T2 : précision';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000023d2') = 'ignore', 'T2 : brouillon de B mis de côté';
  assert pg_temp.etape(t2, array[a]) = 'ecarte' and pg_temp.etape(t2, array[b]) = 'ecarte' and pg_temp.etape(t2, array[a, b]) = 'ecarte', 'T2 : écarté';
  -- A et B ont écarté, les autres entreprises actives n'ont rien décidé : pas de résumé « écarter » (20261115260000).
  assert not exists (select 1 from public.project_triage where project_id = t2), 'T2 : pas de résumé, à trier pour les autres';
  u := public.tri_annuler_geste((r ->> 'geste')::uuid);
  assert (u ->> 'n')::int = 2 and (u ->> 'deja')::int = 0 and (u ->> 'brouillons_rendus')::int = 1, 'T2 : tout le geste annulé';
  assert not exists (select 1 from public.project_company_triage where project_id = t2), 'T2 : plus aucune ligne';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000023d2') = 'brouillon', 'T2 : brouillon rendu';
  -- Lot 13 : le brouillon rendu de B ne garde pas le chantier (Gardé seulement par décision) : B le retrouve à trier.
  assert pg_temp.etape(t2, array[a]) = 'nouveau' and pg_temp.etape(t2, array[b]) = 'nouveau', 'T2 : revenu, à trier pour A et B';
  assert not exists (select 1 from public.project_triage where project_id = t2), 'T2 : résumé retiré';
  begin
    perform public.tri_annuler_geste((r ->> 'geste')::uuid);
    assert false, 'T2 : annuler deux fois';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
end;
$$;

-- 3. Changer la décision d'une seule entreprise ; annuler le premier geste ne touche pas la ligne changée depuis.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  t3 constant uuid := '00000000-0000-4000-8000-000000002203';
  g1 jsonb;
  g2 jsonb;
  u jsonb;
begin
  g1 := public.tri_decider(t3, array[a, b], 'plus_tard', null, null, (now() at time zone 'Europe/Zurich')::date + 10);
  -- A et B reportent, les autres entreprises actives n'ont rien décidé : pas de résumé (20261115260000).
  assert not exists (select 1 from public.project_triage where project_id = t3), 'T3 : pas de résumé, à trier pour les autres';
  g2 := public.tri_decider(t3, array[b], 'garder');
  assert (g2 -> 'lignes' -> 0 -> 'avant' ->> 'decision') = 'plus_tard', 'T3 : la décision d''avant de B est rendue';
  assert pg_temp.etape(t3, array[a]) = 'plus_tard' and pg_temp.etape(t3, array[b]) = 'garde', 'T3 : A reportée, B gardée';
  assert (select decision = 'garder' and company_ids = array[b] from public.project_triage where project_id = t3), 'T3 : résumé « garder » pour B';
  u := public.tri_annuler_geste((g1 ->> 'geste')::uuid);
  assert (u ->> 'n')::int = 1 and (u ->> 'deja')::int = 1, 'T3 : seule la ligne de A était encore à ce geste';
  assert pg_temp.etape(t3, array[a]) = 'nouveau' and pg_temp.etape(t3, array[b]) = 'garde', 'T3 : A à trier, B gardée';
  u := public.tri_annuler_geste((g2 ->> 'geste')::uuid);
  assert pg_temp.etape(t3, array[b]) = 'plus_tard', 'T3 : annuler le changement rend à B sa décision d''avant';
  assert (select geste from public.project_company_triage where project_id = t3 and company_id = b) = (g1 ->> 'geste')::uuid,
    'T3 : avec son geste d''avant';
  -- A à trier, B reportée : le résumé n'a plus de ligne (A n'a pas décidé).
  assert not exists (select 1 from public.project_triage where project_id = t3), 'T3 : pas de résumé tant que A n''a pas décidé';
end;
$$;

-- 4. Ancien chemin (code v3.5 et refonte-v4) : insertion, modification, modification de la seule annulation, effacement.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  t1 constant uuid := '00000000-0000-4000-8000-000000002201';
  t4 constant uuid := '00000000-0000-4000-8000-000000002204';
  v_id uuid;
  v_maj timestamptz;
begin
  insert into public.project_triage (project_id, decision, company_ids, reason) values (t4, 'ecarter', array[a, b], 'carnet_plein');
  assert (select count(*) = 1 and bool_and(company_id is null and origine = 'ancien_tri' and decision = 'ecarter' and reason = 'carnet_plein')
          from public.project_company_triage where project_id = t4), 'T4 : insertion recopiée pour tout le chantier';
  assert pg_temp.etape(t4, array[a]) = 'ecarte' and pg_temp.etape(t4, array[b]) = 'ecarte', 'T4 : écarté pour A et B';
  update public.project_triage set decision = 'garder', company_ids = array[b], reason = null, decided_at = now() - interval '1 minute'
  where project_id = t4;
  assert (select count(*) from public.project_company_triage where project_id = t4) = 2, 'T4 : modification recopiée (gardé pour B)';
  assert pg_temp.etape(t4, array[b]) = 'garde' and pg_temp.etape(t4, array[a]) = 'nouveau', 'T4 : gardé pour B, A non retenue, à trier';
  select id, updated_at into v_id, v_maj from public.project_company_triage where project_id = t4 and company_id = b;
  update public.project_triage set undo = '{"projectId": "[Essai]"}' where project_id = t4;
  assert (select id = v_id and updated_at = v_maj from public.project_company_triage where project_id = t4 and company_id = b),
    'T4 : l''annulation enregistrée seule ne change rien';
  delete from public.project_triage where project_id = t4;
  assert not exists (select 1 from public.project_company_triage where project_id = t4), 'T4 : effacement recopié';
  assert pg_temp.etape(t4, array[a]) = 'nouveau' and pg_temp.etape(t4, array[b]) = 'nouveau', 'T4 : de nouveau à trier';
  -- L'ancien chemin décide pour tout le chantier : il remplace les lignes d'entreprise (T1 gardé pour A seule).
  insert into public.project_triage (project_id, decision, company_ids, reason) values (t1, 'ecarter', '{}', 'autre')
  on conflict (project_id) do update set decision = excluded.decision, company_ids = excluded.company_ids, reason = excluded.reason,
    decided_at = now() - interval '2 minutes';
  assert (select count(*) = 1 and bool_and(company_id is null) from public.project_company_triage where project_id = t1),
    'T1 : l''ancien chemin remplace les lignes d''entreprise';
  assert pg_temp.etape(t1, array[a]) = 'ecarte' and pg_temp.etape(t1, array[b]) = 'ecarte', 'T1 : écarté pour A et B';
  -- Remis tel qu'à l'étape 1 pour la suite.
  delete from public.project_triage where project_id = t1;
  perform public.tri_decider(t1, array[a], 'garder');
end;
$$;

-- 5. Deux personnes décident pour deux entreprises du même chantier sans s'écraser.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  t6 constant uuid := '00000000-0000-4000-8000-000000002206';
begin
  perform public.tri_decider(t6, array[a], 'garder');
end;
$$;

select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a002","role":"authenticated"}', true);

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  t6 constant uuid := '00000000-0000-4000-8000-000000002206';
  r jsonb;
begin
  r := public.tri_decider(t6, array[b], 'ecarter', 'carnet_plein');
  assert (select decided_by from public.project_company_triage where project_id = t6 and company_id = a) = 'e5a40000-0000-4000-8000-00000000a001',
    'T6 : la décision de A reste celle du premier membre';
  assert (select decided_by from public.project_company_triage where project_id = t6 and company_id = b) = 'e5a40000-0000-4000-8000-00000000a002',
    'T6 : celle de B, du second';
  assert pg_temp.etape(t6, array[a]) = 'garde' and pg_temp.etape(t6, array[b]) = 'ecarte', 'T6 : chacune la sienne';
  assert (select decision = 'garder' and company_ids = array[a] from public.project_triage where project_id = t6), 'T6 : résumé « garder » pour A';
  -- Le second annule son geste : la décision du premier ne bouge pas.
  perform public.tri_annuler_geste((r ->> 'geste')::uuid);
  assert pg_temp.etape(t6, array[a]) = 'garde' and pg_temp.etape(t6, array[b]) = 'nouveau', 'T6 : l''annulation de B laisse A';
end;
$$;

-- 6. Mise de côté en bloc, pour une entreprise puis pour toutes.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  t8a constant uuid := '00000000-0000-4000-8000-000000002281';
  t8b constant uuid := '00000000-0000-4000-8000-000000002282';
  sel uuid[];
  v1 jsonb;
  v2 jsonb;
begin
  -- Lot 13 : le rail ne montre plus de groupe à mettre de côté ; les paires que la mise de côté (ancien écran) vise encore
  -- sont Nouveau, à trier comme les autres.
  foreach sel slice 1 in array array[array[a, b], array[a, a], array[b, b]] loop
    assert not exists (select 1 from public.chantiers_rail(sel) x where x.hors_rail = 'en_bloc'), format('plus de groupe (%s)', sel);
    assert not exists (select 1 from public.tri_par_entreprise f
         where f.liasse_regle in ('autre_metier', 'sans_contact') and f.company_id = any (sel)
           and f.project_id::text like '00000000-0000-4000-8000-0000000022%'
           and pg_temp.etape(f.project_id, array[f.company_id]) is distinct from 'nouveau'), format('cibles : Nouveau (%s)', sel);
  end loop;
  assert pg_temp.etape(t8a, array[a]) = 'nouveau' and pg_temp.etape(t8b, array[b]) = 'nouveau', 'T8 : à trier';

  v1 := public.tri_mettre_de_cote('sans_contact', array[t8a], array[a]);
  assert (v1 ->> 'n')::int = 1 and (v1 ->> 'lignes')::int = 1 and (v1 ->> 'ignores')::int = 0, 'T8a : pour A seule';
  assert (select n = 1 and regle = 'sans_contact' from public.triage_visas where id = (v1 ->> 'liasse')::uuid), 'T8a : visa';
  assert (select decision = 'plus_tard' and snooze_until = (now() at time zone 'Europe/Zurich')::date + 80 and snooze_until_permit
            and liasse = (v1 ->> 'liasse')::uuid
          from public.project_company_triage where project_id = t8a and company_id = a), 'T8a : reporté comme decide_liasse';
  assert pg_temp.etape(t8a, array[a]) = 'mis_de_cote' and pg_temp.etape(t8a, array[b]) = 'nouveau', 'T8a : mis de côté pour A, pas pour B';
  assert not exists (select 1 from public.project_triage where project_id = t8a), 'T8a : pas de résumé, B n''a pas décidé';

  v2 := public.tri_mettre_de_cote('sans_contact', array[t8a, t8b, '00000000-0000-4000-8000-000000002201']);
  assert (v2 ->> 'n')::int = 2 and (v2 ->> 'lignes')::int = 3 and (v2 ->> 'ignores')::int = 1, 'T8 : pour toutes, T1 laissé';
  assert pg_temp.etape(t8b, array[a, b]) = 'mis_de_cote' and pg_temp.etape(t8a, array[a, b]) = 'mis_de_cote', 'T8 : mis de côté pour A et B';
  -- Mis de côté pour A et B seulement : à trier pour les autres entreprises actives, pas de résumé (20261115260000).
  assert not exists (select 1 from public.project_triage where project_id in (t8a, t8b)), 'T8 : pas de résumé, à trier pour les autres';
  perform public.tri_annuler_geste((v2 ->> 'liasse')::uuid);
  assert (select annule_at is not null from public.triage_visas where id = (v2 ->> 'liasse')::uuid), 'T8 : visa annulé';
  assert pg_temp.etape(t8a, array[a]) = 'mis_de_cote' and pg_temp.etape(t8a, array[b]) = 'nouveau'
    and pg_temp.etape(t8b, array[a]) = 'nouveau', 'T8 : annulé, la mise de côté pour A seule reste';
end;
$$;

-- 7. Entreprise désactivée : ses lignes restent, rien n'est à faire pour elle, plus de nouvelle décision.
reset role;
update public.companies set is_active = true where id = '00000000-0000-4000-8000-0000000021c0';
set local role authenticated;
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000021c0';
  t7 constant uuid := '00000000-0000-4000-8000-000000002207';
begin
  perform public.tri_decider(t7, array[c], 'garder');
  assert pg_temp.etape(t7, array[c]) = 'garde', 'T7 : Gardé pour C';
end;
$$;
reset role;
update public.companies set is_active = false where id = '00000000-0000-4000-8000-0000000021c0';
set local role authenticated;
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000021c0';
  t7 constant uuid := '00000000-0000-4000-8000-000000002207';
begin
  assert exists (select 1 from public.project_company_triage where project_id = t7 and company_id = c), 'T7 : la ligne de C reste';
  assert not exists (select 1 from public.chantiers_rail(array[c]) x where x.project_id = t7)
    and not exists (select 1 from public.chantiers_rail() x where x.project_id = t7 and c = any (x.company_ids)), 'T7 : rien à faire pour C désactivée';
  assert not exists (select 1 from public.tri_par_entreprise where company_id = c), 'T7 : C hors de la file';
  begin
    perform public.tri_decider(t7, array[c], 'ecarter', 'autre');
    assert false, 'T7 : décider pour une entreprise désactivée';
  exception when invalid_parameter_value then null;
  end;
end;
$$;

-- 6 bis. Défauts relevés à la relecture : la ligne « garder » pour tout le chantier porte ses entreprises cochées ; le résumé
-- se compare en entier ; undo_liasse d'un visa du nouveau chemin ; geste redemandé ; décision d'avant pour tout le chantier.
reset role;
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000021d0', '[Essai] D', '{9911}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref, 'Bureau Essai SA',
  (now() at time zone 'Europe/Zurich')::date + 20
from (values
  ('00000000-0000-4000-8000-000000002291', 'R1 gardé pour D, D supprimée'),
  ('00000000-0000-4000-8000-000000002292', 'R2 gardé pour A, puis A écarte'),
  ('00000000-0000-4000-8000-000000002293', 'R3 écarté, puis A reporte'),
  ('00000000-0000-4000-8000-000000002294', 'R4 geste redemandé'),
  ('00000000-0000-4000-8000-000000002295', 'R5 sans personne à joindre, ancien Annuler')
) as x(id, ref);
update public.projects set architect = null where id = '00000000-0000-4000-8000-000000002295';
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9911", "confidence": "haute"}]'::jsonb, '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-00000000229%';
-- Ancien chemin : R1 gardé pour D seule (A et B non retenues), R2 gardé pour A seule, R3 écarté.
insert into public.project_triage (project_id, decision, company_ids, reason) values
  ('00000000-0000-4000-8000-000000002291', 'garder', '{00000000-0000-4000-8000-0000000021d0}', null),
  ('00000000-0000-4000-8000-000000002292', 'garder', '{00000000-0000-4000-8000-0000000021a0}', null),
  ('00000000-0000-4000-8000-000000002293', 'ecarter', '{00000000-0000-4000-8000-0000000021a0,00000000-0000-4000-8000-0000000021b0}', 'trop_loin');
do $$
begin
  assert (select cochees = array['00000000-0000-4000-8000-0000000021d0'::uuid] from public.project_company_triage
          where project_id = '00000000-0000-4000-8000-000000002291' and company_id is null), 'R1 : la ligne pour tout le chantier porte D';
  assert pg_temp.etape('00000000-0000-4000-8000-000000002291', array['00000000-0000-4000-8000-0000000021d0'::uuid]) = 'garde', 'R1 : Gardé pour D';
  assert pg_temp.etape('00000000-0000-4000-8000-000000002291', array['00000000-0000-4000-8000-0000000021a0'::uuid]) = 'nouveau', 'R1 : A non retenue, à trier';
end;
$$;
-- D supprimée (comme entreprises/actions.ts) : sa ligne part en cascade ; R1 n'est Gardé pour personne d'autre.
delete from public.companies where id = '00000000-0000-4000-8000-0000000021d0';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  r1 constant uuid := '00000000-0000-4000-8000-000000002291';
  r2 constant uuid := '00000000-0000-4000-8000-000000002292';
  r3 constant uuid := '00000000-0000-4000-8000-000000002293';
  r4 constant uuid := '00000000-0000-4000-8000-000000002294';
  r5 constant uuid := '00000000-0000-4000-8000-000000002295';
  g jsonb;
  g2 jsonb;
  v jsonb;
  u jsonb;
  ligne jsonb;
begin
  -- Lot 13 (relecture, point 3) : gardé pour personne, à trier pour les entreprises actives.
  assert pg_temp.etape(r1, array[a]) = 'nouveau' and pg_temp.etape(r1, array[b]) = 'nouveau' and pg_temp.etape(r1, null) = 'nouveau',
    'R1 : entreprise cochée supprimée, Gardé pour personne, à trier pour A et B';
  assert not exists (select 1 from public.tri_par_entreprise where project_id = r1), 'R1 : à trier pour personne';

  -- R2 : gardé pour A par l'ancien chemin, puis A écarte : B reste non retenue, le résumé suit.
  g := public.tri_decider(r2, array[a], 'ecarter', 'trop_loin');
  assert (g -> 'lignes' -> 0 -> 'avant' ->> 'pour') = 'entreprise' and (g -> 'lignes' -> 0 -> 'avant' ->> 'decision') = 'garder',
    'R2 : décision d''avant de A';
  assert pg_temp.etape(r2, array[a]) = 'ecarte' and pg_temp.etape(r2, array[b]) = 'nouveau', 'R2 : A écarté, B toujours non retenue, à trier';
  assert (select decision = 'ecarter' and company_ids = array[a] and reason = 'trop_loin' from public.project_triage where project_id = r2),
    'R2 : résumé « écarter » pour A, plus « garder »';
  g2 := public.tri_decider(r2, array[b], 'garder');
  assert (g2 -> 'lignes' -> 0 -> 'avant' ->> 'pour') = 'chantier' and (g2 -> 'lignes' -> 0 -> 'avant' ->> 'decision') = 'non_retenue',
    'R2 : avant de B, non retenue pour tout le chantier';
  assert (select decision = 'garder' and company_ids = array[b] from public.project_triage where project_id = r2), 'R2 : résumé « garder » pour B';
  select l into ligne from jsonb_array_elements(public.chantiers_page(null, 'garde', 500, 0) -> 'lignes') l where l ->> 'project_id' = r2::text;
  assert (select e ->> 'decision' from jsonb_array_elements(ligne -> 'entreprises_chantier') e where e ->> 'id' = a::text) = 'ecarter'
    and (select e ->> 'decision' from jsonb_array_elements(ligne -> 'entreprises_chantier') e where e ->> 'id' = b::text) = 'garder',
    'R2 : chaque entreprise porte la sienne';

  -- R3 : écarté par l'ancien chemin, puis A reporte : le résumé passe à « plus tard ».
  g := public.tri_decider(r3, array[a], 'plus_tard', null, null, (now() at time zone 'Europe/Zurich')::date + 3);
  assert (g -> 'lignes' -> 0 -> 'avant' ->> 'pour') = 'chantier' and (g -> 'lignes' -> 0 -> 'avant' ->> 'decision') = 'ecarter',
    'R3 : décision d''avant pour tout le chantier rendue';
  assert (select decision = 'plus_tard' and snooze_until = (now() at time zone 'Europe/Zurich')::date + 3 from public.project_triage
          where project_id = r3), 'R3 : résumé « plus tard », plus « écarté »';
  assert pg_temp.etape(r3, array[a]) = 'plus_tard' and pg_temp.etape(r3, array[b]) = 'ecarte', 'R3 : A reportée, B écartée';
  perform public.tri_annuler_geste((g ->> 'geste')::uuid);
  assert (select decision = 'ecarter' and reason = 'trop_loin' from public.project_triage where project_id = r3), 'R3 : annulé, résumé écarté';

  -- R4 : le même geste redemandé à la suite : même geste, rien de réécrit, une seule annulation.
  g := public.tri_decider(r4, array[a, b], 'ecarter', 'autre', 'x');
  g2 := public.tri_decider(r4, array[b, a], 'ecarter', 'autre', ' x ');
  assert g2 ->> 'geste' = g ->> 'geste' and (g2 ->> 'inchange')::boolean and not (g ->> 'inchange')::boolean, 'R4 : même geste';
  assert (select count(*) from public.project_company_triage where project_id = r4) = 2, 'R4 : deux lignes';
  g2 := public.tri_decider(r4, array[a], 'ecarter', 'autre', 'x');
  assert g2 ->> 'geste' <> g ->> 'geste', 'R4 : une seule entreprise, c''est un autre geste';
  perform public.tri_annuler_geste((g2 ->> 'geste')::uuid);
  u := public.tri_annuler_geste((g ->> 'geste')::uuid);
  assert (u ->> 'n')::int = 2 and not exists (select 1 from public.project_company_triage where project_id = r4), 'R4 : annulé en entier';

  -- R5 : visa du nouveau chemin annulé par l'ancien « Annuler » (undo_liasse) : rendu par tri_annuler_geste, les autres
  -- décisions par entreprise du chantier restent.
  perform public.tri_decider(r5, array[b], 'garder');
  v := public.tri_mettre_de_cote('sans_contact', array[r5], array[a]);
  assert pg_temp.etape(r5, array[a]) = 'mis_de_cote', 'R5 : mis de côté pour A';
  u := public.undo_liasse((v ->> 'liasse')::uuid);
  assert (u ->> 'n')::int = 1 and (u ->> 'deja')::int = 0, 'R5 : undo_liasse compte le chantier';
  assert pg_temp.etape(r5, array[a]) = 'nouveau' and pg_temp.etape(r5, array[b]) = 'garde', 'R5 : A revenue, B toujours gardée';
  assert (select annule_at is not null from public.triage_visas where id = (v ->> 'liasse')::uuid), 'R5 : visa annulé';
  begin
    perform public.tri_mettre_de_cote('sans_contact', array[r5], array['00000000-0000-4000-8000-0000000021ff'::uuid]);
    assert false, 'tri_mettre_de_cote : entreprise inconnue';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
  -- Un membre n'appelle pas les fonctions internes.
  begin
    perform public.tri_resumer(r5);
    assert false, 'tri_resumer appelée par un membre';
  exception when insufficient_privilege then null;
  end;
end;
$$;

-- 6 ter. Tour 2 de la relecture : visa mélangé (S3), effacement de l'ancien chemin refusé (S2), écriture directe refusée et
-- suppression d'une entreprise en cascade (M2), clé de service (M1), « garder » sans entreprise cochée et entreprise peu
-- pertinente (M3).
reset role;
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000021e0', '[Essai] E peu pertinente', '{9914}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000021f0', '[Essai] F à supprimer', '{9911}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref, x.archi,
  (now() at time zone 'Europe/Zurich')::date + 20
from (values
  ('00000000-0000-4000-8000-0000000022a1', 'Q1 visa puis ancien Tri', null),
  ('00000000-0000-4000-8000-0000000022a2', 'Q2 visa', null),
  ('00000000-0000-4000-8000-0000000022a3', 'Q3 gardé sans entreprise cochée', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-0000000022a4', 'Q4 gardé pour F, F supprimée', 'Bureau Essai SA')
) as x(id, ref, archi);
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit',
  case when p.id = '00000000-0000-4000-8000-0000000022a3'
    then '[{"cfc": "9911", "confidence": "haute"}, {"cfc": "9914", "confidence": "basse"}]'::jsonb
    else '[{"cfc": "9911", "confidence": "haute"}]'::jsonb end, '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000022a%';
insert into public.project_triage (project_id, decision, company_ids) values ('00000000-0000-4000-8000-0000000022a3', 'garder', '{}');
-- S3 se joue entre A et B seules : les autres entreprises actives sont désactivées le temps de ce bloc (depuis
-- 20261115260000, le résumé ne porte le visa que si toutes les entreprises actives sont mises de côté).
reset role;
create temp table t_s3_actives on commit drop as
  select id from public.companies where is_active and id not in ('00000000-0000-4000-8000-0000000021a0', '00000000-0000-4000-8000-0000000021b0');
update public.companies set is_active = false where id in (select id from t_s3_actives);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  e constant uuid := '00000000-0000-4000-8000-0000000021e0';
  f constant uuid := '00000000-0000-4000-8000-0000000021f0';
  q1 constant uuid := '00000000-0000-4000-8000-0000000022a1';
  q2 constant uuid := '00000000-0000-4000-8000-0000000022a2';
  q3 constant uuid := '00000000-0000-4000-8000-0000000022a3';
  q4 constant uuid := '00000000-0000-4000-8000-0000000022a4';
  v jsonb;
  u jsonb;
  resume public.project_triage;
  ligne jsonb;
begin
  -- S3 : visa V sur Q1 et Q2 ; l'ancien Tri garde Q1 puis « Annuler » remet la ligne d'avant (le résumé, qui porte V).
  v := public.tri_mettre_de_cote('sans_contact', array[q1, q2]);
  assert (v ->> 'n')::int = 2, 'S3 : visa sur Q1 et Q2';
  select * into resume from public.project_triage where project_id = q1;
  assert resume.liasse = (v ->> 'liasse')::uuid, 'S3 : le résumé de Q1 porte le visa';
  insert into public.project_triage (project_id, decision, company_ids, decided_at) values (q1, 'garder', array[a], now() - interval '1 minute')
  on conflict (project_id) do update set decision = excluded.decision, company_ids = excluded.company_ids, reason = null,
    snooze_until = null, snooze_until_permit = false, liasse = null, liasse_regle = null, decided_at = excluded.decided_at;
  update public.project_triage set decision = resume.decision, company_ids = resume.company_ids, reason = resume.reason,
    snooze_until = resume.snooze_until, snooze_until_permit = resume.snooze_until_permit, liasse = resume.liasse,
    liasse_regle = resume.liasse_regle, decided_at = resume.decided_at
  where project_id = q1;
  assert (select origine = 'ancien_tri' and geste = (v ->> 'liasse')::uuid from public.project_company_triage
          where project_id = q1 and company_id is null), 'S3 : Q1 revenu par l''ancien chemin, au geste du visa';
  u := public.undo_liasse((v ->> 'liasse')::uuid);
  assert (u ->> 'n')::int = 2 and (u ->> 'deja')::int = 0, format('S3 : undo_liasse rend les deux chantiers (%s)', u);
  assert pg_temp.etape(q1, array[a]) = 'nouveau' and pg_temp.etape(q2, array[a]) = 'nouveau'
    and pg_temp.etape(q2, array[b]) = 'nouveau', 'S3 : Q1 et Q2 de nouveau à trier';
  assert not exists (select 1 from public.project_company_triage where project_id in (q1, q2)), 'S3 : plus aucune ligne';

end;
$$;
reset role;
update public.companies set is_active = true where id in (select id from t_s3_actives);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  e constant uuid := '00000000-0000-4000-8000-0000000021e0';
  f constant uuid := '00000000-0000-4000-8000-0000000021f0';
  q1 constant uuid := '00000000-0000-4000-8000-0000000022a1';
  q2 constant uuid := '00000000-0000-4000-8000-0000000022a2';
  q3 constant uuid := '00000000-0000-4000-8000-0000000022a3';
  q4 constant uuid := '00000000-0000-4000-8000-0000000022a4';
  v jsonb;
  u jsonb;
  resume public.project_triage;
  ligne jsonb;
begin
  -- S2 : l'ancien chemin n'efface pas la ligne d'un chantier qui a des décisions par entreprise.
  perform public.tri_decider(q2, array[a], 'garder');
  begin
    delete from public.project_triage where project_id = q2;
    assert false, 'S2 : effacement par l''ancien chemin refusé';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'Ce chantier a des décisions prises pour une seule entreprise : annulez-les d''abord.', 'S2 : message lisible';
  end;
  assert pg_temp.etape(q2, array[a]) = 'garde', 'S2 : la décision de A reste';

  -- M2 : aucune écriture directe dans la table, même par un membre.
  begin
    insert into public.project_company_triage (project_id, company_id, decision, geste) values (q2, b, 'garder', gen_random_uuid());
    assert false, 'M2 : insertion directe refusée';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.project_company_triage set decision = 'ecarter', reason = 'autre' where project_id = q2;
    assert false, 'M2 : modification directe refusée';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.project_company_triage where project_id = q2;
    assert false, 'M2 : effacement direct refusé';
  exception when insufficient_privilege then null;
  end;

  -- M2 : une entreprise supprimée par l'équipe (comme entreprises/actions.ts ; un administrateur depuis 20261117110000)
  -- emporte ses lignes en cascade, résumé compris s'il ne porte qu'elle ; le chantier n'est gardé pour personne d'autre.
  perform public.tri_decider(q4, array[f], 'garder');
  delete from public.companies where id = f;
  assert exists (select 1 from public.companies where id = f), 'M2 : un membre ne supprime pas l''entreprise';
  perform set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a006","role":"authenticated"}', true);
  delete from public.companies where id = f;
  perform set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);
  assert not exists (select 1 from public.project_company_triage where company_id = f), 'M2 : lignes de F parties en cascade';
  assert pg_temp.etape(q4, array[a]) = 'nouveau', 'M2 : Q4 de nouveau à trier pour A (F n''était qu''une décision à elle)';

  -- M3 : « garder » sans entreprise cochée (ancien chemin) : gardé pour les pertinentes (A) ; lot 13 : à trier pour E (score 1).
  assert pg_temp.etape(q3, array[a]) = 'garde' and pg_temp.etape(q3, array[e]) = 'nouveau', 'M3 : rail';
  select l into ligne from jsonb_array_elements(public.chantiers_page(null, 'garde', 500, 0) -> 'lignes') l where l ->> 'project_id' = q3::text;
  assert (select e2 ->> 'decision' from jsonb_array_elements(ligne -> 'entreprises_chantier') e2 where e2 ->> 'id' = a::text) = 'garder'
    and (select (e2 ->> 'decision') is null and (e2 ->> 'geste') is null from jsonb_array_elements(ligne -> 'entreprises_chantier') e2
         where e2 ->> 'id' = e::text), 'M3 : page, décision seulement pour la pertinente';
end;
$$;

-- M1 : avec la clé de service, undo_liasse d'un visa du nouveau chemin est refusé, sans rien changer.
do $$
declare
  v jsonb;
begin
  v := public.tri_mettre_de_cote('sans_contact', array['00000000-0000-4000-8000-0000000022a1'::uuid]);
  perform set_config('erigo.essai_visa', v ->> 'liasse', true);
end;
$$;
reset role;
-- Une requête du serveur : clé de service, aucun utilisateur connecté.
select set_config('request.jwt.claims', '', true) \g /dev/null
set local role service_role;
do $$
begin
  begin
    perform public.undo_liasse(current_setting('erigo.essai_visa')::uuid);
    assert false, 'M1 : undo_liasse par la clé de service, visa du nouveau chemin';
  exception when insufficient_privilege then null;
  end;
  assert exists (select 1 from public.project_company_triage where liasse = current_setting('erigo.essai_visa')::uuid),
    'M1 : rien n''a changé';
end;
$$;
reset role;
-- S2 : la suppression du chantier lui-même passe (ses lignes partent en cascade, garde-fou compris).
delete from public.projects where id = '00000000-0000-4000-8000-0000000022a2';
do $$
begin
  assert not exists (select 1 from public.project_company_triage where project_id = '00000000-0000-4000-8000-0000000022a2')
    and not exists (select 1 from public.project_triage where project_id = '00000000-0000-4000-8000-0000000022a2'), 'S2 : chantier supprimé';
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

-- 6 quater. Tour 3 : visa de l'ancien Tri annulé après une décision par entreprise (3) ; compte de l'auteur supprimé (4) ;
-- suppression d'une entreprise par la clé de service (5).
reset role;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000a004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tri-4@exemple.local', '{"full_name":"[Essai] Membre parti"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000a004';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000021c1', '[Essai] G supprimée par le serveur', '{9911}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref, x.archi,
  (now() at time zone 'Europe/Zurich')::date + 20
from (values
  ('00000000-0000-4000-8000-0000000022b1', 'V1 visa de l''ancien Tri, puis A garde', null),
  ('00000000-0000-4000-8000-0000000022b2', 'V2 gardé par un membre qui part', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-0000000022b3', 'V3 décision d''une entreprise supprimée par le serveur', 'Bureau Essai SA')
) as x(id, ref, archi);
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9911", "confidence": "haute"}]'::jsonb, '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000022b%';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a004","role":"authenticated"}', true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  g constant uuid := '00000000-0000-4000-8000-0000000021c1';
  v1 constant uuid := '00000000-0000-4000-8000-0000000022b1';
  v2 constant uuid := '00000000-0000-4000-8000-0000000022b2';
  v3 constant uuid := '00000000-0000-4000-8000-0000000022b3';
  v jsonb;
  u jsonb;
  geste uuid;
begin
  -- 3. Visa « sans personne à joindre » de l'ancien Tri sur V1, puis A garde V1 pour elle seule, puis on annule le visa.
  v := public.decide_liasse('sans_contact', array[v1], (now() at time zone 'Europe/Zurich')::date);
  perform public.tri_decider(v1, array[a], 'garder');
  assert pg_temp.etape(v1, array[b]) = 'mis_de_cote', '3 : B mise de côté par le visa';
  u := public.undo_liasse((v ->> 'liasse')::uuid);
  assert (u ->> 'n')::int = 1 and (u ->> 'deja')::int = 0, format('3 : undo_liasse rend le chantier (%s)', u);
  assert pg_temp.etape(v1, array[b]) = 'nouveau' and pg_temp.etape(v1, array[a]) = 'garde', '3 : B de nouveau à trier, A gardée';
  assert not exists (select 1 from public.project_company_triage where project_id = v1 and company_id is null), '3 : plus de ligne du visa';
  assert (select decision = 'garder' and company_ids = array[a] from public.project_triage where project_id = v1), '3 : résumé « garder » pour A';
  assert (select annule_at is not null from public.triage_visas where id = (v ->> 'liasse')::uuid), '3 : visa annulé';

  -- 4. Un membre garde V2 pour A, puis son compte est supprimé (ci-dessous).
  select (public.tri_decider(v2, array[a], 'garder') ->> 'geste')::uuid into geste;
  perform set_config('erigo.essai_geste', geste::text, true);
  perform public.tri_decider(v3, array[g], 'garder');
end;
$$;
reset role;
delete from auth.users where id = 'e5a40000-0000-4000-8000-00000000a004';
-- 5. La clé de service supprime une entreprise : ses lignes partent en cascade malgré l'écriture directe retirée.
set local role service_role;
delete from public.companies where id = '00000000-0000-4000-8000-0000000021c1';
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000021a0';
  b constant uuid := '00000000-0000-4000-8000-0000000021b0';
  v2 constant uuid := '00000000-0000-4000-8000-0000000022b2';
  u jsonb;
begin
  assert (select decided_by is null and origine = 'entreprise' from public.project_company_triage where project_id = v2 and company_id = a),
    '4 : la ligne de A reste une décision par entreprise, auteur vidé';
  assert not exists (select 1 from public.project_company_triage where project_id = v2 and company_id is null),
    '4 : pas recopiée en décision pour tout le chantier';
  assert pg_temp.etape(v2, array[b]) = 'nouveau', '4 : B toujours à trier';
  u := public.tri_annuler_geste(current_setting('erigo.essai_geste')::uuid);
  assert (u ->> 'n')::int = 1, '4 : le geste s''annule encore';
  assert not exists (select 1 from public.project_company_triage where company_id = '00000000-0000-4000-8000-0000000021c1'),
    '5 : lignes de l''entreprise supprimée parties';
end;
$$;

-- 6 quinquies. L'auteur de la décision d'avant a quitté l'équipe : l'annulation remet la décision d'avant, sans auteur.
reset role;
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000a005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tri-5@exemple.local', '{"full_name":"[Essai] Membre parti"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000a005';
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
values ('00000000-0000-4000-8000-0000000022b4', 'vd_camac', '[Essai] V4', 'enquete', 'VD', 'Vevey', '[Essai] V4 auteur d''avant parti',
  'Bureau Essai SA', (now() at time zone 'Europe/Zurich')::date + 20);
insert into public.project_analyses (project_id, summary, size, trades, model)
values ('00000000-0000-4000-8000-0000000022b4', '[Essai]', 'petit', '[{"cfc": "9911", "confidence": "haute"}]', '[Essai]');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a005","role":"authenticated"}', true);
do $$
begin
  perform public.tri_decider('00000000-0000-4000-8000-0000000022b4', array['00000000-0000-4000-8000-0000000021a0'::uuid], 'ecarter', 'trop_loin');
end;
$$;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a002","role":"authenticated"}', true);
do $$
begin
  perform set_config('erigo.essai_geste_b',
    public.tri_decider('00000000-0000-4000-8000-0000000022b4', array['00000000-0000-4000-8000-0000000021a0'::uuid], 'garder') ->> 'geste', true);
end;
$$;
reset role;
delete from auth.users where id = 'e5a40000-0000-4000-8000-00000000a005';
set local role authenticated;
do $$
declare
  u jsonb;
begin
  u := public.tri_annuler_geste(current_setting('erigo.essai_geste_b')::uuid);
  assert (u ->> 'n')::int = 1, 'annulation malgré l''auteur d''avant parti';
  assert (select decision = 'ecarter' and decided_by is null from public.project_company_triage
          where project_id = '00000000-0000-4000-8000-0000000022b4' and company_id = '00000000-0000-4000-8000-0000000021a0'),
    'décision d''avant remise, sans auteur';
end;
$$;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a001","role":"authenticated"}', true);

-- 8. La promesse centrale : chaque nombre est le nombre de lignes de sa liste, pour toutes les entreprises, chacune, et A
-- avec B ; encore_a_trier compris.
do $$
declare
  sel uuid[];
  c jsonb;
  k text;
begin
  for sel in
    select null::uuid[]
    union all select array[id] from public.companies where is_active
    union all select array['00000000-0000-4000-8000-0000000021a0', '00000000-0000-4000-8000-0000000021b0']::uuid[]
  loop
    c := public.chantiers_page(sel, null, 0) -> 'chiffres';
    foreach k in array array['offres_a_rendre', 'offres_a_decider', 'offres_gardees_a_rendre', 'a_trier', 'a_relire',
      'questions_a_envoyer', 'en_attente_infos', 'devis_a_envoyer', 'devis_a_completer', 'relances', 'messages_clients', 'en_bloc'] loop
      assert (c ->> k)::int = (select count(*) from public.chantiers_rail(sel) x where k = any (x.listes)), format('%s : %s', sel, k);
    end loop;
    assert (c ->> 'encore_a_trier')::int = (select count(*) from public.chantiers_rail(sel) x where x.encore_a_trier),
      format('%s : encore_a_trier', sel);
    assert (c ->> 'encore_a_trier')::int = (public.chantiers_page(sel, 'encore_a_trier', 500, 0) ->> 'total')::int,
      format('%s : liste encore_a_trier', sel);
  end loop;
  assert (public.chantiers_chiffres() ->> 'encore_a_trier')::int >= 1, 'T1 compté dans encore_a_trier';
end;
$$;

-- 9. Un non-membre ne décide rien.
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000a003","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.tri_decider('00000000-0000-4000-8000-000000002204', array['00000000-0000-4000-8000-0000000021a0'::uuid], 'garder');
    assert false, 'non-membre : tri_decider';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.tri_mettre_de_cote('sans_contact', array['00000000-0000-4000-8000-000000002282'::uuid]);
    assert false, 'non-membre : tri_mettre_de_cote';
  exception when insufficient_privilege then null;
  end;
  assert not exists (select 1 from public.project_company_triage), 'non-membre : ne lit rien';
end;
$$;
reset role;

rollback;

\echo 'une décision par entreprise : tous les essais passent'
