-- Essais de la migration 20261107100000 (« Pour quelle entreprise ») sur la base locale, sans rien y laisser : tout tourne
-- dans une transaction annulée, avec des données factices à identifiants fixes (libellés « [Essai] ») portées par deux
-- entreprises factices, E et F. Aucune vraie entreprise n'est écrite : MS Charpente est seulement lue (une ligne de MS
-- verrouillerait sa ligne de quote_counters jusqu'à l'annulation). La base contient des données réelles : sur la base
-- entière, on compare deux lectures entre elles, jamais à une valeur fixe ; chaque essai compare les décomptes à ceux d'avant
-- ses données (écarts exacts, portée par portée : toutes les entreprises, E, F et MS).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/pour_quelle_entreprise.sql
--
-- Le relevé d'état des tables (cahier v3.5, § 1.8) se prend avant et après ce fichier et se compare par diff. now() est
-- figé pour toute la transaction : les fenêtres de 48 heures et les décisions du jour ne bougent pas pendant les essais.
-- Une seule photo de la base pour toute la transaction (repeatable read, 17.11.2026) : les écarts comparés ne voient que les
-- données de ce fichier, jamais ce qu'une autre session valide pendant qu'il tourne (passage au navigateur, autre agent).

\set ON_ERROR_STOP on
begin isolation level repeatable read;

create temp table t_ctx on commit drop as
select
  (now() at time zone 'Europe/Zurich')::date as today,
  ((now() at time zone 'Europe/Zurich')::date::timestamp at time zone 'Europe/Zurich') as midnight;

-- =====================================================================================================================
-- 1. Signatures

do $$
declare
  f text;
begin
  assert to_regprocedure('public.day_counts(date)') is null, 'day_counts(date) supprimée';
  assert to_regprocedure('public.day_gestures(date)') is null, 'day_gestures(date) supprimée';
  assert to_regprocedure('public.day_stakes(date)') is null, 'day_stakes(date) supprimée';
  assert to_regprocedure('public.triage_missed(date, date)') is null, 'triage_missed(date, date) supprimée';
  -- Deux signatures côte à côte rendraient l'appel nommé de PostgREST ambigu (PGRST203).
  assert (select count(*) from pg_proc where pronamespace = 'public'::regnamespace
          and proname in ('day_counts', 'day_gestures', 'day_stakes', 'triage_missed', 'project_overview')) = 5,
    'une seule signature par fonction';
  foreach f in array array['public.day_counts(date, uuid)', 'public.day_gestures(date, uuid)', 'public.day_stakes(date, uuid)',
    'public.triage_missed(date, date, uuid)', 'public.project_overview(date, text, uuid, text, text, text, text, integer, text, boolean)'] loop
    assert to_regprocedure(f) is not null, format('%s existe', f);
    assert not has_function_privilege('anon', f, 'execute'), format('anon ne doit pas exécuter %s', f);
    assert has_function_privilege('authenticated', f, 'execute'), format('authenticated exécute %s', f);
    assert has_function_privilege('service_role', f, 'execute'), format('service_role exécute %s', f);
    -- Une fonction security definer lirait les tables malgré la RLS de l'appelant.
    assert (select not p.prosecdef and p.provolatile = 's' and l.lanname = 'sql' and p.proconfig @> array['search_path=""']
            from pg_proc p join pg_language l on l.oid = p.prolang where p.oid = to_regprocedure(f)),
      format('%s : sql, stable, security invoker, search_path vide', f);
  end loop;
  -- Paramètres nommés (PostgREST) : mêmes noms qu'en v3.4, p_company facultatif en dernier.
  assert pg_get_function_arguments('public.day_counts(date, uuid)'::regprocedure) = 'p_today date, p_company uuid DEFAULT NULL::uuid',
    'day_counts : arguments';
  assert pg_get_function_arguments('public.day_gestures(date, uuid)'::regprocedure) = 'p_today date, p_company uuid DEFAULT NULL::uuid',
    'day_gestures : arguments';
  assert pg_get_function_arguments('public.day_stakes(date, uuid)'::regprocedure) = 'p_today date, p_company uuid DEFAULT NULL::uuid',
    'day_stakes : arguments';
  assert pg_get_function_arguments('public.triage_missed(date, date, uuid)'::regprocedure)
    = 'p_from date, p_to date, p_company uuid DEFAULT NULL::uuid', 'triage_missed : arguments';
  -- Les 9 colonnes de v3.4 dans le même ordre, puis company_ids.
  assert pg_get_function_result('public.day_gestures(date, uuid)'::regprocedure)
    = 'TABLE(kind text, ref text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, amount_ttc numeric, due_on date, event_at timestamp with time zone, company_ids uuid[])',
    format('day_gestures : %s', pg_get_function_result('public.day_gestures(date, uuid)'::regprocedure));
  assert pg_get_function_result('public.day_counts(date, uuid)'::regprocedure) = 'jsonb'
     and pg_get_function_result('public.day_stakes(date, uuid)'::regprocedure) = 'jsonb'
     and pg_get_function_result('public.triage_missed(date, date, uuid)'::regprocedure) = 'integer', 'types de retour inchangés';
end;
$$;

-- =====================================================================================================================
-- 2. Forme (base réelle)

do $$
declare
  t date := (select today from t_ctx);
  c jsonb := public.day_counts(t);
  cx jsonb;
  x record;
  autre uuid := gen_random_uuid();
begin
  assert (select count(*) from jsonb_object_keys(c)) = 44 and not c ? 'toutes', 'sans entreprise : les 44 clés (v3.4, lettres_a_relancer, g_rappel_devis), sans toutes';
  assert public.day_counts(p_today => t) = c, 'notation nommée de PostgREST';
  assert public.day_counts(t, null) = c, 'p_company nul : toutes les entreprises';
  for x in select id, name from public.companies order by name loop
    cx := public.day_counts(t, x.id);
    assert (select count(*) from jsonb_object_keys(cx)) = 45, format('%s : 45 clés', x.name);
    assert cx -> 'toutes' = c, format('%s : toutes = day_counts(t)', x.name);
    assert (select array_agg(k order by k) from jsonb_object_keys(cx - 'toutes') k) = (select array_agg(k order by k) from jsonb_object_keys(c) k),
      format('%s : les mêmes 44 clés', x.name);
  end loop;

  -- Un identifiant qui n'est pas une entreprise : la portée vaut 0 partout, toutes reste juste.
  cx := public.day_counts(t, autre);
  assert (select count(*) from jsonb_object_keys(cx)) = 45 and cx -> 'toutes' = c, 'identifiant inconnu : 45 clés, toutes égal';
  assert not exists (select 1 from jsonb_each(cx - 'toutes') e where e.value <> '0'::jsonb), format('identifiant inconnu : tout à 0 (%s)', cx - 'toutes');
  assert public.day_stakes(t, autre) = '{"to_sign": {"amount": 0, "count": 0, "quote_id": null}, "read_week": {"amount": 0, "count": 0, "quote_id": null},
    "won_month": {"amount": 0, "count": 0}, "handed": {"count": 0, "quote_id": null}}'::jsonb, format('day_stakes inconnu : %s', public.day_stakes(t, autre));
  assert not exists (select 1 from public.day_gestures(t, autre)), 'day_gestures inconnu : aucune ligne';
  assert public.triage_missed(t - 7, t - 1, autre) = 0, 'triage_missed inconnu : 0';

  assert public.day_stakes(t, null) = public.day_stakes(t) and public.day_stakes(p_today => t) = public.day_stakes(t), 'day_stakes sans entreprise';
  assert public.triage_missed(t - 7, t - 1, null) = public.triage_missed(t - 7, t - 1), 'triage_missed sans entreprise';
end;
$$;

-- =====================================================================================================================
-- 3 à 5. Inclusion, sommes et définitions croisées, pour chaque entreprise (actives et inactives) : lancés sur la base réelle,
-- puis de nouveau avec les données factices.

create function pg_temp.controles(p_quand text) returns void
language plpgsql
as $$
declare
  t date := (select today from t_ctx);
  c jsonb := public.day_counts(t);
  par jsonb;
  cx jsonb;
  po jsonb;
  x record;
  k text;
  vue text;
  file int;
  -- Objets d'une seule entreprise (cahier v3.5, § 2.4, conséquence 3).
  sommes text[] := array['drafts_sendable', 'drafts_blocked', 'drafts_letters_ready', 'drafts_questions_ready', 'drafts_holes',
    'drafts_with_holes', 'profile_holes', 'profile_holes_drafts', 'documents_expiring', 'done_quotes_sent', 'g_client', 'g_relu',
    'g_sans_suite', 'g_rappel_devis', 'g_part_non_envoyee', 'g_devis_pret', 'companies_active', 'companies_incomplete', 'companies_sheet_incomplete'];
  sortes text[] := array['client', 'signe', 'relu', 'suivi', 'sans_suite', 'rappel_devis', 'part_non_envoyee', 'devis_pret', 'offre_gardee'];
begin
  select jsonb_object_agg(co.id, public.day_counts(t, co.id)) into par from public.companies co;

  -- 3. Inclusion : une liste filtrée est une partie de celle de toutes les entreprises.
  assert (select coalesce(jsonb_agg(to_jsonb(g) order by g.kind, g.ref, g.id), '[]') from public.day_gestures(t, null) g)
       = (select coalesce(jsonb_agg(to_jsonb(g) order by g.kind, g.ref, g.id), '[]') from public.day_gestures(t) g),
    format('%s, n° 3 : day_gestures(t, null) = day_gestures(t)', p_quand);
  for x in select id, name from public.companies order by name loop
    cx := par -> x.id::text;
    for k in select jsonb_object_keys(c) loop
      continue when k like 'companies\_%';
      assert (cx ->> k)::numeric <= (c ->> k)::numeric, format('%s, n° 3 : %s, %s = %s > %s', p_quand, x.name, k, cx -> k, c -> k);
    end loop;
    -- Mêmes lignes (sorte, référence, identifiant), mêmes montants : celles de toutes qui comptent l'entreprise.
    assert (select coalesce(jsonb_agg(to_jsonb(g) order by g.kind, g.ref, g.id), '[]') from public.day_gestures(t, x.id) g)
         = (select coalesce(jsonb_agg(to_jsonb(g) order by g.kind, g.ref, g.id), '[]') from public.day_gestures(t) g where x.id = any (g.company_ids)),
      format('%s, n° 3 : day_gestures de %s', p_quand, x.name);
  end loop;

  -- 4. Sommes.
  foreach k in array sommes loop
    assert (select sum((e.value ->> k)::numeric) from jsonb_each(par) e) = (c ->> k)::numeric,
      format('%s, n° 4 : somme de %s = %s au lieu de %s', p_quand, k, (select sum((e.value ->> k)::numeric) from jsonb_each(par) e), c -> k);
  end loop;

  -- 5. Définitions croisées.
  assert (public.project_overview(t, 'tous', p_registre => true) -> 'counts_etat' ->> 'a_trier')::int = (select count(*) from public.triage_candidates),
    format('%s, n° 5 : a_trier de « Tous » sans entreprise = la file entière', p_quand);
  assert not exists (select 1 from jsonb_array_elements(public.project_overview(t, p_registre => true) -> 'visas_du_jour') v
                     where not v ? 'concernes' or v -> 'concernes' <> 'null'::jsonb),
    format('%s, n° 5 : sans entreprise, concernes nul', p_quand);
  for x in select id, name from public.companies order by name loop
    cx := par -> x.id::text;
    assert (cx ->> 'triage_due')::int = (select count(*) from public.triage_classee where due_today and x.id = any (company_ids)),
      format('%s, n° 5 : %s, triage_due', p_quand, x.name);
    assert (cx ->> 'triage_reserve')::int = (select count(*) from public.triage_classee where not due_today and x.id = any (company_ids)),
      format('%s, n° 5 : %s, triage_reserve', p_quand, x.name);
    file := (cx ->> 'triage_due')::int + (cx ->> 'triage_reserve')::int;
    foreach vue in array array['pertinents', 'tous', 'ferment', 'nouveaux'] loop
      po := public.project_overview(t, vue, x.id, p_registre => true);
      if vue in ('pertinents', 'tous') then
        assert (po -> 'counts_etat' ->> 'a_trier')::int = file,
          format('%s, n° 5 : %s, « Dans la file » de %s = %s au lieu de %s (jour et réserve)', p_quand, x.name, vue, po -> 'counts_etat' -> 'a_trier', file);
        assert (po -> 'counts_etat' ->> 'fermes_sans_decision')::int = public.triage_missed(t - 7, t - 1, x.id),
          format('%s, n° 5 : %s, fermés sans décision de %s', p_quand, x.name, vue);
      else
        assert (po -> 'counts_etat' ->> 'a_trier')::int <= file, format('%s, n° 5 : %s, « Dans la file » de %s', p_quand, x.name, vue);
      end if;
      -- concernes : les chantiers encore sous le visa où l'entreprise a un score de 2 ou plus, relus par project_matches.
      assert not exists (
        select 1 from jsonb_array_elements(po -> 'visas_du_jour') v
        where (v ->> 'concernes')::int is distinct from (
          select count(*)::int
          from public.project_triage pt
          join public.triage_visas tv on tv.id = pt.liasse and tv.decided_at = pt.decided_at
          where tv.id = (v ->> 'liasse')::uuid
            and exists (select 1 from public.project_matches m where m.project_id = pt.project_id and m.company_id = x.id and m.score >= 2))
      ), format('%s, n° 5 : %s, concernes des visas de %s', p_quand, x.name, vue);
    end loop;
    assert (select jsonb_build_object(
        'drafts_sendable', count(*) filter (where r.sendable),
        'drafts_blocked', count(*) filter (where not r.sendable),
        'drafts_letters_ready', count(*) filter (where r.letter_ready),
        'drafts_questions_ready', count(*) filter (where r.questions_ready and not r.letter_ready),
        -- 20261116190000 : les passages qui empêchent le départ (holes_depart), comme « prêtes ».
        'drafts_holes', coalesce(sum(r.holes_depart) filter (where r.window_closed_on is null and not r.common_message), 0),
        'drafts_with_holes', count(*) filter (where r.holes_depart > 0 and r.window_closed_on is null and not r.common_message))
      from public.draft_readiness(t) r where r.company_id = x.id)
      = (select jsonb_object_agg(e.key, e.value) from jsonb_each(cx) e where e.key like 'drafts\_%'),
      format('%s, n° 5 : %s, brouillons', p_quand, x.name);
    assert (select jsonb_object_agg('g_' || s, (select count(*) from public.day_gestures(t, x.id) g where g.kind = s)) from unnest(sortes) s)
      = (select jsonb_object_agg(e.key, e.value) from jsonb_each(cx) e where e.key like 'g\_%'),
      format('%s, n° 5 : %s, choses à faire', p_quand, x.name);
  end loop;
end;
$$;

select pg_temp.controles('Base réelle') as "3 à 5, base réelle";

-- =====================================================================================================================
-- Relevés : day_counts (sans la clé toutes) et day_stakes pour les quatre portées des essais, avant et après chaque essai.

create temp table t_releves (etape text, portee text, c jsonb, s jsonb, primary key (etape, portee)) on commit drop;

create function pg_temp.releve(p_etape text) returns void
language sql
as $$
  insert into t_releves (etape, portee, c, s)
  select p_etape, p.portee, public.day_counts(x.today, p.id) - 'toutes', public.day_stakes(x.today, p.id)
  from t_ctx x
  cross join (values
    ('toutes', null::uuid),
    ('E', 'e5a35000-0000-4000-8000-000000000001'::uuid),
    ('F', 'e5a35000-0000-4000-8000-000000000002'::uuid),
    ('MS', 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'::uuid)
  ) as p (portee, id);
$$;

-- Écarts de day_counts entre deux relevés, portée par portée : seulement les clés qui ont changé.
create function pg_temp.ecarts(p_avant text, p_apres text) returns jsonb
language sql
as $$
  select jsonb_object_agg(a.portee, coalesce((
    select jsonb_object_agg(k.key, (b.c ->> k.key)::int - (k.value #>> '{}')::int)
    from jsonb_each(a.c) k
    where b.c -> k.key is distinct from k.value
  ), '{}'::jsonb))
  from t_releves a
  join t_releves b on b.portee = a.portee and b.etape = p_apres
  where a.etape = p_avant;
$$;

-- day_stakes d'une portée à un relevé.
create function pg_temp.enjeux(p_etape text, p_portee text) returns jsonb
language sql
as $$
  select s from t_releves where etape = p_etape and portee = p_portee;
$$;

select pg_temp.releve('reel') as "relevé de la base réelle";

-- =====================================================================================================================
-- Données factices

-- Comptes : un membre de l'équipe (profil créé par le déclencheur, rôle posé ensuite) et un utilisateur authentifié sans
-- profil (non membre).
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data)
values
  ('e5a35000-0000-4000-8000-00000000a001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-entreprise@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a35000-0000-4000-8000-00000000a002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-entreprise-dehors@exemple.local', '{"full_name":"[Essai] Non membre"}');
update public.profiles set role = 'membre' where id = 'e5a35000-0000-4000-8000-00000000a001';
delete from public.profiles where id = 'e5a35000-0000-4000-8000-00000000a002';

-- Entreprises E et F : des CFC que rien de réel ne porte (999 et 998), Vaud, toutes les tailles, fiches remplies.
insert into public.companies (id, name, cfc_codes, cantons, project_sizes, is_active, wants_public_tenders, signatory_name, phone, email, base_locality)
values
  ('e5a35000-0000-4000-8000-000000000001', '[Essai] Entreprise E', '{999}', '{VD}', '{petit,moyen,grand}', true, true,
    '[Essai] Signataire E', '021 000 00 01', 'essai-e@exemple.local', 'Essaiville'),
  ('e5a35000-0000-4000-8000-000000000002', '[Essai] Entreprise F', '{998}', '{VD}', '{petit,moyen,grand}', true, true,
    '[Essai] Signataire F', '021 000 00 02', 'essai-f@exemple.local', 'Essaiville');

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('entreprises');
  got := pg_temp.ecarts('reel', 'entreprises');
  assert got = '{"toutes": {"companies_active": 2}, "E": {"companies_active": 1}, "F": {"companies_active": 1}, "MS": {}}'::jsonb,
    format('entreprises factices : écarts %s', got);
end;
$$;

-- =====================================================================================================================
-- 7. Chantier : enquête vaudoise publiée aujourd'hui, fin d'enquête dans 3 jours ; score 3 pour E (CFC 999, confiance haute)
-- et « possible » pour F (998.5, confiance basse : score 1). Un nom d'architecte la garde dans la pile.

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end, architect)
select 'e5a35000-0000-4000-8000-000000000107', 'vd_camac', '[Essai] entreprise 0107', 'enquete', 'VD', 'Essaiville',
  '[Essai] chantier de E', c.today, now(), c.today + 3, '[Essai] Atelier E'
from t_ctx c;
insert into public.project_analyses (project_id, trades, model)
values ('e5a35000-0000-4000-8000-000000000107',
  '[{"cfc":"999","confidence":"haute","reason":"Essai"},{"cfc":"998.5","confidence":"basse","reason":"Essai"}]', 'essai');

do $$
declare
  t date := (select today from t_ctx);
  got jsonb;
  po jsonb;
begin
  perform pg_temp.releve('7');
  got := pg_temp.ecarts('entreprises', '7');
  assert got = '{"toutes": {"triage_due": 1}, "E": {"triage_due": 1}, "F": {}, "MS": {}}'::jsonb, format('n° 7 : écarts %s', got);
  assert (public.day_counts(t, 'e5a35000-0000-4000-8000-000000000001') ->> 'triage_due')::int = 1, 'n° 7 : triage_due(E) = 1';
  assert (select company_ids = '{e5a35000-0000-4000-8000-000000000001}' and due_today and liasse_regle is null
          from public.triage_classee where project_id = 'e5a35000-0000-4000-8000-000000000107'), 'n° 7 : dans la file de toutes, pour E seule';
  -- « Dans la file » de la portée (§ 3.2, point 5) : pour F, le chantier n'est que « possible » : il est dans sa vue « Tous »,
  -- pas dans sa file.
  po := public.project_overview(t, 'tous', 'e5a35000-0000-4000-8000-000000000002', p_registre => true);
  assert (po -> 'counts' ->> 'tous')::int = 1 and (po -> 'counts' ->> 'pertinents')::int = 0 and (po -> 'counts_etat' ->> 'a_trier')::int = 0
     and po -> 'items' -> 0 ->> 'id' = 'e5a35000-0000-4000-8000-000000000107',
    format('n° 7 : F, possible hors de la file : %s', po - 'items');
  po := public.project_overview(t, 'tous', 'e5a35000-0000-4000-8000-000000000001', p_registre => true);
  assert (po -> 'counts_etat' ->> 'a_trier')::int = 1 and (po -> 'counts' ->> 'pertinents')::int = 1, format('n° 7 : E, dans la file : %s', po - 'items');
end;
$$;

-- =====================================================================================================================
-- 8. Décisions du jour : « Plus tard » carte par carte sur ce chantier, puis un visa sur un deuxième chantier de E, puis un
-- visa de 300 chantiers dont 120 de E.

insert into public.project_triage (project_id, decision, company_ids, snooze_until, decided_at)
select 'e5a35000-0000-4000-8000-000000000107', 'plus_tard', '{e5a35000-0000-4000-8000-000000000001}', c.today + 30, now()
from t_ctx c;

do $$
declare
  got jsonb;
  e jsonb;
begin
  perform pg_temp.releve('8a');
  got := pg_temp.ecarts('7', '8a');
  assert got = '{"toutes": {"triage_due": -1, "triage_decided_today": 1, "triage_decided_cards_today": 1},
    "E": {"triage_due": -1, "triage_decided_today": 1, "triage_decided_cards_today": 1}, "F": {}, "MS": {}}'::jsonb,
    format('n° 8, « Plus tard » : écarts %s', got);
  e := (select c from t_releves where etape = '8a' and portee = 'E');
  assert (e ->> 'triage_decided_cards_today')::int = 1 and (e ->> 'triage_due')::int = 0, format('n° 8 : E, %s', e);
end;
$$;

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end, architect)
select 'e5a35000-0000-4000-8000-000000000108', 'vd_camac', '[Essai] entreprise 0108', 'enquete', 'VD', 'Essaiville',
  '[Essai] chantier visé de E', c.today, now(), c.today + 5, '[Essai] Atelier E'
from t_ctx c;
insert into public.project_analyses (project_id, trades, model)
values ('e5a35000-0000-4000-8000-000000000108', '[{"cfc":"999","confidence":"haute","reason":"Essai"}]', 'essai');
insert into public.triage_visas (id, regle, n, decided_at)
values ('e5a35000-0000-4000-8000-000000000208', 'autre_metier', 1, now());
insert into public.project_triage (project_id, decision, reason, company_ids, liasse, liasse_regle, decided_at)
values ('e5a35000-0000-4000-8000-000000000108', 'ecarter', 'pas_notre_metier', '{e5a35000-0000-4000-8000-000000000001}',
  'e5a35000-0000-4000-8000-000000000208', 'autre_metier', now());

-- Clé étrangère différée vérifiée maintenant (elle le serait à la validation).
set constraints all immediate;
set constraints all deferred;

do $$
declare
  t date := (select today from t_ctx);
  got jsonb;
  e jsonb;
  v jsonb;
begin
  perform pg_temp.releve('8b');
  got := pg_temp.ecarts('8a', '8b');
  assert got = '{"toutes": {"triage_decided_today": 1}, "E": {"triage_decided_today": 1}, "F": {}, "MS": {}}'::jsonb,
    format('n° 8, visa : écarts %s', got);
  e := (select c from t_releves where etape = '8b' and portee = 'E');
  assert (e ->> 'triage_decided_today')::int = 2 and (e ->> 'triage_decided_cards_today')::int = 1, format('n° 8 : E, %s', e);
  select x into v from jsonb_array_elements(public.project_overview(t, p_company => 'e5a35000-0000-4000-8000-000000000001', p_registre => true) -> 'visas_du_jour') x
  where x ->> 'liasse' = 'e5a35000-0000-4000-8000-000000000208';
  assert (v ->> 'concernes')::int = 1 and (v ->> 'restants')::int = 1 and (v ->> 'n')::int = 1, format('n° 8 : visa pour E : %s', v);
  select x into v from jsonb_array_elements(public.project_overview(t, p_company => 'e5a35000-0000-4000-8000-000000000002', p_registre => true) -> 'visas_du_jour') x
  where x ->> 'liasse' = 'e5a35000-0000-4000-8000-000000000208';
  assert (v ->> 'concernes')::int = 0 and (v ->> 'restants')::int = 1, format('n° 8 : visa pour F : %s', v);
  select x into v from jsonb_array_elements(public.project_overview(t, p_registre => true) -> 'visas_du_jour') x
  where x ->> 'liasse' = 'e5a35000-0000-4000-8000-000000000208';
  assert v ? 'concernes' and v -> 'concernes' = 'null'::jsonb, format('n° 8 : visa sans entreprise : %s', v);
end;
$$;

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end)
select ('e5a35000-0000-4000-8000-' || lpad(to_hex(4096 + n), 12, '0'))::uuid, 'vd_camac', '[Essai] entreprise visa ' || n, 'enquete', 'VD',
  'Essaiville', '[Essai] chantier visé ' || n, c.today - 1, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', c.today + 20
from t_ctx c, generate_series(1, 300) n;
-- Score 2 pour E sur les 120 premiers (CFC 999, confiance moyenne) ; les 180 autres ne concernent aucune entreprise.
insert into public.project_analyses (project_id, trades, model)
select ('e5a35000-0000-4000-8000-' || lpad(to_hex(4096 + n), 12, '0'))::uuid, '[{"cfc":"999","confidence":"moyenne","reason":"Essai"}]', 'essai'
from generate_series(1, 120) n;
insert into public.triage_visas (id, regle, n, decided_at)
values ('e5a35000-0000-4000-8000-000000000209', 'autre_metier', 300, now());
insert into public.project_triage (project_id, decision, reason, company_ids, liasse, liasse_regle, decided_at)
select ('e5a35000-0000-4000-8000-' || lpad(to_hex(4096 + n), 12, '0'))::uuid, 'ecarter', 'pas_notre_metier',
  case when n <= 120 then '{e5a35000-0000-4000-8000-000000000001}'::uuid[] else '{}'::uuid[] end,
  'e5a35000-0000-4000-8000-000000000209', 'autre_metier', now()
from generate_series(1, 300) n;

set constraints all immediate;
set constraints all deferred;

do $$
declare
  t date := (select today from t_ctx);
  got jsonb;
  v jsonb;
begin
  perform pg_temp.releve('8c');
  got := pg_temp.ecarts('8b', '8c');
  assert got = '{"toutes": {"triage_decided_today": 300}, "E": {"triage_decided_today": 120}, "F": {}, "MS": {}}'::jsonb,
    format('n° 8, visa de 300 : écarts %s', got);
  select x into v from jsonb_array_elements(public.project_overview(t, p_company => 'e5a35000-0000-4000-8000-000000000001', p_registre => true) -> 'visas_du_jour') x
  where x ->> 'liasse' = 'e5a35000-0000-4000-8000-000000000209';
  assert (v ->> 'concernes')::int = 120 and (v ->> 'restants')::int = 300, format('n° 8 : visa de 300 pour E : %s', v);
  select x into v from jsonb_array_elements(public.project_overview(t, p_company => 'e5a35000-0000-4000-8000-000000000002', p_registre => true) -> 'visas_du_jour') x
  where x ->> 'liasse' = 'e5a35000-0000-4000-8000-000000000209';
  assert (v ->> 'concernes')::int = 0, format('n° 8 : visa de 300 pour F : %s', v);
end;
$$;

-- =====================================================================================================================
-- 9. Message commun prêt pour E et F, courrier sans trou, sur son propre chantier.

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end)
select 'e5a35000-0000-4000-8000-000000000109', 'vd_camac', '[Essai] entreprise 0109', 'enquete', 'VD', 'Essaiville',
  '[Essai] chantier du message commun', c.today - 2, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', c.today + 10
from t_ctx c;
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, content, status)
values ('e5a35000-0000-4000-8000-000000000409', 'e5a35000-0000-4000-8000-000000000109', 'e5a35000-0000-4000-8000-000000000001',
  '{e5a35000-0000-4000-8000-000000000001,e5a35000-0000-4000-8000-000000000002}', 'courrier', '{"cover_letter": "Lettre complète de l''essai."}', 'pret');

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('9');
  got := pg_temp.ecarts('8c', '9');
  assert got = '{"toutes": {"ready_contacts": 1, "contacts_ready_clean": 1}, "E": {"ready_contacts": 1, "contacts_ready_clean": 1},
    "F": {"ready_contacts": 1, "contacts_ready_clean": 1}, "MS": {}}'::jsonb, format('n° 9 : écarts %s', got);
end;
$$;

-- =====================================================================================================================
-- 10. Envoi d'un message commun : la ligne signataire est celle de F, le message est celui de E et F, action prévue hier.

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end)
select 'e5a35000-0000-4000-8000-000000000110', 'vd_camac', '[Essai] entreprise 0110', 'enquete', 'VD', 'Essaiville',
  '[Essai] chantier de l''envoi commun', c.today - 5, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', c.today + 10
from t_ctx c;
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, content, status, sent_at)
values ('e5a35000-0000-4000-8000-000000000410', 'e5a35000-0000-4000-8000-000000000110', 'e5a35000-0000-4000-8000-000000000002',
  '{e5a35000-0000-4000-8000-000000000001,e5a35000-0000-4000-8000-000000000002}', 'email', '{}', 'envoye', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich');
insert into public.offer_drafts (id, project_id, company_id, kind, status, contact_id, group_member, sent_at, next_action_on, content)
select 'e5a35000-0000-4000-8000-000000000310', 'e5a35000-0000-4000-8000-000000000110', 'e5a35000-0000-4000-8000-000000000002',
  'prise_de_contact', 'envoye', 'e5a35000-0000-4000-8000-000000000410', false, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', c.today - 1, '{}'
from t_ctx c;

do $$
declare
  t date := (select today from t_ctx);
  got jsonb;
begin
  perform pg_temp.releve('10');
  got := pg_temp.ecarts('9', '10');
  -- 20261117550000 : plus de « suivi » pour une lettre (un sujet, un seul compte) : la relance de l'envoi commun est dans la
  -- famille « à relancer », chez la lettre signataire (F) et dans « toutes » (day_counts.lettres_a_relancer, plus bas avec
  -- une session : ce relevé sans session n'en compte rien).
  assert got = '{"toutes": {}, "E": {}, "F": {}, "MS": {}}'::jsonb, format('n° 10 : écarts %s', got);
  assert not exists (select 1 from public.day_gestures(t) g where g.id = 'e5a35000-0000-4000-8000-000000000310'), 'n° 10 : plus de suivi';
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a35000-0000-4000-8000-00000000a001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  t date := (now() at time zone 'Europe/Zurich')::date;
begin
  assert exists (select 1 from public.lettres_et_offres(array['e5a35000-0000-4000-8000-000000000002'::uuid]) l
                 where l.draft_id = 'e5a35000-0000-4000-8000-000000000310' and l.famille = 'a_relancer'), 'n° 10 : « à relancer » chez F';
  assert exists (select 1 from public.lettres_et_offres(null) l where l.draft_id = 'e5a35000-0000-4000-8000-000000000310' and l.famille = 'a_relancer'),
    'n° 10 : « à relancer » dans toutes';
  assert not exists (select 1 from public.lettres_et_offres(array['e5a35000-0000-4000-8000-000000000001'::uuid]) l
                     where l.draft_id = 'e5a35000-0000-4000-8000-000000000310'), 'n° 10 : pas chez E (la lettre est celle de F)';
  assert (public.day_counts(t, 'e5a35000-0000-4000-8000-000000000002') ->> 'lettres_a_relancer')::int
       = (select count(*) from public.lettres_et_offres(array['e5a35000-0000-4000-8000-000000000002'::uuid]) l where l.famille = 'a_relancer'),
    'n° 10 : day_counts de F = sa famille';
end;
$$;
reset role;
-- La suite relève sans session, comme avant ce bloc.
select set_config('request.jwt.claims', '', true) \g /dev/null

-- =====================================================================================================================
-- 11. Relances : de cet envoi (E, F et toutes), puis d'un devis de E (E seule).

insert into public.follow_ups (id, draft_id, reason, status, subject, body)
values ('e5a35000-0000-4000-8000-000000000611', 'e5a35000-0000-4000-8000-000000000310', 'sans_reponse', 'a_valider', '[Essai] Relance', 'Relance de l''essai.');

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('11a');
  got := pg_temp.ecarts('10', '11a');
  assert got = '{"toutes": {"followups_to_validate": 1}, "E": {"followups_to_validate": 1}, "F": {"followups_to_validate": 1}, "MS": {}}'::jsonb,
    format('n° 11, relance de l''envoi commun : écarts %s', got);
end;
$$;

-- Devis en préparation (statut « processing ») : rien d'autre ne le compte que sa relance.
insert into public.quotes (id, company_id, title, description)
values ('e5a35000-0000-4000-8000-000000000511', 'e5a35000-0000-4000-8000-000000000001', '[Essai] Devis de E', 'Devis de l''essai.');
insert into public.follow_ups (id, quote_id, reason, status, subject, body)
values ('e5a35000-0000-4000-8000-000000000612', 'e5a35000-0000-4000-8000-000000000511', 'sans_reponse', 'a_valider', '[Essai] Relance du devis', 'Relance de l''essai.');

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('11b');
  got := pg_temp.ecarts('11a', '11b');
  assert got = '{"toutes": {"followups_to_validate": 1}, "E": {"followups_to_validate": 1}, "F": {}, "MS": {}}'::jsonb,
    format('n° 11, relance du devis de E : écarts %s', got);
end;
$$;

-- =====================================================================================================================
-- 12. Devis de E envoyé par un lien, signable (conditions de quote_sign), prochaine action dans 7 jours (aucune chose à faire).

insert into public.quotes (id, company_id, title, description, status, total, sent_at, accept_token_hash, accept_until, sent_version, outcome, next_action_on)
select 'e5a35000-0000-4000-8000-000000000512', 'e5a35000-0000-4000-8000-000000000001', '[Essai] Devis signable de E', 'Devis de l''essai.',
  'done', 1000, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', encode(sha256('essai-e5a35000-0512'::bytea), 'hex'), c.today + 20, 0, 'devis', c.today + 7
from t_ctx c;

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('12');
  got := pg_temp.ecarts('11b', '12');
  assert got = '{"toutes": {}, "E": {}, "F": {}, "MS": {}}'::jsonb, format('n° 12 : écarts %s', got);
  assert (select sent_channel from public.quotes where id = 'e5a35000-0000-4000-8000-000000000512') = 'lien', 'n° 12 : envoyé par un lien';
  assert pg_temp.enjeux('12', 'E') -> 'to_sign' = '{"amount": 1000, "count": 1, "quote_id": "e5a35000-0000-4000-8000-000000000512"}'::jsonb,
    format('n° 12 : à signer pour E : %s', pg_temp.enjeux('12', 'E') -> 'to_sign');
  assert pg_temp.enjeux('12', 'F') = pg_temp.enjeux('11b', 'F') and pg_temp.enjeux('12', 'MS') = pg_temp.enjeux('11b', 'MS'), 'n° 12 : F et MS inchangés';
  assert (pg_temp.enjeux('12', 'toutes') -> 'to_sign' ->> 'count')::int = (pg_temp.enjeux('11b', 'toutes') -> 'to_sign' ->> 'count')::int + 1
     and (pg_temp.enjeux('12', 'toutes') -> 'to_sign' ->> 'amount')::numeric = (pg_temp.enjeux('11b', 'toutes') -> 'to_sign' ->> 'amount')::numeric + 1000,
    'n° 12 : toutes, un devis à signer de plus';
end;
$$;

-- =====================================================================================================================
-- 13. Gains du mois : un devis et un envoi de E gagnés sur le même chantier (une seule affaire pour E), puis un envoi de E
-- gagné sur le chantier d'un devis gagné de F (compté pour E, pas pour toutes : § 3.2, point 4). Les numéros des devis de
-- E et de F créent leurs propres lignes de quote_counters.

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end)
select v.id::uuid, 'vd_camac', '[Essai] entreprise ' || v.n, 'enquete', 'VD', 'Essaiville', '[Essai] ' || v.label, c.today - 30, ((now() at time zone 'Europe/Zurich') - interval '30 days') at time zone 'Europe/Zurich', c.today + 30
from t_ctx c, (values
  ('0113', 'e5a35000-0000-4000-8000-000000000113', 'chantier gagné par E'),
  ('0123', 'e5a35000-0000-4000-8000-000000000123', 'chantier gagné par F')
) as v (n, id, label);
insert into public.quotes (id, company_id, project_id, title, description, status, total, outcome, outcome_amount, outcome_updated_at, sent_at)
values ('e5a35000-0000-4000-8000-000000000513', 'e5a35000-0000-4000-8000-000000000001', 'e5a35000-0000-4000-8000-000000000113',
  '[Essai] Devis gagné de E', 'Devis de l''essai.', 'done', 1000, 'gagne', 1000, now(), ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich');
insert into public.offer_drafts (id, project_id, company_id, kind, status, sent_at, outcome, outcome_amount, outcome_updated_at, content)
values ('e5a35000-0000-4000-8000-000000000313', 'e5a35000-0000-4000-8000-000000000113', 'e5a35000-0000-4000-8000-000000000001',
  'offre', 'envoye', ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich', 'gagne', 500, now(), '{}');

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('13a');
  got := pg_temp.ecarts('12', '13a');
  -- L'envoi gagné est masqué par le devis gagné du même chantier : une seule ligne « signé ».
  assert got = '{"toutes": {"g_signe": 1}, "E": {"g_signe": 1}, "F": {}, "MS": {}}'::jsonb, format('n° 13, même chantier : écarts %s', got);
  assert pg_temp.enjeux('13a', 'E') -> 'won_month' = '{"amount": 1000, "count": 1}'::jsonb,
    format('n° 13 : gagné pour E : %s', pg_temp.enjeux('13a', 'E') -> 'won_month');
  assert (pg_temp.enjeux('13a', 'toutes') -> 'won_month' ->> 'count')::int = (pg_temp.enjeux('12', 'toutes') -> 'won_month' ->> 'count')::int + 1,
    'n° 13 : toutes, une affaire de plus';
end;
$$;

insert into public.quotes (id, company_id, project_id, title, description, status, total, outcome, outcome_amount, outcome_updated_at, sent_at)
values ('e5a35000-0000-4000-8000-000000000523', 'e5a35000-0000-4000-8000-000000000002', 'e5a35000-0000-4000-8000-000000000123',
  '[Essai] Devis gagné de F', 'Devis de l''essai.', 'done', 2000, 'gagne', 2000, now(), ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich');
insert into public.offer_drafts (id, project_id, company_id, kind, status, sent_at, outcome, outcome_amount, outcome_updated_at, content)
values ('e5a35000-0000-4000-8000-000000000323', 'e5a35000-0000-4000-8000-000000000123', 'e5a35000-0000-4000-8000-000000000001',
  'offre', 'envoye', ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich', 'gagne', 700, now(), '{}');

do $$
declare
  t date := (select today from t_ctx);
  got jsonb;
begin
  perform pg_temp.releve('13b');
  got := pg_temp.ecarts('13a', '13b');
  -- 20261117440000 : un gain par chantier et par entreprise : le devis gagné de F ne masque plus l'envoi gagné de E
  -- (avant : masqué pour « toutes », compté pour E seule ; deux nombres pour un même sujet).
  assert got = '{"toutes": {"g_signe": 2}, "E": {"g_signe": 1}, "F": {"g_signe": 1}, "MS": {}}'::jsonb, format('n° 13, devis de F : écarts %s', got);
  assert exists (select 1 from public.day_gestures(t) g where g.id = 'e5a35000-0000-4000-8000-000000000323'),
    'n° 13 : l''envoi de E reste, malgré le devis gagné de F';
  assert pg_temp.enjeux('13b', 'E') -> 'won_month' = '{"amount": 1700, "count": 2}'::jsonb,
    format('n° 13 : E compte son envoi gagné : %s', pg_temp.enjeux('13b', 'E') -> 'won_month');
  assert pg_temp.enjeux('13b', 'F') -> 'won_month' = '{"amount": 2000, "count": 1}'::jsonb,
    format('n° 13 : F compte son devis : %s', pg_temp.enjeux('13b', 'F') -> 'won_month');
  assert (pg_temp.enjeux('13b', 'toutes') -> 'won_month' ->> 'count')::int = (pg_temp.enjeux('13a', 'toutes') -> 'won_month' ->> 'count')::int + 2
     and (pg_temp.enjeux('13b', 'toutes') -> 'won_month' ->> 'amount')::numeric = (pg_temp.enjeux('13a', 'toutes') -> 'won_month' ->> 'amount')::numeric + 2700,
    'n° 13 : toutes, le devis de F et l''envoi de E';
  assert (select count(*) from public.quote_counters where company_id in ('e5a35000-0000-4000-8000-000000000001', 'e5a35000-0000-4000-8000-000000000002')) = 2,
    'n° 13 : numéros de E et de F dans leurs propres lignes';
end;
$$;

-- =====================================================================================================================
-- 14. Offre gardée : « Garder » de E sur un appel d'offres factice ouvert (décidé avant-hier : hors des décisions du jour).

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, offer_deadline)
select 'e5a35000-0000-4000-8000-000000000114', 'simap', '[Essai] entreprise 0114', 'appel_offres', 'VD', 'Essaiville',
  '[Essai] appel d''offres gardé par E', c.today - 5, ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', ((now() at time zone 'Europe/Zurich') + interval '10 days') at time zone 'Europe/Zurich'
from t_ctx c;
insert into public.project_triage (project_id, decision, company_ids, decided_at)
values ('e5a35000-0000-4000-8000-000000000114', 'garder', '{e5a35000-0000-4000-8000-000000000001}', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich');

do $$
declare
  t date := (select today from t_ctx);
  got jsonb;
begin
  perform pg_temp.releve('14');
  got := pg_temp.ecarts('13b', '14');
  assert got = '{"toutes": {"g_offre_gardee": 1}, "E": {"g_offre_gardee": 1}, "F": {}, "MS": {}}'::jsonb, format('n° 14 : écarts %s', got);
  assert exists (select 1 from public.day_gestures(t, 'e5a35000-0000-4000-8000-000000000001') g
                 where g.kind = 'offre_gardee' and g.id = 'e5a35000-0000-4000-8000-000000000114'
                   and g.company_id = 'e5a35000-0000-4000-8000-000000000001' and g.company_ids = '{e5a35000-0000-4000-8000-000000000001}'),
    'n° 14 : offre gardée pour E';
  assert not exists (select 1 from public.day_gestures(t, 'e5a35000-0000-4000-8000-000000000002') g where g.id = 'e5a35000-0000-4000-8000-000000000114'),
    'n° 14 : absente pour F';
end;
$$;

-- =====================================================================================================================
-- 15. Document de E qui expire dans 10 jours.

insert into public.company_documents (id, company_id, doc_type, storage_path, file_name, expires_on)
select 'e5a35000-0000-4000-8000-000000000715', 'e5a35000-0000-4000-8000-000000000001', 'rc', 'essai/e5a35000/rc.pdf', '[Essai] attestation RC.pdf', c.today + 10
from t_ctx c;

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('15');
  got := pg_temp.ecarts('14', '15');
  assert got = '{"toutes": {"documents_expiring": 1}, "E": {"documents_expiring": 1}, "F": {}, "MS": {}}'::jsonb, format('n° 15 : écarts %s', got);
end;
$$;

-- =====================================================================================================================
-- 16. Fiche : E sans téléphone, avec une prise de contact dont la lettre attend le téléphone (« nous joindre au » : depuis
-- 20261116150000, un « téléphone » nu dans le corps n'est le téléphone de l'entreprise que si la phrase le dit ; dans le
-- texte de l'e-mail depuis 20261116160000 : par e-mail, seuls l'objet et le texte de l'e-mail bloquent le départ).

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end)
select 'e5a35000-0000-4000-8000-000000000116', 'vd_camac', '[Essai] entreprise 0116', 'enquete', 'VD', 'Essaiville',
  '[Essai] chantier de la lettre trouée', c.today - 3, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', c.today + 10
from t_ctx c;
update public.companies set phone = null where id = 'e5a35000-0000-4000-8000-000000000001';
insert into public.offer_drafts (id, project_id, company_id, kind, status, recipient_email, content)
values ('e5a35000-0000-4000-8000-000000000316', 'e5a35000-0000-4000-8000-000000000116', 'e5a35000-0000-4000-8000-000000000001',
  'prise_de_contact', 'brouillon', 'essai@exemple.local',
  '{"email_subject": "Objet", "email_body": "Texte complet, vous pouvez nous joindre au [à compléter : téléphone]", "cover_letter": "Lettre"}');

do $$
declare
  got jsonb;
  d jsonb := '{"drafts_blocked": 1, "drafts_holes": 1, "drafts_with_holes": 1, "profile_holes": 1, "profile_holes_drafts": 1,
    "companies_incomplete": 1, "companies_sheet_incomplete": 1}';
  e jsonb;
begin
  perform pg_temp.releve('16');
  got := pg_temp.ecarts('15', '16');
  assert got = jsonb_build_object('toutes', d, 'E', d, 'F', '{}'::jsonb, 'MS', '{}'::jsonb), format('n° 16 : écarts %s', got);
  e := (select c from t_releves where etape = '16' and portee = 'E');
  assert (e ->> 'profile_holes')::int = 1 and (e ->> 'profile_holes_drafts')::int = 1 and (e ->> 'companies_sheet_incomplete')::int = 1,
    format('n° 16 : E, %s', e);
end;
$$;

-- =====================================================================================================================
-- 17. Fermé hier : un chantier de E dont l'enquête a fini hier, sans décision, ni contact, ni envoi.

insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, created_at, inquiry_end)
select 'e5a35000-0000-4000-8000-000000000117', 'vd_camac', '[Essai] entreprise 0117', 'enquete', 'VD', 'Essaiville',
  '[Essai] chantier fermé hier', c.today - 20, ((now() at time zone 'Europe/Zurich') - interval '20 days') at time zone 'Europe/Zurich', c.today - 1
from t_ctx c;
insert into public.project_analyses (project_id, trades, model)
values ('e5a35000-0000-4000-8000-000000000117', '[{"cfc":"999","confidence":"haute","reason":"Essai"}]', 'essai');

do $$
declare
  got jsonb;
begin
  perform pg_temp.releve('17');
  got := pg_temp.ecarts('16', '17');
  assert got = '{"toutes": {"triage_missed_yesterday": 1}, "E": {"triage_missed_yesterday": 1}, "F": {}, "MS": {}}'::jsonb, format('n° 17 : écarts %s', got);
end;
$$;

-- Inclusion, sommes et définitions croisées de nouveau, avec E et F (brouillon troué, document, devis, visas, fermé hier).
select pg_temp.controles('Avec les données factices') as "3 à 5, avec les données factices";

-- =====================================================================================================================
-- 18. Entreprise inactive : plus de chantiers (project_matches ne connaît que les actives), ses objets restent comptés.

do $$
declare
  t date := (select today from t_ctx);
  actif jsonb := public.day_counts(t, 'e5a35000-0000-4000-8000-000000000001');
  enjeux jsonb := public.day_stakes(t, 'e5a35000-0000-4000-8000-000000000001');
  inactif jsonb;
  k text;
begin
  assert (actif ->> 'triage_decided_today')::int = 122 and (actif ->> 'triage_missed_yesterday')::int = 1 and (actif ->> 'companies_active')::int = 1,
    format('n° 18 : E active, %s', actif - 'toutes');
  update public.companies set is_active = false where id = 'e5a35000-0000-4000-8000-000000000001';
  inactif := public.day_counts(t, 'e5a35000-0000-4000-8000-000000000001');
  assert (select count(*) from jsonb_object_keys(inactif)) = 45 and inactif -> 'toutes' = public.day_counts(t), 'n° 18 : 45 clés, toutes égal';
  for k in select jsonb_object_keys(actif - 'toutes') loop
    if k like 'triage\_%' or k like 'companies\_%' then
      assert inactif ->> k = '0', format('n° 18 : inactive, %s = %s', k, inactif -> k);
    else
      assert inactif -> k = actif -> k, format('n° 18 : inactive, %s = %s au lieu de %s', k, inactif -> k, actif -> k);
    end if;
  end loop;
  assert (inactif ->> 'drafts_blocked')::int = 1 and (inactif ->> 'documents_expiring')::int = 1 and (inactif ->> 'followups_to_validate')::int = 2
     -- 20261117440000 : « Signé » de E = 2 (son devis et son envoi gagné du n° 13, que le devis de F ne masque plus) : le nombre
     -- de ses gains du mois (won_month, 2).
     -- 20261117550000 : g_suivi = 0, la relance de l'envoi commun (n° 10) n'est plus un « suivi » : elle est dans « à relancer »
     -- chez sa lettre signataire, F.
     and (inactif ->> 'g_signe')::int = 2 and (inactif ->> 'g_suivi')::int = 0 and (inactif ->> 'contacts_ready_clean')::int = 1,
    format('n° 18 : inactive, brouillons, devis, documents, relances et messages communs gardés : %s', inactif - 'toutes');
  assert public.day_stakes(t, 'e5a35000-0000-4000-8000-000000000001') = enjeux, 'n° 18 : inactive, enjeux gardés';
  update public.companies set is_active = true where id = 'e5a35000-0000-4000-8000-000000000001';
  assert public.day_counts(t, 'e5a35000-0000-4000-8000-000000000001') = actif, 'n° 18 : remise active, comme avant';
end;
$$;

-- =====================================================================================================================
-- 19. Membre de l'équipe (RLS) : mêmes réponses que le superutilisateur, pour toutes, E, F et MS.

create temp table t_super on commit drop as
select
  coalesce(p.id::text, 'toutes') as portee,
  public.day_counts(c.today, p.id) as dc,
  public.day_stakes(c.today, p.id) as ds,
  (select coalesce(jsonb_agg(to_jsonb(g) order by g.kind, g.ref, g.id), '[]') from public.day_gestures(c.today, p.id) g) as dg,
  public.triage_missed(c.today - 7, c.today - 1, p.id) as tm,
  public.project_overview(c.today, 'tous', p.id, p_registre => true) as po
from t_ctx c
cross join (values (null::uuid), ('e5a35000-0000-4000-8000-000000000001'::uuid), ('e5a35000-0000-4000-8000-000000000002'::uuid),
  ('c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'::uuid)) as p (id);
grant select on t_ctx, t_super to authenticated;
-- 20261117530000 : lettres_a_relancer se lit avec une session (l'équipe ou la clé de service) : 0 sans session, ce qui est
-- voulu. La comparaison sans session / sous la RLS du membre la laisse de côté ; elle est vérifiée à part, contre les comptes.
create function pg_temp.sans_lar(j jsonb) returns jsonb language sql immutable as $f$
  select (j - 'lettres_a_relancer') || case when j ? 'toutes' then jsonb_build_object('toutes', (j -> 'toutes') - 'lettres_a_relancer') else '{}'::jsonb end
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a35000-0000-4000-8000-00000000a001","role":"authenticated"}', true) is not null as "membre";

do $$
declare
  t date := (select today from t_ctx);
  r record;
  x uuid;
begin
  for r in select * from t_super loop
    x := nullif(r.portee, 'toutes')::uuid;
    assert pg_temp.sans_lar(public.day_counts(t, x)) = pg_temp.sans_lar(r.dc), format('n° 19 : day_counts(%s) sous la RLS du membre', r.portee);
    assert (public.day_counts(t, x) ->> 'lettres_a_relancer')::integer
         = (select k.nombre from public.lettres_et_offres_comptes(case when x is null then null else array[x] end) k where k.famille = 'a_relancer'),
      format('n° 19 : lettres_a_relancer(%s) = la famille « à relancer »', r.portee);
    assert public.day_stakes(t, x) = r.ds, format('n° 19 : day_stakes(%s) sous la RLS du membre', r.portee);
    assert (select coalesce(jsonb_agg(to_jsonb(g) order by g.kind, g.ref, g.id), '[]') from public.day_gestures(t, x) g) = r.dg,
      format('n° 19 : day_gestures(%s) sous la RLS du membre', r.portee);
    assert public.triage_missed(t - 7, t - 1, x) = r.tm, format('n° 19 : triage_missed(%s) sous la RLS du membre', r.portee);
    assert public.project_overview(t, 'tous', x, p_registre => true) = r.po, format('n° 19 : project_overview(%s) sous la RLS du membre', r.portee);
  end loop;
end;
$$;

-- =====================================================================================================================
-- 20. Authentifié sans profil (non membre) : rien n'est lisible, tout vaut 0, toutes compris.

select set_config('request.jwt.claims', '{"sub":"e5a35000-0000-4000-8000-00000000a002","role":"authenticated"}', true) is not null as "non membre";

do $$
declare
  t date := (select today from t_ctx);
  c jsonb := public.day_counts(t);
  cm jsonb := public.day_counts(t, 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631');
begin
  assert (select count(*) from jsonb_object_keys(c)) = 44 and not exists (select 1 from jsonb_each(c) e where e.value <> '0'::jsonb),
    format('n° 20 : non membre, day_counts(t) : %s', c);
  assert (select count(*) from jsonb_object_keys(cm)) = 45
     and not exists (select 1 from jsonb_each(cm - 'toutes') e where e.value <> '0'::jsonb)
     and not exists (select 1 from jsonb_each(cm -> 'toutes') e where e.value <> '0'::jsonb),
    format('n° 20 : non membre, day_counts(t, MS) : %s', cm);
  assert not exists (select 1 from public.day_gestures(t)) and not exists (select 1 from public.day_gestures(t, 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631')),
    'n° 20 : non membre, aucune chose à faire';
  assert public.day_stakes(t, 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631') -> 'won_month' = '{"amount": 0, "count": 0}'::jsonb, 'n° 20 : non membre, aucun gain';
end;
$$;

reset role;

-- =====================================================================================================================
-- 21. Anonyme : les nouvelles signatures, appelées par nom comme PostgREST, sont refusées.

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true) is not null as "anonyme";

do $$
declare
  call text;
begin
  foreach call in array array[
    'select public.day_counts(p_today => (now() at time zone ''Europe/Zurich'')::date, p_company => null)',
    'select public.day_counts(p_today => (now() at time zone ''Europe/Zurich'')::date, p_company => ''c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'')',
    'select public.day_gestures(p_today => (now() at time zone ''Europe/Zurich'')::date, p_company => ''c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'')',
    'select public.day_stakes(p_today => (now() at time zone ''Europe/Zurich'')::date, p_company => ''c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'')',
    'select public.triage_missed(p_from => (now() at time zone ''Europe/Zurich'')::date - 7, p_to => (now() at time zone ''Europe/Zurich'')::date - 1, p_company => ''c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'')',
    'select public.project_overview(p_today => (now() at time zone ''Europe/Zurich'')::date, p_company => ''c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'', p_registre => true)'
  ] loop
    begin
      execute call;
      assert false, format('anon ne doit pas exécuter : %s', call);
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

reset role;

-- =====================================================================================================================
-- 22. Durées (informatif, cahier v3.5, § 3.5) : médiane de 5 appels sous le rôle du membre, avec les décisions du jour des
-- essais (dont le visa de 300 chantiers).

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a35000-0000-4000-8000-00000000a001","role":"authenticated"}', true) is not null as "membre";

do $$
declare
  t date := (select today from t_ctx);
  calls text[] := array[
    format('select public.day_counts(%L)', t),
    format('select public.day_counts(%L, %L)', t, 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'),
    format('select public.day_counts(%L, %L)', t, 'e6a3ea0c-4aeb-4835-b278-89026ceae0ee'),
    format('select count(*) from public.day_gestures(%L, %L)', t, 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631'),
    format('select public.day_stakes(%L, %L)', t, 'c51ac66c-0f8a-44ec-8bf7-7813f5e5d631')
  ];
  call text;
  t0 timestamptz;
  ms double precision[];
begin
  raise notice 'Durées sous le rôle du membre, % décisions du jour', (select count(*) from public.project_triage where decided_at >= (select midnight from t_ctx));
  foreach call in array calls loop
    execute call;
    ms := '{}';
    for i in 1..5 loop
      t0 := clock_timestamp();
      execute call;
      ms := ms || extract(epoch from clock_timestamp() - t0) * 1000;
    end loop;
    raise notice 'Durée : % : médiane % ms (de % à %)', call,
      round((select percentile_cont(0.5) within group (order by x) from unnest(ms) x)::numeric, 1),
      round((select min(x) from unnest(ms) x)::numeric, 1), round((select max(x) from unnest(ms) x)::numeric, 1);
  end loop;
end;
$$;

reset role;

select 'pour_quelle_entreprise.sql : tous les essais passent' as resultat;

rollback;

-- Hors transaction : il ne reste rien des essais.
do $$
begin
  -- Ses propres entreprises (identifiants e5a35000-) : pas celles que d'autres essais posent au même moment.
  assert not exists (select 1 from public.companies where id::text like 'e5a35000-%'), 'aucune entreprise factice restante';
  assert not exists (select 1 from public.projects where id::text like 'e5a35000-%'), 'aucun projet factice restant';
  assert not exists (select 1 from auth.users where id::text like 'e5a35000-%'), 'aucun compte factice restant';
end;
$$;
