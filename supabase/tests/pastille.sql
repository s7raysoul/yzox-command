-- Essais de la migration 20261125100000 (« la pastille de l'icône en une lecture ») sur la base locale, sans rien y laisser :
-- tout tourne dans une transaction annulée (les décisions, les avis rajeunis et l'entreprise rendue inactive des essais 3 à 5
-- aussi). On compare chaque nombre de pastille() à ce que la pastille calcule aujourd'hui à partir des appels d'avant
-- (src/today/request.ts getPastille, src/today/nombres-du-matin.ts lireNombresDeLaPastille), refait ici pas à pas, sous le
-- rôle authenticated et l'identité de chaque personne, comme par l'API :
--   - day_counts(jour, nul), et day_counts(jour, entreprise) -> 'toutes' pour chaque entreprise (getDayCounts, puis
--     counts.toutes ?? counts) : les décomptes ;
--   - chantiers_chiffres(nul, nul, minuit) : nouveaux_du_matin_par_note 4 + 5, fin_proche_a_decider_par_note 4 + 5 ;
--   - seulement si les deux sont plus grands que 0 (la troisième lecture), la liste chantiers_page(nul,
--     'nouveaux_du_matin', 100 par page, p_note_min 4, minuit) lue en entier, page après page (lireListe), et ses lignes en
--     Nouveau, appel d'offres, fin proche, notées 4 ou plus, nouveau_du_matin (forte).
--   1. droits et réglages : ceux de chantiers_page et de chantiers_ecran (security invoker, stable, search_path vide,
--      plan_cache_mode), exécutée par authenticated et service_role seulement ;
--   2. la base telle quelle : un administrateur, un membre, et un compte connecté hors de l'équipe (sans profil : il ne doit
--      rien voir, ni plus ni moins qu'avec les appels d'avant) ; pour aujourd'hui (aucun avis du jour en local) et d'autres
--      jours (des avis depuis minuit, la troisième lecture), avec et sans décomptes ;
--   3. de même avec des décisions sur la plupart des avis (garder, plus tard échu ou à venir, écarter, pour tout le chantier) ;
--   4. de même avec une offre forte qui finit dans trois jours et des avis rajeunis dans la transaction (la moitié des appels d'offres qui
--      finissent dans 7 jours, un avis sur dix des autres) : la troisième lecture, aujourd'hui ;
--   5. de même avec une entreprise rendue inactive.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/pastille.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 1. Droits et réglages.
do $$
declare
  f regprocedure := to_regprocedure('public.pastille(date, boolean)');
  modele regprocedure := to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)');
  ecran regprocedure := to_regprocedure('public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz, text, text, boolean)');
begin
  assert f is not null, '1 : public.pastille absente (ou pas avec cette signature)';
  assert (select count(*) from pg_proc where proname = 'pastille' and pronamespace = 'public'::regnamespace) = 1,
    '1 : une seule pastille (deux versions rendraient l''appel ambigu pour l''API)';
  assert not has_function_privilege('anon', f, 'execute'), '1 : anon n''exécute pas pastille';
  assert has_function_privilege('authenticated', f, 'execute'), '1 : authenticated exécute pastille';
  assert has_function_privilege('service_role', f, 'execute'), '1 : service_role exécute pastille';
  assert not exists (select 1 from pg_proc pr, aclexplode(pr.proacl) a where pr.oid = f and a.grantee = 0), '1 : aucun droit pour public';
  -- Le même mode, les mêmes réglages que chantiers_page (qu'elle remplace pour la pastille) et que chantiers_ecran.
  assert (select p.prosecdef = m.prosecdef and p.provolatile = m.provolatile and p.proconfig = m.proconfig
                 and p.prosecdef = e.prosecdef and p.provolatile = e.provolatile and p.proconfig = e.proconfig
          from pg_proc p, pg_proc m, pg_proc e where p.oid = f and m.oid = modele and e.oid = ecran),
    '1 : pastille a le mode et les réglages de chantiers_page et de chantiers_ecran';
  assert (select not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""', 'plan_cache_mode=force_custom_plan']
          from pg_proc p where p.oid = f), '1 : security invoker, stable, search_path vide, plan_cache_mode';
  -- Les fonctions qu'elle réunit, avec les mêmes droits (aucune n'est ouverte à anon).
  assert not has_function_privilege('anon', 'public.chantiers_chiffres(uuid[], integer, timestamptz)', 'execute')
    and not has_function_privilege('anon', modele, 'execute')
    and not has_function_privilege('anon', 'public.day_counts(date, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean, timestamptz)', 'execute'),
    '1 : les fonctions réunies restent fermées à anon';
end;
$$;

create temp table t_ecarts (cas text, qui text, jour date, quoi text) on commit drop;
create temp table t_compte (cas text, qui text, jour date, nouveaux_forts integer, fin_proche_forts integer, du_jour integer,
  troisieme boolean) on commit drop;
-- Remplie pendant la comparaison, sous le rôle authenticated.
grant insert on t_compte to authenticated;

-- Les personnes : l'administrateur et le membre de la base locale, et un compte connecté sans profil (hors de l'équipe).
create temp table t_qui on commit drop as
  select 'admin' as qui, (select id from public.profiles where role = 'admin' order by id limit 1) as id, true as tout
  union all select 'membre', (select id from public.profiles where role = 'membre' order by id limit 1), true
  union all select 'hors équipe', '00000000-0000-4000-8000-00000000e55a'::uuid, false;

-- Les jours : aujourd'hui (le jour de la pastille), les jours où des avis sont entrés en local (des avis depuis minuit),
-- le lendemain du dernier, et demain.
create temp table t_jours on commit drop as
  select distinct j from (
    select (now() at time zone 'Europe/Zurich')::date as j
    union all select (now() at time zone 'Europe/Zurich')::date + 1
    union all select (p.created_at at time zone 'Europe/Zurich')::date from public.projects p
    union all select max((p.created_at at time zone 'Europe/Zurich')::date) + 1 from public.projects p
  ) x where j is not null;
grant select on t_jours to authenticated;

-- La pastille d'avant, pas à pas (getPastille), sous le rôle et l'identité en cours : les mêmes appels, les mêmes paramètres,
-- ce que le code garde de chaque réponse.
create function pg_temp.avant(p_jour date) returns jsonb language plpgsql as $f$
declare
  minuit timestamptz := p_jour::timestamp at time zone 'Europe/Zurich';
  n jsonb;
  nf integer;
  fpf integer;
  communs integer := 0;
  troisieme boolean := false;
  apres integer := 0;
  total integer;
  lues integer := 0;
  p jsonb;
begin
  n := public.chantiers_chiffres(null, null, minuit);
  nf := (n -> 'nouveaux_du_matin_par_note' ->> '4')::integer + (n -> 'nouveaux_du_matin_par_note' ->> '5')::integer;
  fpf := (n -> 'fin_proche_a_decider_par_note' ->> '4')::integer + (n -> 'fin_proche_a_decider_par_note' ->> '5')::integer;
  if nf > 0 and fpf > 0 then
    troisieme := true;
    loop
      p := public.chantiers_page(null, 'nouveaux_du_matin', 100, apres, 4, null, apres = 0, minuit);
      total := coalesce(total, (p ->> 'total')::integer);
      lues := lues + jsonb_array_length(p -> 'lignes');
      communs := communs + (select count(*) from jsonb_array_elements(p -> 'lignes') l
        where l.value ->> 'etape' = 'nouveau' and l.value ->> 'sorte' = 'appel_offres' and (l.value -> 'fin_proche') = 'true'::jsonb
          and jsonb_typeof(l.value -> 'note_tri') = 'number' and (l.value ->> 'note_tri')::numeric >= 4
          and (l.value -> 'nouveau_du_matin') = 'true'::jsonb);
      exit when (p -> 'suite') is distinct from 'true'::jsonb or jsonb_array_length(p -> 'lignes') = 0 or lues >= total;
      apres := lues;
    end loop;
    if lues <> total then raise exception 'liste lue en partie (% sur %)', lues, total; end if;
  end if;
  return jsonb_build_object('nouveaux_forts', nf, 'fin_proche_forts', fpf, 'fin_proche_forts_du_jour', communs,
    'depuis', minuit, 'troisieme', troisieme, 'day_counts', public.day_counts(p_jour, null));
end;
$f$;

-- La comparaison, sous le rôle authenticated et l'identité p_id (comme l'API : set local role, request.jwt.claims).
create function pg_temp.comparer(p_cas text, p_qui text, p_id uuid, p_tout boolean) returns integer language plpgsql as $f$
declare
  j date;
  a jsonb;
  sans jsonb;
  defaut jsonb;
  av jsonb;
  k text;
  e uuid;
  ecarts text[] := '{}';
  appels integer := 0;
  etat text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  for j in select t.j from t_jours t order by t.j loop
    av := pg_temp.avant(j);
    a := public.pastille(j);
    sans := public.pastille(j, false);
    appels := appels + 2;
    foreach k in array array['nouveaux_forts', 'fin_proche_forts', 'fin_proche_forts_du_jour', 'depuis', 'day_counts'] loop
      if a -> k is distinct from av -> k then
        ecarts := ecarts || format('%s|%s|%s : %s au lieu de %s', p_qui, j, k, a -> k, av -> k);
      end if;
      if k <> 'day_counts' and sans -> k is distinct from av -> k then
        ecarts := ecarts || format('%s|%s|%s sans décomptes : %s au lieu de %s', p_qui, j, k, sans -> k, av -> k);
      end if;
    end loop;
    if sans -> 'day_counts' <> 'null'::jsonb then ecarts := ecarts || format('%s|%s|day_counts calculés sans demande', p_qui, j); end if;
    if a ->> 'jour' is distinct from j::text or sans ->> 'jour' is distinct from j::text then
      ecarts := ecarts || format('%s|%s|jour %s', p_qui, j, a ->> 'jour');
    end if;
    if (select array_agg(x order by x) from jsonb_object_keys(a) x)
        is distinct from array['day_counts', 'depuis', 'fin_proche_forts', 'fin_proche_forts_du_jour', 'jour', 'nouveaux_forts'] then
      ecarts := ecarts || format('%s|%s|clés', p_qui, j);
    end if;
    -- Les décomptes d'une entreprise choisie sur l'appareil portent « toutes » : ceux que la pastille lit (counts.toutes).
    for e in select co.id from public.companies co order by co.id loop
      if public.day_counts(j, e) -> 'toutes' is distinct from a -> 'day_counts' then
        ecarts := ecarts || format('%s|%s|day_counts(%s) -> toutes', p_qui, j, e);
      end if;
    end loop;
    -- Hors de l'équipe : aucun avis compté, comme avec les appels d'avant.
    if p_qui = 'hors équipe' and ((a ->> 'nouveaux_forts')::integer <> 0 or (a ->> 'fin_proche_forts')::integer <> 0) then
      ecarts := ecarts || format('%s|%s|voit des avis', p_qui, j);
    end if;
    insert into t_compte values (p_cas, p_qui, j, (a ->> 'nouveaux_forts')::integer, (a ->> 'fin_proche_forts')::integer,
      (a ->> 'fin_proche_forts_du_jour')::integer, (av ->> 'troisieme')::boolean);
  end loop;

  -- Par défaut : le jour de Zurich, avec les décomptes (ce que la mise en page demandera hors de l'écran Aujourd'hui).
  defaut := public.pastille();
  appels := appels + 1;
  j := (now() at time zone 'Europe/Zurich')::date;
  if defaut is distinct from public.pastille(j, true) then ecarts := ecarts || format('%s|%s|par défaut', p_qui, j); end if;

  -- Un réglage refusé (22023).
  etat := null;
  begin
    perform public.pastille(null, null);
  exception when others then
    get stacked diagnostics etat = returned_sqlstate;
  end;
  if etat is distinct from '22023' then ecarts := ecarts || format('%s|-|decomptes nul : %s', p_qui, coalesce(etat, 'accepté')); end if;

  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  insert into t_ecarts select p_cas, split_part(x, '|', 1), nullif(split_part(x, '|', 2), '-')::date, split_part(x, '|', 3) from unnest(ecarts) x;
  return appels;
end;
$f$;

-- 2. La base telle quelle.
select pg_temp.comparer('base', q.qui, q.id, q.tout) from t_qui q \g /dev/null

-- 3. Des décisions sur la plupart des avis, dans cette transaction seulement (la règle de supabase/tests/accueil.sql) : pour
-- chaque entreprise active et sept avis sur dix encore sans décision, écarter, garder ou plus tard (échu ou à venir) ; et pour
-- tout le chantier sur vingt autres : écarter, plus tard échu, garder, garder pour une entreprise cochée.
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, reason, geste, origine)
select x.pid, x.cid,
  case when x.h < 55 then 'ecarter' when x.h < 80 then 'garder' else 'plus_tard' end,
  case when x.h >= 80 then case when x.h % 2 = 0 then current_date - 2 else current_date + 15 end end,
  case when x.h < 55 then 'trop_loin' end, gen_random_uuid(), 'entreprise'
from (select p.id as pid, c.id as cid, abs(hashtext(p.id::text || c.id::text)) % 100 as h
      from public.projects p cross join public.companies c
      where c.is_active and abs(hashtext(p.id::text)) % 100 < 70
        and not exists (select 1 from public.project_company_triage t where t.project_id = p.id)) x;
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, reason, cochees, geste, origine)
select x.id, null,
  case x.n % 4 when 0 then 'ecarter' when 1 then 'plus_tard' else 'garder' end,
  case when x.n % 4 = 1 then current_date - 1 end,
  case when x.n % 4 = 0 then 'trop_loin' end,
  case when x.n % 4 = 3 then array[(select c.id from public.companies c where c.is_active order by c.id limit 1)] else '{}'::uuid[] end,
  gen_random_uuid(), 'reprise'
from (select p.id, row_number() over (order by md5(p.id::text)) as n from public.projects p
      where not exists (select 1 from public.project_company_triage t where t.project_id = p.id)
      order by md5(p.id::text) limit 20) x;
select pg_temp.comparer('décisions', q.qui, q.id, q.tout) from t_qui q \g /dev/null

-- 4. Une offre forte à la fois nouvelle et proche de sa fin, même quand tous les avis de la copie ont vieilli.
-- Demain, la même offre compte encore en fin proche mais plus dans les entrées du jour.
insert into public.companies (name, cfc_codes, cantons, is_active)
values ('[Essai] Pastille', '{9951}', '{VD}', true);
with offre as (
  insert into public.projects (source, source_ref, kind, canton, commune, title, offer_deadline, created_at)
  values ('vd_camac', '[Essai] Pastille', 'appel_offres', 'VD', 'Vevey', '[Essai] Pastille', now() + interval '3 days', now())
  returning id
)
insert into public.project_analyses (project_id, summary, size, trades, model)
select id, '[Essai] Pastille', 'moyen', '[{"cfc": "9951", "confidence": "haute"}]'::jsonb, '[Essai]' from offre;

-- Des avis entrés aujourd'hui, dans cette transaction seulement : la moitié des appels d'offres qui finissent dans 7 jours
-- (heure limite pas passée), et un avis sur dix des autres, entrés il y a une minute (ou à minuit passé d'une seconde, si
-- l'essai tourne dans la première minute du jour).
update public.projects p
set created_at = greatest(now() - interval '1 minute', ((now() at time zone 'Europe/Zurich')::date)::timestamp at time zone 'Europe/Zurich' + interval '1 second')
where case when p.kind = 'appel_offres' and p.offer_deadline > now() and public.jour_limite(p.offer_deadline) <= (now() at time zone 'Europe/Zurich')::date + 7
        then abs(hashtext(p.id::text)) % 2 = 0
        else abs(hashtext(p.id::text)) % 10 = 0 end;
select pg_temp.comparer('avis du jour', q.qui, q.id, q.tout) from t_qui q \g /dev/null

-- 5. Une entreprise rendue inactive, dans cette transaction seulement.
update public.companies set is_active = false where id = (select id from public.companies where is_active order by id desc limit 1);
select pg_temp.comparer('une inactive', q.qui, q.id, q.tout) from t_qui q \g /dev/null

do $$
declare
  faux text;
  aujourdhui date := (now() at time zone 'Europe/Zurich')::date;
begin
  assert (select count(*) from t_qui where id is not null) = 3, 'il faut un administrateur et un membre dans la base locale';
  select string_agg(cas || ' : ' || quoi || ' (' || qui || ', ' || coalesce(jour::text, '-') || ')', ' ; ') into faux from t_ecarts;
  assert faux is null, format('pastille diffère de ce que la pastille calcule avec les appels d''avant : %s', left(faux, 2000));
  -- L'essai a porté sur quelque chose : sans avis du jour (aujourd'hui, base telle quelle), avec des avis depuis minuit, la
  -- troisième lecture avec des avis comptés une seule fois, et aujourd'hui avec des avis du jour (essai 4).
  assert exists (select 1 from t_compte where cas = 'base' and qui = 'admin' and jour = aujourdhui and nouveaux_forts = 0),
    'aujourd''hui sans avis du jour (base telle quelle)';
  assert exists (select 1 from t_compte where qui = 'admin' and troisieme and du_jour > 0), 'la troisième lecture, avec des avis communs';
  assert exists (select 1 from t_compte where qui = 'membre' and troisieme and du_jour > 0), 'la troisième lecture, pour un membre';
  assert exists (select 1 from t_compte where cas = 'avis du jour' and qui = 'admin' and jour = aujourdhui and troisieme and du_jour > 0),
    'aujourd''hui, avec des avis du jour et la troisième lecture';
  assert exists (select 1 from t_compte where qui = 'admin' and not troisieme and nouveaux_forts = 0 and fin_proche_forts > 0),
    'des appels d''offres forts sans avis du jour';
  assert not exists (select 1 from t_compte where qui = 'hors équipe' and (nouveaux_forts > 0 or fin_proche_forts > 0)),
    'hors de l''équipe : rien';
end;
$$;

select format('pastille : tous les essais passent (%s jours comparés, dont %s avec la troisième lecture : %s)',
  count(*), count(*) filter (where troisieme),
  string_agg(distinct cas, ', '))
from t_compte;
rollback;
