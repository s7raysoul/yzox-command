-- 20270101100000. Tous les avis, analyses, décisions, devis et comptes d'essai disparaissent au rollback.
-- Les dates et les données de référence restent les mêmes pendant toutes les comparaisons.
\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local plpgsql.check_asserts = on;

-- Une seule signature par nom. Les anciens arguments suffisent encore aux appels de l'accueil et de l'écran.
do $$
declare
  f regprocedure;
  p record;
begin
  foreach f in array array[
    'public.chantiers_page_sur(public.ligne_du_rail[], uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'::regprocedure,
    'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'::regprocedure,
    'public.chantiers_ecran(uuid[], integer, integer, integer, text, integer, boolean, boolean, uuid, timestamptz, text, text, boolean)'::regprocedure
  ] loop
    select * into strict p from pg_proc where oid = f;
    assert (select count(*) from pg_proc x where x.pronamespace = p.pronamespace and x.proname = p.proname) = 1,
      format('%s ambiguë pour l''API', p.proname);
    assert p.pronargs - p.pronargdefaults = case when p.proname = 'chantiers_page_sur' then 1 else 0 end,
      format('%s a changé les paramètres obligatoires', p.proname);
    assert not p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=""', 'plan_cache_mode=force_custom_plan'],
      format('%s doit être stable, avec les droits de l''appelant et le chemin de recherche vide', p.proname);
    assert has_function_privilege('authenticated', f, 'execute') and has_function_privilege('service_role', f, 'execute')
      and not has_function_privilege('anon', f, 'execute') and not exists (select 1 from aclexplode(p.proacl) where grantee = 0),
      format('droits de %s', p.proname);
  end loop;
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e7010000-0000-4000-8000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'essai-types@exemple.invalid', '{"full_name":"[Essai] Types"}');
update public.profiles set role = 'membre' where id = 'e7010000-0000-4000-8000-000000000001';
insert into public.companies (id, name, short_name, cfc_codes, cantons) values
  ('e7010000-0000-4000-8000-00000000000a', '[Essai] Types A', '[Essai] A', '{9981}', '{VD}'),
  ('e7010000-0000-4000-8000-00000000000b', '[Essai] Types B', '[Essai] B', '{9982}', '{VD}');

-- Isoler la collecte de l'essai avec p_depuis, même si la base contient déjà des avis. Dans la commune, pour A,
-- 63 et 70 Nouveau, puis deux Gardé, deux Plus tard, un devis, un clos et un ou deux terminés. Pour B, les cinq
-- premiers avis décidés par A sont encore Nouveau. Les échéances alternent les deux types à note égale.
create temp table t_contexte on commit drop as
  select greatest(now(), max(created_at) + interval '1 second') as depuis,
    (now() at time zone 'Europe/Zurich')::date as jour from public.projects;
grant select on t_contexte to authenticated;
create temp table t_avis on commit drop as
  select gen_random_uuid() as id, s.sorte, i, i - s.n as apres_nouveau,
    t.jour + case when i > s.n + 6 then -20 when i = s.n + 6 then -3 else 1 + i % 6 end as fin
  from t_contexte t, (values ('appel_offres', 63, 1), ('enquete', 70, 2)) as s(sorte, n, termines),
    generate_series(1, s.n + 6 + s.termines) i;
insert into public.projects (id, source, source_ref, kind, canton, commune, title, published_on, inquiry_end, offer_deadline, created_at)
select a.id, case a.sorte when 'enquete' then 'vd_camac' else 'simap' end, '[Essai] Type ' || a.i, a.sorte, 'VD',
  case when a.i % 2 = 0 then 'EssaiTypes (VD)' else 'EssaiTypes' end, '[Essai] ' || a.sorte || ' ' || a.i, t.jour - 30,
  case when a.sorte = 'enquete' then a.fin end,
  case when a.sorte = 'appel_offres' then (a.fin + time '12:00') at time zone 'Europe/Zurich' end, t.depuis
from t_avis a cross join t_contexte t;
-- Pour A, neuf ou dix séries de 5, 4, 3, 2, 1, 0 et sans note, par le calcul habituel (aucune écriture des notes).
insert into public.project_analyses (project_id, trades, model, work_type, is_relevant_work, summary)
select id, case when i % 7 in (5, 6) then '[]'::jsonb
    else jsonb_build_array(jsonb_build_object('cfc', '9981', 'confidence',
      case i % 7 when 1 then 'haute' when 2 then 'moyenne' else 'faible' end, 'reason', '[Essai] Types')) end,
  '[Essai]', 'transformation', i % 7 not in (4, 6), '[Essai] Types'
from t_avis where i % 7 <> 0;
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, geste, origine)
select a.id, 'e7010000-0000-4000-8000-00000000000a', case when a.apres_nouveau <= 2 then 'garder' else 'plus_tard' end,
  case when a.apres_nouveau > 2 then t.jour + 1 end, gen_random_uuid(), 'entreprise'
from t_avis a cross join t_contexte t where a.apres_nouveau between 1 and 4;
insert into public.quotes (company_id, project_id, title, description)
select 'e7010000-0000-4000-8000-00000000000a', id, '[Essai] Devis lié', '[Essai]' from t_avis where apres_nouveau = 5;
insert into public.quotes (company_id, title, description)
values ('e7010000-0000-4000-8000-00000000000a', '[Essai] Devis sur plans seul', '[Essai]');

-- Référence indépendante du filtre SQL, dans l'ordre intégral de la page « Tout ».
create function pg_temp.du_type(p_page jsonb, p_type text) returns jsonb language sql as $$
  select coalesce(jsonb_agg(l order by o), '[]'::jsonb)
  from jsonb_array_elements(p_page -> 'lignes') with ordinality x(l, o) where l ->> 'sorte' = p_type
$$;
create function pg_temp.refus(p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'Refus 22023 attendu pour %', p_sql;
exception when sqlstate '22023' then null;
end;
$$;

set local role authenticated;
set local request.jwt.claims = '{"sub":"e7010000-0000-4000-8000-000000000001","role":"authenticated"}';

-- Une liste hors des étapes et la commune. Lire deux pages avec la clé, puis la seconde par sa position.
do $$
declare
  ids constant uuid[] := '{e7010000-0000-4000-8000-00000000000a}';
  dep timestamptz := (select depuis from t_contexte);
  matin jsonb := public.chantiers_page(ids, 'nouveaux_du_matin', 500, p_depuis => dep);
  commune jsonb := public.chantiers_page(ids, p_commune => 'EssaiTypes', p_canton => 'VD');
  cles text[] := array[pg_temp.du_type(matin, 'appel_offres') #>> '{0,cle}', pg_temp.du_type(matin, 'enquete') #>> '{0,cle}'];
  t record;
  p jsonb;
  suite jsonb;
  pos jsonb;
  chiffres jsonb;
  cle text;
begin
  assert (matin ->> 'total')::int = 133 and jsonb_array_length(matin -> 'lignes') = 133, 'Tout, 133 avis de la collecte';
  assert not (matin ?| array['premier_rang', 'offres_deposees']), 'forme inchangée de la première page ordinaire';
  assert (select count(distinct l ->> 'sorte') from jsonb_array_elements(matin -> 'lignes') with ordinality x(l, o) where o <= 50) = 2,
    'les types sont mélangés dès la première page';
  assert commune -> 'commune' @> '{"chantiers":148,"termines":3}' and (commune ->> 'total')::int = 148, 'Tout, y compris les trois terminés';
  for t in select * from (values ('appel_offres', 63, 1, 'enquete'), ('enquete', 70, 2, 'appel_offres')) s(sorte, n, termines, autre) loop
    p := public.chantiers_page(ids, 'nouveaux_du_matin', 50, p_depuis => dep, p_sorte => t.sorte);
    chiffres := p -> 'chiffres';
    assert (p ->> 'total')::int = t.n and (chiffres ->> 'nouveaux_du_matin')::int = t.n
      and jsonb_array_length(p -> 'lignes') = 50 and (p ->> 'suite')::boolean, t.sorte || ' avant la limite de 50';
    assert (chiffres ->> 'nouveaux_du_matin_sans_note')::int = t.n / 7 and
      (select count(*) = 6 and bool_and(value::int = t.n / 7) from jsonb_each_text(chiffres -> 'nouveaux_du_matin_par_note')),
      t.sorte || ' répartition de 5 à 0 et sans note';
    cle := p ->> 'suite_cle';
    suite := public.chantiers_page(ids, 'nouveaux_du_matin', 50, p_depuis => dep, p_apres_cle => cle, p_sorte => t.sorte);
    pos := public.chantiers_page(ids, 'nouveaux_du_matin', 50, 50, p_depuis => dep, p_sorte => t.sorte);
    assert not (pos ? 'premier_rang') and pos @> '{"apres":50}' and suite = (pos || '{"apres":0,"premier_rang":51}'::jsonb)
      and not (suite ->> 'suite')::boolean and suite -> 'chiffres' = chiffres
      and (p -> 'lignes') || (suite -> 'lignes') = pg_temp.du_type(matin, t.sorte), t.sorte || ' suite sans oubli ni doublon';
    perform pg_temp.refus(format('select public.chantiers_page(%L, ''nouveaux_du_matin'', p_depuis => %L, p_apres_cle => %L, p_sorte => %L)',
      ids, dep, cle, t.autre));
    p := public.chantiers_page(ids, p_cles => cles, p_depuis => dep, p_sorte => t.sorte);
    assert p -> 'lignes' = jsonb_build_array(pg_temp.du_type(matin, t.sorte) -> 0), t.sorte || ' deux avis demandés, un seul du type';
    assert public.chantiers_page(ids, p_cle => p #>> '{lignes,0,cle}', p_sorte => t.autre) -> 'lignes' = '[]'::jsonb,
      t.sorte || ' avis seul exclu par le type';

    p := public.chantiers_page(ids, p_limite => 50, p_commune => 'EssaiTypes', p_canton => 'VD', p_sorte => t.sorte);
    assert (p ->> 'total')::int = t.n + 6 + t.termines and (p #>> '{commune,chantiers}')::int = (p ->> 'total')::int
      and (p #>> '{commune,termines}')::int = t.termines and (p #>> '{chiffres,etapes,nouveau}')::int = t.n
      and p #> '{chiffres,hors_rail}' @> '{"clos":1,"plus_tard":2}', t.sorte || ' nombres de la commune';
    if t.sorte = 'appel_offres' then
      assert (p #>> '{chiffres,fin_proche}')::int = t.n + 2 and (p #>> '{chiffres,offres_a_decider}')::int > 0
        and p #> '{chiffres,fin_proche_a_decider_par_note}' = chiffres -> 'nouveaux_du_matin_par_note'
        and (p #>> '{chiffres,fin_proche_a_decider_sans_note}')::int = t.n / 7, 'offres à échéance proche, dont deux gardées';
    else
      assert p -> 'chiffres' @> '{"fin_proche":0,"offres_a_decider":0,"offres_a_rendre":0}', 'aucune offre parmi les enquêtes';
    end if;
    cle := p ->> 'suite_cle';
    suite := public.chantiers_page(ids, p_limite => 50, p_commune => 'EssaiTypes (VD)', p_canton => 'VD', p_apres_cle => cle, p_sorte => t.sorte);
    assert (p -> 'lignes') || (suite -> 'lignes') = pg_temp.du_type(commune, t.sorte)
      and suite #>> '{lignes,-1,hors_rail}' = 'termine' and not (suite ->> 'suite')::boolean, t.sorte || ' commune et terminés';
    perform pg_temp.refus(format('select public.chantiers_page(%L, p_commune => ''EssaiTypes'', p_canton => ''VD'', p_apres_cle => %L, p_sorte => %L)',
      ids, cle, t.autre));
    p := public.chantiers_page(ids, p_note_min => 4, p_commune => 'EssaiTypes', p_canton => 'VD', p_sorte => t.sorte);
    assert (p ->> 'total')::int = 3 * (t.n / 7) + 6 + t.termines and (p #>> '{commune,termines}')::int = t.termines,
      t.sorte || ' une note basse ne transforme pas un avis en terminé';
    p := public.chantiers_page(ids, 'plus_tard', 1, p_commune => 'EssaiTypes', p_canton => 'VD', p_sorte => t.sorte);
    suite := public.chantiers_page(ids, 'plus_tard', 1, p_commune => 'EssaiTypes', p_canton => 'VD', p_sorte => t.sorte,
      p_apres_cle => p ->> 'suite_cle');
    assert (p ->> 'total')::int = 2 and (p ->> 'suite')::boolean and not (suite ->> 'suite')::boolean
      and p #>> '{lignes,0,sorte}' = t.sorte and suite #>> '{lignes,0,sorte}' = t.sorte
      and p #>> '{lignes,0,cle}' <> suite #>> '{lignes,0,cle}', t.sorte || ' Plus tard';
  end loop;
end;
$$;

-- Avec une entreprise, comparer l'écran au rail de « Tout » dont on a extrait le type avant tout calcul de page.
-- Cela couvre aussi les autres avis éventuellement présents sur la base locale, quel que soit leur nombre.
do $$
declare
  ids constant uuid[] := '{e7010000-0000-4000-8000-00000000000a}';
  rail public.ligne_du_rail[];
  extrait public.ligne_du_rail[];
  tout jsonb;
  e jsonb;
  attendu jsonb;
  suite jsonb;
  cle text;
  s text;
  autre text;
  etape text;
  d record;
  depart integer;
  notes jsonb;
begin
  select array_agg(x.ligne) into rail from public.chantiers_rail_choix(true, ids, null, null, null, false) x;
  -- Les dix et douze anciens paramètres positionnels, les clés v2 de l'ancienne application et les devis sans avis.
  tout := public.chantiers_ecran(ids, 50, 0, null, null, 10, true, false, null, null);
  assert tout -> 'nouveau' = public.chantiers_page(ids, 'nouveau', 50, 0, null, null, true, null, null, null, null, null)
    and tout -> 'par_entreprise' = 'null'::jsonb and tout -> 'sans_filtre' = 'null'::jsonb, 'appels sans les nouveaux arguments';
  assert tout = public.chantiers_ecran(ids, p_limite_etapes => 10, p_par_entreprise => true, p_sorte => null, p_depart_note => null),
    'Tout implicite ou explicite';
  assert tout #> '{etapes,devis}' @> '{"total":3,"offres_deposees":0}'
    and jsonb_array_length(pg_temp.du_type(tout #> '{etapes,devis}', 'devis_plans')) = 1, 'Tout garde le devis sur plans sans avis';
  e := public.chantiers_ecran(ids, p_limite => 0, p_devis_par_etat => true);
  assert (e #>> '{nouveau,chiffres,etapes,devis}')::int = 3
    and e #> '{etapes,devis}' @> '{"liste":"suivis_devis","total":0,"offres_deposees":0,"lignes":[],"suite":false,"suite_cle":null}',
    'trois devis au tableau par état, aucun suivi complémentaire';
  assert public.chantiers_ecran('{}', p_devis_par_etat => true) #> '{etapes,devis}' = 'null'::jsonb,
    'une étape vide reste nulle';
  cle := tout #>> '{nouveau,suite_cle}';
  assert split_part(convert_from(decode(translate(cle, '-_', '+/') || repeat('=', (4 - length(cle) % 4) % 4), 'base64'), 'UTF8'), '|', 2)
    = left(md5('nouveau|' || ids[1]::text || '||'), 12), 'empreinte de Tout inchangée';
  assert public.chantiers_ecran(ids, p_apres_cle => cle) -> 'nouveau'
    = (public.chantiers_page(ids, 'nouveau', 50, 50) || '{"apres":0,"premier_rang":51}'::jsonb), 'ancienne clé Tout encore acceptée';
  assert public.chantiers_chiffres(ids) = tout #> '{nouveau,chiffres}', 'ancien appel interne de chantiers_chiffres';
  select sum(value::int) into depart from jsonb_each_text(tout #> '{nouveau,chiffres,nouveau_par_note}');
  assert public.chantiers_ecran(ids, p_depart_note => 'sans') -> 'nouveau'
    = public.chantiers_page_sur(rail, ids, 'nouveau', 50, depart), 'ancien lien dn=sans sans filtre de type';
  foreach s in array array['appel_offres', 'enquete'] loop
    autre := case s when 'enquete' then 'appel_offres' else 'enquete' end;
    select array_agg(r) into extrait from unnest(rail) r where r.sorte = s;
    e := public.chantiers_ecran(ids, p_limite_etapes => 10, p_sorte => s);
    attendu := public.chantiers_page_sur(extrait, ids, 'nouveau', 50);
    assert (e -> 'nouveau') - 'suite_cle' = attendu - 'suite_cle' and (e #>> '{nouveau,suite}')::boolean,
      s || ' Nouveau, nombres et ordre du rail';
    assert e -> 'nouveau' = public.chantiers_page(ids, 'nouveau', 50, p_sorte => s), s || ' même page et même clé';
    assert e #> '{etapes,devis,lignes}' = pg_temp.du_type(tout #> '{etapes,devis}', s)
      and (e #>> '{etapes,devis,total}')::int = 1, s || ' seul le devis lié à ce type reste';
    foreach etape in array array['garde', 'contacte', 'devis', 'signe'] loop
      attendu := public.chantiers_page(ids, etape, 10, p_chiffres => false, p_sorte => s);
      assert (e #>> array['nouveau', 'chiffres', 'etapes', etape])::int = (attendu ->> 'total')::int
        and e -> 'etapes' -> etape = case when (attendu ->> 'total')::int > 0 then attendu else 'null'::jsonb end,
        s || ' étape ' || etape;
    end loop;
    cle := e #>> '{nouveau,suite_cle}';
    suite := public.chantiers_ecran(ids, p_apres_cle => cle, p_sorte => s) -> 'nouveau';
    assert suite = (public.chantiers_page(ids, 'nouveau', 50, 50, p_sorte => s) || '{"apres":0,"premier_rang":51}'::jsonb)
      and suite - 'suite_cle' = (public.chantiers_page_sur(extrait, ids, 'nouveau', 50, 50) - 'suite_cle'
        || '{"apres":0,"premier_rang":51}'::jsonb),
      s || ' deuxième page de Nouveau';
    perform pg_temp.refus(format('select public.chantiers_ecran(%L, p_apres_cle => %L, p_sorte => %L)', ids, cle, autre));
    perform pg_temp.refus(format('select public.chantiers_page(%L, ''nouveau'', p_apres_cle => %L, p_sorte => %L)', ids, cle, autre));
    perform pg_temp.refus(format('select public.chantiers_ecran(%L, p_apres_cle => %L)', ids, cle));
    perform pg_temp.refus(format('select public.chantiers_ecran(%L, p_apres_cle => %L, p_sorte => %L)', ids, tout #>> '{nouveau,suite_cle}', s));
    perform pg_temp.refus(format('select public.chantiers_ecran(%L, p_apres_cle => %L, p_sorte => %L, p_depart_note => ''4'')', ids, cle, s));

    -- Même passage qu'après les 300 lignes d'une colonne, avec une limite réduite pour forcer la suite.
    -- La première clé vient de l'écran, la suite de la seule page demandée, sans seuil de note sur Gardé.
    attendu := public.chantiers_ecran(ids, 0, p_note_min => 4, p_limite_etapes => 1, p_sorte => s) #> '{etapes,garde}';
    cle := attendu ->> 'suite_cle';
    suite := public.chantiers_page(ids, 'garde', 1, p_apres_cle => cle, p_sorte => s);
    assert (attendu ->> 'suite')::boolean and not (suite ->> 'suite')::boolean and (suite ->> 'total')::int = 2
      and (attendu -> 'lignes') || (suite -> 'lignes') = e #> '{etapes,garde,lignes}', s || ' suite de Gardé sans doublon';
    perform pg_temp.refus(format('select public.chantiers_page(%L, ''garde'', p_apres_cle => %L, p_sorte => %L)', ids, cle, autre));
    perform pg_temp.refus(format('select public.chantiers_page(%L, ''contacte'', p_apres_cle => %L, p_sorte => %L)', ids, cle, s));

    -- departDepuisNote additionne les effectifs du filtre, en partant des nombres sans seuil. Le départ s'applique
    -- au contenu comme au champ « apres », même si la note demandée est cachée par le seuil.
    notes := e #> '{nouveau,chiffres,nouveau_par_note}';
    for d in select * from (values ('4', null::int), ('3', null), ('2', null), ('sans', null), ('sans', 4), ('2', 4)) v(dn, seuil) loop
      select coalesce(sum(value::int), 0) into depart from jsonb_each_text(notes)
      where (d.seuil is null or key::int >= d.seuil) and (d.dn = 'sans' or key::int > nullif(d.dn, 'sans')::int);
      e := public.chantiers_ecran(ids, 5, p_note_min => d.seuil, p_sorte => s, p_depart_note => d.dn);
      attendu := public.chantiers_page_sur(extrait, ids, 'nouveau', 5, depart, d.seuil);
      assert depart > 0 and (e #>> '{nouveau,apres}')::int = depart and (e -> 'nouveau') - 'suite_cle' = attendu - 'suite_cle',
        format('%s, dn=%s, seuil %s, départ attendu %s', s, d.dn, d.seuil, depart);
      assert jsonb_array_length(e #> '{nouveau,lignes}') = 5 and (e #>> '{nouveau,lignes,0,note_tri}')
        is not distinct from case when d.seuil is null then nullif(d.dn, 'sans') end,
        format('%s, dn=%s, seuil %s, première note', s, d.dn, d.seuil);
      if d.seuil is not null then
        assert e -> 'sans_filtre' = public.chantiers_page_sur(extrait, ids, p_limite => 0) -> 'chiffres'
          and e #> '{nouveau,chiffres,nouveau_sans_note}' = e #> '{sans_filtre,nouveau_sans_note}',
          s || ' sans le seuil mais toujours du même type, sans note conservés';
      end if;
    end loop;
  end loop;
end;
$$;

-- « Toutes » : le seuil ne change ni le groupe des entreprises ni les décomptes de l'appareil. Les nombres par
-- entreprise sont ceux de son propre choix, et non ceux de l'étape la plus avancée du groupe.
do $$
declare
  a constant uuid := 'e7010000-0000-4000-8000-00000000000a';
  b constant uuid := 'e7010000-0000-4000-8000-00000000000b';
  dep timestamptz := (select depuis from t_contexte);
  t record;
  c uuid;
  e jsonb;
  par jsonb;
begin
  for t in select * from (values ('appel_offres', 63), ('enquete', 70)) s(sorte, n) loop
    e := public.chantiers_ecran(p_limite => 0, p_note_min => 4, p_par_entreprise => true, p_decomptes => true,
      p_decomptes_entreprise => b, p_depuis => dep, p_sorte => t.sorte);
    assert e -> 'day_counts' = public.day_counts((select jour from t_contexte), b), 'décomptes inchangés';
    assert (select count(*) from jsonb_object_keys(e -> 'par_entreprise')) = (select count(*) from public.companies where is_active),
      t.sorte || ' toutes les entreprises actives';
    foreach c in array array[a, b] loop
      par := e -> 'par_entreprise' -> c::text;
      assert par = public.chantiers_page(array[c], p_limite => 0, p_depuis => dep, p_sorte => t.sorte) -> 'chiffres'
        and (par ->> 'nouveaux_du_matin')::int = t.n + case when c = a then 0 else 5 end,
        format('%s compte séparé de %s', t.sorte, c);
    end loop;
    assert (e #>> '{sans_filtre,nouveaux_du_matin}')::int = t.n + 2 and e #> '{nouveau,lignes}' = '[]'::jsonb,
      t.sorte || ' dans Toutes, les deux Plus tard de A restent Nouveau pour B';
    assert (e #>> '{nouveau,chiffres,etapes,nouveau}')::int = (e #>> '{nouveau,total}')::int
      and (e #>> '{nouveau,chiffres,nouveaux_du_matin}')::int < t.n, 'les nombres tiennent compte du seuil';
  end loop;
  e := public.chantiers_ecran('{}', p_sorte => 'enquete', p_depart_note => 'sans');
  assert (e #>> '{nouveau,total}')::int = 0 and (e #>> '{nouveau,apres}')::int = 0,
    'un rail vide garde ses nombres à zéro';
end;
$$;

do $$
declare
  s text;
begin
  foreach s in array array['', 'tout', 'devis_plans', 'ENQUETE', 'enquete ', 'offre'] loop
    perform pg_temp.refus(format('select public.chantiers_page(p_sorte => %L)', s));
    perform pg_temp.refus(format('select public.chantiers_ecran(p_sorte => %L)', s));
  end loop;
  perform pg_temp.refus('select public.chantiers_ecran(p_depart_note => ''5'')');
  perform pg_temp.refus('select public.chantiers_ecran(p_depart_note => ''3'', p_apres => 1)');
  perform pg_temp.refus('select public.chantiers_ecran(p_devis_par_etat => null)');
  perform pg_temp.refus('select public.chantiers_page(p_liste => ''offres_deposees'')');
  foreach s in array array['appel_offres', 'enquete'] loop
    perform pg_temp.refus(format('select public.chantiers_ecran(p_sorte => %L, p_devis_par_etat => true)', s));
  end loop;
end;
$$;

-- Sur trois appels d'offres de A, un dépôt avec un devis perdu (et un devis actif de B sur le même avis),
-- un dépôt seul, et un dépôt sur l'avis qui porte déjà un devis actif de A. Seul le rail décide du sous-état.
reset role;
insert into public.offer_drafts (company_id, project_id, kind, status, content, depose_le, depose_par)
select 'e7010000-0000-4000-8000-00000000000a', id, 'offre', 'brouillon', '{"cover_letter":"[Essai] Dépôt"}', now(), 'simap'
from t_avis where sorte = 'appel_offres' and (i in (4, 5) or apres_nouveau = 5);
insert into public.quotes (company_id, project_id, title, description, status, outcome, outcome_updated_at)
select 'e7010000-0000-4000-8000-00000000000a', id, '[Essai] Devis perdu de A', '[Essai]', 'done', 'perdu', now()
from t_avis where sorte = 'appel_offres' and i = 4;
insert into public.quotes (company_id, project_id, title, description)
select 'e7010000-0000-4000-8000-00000000000b', id, '[Essai] Devis actif de B', '[Essai]'
from t_avis where sorte = 'appel_offres' and i = 4;
-- Deux lettres marquées « Devis envoyé ». La première enquête finit après les deux dépôts, la seconde a
-- déjà un devis de A dans le tableau. Elle ne doit pas réapparaître parmi les suivis.
insert into public.offer_drafts (company_id, project_id, kind, status, content, sent_at, outcome, quoted_at, outcome_updated_at)
select 'e7010000-0000-4000-8000-00000000000a', id, 'prise_de_contact', 'envoye',
  '{"email_subject":"[Essai]","email_body":"[Essai]"}', now(), 'devis', now(), now()
from t_avis where sorte = 'enquete' and (i = 11 or apres_nouveau = 5);
set local role authenticated;

do $$
declare
  ids constant uuid[] := '{e7010000-0000-4000-8000-00000000000a}';
  dep timestamptz := (select depuis from t_contexte);
  devis jsonb := public.chantiers_page(ids, 'devis', 10, p_depuis => dep);
  classique jsonb := public.chantiers_ecran(ids, 1, 0, 4, null, 2, false, false, null, dep, null, null);
  e jsonb := public.chantiers_ecran(ids, 1, p_note_min => 4, p_limite_etapes => 2, p_depuis => dep, p_devis_par_etat => true);
  p jsonb := e #> '{etapes,devis}';
  suite jsonb;
  suivis jsonb;
  filtre jsonb;
begin
  -- Extraire les suivis de la page complète d'origine, avec leurs notes, entreprises, pertinence et devis.
  select jsonb_agg(l order by o) into suivis from jsonb_array_elements(devis -> 'lignes') with ordinality x(l, o)
  where l ->> 'etape' = 'devis' and l ->> 'sous_etat' in ('devis_note', 'offre_deposee');
  assert devis @> '{"total":6,"offres_deposees":2}' and jsonb_array_length(suivis) = 3
    and devis #>> '{lignes,0,sous_etat}' <> 'offre_deposee' and devis #> '{lignes,0,brouillons}' @> '[{"sorte":"offre"}]'
    and devis #>> '{lignes,1,sous_etat}' <> 'devis_note' and devis #> '{lignes,1,brouillons}' @> '[{"sorte":"prise_de_contact"}]',
    'les deux devis actifs de A restent prioritaires sur le dépôt et la lettre, sans double compte';
  assert suivis #>> '{0,quote_id}' is not null and suivis #>> '{0,devis_statut}' = 'perdu'
    and jsonb_array_length(suivis #> '{0,devis}') = 2 and suivis #> '{1,devis}' = '[]'::jsonb,
    'pour A, ni le devis perdu ni le devis actif de B ne masquent le dépôt';
  assert suivis -> 2 @> '{"sorte":"enquete","sous_etat":"devis_note","quote_id":null,"brouillons":[{"statut":"envoye"}]}'
    and suivis #> '{2,devis}' = '[]'::jsonb,
    'la lettre marquée « Devis envoyé » sans devis actif reste à suivre';
  assert classique #> '{etapes,devis}' = public.chantiers_page(ids, 'devis', 2, p_chiffres => false, p_depuis => dep)
    and classique #> '{etapes,devis}' @> '{"liste":"devis","total":6,"offres_deposees":2}'
    and classique #- '{etapes,devis}' = e #- '{etapes,devis}', 'seule la page Devis change, y compris avec un seuil';
  assert (e #>> '{nouveau,chiffres,etapes,devis}')::int = 6 and e -> 'sans_filtre' = devis -> 'chiffres'
    and not (devis -> 'chiffres' ?| array['suivis_devis', 'offres_deposees'])
    and not (devis #> '{chiffres,etapes}' ?| array['suivis_devis', 'offres_deposees'])
    and not exists (select 1 from jsonb_array_elements(suivis) l where l -> 'listes' ?| array['suivis_devis', 'offres_deposees']),
    'le compteur Devis garde les six chantiers, sans nouveau compteur ni changement des listes de chaque ligne';
  assert p = public.chantiers_page(ids, 'suivis_devis', 2, p_chiffres => false, p_depuis => dep)
    and p @> '{"liste":"suivis_devis","total":3,"offres_deposees":2,"suite":true}' and p ->> 'suite_cle' is not null
    and not (p ? 'premier_rang') and p #>> '{lignes,0,sous_etat}' = 'offre_deposee' and p #>> '{lignes,1,sous_etat}' = 'offre_deposee',
    'la première page ne montre que des offres, mais les nombres décrivent toute la liste mixte';
  suite := public.chantiers_page(ids, 'suivis_devis', 2, p_depuis => dep, p_apres_cle => p ->> 'suite_cle');
  assert suite @> '{"total":3,"offres_deposees":2,"suite":false,"premier_rang":3,"apres":0}' and suite -> 'chiffres' = devis -> 'chiffres'
    and (p -> 'lignes') || (suite -> 'lignes') = suivis, 'les deux dépôts et la lettre dans l’ordre, sans oubli ni doublon';
  filtre := public.chantiers_page(ids, 'suivis_devis', 2, p_depuis => dep, p_apres_cle => suite ->> 'suite_cle');
  assert filtre @> '{"total":3,"offres_deposees":2,"suite":false,"apres":0}' and filtre -> 'lignes' = '[]'::jsonb
    and not (filtre ? 'premier_rang')
    and filtre -> 'suite_cle' = suite -> 'suite_cle', 'après la fin, une page vide garde sa clé et ses totaux, sans rang';
  filtre := public.chantiers_page(ids, 'suivis_devis', 0, p_sorte => 'appel_offres');
  assert filtre @> '{"total":2,"offres_deposees":2,"chiffres":{"etapes":{"devis":3}}}' and filtre -> 'lignes' = '[]'::jsonb,
    'les deux offres des trois appels en Devis sont comptées même avec une limite nulle';
  filtre := public.chantiers_page(ids, 'suivis_devis', 1, p_depuis => dep, p_sorte => 'enquete');
  assert filtre @> '{"total":1,"offres_deposees":0,"chiffres":{"etapes":{"devis":2}}}'
    and filtre -> 'lignes' = jsonb_build_array(suivis -> 2), 'une seule des deux enquêtes en Devis est hors tableau';
  filtre := public.chantiers_ecran(ids, p_limite => 0, p_limite_etapes => 1, p_depuis => dep, p_sorte => 'appel_offres') #> '{etapes,devis}';
  assert filtre @> '{"liste":"devis","total":3,"offres_deposees":2,"suite":true}'
    and filtre #>> '{lignes,0,sous_etat}' <> 'offre_deposee', 'le type précède la limite et le décompte des dépôts';
  suite := public.chantiers_page(ids, 'devis', 2, p_depuis => dep, p_apres_cle => filtre ->> 'suite_cle', p_sorte => 'appel_offres');
  assert suite @> '{"total":3,"offres_deposees":2,"premier_rang":2,"apres":0,"suite":false}'
    and (filtre -> 'lignes') || (suite -> 'lignes') = pg_temp.du_type(devis, 'appel_offres'),
    'les dépôts suivent le devis actif dans la liste filtrée, avec le rang et les nombres de cette seule sorte';
  perform pg_temp.refus(format('select public.chantiers_page(%L, ''devis'', p_depuis => %L, p_apres_cle => %L)',
    ids, dep, p ->> 'suite_cle'));
  perform pg_temp.refus(format('select public.chantiers_page(%L, ''suivis_devis'', p_depuis => %L, p_apres_cle => %L)',
    ids, dep, classique #>> '{etapes,devis,suite_cle}'));
  e := public.chantiers_ecran(p_limite => 0, p_limite_etapes => 0, p_par_entreprise => true,
    p_depuis => dep, p_devis_par_etat => true);
  assert e -> 'par_entreprise' -> (ids[1]::text) = devis -> 'chiffres'
    and (e #>> '{par_entreprise,e7010000-0000-4000-8000-00000000000b,etapes,devis}')::int = 1,
    'le tableau par état conserve les compteurs de chaque entreprise, dont six chantiers pour A et un pour B en Devis';
end;
$$;

-- La clé indique où reprendre dans l'ordre de pertinence. Si le premier avis disparaît entre deux lectures,
-- l'ancien quatrième devient troisième, sans changer la clé du dernier avis déjà vu.
do $$
declare
  ids constant uuid[] := '{e7010000-0000-4000-8000-00000000000a}';
  dep timestamptz := (select depuis from t_contexte);
  avant jsonb := public.chantiers_page(ids, 'nouveaux_du_matin', 3, p_depuis => dep, p_sorte => 'appel_offres');
  suite jsonb;
  positionnel jsonb;
begin
  assert avant @> '{"suite":true}' and avant ->> 'suite_cle' is not null, 'trois avis avant la reprise';
  reset role;
  delete from public.projects p using t_avis a
    where p.id = a.id and p.id = (avant #>> '{lignes,0,project_id}')::uuid;
  assert found, 'suppression du premier avis d’essai';
  set local role authenticated;
  suite := public.chantiers_page(ids, 'nouveaux_du_matin', 3, p_depuis => dep, p_apres_cle => avant ->> 'suite_cle',
    p_sorte => 'appel_offres');
  positionnel := public.chantiers_page(ids, 'nouveaux_du_matin', 3, 2, p_depuis => dep, p_sorte => 'appel_offres');
  assert (suite ->> 'total')::int = (avant ->> 'total')::int - 1 and positionnel @> '{"apres":2}'
    and suite = (positionnel || '{"apres":0,"premier_rang":3}'::jsonb),
    'la suite par clé reprend au rang actuel après le retrait, avec les mêmes lignes et nombres que par position';
end;
$$;

-- Un compte connecté sans profil ne voit rien, pas même les terminés ajoutés pour la commune.
set local request.jwt.claims = '{"sub":"e7010000-0000-4000-8000-000000000002","role":"authenticated"}';
do $$
declare
  e jsonb := public.chantiers_ecran(p_sorte => 'enquete', p_par_entreprise => true, p_depart_note => 'sans');
  p jsonb := public.chantiers_page(p_commune => 'EssaiTypes', p_canton => 'VD', p_sorte => 'appel_offres');
begin
  assert (e #>> '{nouveau,total}')::int = 0 and e -> 'par_entreprise' = '{}'::jsonb
    and (p ->> 'total')::int = 0 and p -> 'commune' @> '{"chantiers":0,"termines":0}', 'hors équipe, aucune ligne';
  assert public.chantiers_ecran(p_devis_par_etat => true) #> '{etapes,devis}' = 'null'::jsonb
    and public.chantiers_page(p_liste => 'suivis_devis') @> '{"total":0,"offres_deposees":0,"lignes":[]}', 'hors équipe, aucun suivi';
end;
$$;
reset role;
rollback;
select 'Types de chantiers, pages, suivis des devis, notes, entreprises, communes et droits vérifiés. Essais annulés.' as resultat;
