-- Essais de la migration 20261117560000 (ménage de l'ancien Tri) sur la base locale, sans rien y laisser : transaction
-- annulée. Entreprise, compte et chantier « [Essai] » (code 9959). Ce que la migration retire n'existe plus et plus rien ne
-- l'appelle ; project_triage et triage_visas gardent leurs lignes et leur lecture, sans écriture directe ; les fonctions du
-- Tri qui les tiennent écrivent toujours.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/menage_ancien_tri.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- 1. Retirés, et plus rien dans la base ne les appelle (la même recherche que la garde de la migration).
do $$
begin
  assert to_regprocedure('public.decide_liasse(text, uuid[], date)') is null, 'decide_liasse retirée';
  assert to_regprocedure('public.undo_liasse(uuid)') is null, 'undo_liasse retirée';
  assert to_regprocedure('public.tri_visas_du_jour(date, uuid)') is null, 'tri_visas_du_jour retirée';
  assert to_regprocedure('public.tri_mettre_de_cote(text, uuid[], uuid[])') is null, 'tri_mettre_de_cote retirée';
  assert to_regclass('public.tri_par_entreprise') is null, 'la vue tri_par_entreprise retirée';
  -- Ménage élargi (18.11.2026) : la file classée et les décisions du jour.
  assert to_regclass('public.triage_classee') is null, 'la vue triage_classee retirée';
  assert to_regprocedure('public.tri_gestes_du_jour(date, uuid)') is null, 'tri_gestes_du_jour retirée';
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                     and p.proname in ('decide_liasse', 'undo_liasse', 'tri_visas_du_jour', 'tri_mettre_de_cote', 'tri_gestes_du_jour')), 'aucune surcharge restée';
  assert not exists (
    select 1 from (
      select p.prosrc as corps from pg_proc p where p.pronamespace = 'public'::regnamespace
      union all
      select pg_get_viewdef(c.oid) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm')
    ) x
    where x.corps ~ '(^|[^A-Za-z0-9_])(decide_liasse|undo_liasse|tri_visas_du_jour|tri_mettre_de_cote|tri_par_entreprise|triage_classee|tri_gestes_du_jour)([^A-Za-z0-9_]|$)'
  ), 'plus aucun appel dans la base';
  -- Ce qui reste de l'ancien Tri, encore lu par la v4 : la file (triage_candidates), triage_missed et triage_visas (lus par
  -- project_overview, que la recherche appelle), architect_overview (les pages Architectes), la recopie et le verrou du résumé.
  assert to_regclass('public.triage_candidates') is not null and to_regclass('public.architect_overview') is not null, 'la file reste';
  assert to_regprocedure('public.triage_missed(date, date, uuid)') is not null and to_regclass('public.triage_visas') is not null,
    'triage_missed et triage_visas restent';
  assert exists (select 1 from pg_trigger where tgrelid = 'public.project_triage'::regclass and tgname = 'project_triage_recopie')
     and exists (select 1 from pg_trigger where tgrelid = 'public.project_triage'::regclass and tgname = 'project_triage_verrou')
     and exists (select 1 from pg_trigger where tgrelid = 'public.project_triage'::regclass and tgname = 'project_triage_sort_du_visa'),
    'les déclencheurs du résumé restent';
end;
$$;

-- 2. Les deux tables : leurs colonnes et leurs lignes restent ; une seule politique chacune, la lecture de l'équipe ; la
-- lecture pour l'équipe et la clé de service ; aucune écriture directe ; rien pour anon.
do $$
declare
  t text;
begin
  foreach t in array array['public.project_triage', 'public.triage_visas'] loop
    assert (select relrowsecurity from pg_class where oid = t::regclass), t || ' : RLS';
    assert (select count(*) from pg_policy where polrelid = t::regclass) = 1
       and (select polcmd = 'r' and polroles = array['authenticated'::regrole]::oid[] and pg_get_expr(polqual, polrelid) like '%is_team_member()%'
            from pg_policy where polrelid = t::regclass), t || ' : une politique, la lecture de l''équipe';
    assert has_table_privilege('authenticated', t, 'select') and has_table_privilege('service_role', t, 'select'), t || ' : lecture';
    assert not has_table_privilege('authenticated', t, 'insert') and not has_table_privilege('authenticated', t, 'update')
       and not has_table_privilege('authenticated', t, 'delete') and not has_table_privilege('authenticated', t, 'truncate'), t || ' : l''équipe n''écrit pas';
    assert not has_table_privilege('service_role', t, 'insert') and not has_table_privilege('service_role', t, 'update')
       and not has_table_privilege('service_role', t, 'delete') and not has_table_privilege('service_role', t, 'truncate'), t || ' : la clé de service n''écrit pas';
    assert not has_table_privilege('anon', t, 'select, insert, update, delete, truncate, references, trigger'), t || ' : rien pour anon';
  end loop;
  assert (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'public.project_triage'::regclass and attnum > 0 and not attisdropped)
    = array['project_id', 'decision', 'company_ids', 'reason', 'note', 'snooze_until', 'snooze_until_permit', 'decided_by', 'decided_at', 'updated_at',
            'undo', 'liasse', 'liasse_regle'], 'project_triage : colonnes intactes';
  assert (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'public.triage_visas'::regclass and attnum > 0 and not attisdropped)
    = array['id', 'regle', 'n', 'decided_at', 'decided_by', 'annule_at'], 'triage_visas : colonnes intactes';
  -- Les fonctions internes ne s'appellent toujours pas de l'extérieur.
  assert not has_function_privilege('authenticated', 'public.tri_resumer(uuid)', 'execute'), 'tri_resumer : interne';
end;
$$;

-- 3. Les fonctions du Tri écrivent toujours le résumé (avec les droits de leur propriétaire) ; l'équipe le lit ; elle ne
-- l'écrit pas elle-même, ni un visa.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c80000-0000-4000-8000-00000000df01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-menage-tri@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c80000-0000-4000-8000-00000000df01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000dfa0', '[Essai] Ménage', '[Essai] MT', '{9959}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end) values
  ('00000000-0000-4000-8000-00000000df01', 'vd_camac', '[Essai] ménage 1', 'enquete', 'VD', 'Nyon', '[Essai] ménage 1', 'Bureau Essai SA',
   (now() at time zone 'Europe/Zurich')::date + 20);
insert into public.project_analyses (project_id, summary, size, trades, model) values
  ('00000000-0000-4000-8000-00000000df01', '[Essai]', 'petit', '[{"cfc": "9959", "confidence": "haute"}]', '[Essai]');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c80000-0000-4000-8000-00000000df01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  p constant uuid := '00000000-0000-4000-8000-00000000df01';
  a constant uuid := '00000000-0000-4000-8000-00000000dfa0';
  g jsonb;
begin
  -- Écarter pour la seule entreprise active pertinente… et pour toutes les autres actives, pour que le résumé s'écrive.
  g := public.tri_decider(p, array(select c.id from public.companies c where c.is_active), 'ecarter', 'autre');
  assert (select decision from public.project_triage where project_id = p) = 'ecarter', 'tri_decider écrit le résumé';
  perform public.tri_annuler_geste((g ->> 'geste')::uuid);
  assert not exists (select 1 from public.project_triage where project_id = p), 'tri_annuler_geste l''efface';
  -- Lecture du résumé et des visas par l'équipe (accueil, agenda, lettres ; project_overview).
  perform 1 from public.project_triage limit 1;
  perform 1 from public.triage_visas limit 1;
  perform public.project_overview((now() at time zone 'Europe/Zurich')::date, 'tous', p_registre => true);
  perform public.day_counts((now() at time zone 'Europe/Zurich')::date, a);
  begin
    insert into public.project_triage (project_id, decision, company_ids) values (p, 'garder', '{}');
    assert false, 'écriture directe du résumé';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.triage_visas (regle, n) values ('sans_contact', 1);
    assert false, 'écriture directe d''un visa';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- La clé de service lit, n'écrit pas.
set local role service_role;
do $$
begin
  perform 1 from public.project_triage limit 1;
  begin
    delete from public.project_triage where project_id = '00000000-0000-4000-8000-00000000df01';
    assert false, 'clé de service : effacement direct';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- anon : rien.
set local role anon;
do $$
begin
  begin perform 1 from public.project_triage limit 1; assert false, 'anon : lecture'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.triage_visas limit 1; assert false, 'anon : visas'; exception when insufficient_privilege then null; end;
end;
$$;
reset role;

rollback;

\echo 'menage_ancien_tri : tous les essais passent'
