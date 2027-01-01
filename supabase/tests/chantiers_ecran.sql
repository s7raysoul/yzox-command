-- Essais de la migration 20261122100000 (« l'écran Chantiers en une lecture ») sur la base locale, sans rien y laisser : tout
-- tourne dans une transaction annulée (les décisions et l'entreprise rendue inactive des essais 3 et 4 aussi). On compare,
-- au caractère près, chaque partie de chantiers_ecran() à l'appel qu'elle remplace (chantiers_page, chantiers_chiffres,
-- chantiers_chiffres_par_entreprise, day_counts), sous le rôle authenticated et l'identité de chaque personne, comme par l'API :
--   1. droits et réglages : ceux de chantiers_page et d'accueil (security invoker, stable, search_path vide,
--      plan_cache_mode), exécutée par authenticated et service_role seulement ;
--   2. la base telle quelle : un administrateur, un membre, et un compte connecté hors de l'équipe (sans profil : il ne doit
--      rien voir, ni plus ni moins qu'avec les appels d'avant) ; pour toutes les entreprises, chacune, deux, toutes nommées,
--      une inconnue, une liste vide et un doublon ; avec les réglages de l'écran (Nouveau par 50, une autre étape : 0 ligne,
--      une note minimale, une position, une clé de suite, les nombres par entreprise, les décomptes d'une autre entreprise,
--      un « depuis ») ; une clé de suite refusée (22023) comme par chantiers_page ;
--   3. de même avec des décisions sur la plupart des avis (garder, plus tard échu ou à venir, écarter, pour tout le chantier) ;
--   4. de même avec une entreprise rendue inactive.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/chantiers_ecran.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 1. Droits et réglages.
do $$
declare
  f regprocedure := to_regprocedure('public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz, text, text, boolean)');
  modele regprocedure := to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)');
begin
  assert f is not null, '1 : public.chantiers_ecran absente (ou pas avec cette signature)';
  assert (select count(*) from pg_proc where proname = 'chantiers_ecran' and pronamespace = 'public'::regnamespace) = 1,
    '1 : une seule chantiers_ecran (deux versions rendraient l''appel ambigu pour l''API)';
  assert not has_function_privilege('anon', f, 'execute'), '1 : anon n''exécute pas chantiers_ecran';
  assert has_function_privilege('authenticated', f, 'execute'), '1 : authenticated exécute chantiers_ecran';
  assert has_function_privilege('service_role', f, 'execute'), '1 : service_role exécute chantiers_ecran';
  assert not exists (select 1 from pg_proc pr, aclexplode(pr.proacl) a where pr.oid = f and a.grantee = 0), '1 : aucun droit pour public';
  -- Le même mode, les mêmes réglages que chantiers_page (la fonction qu'elle réunit) et qu'accueil.
  assert (select p.prosecdef = m.prosecdef and p.provolatile = m.provolatile and p.proconfig = m.proconfig
          from pg_proc p, pg_proc m where p.oid = f and m.oid = modele),
    '1 : chantiers_ecran a le mode et les réglages de chantiers_page';
  assert (select not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""', 'plan_cache_mode=force_custom_plan']
          from pg_proc p where p.oid = f), '1 : security invoker, stable, search_path vide, plan_cache_mode';
  -- Les fonctions qu'elle réunit, avec les mêmes droits (aucune n'est ouverte à anon).
  assert not has_function_privilege('anon', 'public.chantiers_chiffres_par_entreprise(integer, timestamptz)', 'execute')
    and not has_function_privilege('anon', modele, 'execute')
    and not has_function_privilege('anon', 'public.day_counts(date, uuid)', 'execute'), '1 : les fonctions réunies restent fermées à anon';
end;
$$;

create temp table t_ecarts (cas text, qui text, choix text, reglage text, quoi text) on commit drop;
create temp table t_compte (cas text, appels integer) on commit drop;

-- Les personnes : l'administrateur et le membre de la base locale, et un compte connecté sans profil (hors de l'équipe).
create temp table t_qui on commit drop as
  select 'admin' as qui, (select id from public.profiles where role = 'admin' order by id limit 1) as id, true as tout
  union all select 'membre', (select id from public.profiles where role = 'membre' order by id limit 1), true
  union all select 'hors équipe', '00000000-0000-4000-8000-00000000e55a'::uuid, false;

-- La comparaison, sous le rôle authenticated et l'identité p_id (comme l'API : set local role, request.jwt.claims). Rend
-- les écarts (texte) ; tout ce qui est lu l'est sous ce rôle (les règles d'accès s'appliquent à l'un comme à l'autre).
create function pg_temp.comparer(p_cas text, p_qui text, p_id uuid, p_tout boolean) returns integer language plpgsql as $f$
declare
  j date := (now() at time zone 'Europe/Zurich')::date;
  dep timestamptz := date_trunc('day', now()) - interval '1 day';
  c record;
  rv record;
  a jsonb;
  nv jsonb;
  attendu jsonb;
  l text;
  n integer;
  cle text;
  e uuid;
  autre uuid;
  ecarts text[] := '{}';
  appels integer := 0;
  etat text;
  msg_a text;
  msg_b text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  for c in
    select * from (
      select 1 as o, 'toutes' as nom, null::uuid[] as ids
      union all select 2, 'une ' || co.id, array[co.id] from public.companies co
      union all select 3, 'deux', (select array_agg(id order by id) from (select id from public.companies where is_active order by id limit 2) x)
      union all select 4, 'toutes nommées', (select array_agg(id order by id) from public.companies where is_active)
      union all select 5, 'inconnue', array['00000000-0000-4000-8000-000000000000'::uuid]
      union all select 6, 'vide', '{}'::uuid[]
      union all select 7, 'doublon', (select array[id, id] from public.companies where is_active order by id limit 1)
    ) x
    -- Hors de l'équipe : toutes, et une entreprise (il ne voit aucune entreprise : la liste des entreprises est vide).
    where p_tout or x.o in (1, 5)
    order by x.o, x.nom
  loop
    -- L'entreprise des décomptes : la seule du choix (doublons ôtés), sinon toutes ; et une autre (celle de l'appareil peut
    -- différer de celle de la page, ?entreprise=).
    e := (select case when count(distinct x) = 1 and count(*) = count(x) then min(x::text)::uuid end from unnest(c.ids) x);
    autre := (select co.id from public.companies co where co.is_active and co.id is distinct from e order by co.id limit 1);
    -- La clé de suite de la première page de Nouveau (sans note, puis note 4), telle que l'écran la reçoit.
    for rv in
      select * from (values
        -- étiquette, limite, après, note, clé (0 : aucune ; 1 : celle de la page 1), lignes par étape, par entreprise, décomptes, entreprise des décomptes (0 : e ; 1 : autre), depuis
        ('écran', 50, 0, null::integer, 0, 300, false, true, 0, false),
        ('écran toutes', 50, 0, null, 0, 300, true, true, 0, false),
        ('autre étape', 0, 0, null, 0, 300, false, true, 0, false),
        ('note 4 position 100', 50, 100, 4, 0, 300, false, true, 1, false),
        ('note 3 clé', 50, 0, 3, 1, 300, true, false, 0, false),
        ('clé', 50, 0, null, 1, 300, false, true, 0, false),
        ('500 sans décomptes', 500, 0, null, 0, 500, true, false, 0, false),
        ('depuis', 20, 0, null, 0, 5, true, true, 1, true)
      ) as v(nom, limite, apres, note, avec_cle, limite_etapes, par, decomptes, de_autre, avec_depuis)
      -- Le membre et le compte hors de l'équipe : les réglages de l'écran, une note, une clé.
      where p_qui = 'admin' or v.nom in ('écran', 'écran toutes', 'note 4 position 100', 'clé')
    loop
      cle := case when rv.avec_cle = 1 then
        public.chantiers_page(c.ids, 'nouveau', rv.limite, 0, rv.note, null, true, case when rv.avec_depuis then dep end) ->> 'suite_cle' end;
      a := public.chantiers_ecran(c.ids, rv.limite, rv.apres, rv.note, cle, rv.limite_etapes, rv.par, rv.decomptes,
        case when rv.de_autre = 1 then autre else e end, case when rv.avec_depuis then dep end);
      appels := appels + 1;
      -- nouveau : la première lecture de Chantiers (lancerChantiers), nombres compris.
      nv := public.chantiers_page(c.ids, 'nouveau', rv.limite, rv.apres, rv.note, null, true, case when rv.avec_depuis then dep end, cle);
      if a -> 'nouveau' is distinct from nv then ecarts := ecarts || format('%s|%s|%s|nouveau', p_qui, c.nom, rv.nom); end if;
      -- sans_filtre : les nombres sans note minimale (lireChiffresDuJour), seulement avec une note.
      attendu := case when rv.note is not null then public.chantiers_chiffres(c.ids, null, case when rv.avec_depuis then dep end) else 'null'::jsonb end;
      if a -> 'sans_filtre' is distinct from attendu then ecarts := ecarts || format('%s|%s|%s|sans_filtre', p_qui, c.nom, rv.nom); end if;
      -- etapes : chaque étape de Gardé à Signé (lireListe), lue si les nombres de Nouveau ne la disent pas vide.
      foreach l in array array['garde', 'contacte', 'devis', 'signe'] loop
        n := (nv -> 'chiffres' -> 'etapes' ->> l)::integer;
        attendu := case when n > 0 then public.chantiers_page(c.ids, l, rv.limite_etapes, 0, null, null, false, case when rv.avec_depuis then dep end) else 'null'::jsonb end;
        if not (a -> 'etapes') ? l or a -> 'etapes' -> l is distinct from attendu then
          ecarts := ecarts || format('%s|%s|%s|etapes %s', p_qui, c.nom, rv.nom, l);
        end if;
      end loop;
      if (select array_agg(k order by k) from jsonb_object_keys(a -> 'etapes') k) is distinct from array['contacte', 'devis', 'garde', 'signe'] then
        ecarts := ecarts || format('%s|%s|%s|clés des étapes', p_qui, c.nom, rv.nom);
      end if;
      -- par_entreprise : la rangée « Par entreprise » (lireNouveauParEntreprise), en « Toutes » seulement.
      attendu := case when c.ids is null and rv.par then public.chantiers_chiffres_par_entreprise(null, case when rv.avec_depuis then dep end) else 'null'::jsonb end;
      if a -> 'par_entreprise' is distinct from attendu then ecarts := ecarts || format('%s|%s|%s|par_entreprise', p_qui, c.nom, rv.nom); end if;
      -- day_counts : les décomptes de la coque (computeDayCounts) pour l'entreprise demandée.
      attendu := case when rv.decomptes then public.day_counts(j, case when rv.de_autre = 1 then autre else e end) else 'null'::jsonb end;
      if a -> 'day_counts' is distinct from attendu then ecarts := ecarts || format('%s|%s|%s|day_counts', p_qui, c.nom, rv.nom); end if;
      if a ->> 'jour' is distinct from j::text or a ->> 'jour' is distinct from nv ->> 'jour' then
        ecarts := ecarts || format('%s|%s|%s|jour', p_qui, c.nom, rv.nom);
      end if;
      if (select array_agg(k order by k) from jsonb_object_keys(a) k) is distinct from array['day_counts', 'etapes', 'jour', 'nouveau', 'par_entreprise', 'sans_filtre'] then
        ecarts := ecarts || format('%s|%s|%s|clés', p_qui, c.nom, rv.nom);
      end if;
      -- Hors de l'équipe : rien à voir (aucune ligne, aucun avis compté), comme avec les appels d'avant.
      if p_qui = 'hors équipe' and ((a -> 'nouveau' ->> 'total')::integer <> 0 or jsonb_array_length(a -> 'nouveau' -> 'lignes') <> 0
          or exists (select 1 from jsonb_each(a -> 'etapes') x where x.value <> 'null'::jsonb)
          or (a -> 'nouveau' -> 'chiffres' -> 'etapes' ->> 'nouveau')::integer <> 0) then
        ecarts := ecarts || format('%s|%s|%s|voit des chantiers', p_qui, c.nom, rv.nom);
      end if;
    end loop;

    -- Une clé de suite refusée : illisible, puis d'une autre liste (celle de Gardé, ou d'un autre choix d'entreprises) :
    -- 22023 et le même message que chantiers_page.
    foreach cle in array array['illisible',
      coalesce(public.chantiers_page(c.ids, 'garde', 1, 0, p_chiffres => false) ->> 'suite_cle', 'illisible'),
      coalesce(public.chantiers_page(case when c.ids is null then (select array[min(co.id::text)::uuid] from public.companies co where co.is_active) end,
        'nouveau', 1, 0) ->> 'suite_cle', 'illisible')] loop
      msg_a := null;
      msg_b := null;
      begin
        perform public.chantiers_ecran(c.ids, 50, 0, null, cle);
      exception when others then
        get stacked diagnostics etat = returned_sqlstate;
        msg_a := etat || ' ' || sqlerrm;
      end;
      begin
        perform public.chantiers_page(c.ids, 'nouveau', 50, 0, null, null, true, null, cle);
      exception when others then
        get stacked diagnostics etat = returned_sqlstate;
        msg_b := etat || ' ' || sqlerrm;
      end;
      if msg_a is null or msg_a not like '22023 %' or msg_a is distinct from msg_b then
        ecarts := ecarts || format('%s|%s|clé refusée|%s ≠ %s', p_qui, c.nom, coalesce(msg_a, 'aucune erreur'), coalesce(msg_b, 'aucune erreur'));
      end if;
    end loop;
  end loop;

  -- Des réglages refusés (22023), comme ceux de chantiers_page.
  foreach l in array array['etapes', 'par', 'limite'] loop
    msg_a := null;
    begin
      case l
        when 'etapes' then perform public.chantiers_ecran(p_limite_etapes => 501);
        when 'par' then perform public.chantiers_ecran(p_par_entreprise => null);
        else perform public.chantiers_ecran(p_limite => 501);
      end case;
    exception when others then
      get stacked diagnostics etat = returned_sqlstate;
      msg_a := etat;
    end;
    if msg_a is distinct from '22023' then ecarts := ecarts || format('%s|réglage refusé %s|%s', p_qui, l, coalesce(msg_a, 'accepté')); end if;
  end loop;

  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  insert into t_ecarts select p_cas, split_part(x, '|', 1), split_part(x, '|', 2), split_part(x, '|', 3), split_part(x, '|', 4) from unnest(ecarts) x;
  insert into t_compte values (p_cas, appels);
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

-- 4. Une entreprise rendue inactive, dans cette transaction seulement.
update public.companies set is_active = false where id = (select id from public.companies where is_active order by id desc limit 1);
select pg_temp.comparer('une inactive', q.qui, q.id, q.tout) from t_qui q \g /dev/null

do $$
declare
  faux text;
begin
  assert (select count(*) from t_qui where id is not null) = 3, 'il faut un administrateur et un membre dans la base locale';
  select string_agg(cas || ' : ' || quoi || ' (' || qui || ', ' || choix || ', ' || reglage || ')', ' ; ') into faux from t_ecarts;
  assert faux is null, format('chantiers_ecran diffère des appels qu''elle remplace : %s', left(faux, 2000));
  -- L'essai a porté sur quelque chose : des lignes Nouveau, et des étapes Gardé à Signé lues (les décisions de l'essai 3).
  -- Par défaut, ni nombres par entreprise ni décomptes (rien n'est calculé pour eux).
  assert (select x -> 'par_entreprise' = 'null'::jsonb and x -> 'day_counts' = 'null'::jsonb and x -> 'sans_filtre' = 'null'::jsonb
          from public.chantiers_ecran() x), 'par défaut : par_entreprise, day_counts et sans_filtre nuls';
  assert (select sum(appels) from t_compte) > 300, format('trop peu de lectures comparées (%s)', (select sum(appels) from t_compte));
  assert exists (select 1 from public.chantiers_rail_partiel(null, null, null, false) r where r.etape = 'garde')
    and exists (select 1 from public.chantiers_rail_partiel(null, null, null, false) r where r.etape = 'nouveau'),
    'des lignes Nouveau et Gardé';
end;
$$;

select format('chantiers_ecran : tous les essais passent (%s lectures comparées : %s)', sum(n), string_agg(cas || ' ' || n, ', ' order by o))
from (select cas, sum(appels) as n, case cas when 'base' then 1 when 'décisions' then 2 else 3 end as o from t_compte group by cas) x;
rollback;
