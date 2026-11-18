-- Essais de la migration 20261115200000 (les décisions du jour, comme les compte le code) sur la base locale, sans rien y
-- laisser : transaction annulée. Entreprises, compte et chantiers « [Essai] » aux codes 9971 et 9972 qu'aucune vraie
-- entreprise ni l'IA n'utilisent ; seuls leurs gestes sont comptés (filtre par entreprise, ou différence avant et après).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/gestes_du_jour.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

do $$
begin
  assert has_function_privilege('authenticated', 'public.tri_gestes_du_jour(date, uuid)', 'execute')
    and has_function_privilege('service_role', 'public.tri_gestes_du_jour(date, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.tri_gestes_du_jour(date, uuid)', 'execute'), 'droits';
  assert (select not prosecdef and provolatile = 's' and proconfig @> array['search_path=""'] from pg_proc
          where oid = 'public.tri_gestes_du_jour(date, uuid)'::regprocedure), 'lecture, droits de l''appelant';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000c001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-jour@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000c001';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000071a0', '[Essai] Jour A', '{9971}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000071b0', '[Essai] Jour B', '{9971}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref, x.archi,
  (now() at time zone 'Europe/Zurich')::date + 20
from (values
  ('00000000-0000-4000-8000-000000007201', 'J1 gardé pour A et B', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000007202', 'J2 écarté pour A', 'Bureau Essai SA'),
  ('00000000-0000-4000-8000-000000007203', 'J3 sans personne à joindre', null),
  ('00000000-0000-4000-8000-000000007204', 'J4 décidé hier pour A', 'Bureau Essai SA')
) as x(id, ref, archi);
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9971", "confidence": "haute"}]'::jsonb, '[Essai]'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000072%';
-- Hier : une décision de A (elle ne compte pas aujourd'hui, mais compte hier).
insert into public.project_company_triage (project_id, company_id, decision, geste, origine, decided_at) values
  ('00000000-0000-4000-8000-000000007204', '00000000-0000-4000-8000-0000000071a0', 'garder', gen_random_uuid(), 'entreprise',
   ((now() at time zone 'Europe/Zurich')::date - 1)::timestamp at time zone 'Europe/Zurich' + interval '10 hours');
-- Aujourd'hui : une mise de côté en bloc de l'ancien Tri (un visa : liasse remplie), posée comme tri_mettre_de_cote la posait
-- avant 20261117560000 (qui l'a retirée) ; des lignes comme elle restent dans la base, elles ne comptent pas.
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, liasse, liasse_regle, geste, geste_n, origine)
select '00000000-0000-4000-8000-000000007203', '00000000-0000-4000-8000-0000000071a0', 'plus_tard', (now() at time zone 'Europe/Zurich')::date + 80,
  g, 'sans_contact', g, 1, 'entreprise'
from (select gen_random_uuid() as g) x;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000c001","role":"authenticated"}', true) \g /dev/null

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000071a0';
  b constant uuid := '00000000-0000-4000-8000-0000000071b0';
  v_toutes integer := (select count(*) from public.tri_gestes_du_jour());
  g jsonb;
  g2 jsonb;
begin
  assert (select count(*) from public.tri_gestes_du_jour(null, a)) = 0, 'A : rien aujourd''hui';
  assert (select count(*) from public.tri_gestes_du_jour((now() at time zone 'Europe/Zurich')::date - 1, a)) = 1, 'A : un geste hier';
  -- Un geste pour A et B : une décision ; pour chacune, aussi une.
  g := public.tri_decider('00000000-0000-4000-8000-000000007201', array[a, b], 'garder');
  assert (select count(*) from public.tri_gestes_du_jour()) = v_toutes + 1, 'un geste pour deux entreprises : une décision';
  assert (select count(*) from public.tri_gestes_du_jour(null, a)) = 1 and (select count(*) from public.tri_gestes_du_jour(null, b)) = 1,
    'pour A et pour B : une chacune';
  -- Un deuxième geste, pour A seule.
  g2 := public.tri_decider('00000000-0000-4000-8000-000000007202', array[a], 'ecarter', 'trop_loin');
  assert (select count(*) from public.tri_gestes_du_jour(null, a)) = 2 and (select count(*) from public.tri_gestes_du_jour(null, b)) = 1,
    'A : deux gestes, B : un';
  assert (select decision = 'ecarter' and reason = 'trop_loin' from public.tri_gestes_du_jour(null, a) x where x.geste = (g2 ->> 'geste')::uuid),
    'décision et motif du geste';
  -- Une annulation n'est pas une décision, et le geste annulé ne compte plus.
  perform public.tri_annuler_geste((g2 ->> 'geste')::uuid);
  assert (select count(*) from public.tri_gestes_du_jour(null, a)) = 1, 'geste annulé : il ne compte plus';
  -- La mise de côté en bloc d'aujourd'hui (le visa posé plus haut) ne compte toujours pas.
  assert (select count(*) from public.tri_gestes_du_jour(null, a)) = 1, 'mise de côté en bloc : pas comptée';
  -- Comme le code (src/triage/gestes-du-jour.ts) : les mêmes gestes, un par identifiant, hors visa, depuis minuit.
  assert (select array_agg(x.geste order by x.geste) from public.tri_gestes_du_jour(null, a) x)
    = (select array_agg(distinct l.geste order by l.geste) from public.project_company_triage l
       where l.origine = 'entreprise' and l.liasse is null and l.company_id = a
         and l.decided_at >= (now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich'),
    'comme le code';
end;
$$;
reset role;

rollback;

\echo 'gestes_du_jour : tous les essais passent'
