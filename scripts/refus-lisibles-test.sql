-- Essais de la migration {{VERSION}} (refus lisibles) sur la base locale, sans rien y laisser : transaction annulée.
-- Produit par scripts/refus-lisibles.mjs à partir du gabarit scripts/refus-lisibles-test.sql (ne pas éditer ce fichier :
-- éditer le gabarit, relancer l'outil). La liste des {{TOTAL}} refus vient des définitions d'avant la migration : chaque
-- message doit se retrouver à la lettre dans « perform public.refuser(…) ».
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/refus_lisibles.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

create temp table t_refus_attendus (fn text, code text, statut integer, message text, calcule text) on commit drop;
insert into t_refus_attendus values
{{LISTE}};

-- 20261117560000 : tri_mettre_de_cote et undo_liasse (l'ancien Tri) sont retirées ; leurs refus partent avec elles.
do $$
begin
  assert (select count(*) from t_refus_attendus) = {{TOTAL}}, 'la liste d''avant la migration';
  assert to_regprocedure('public.tri_mettre_de_cote(text, uuid[], uuid[])') is null and to_regprocedure('public.undo_liasse(uuid)') is null,
    'tri_mettre_de_cote et undo_liasse retirées';
end;
$$;
delete from t_refus_attendus where fn in ('tri_mettre_de_cote(text,uuid[],uuid[])', 'undo_liasse(uuid)');

-- Le code et le message d'un refus, lus dans le JSON (SQLSTATE PGRST), ou le SQLSTATE et le message d'une autre erreur.
create function pg_temp.refus(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  if sqlstate = 'PGRST' then
    return (sqlerrm::jsonb ->> 'code') || ' ' || (sqlerrm::jsonb ->> 'message');
  end if;
  return sqlstate || ' ' || sqlerrm;
end;
$f$;

-- Les fonctions du schéma public qui lèvent encore un refus en 5xx (55000 / P0002), sous toutes ses écritures (la même
-- expression que la garde de la migration et que l'outil).
create function pg_temp.refus_en_5xx() returns table(fn text) language sql stable as $f$
  select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosrc ~* '{{CINQ_CENTS}}'
  order by 1
$f$;

do $$
declare
  v_detail text;
  v_message text;
  v_etat text;
  r record;
begin
  -- refuser : SQLSTATE PGRST, le code et le message dans le JSON, le statut dans le détail.
  begin
    perform public.refuser('55000', 'L''offre est déposée : son chiffrage ne se relance plus.', 409);
    raise exception 'refuser n''a pas refusé';
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_message = message_text, v_detail = pg_exception_detail;
    assert v_etat = 'PGRST', format('SQLSTATE : %s', v_etat);
    assert v_message::jsonb = jsonb_build_object('code', '55000', 'message', 'L''offre est déposée : son chiffrage ne se relance plus.',
      'details', null, 'hint', null), format('message : %s', v_message);
    assert v_detail::jsonb = '{"status": 409, "headers": {}}'::jsonb, format('détail : %s', v_detail);
  end;
  assert pg_temp.refus($q$select public.refuser('P0002', 'rien à annuler', 404)$q$) = 'P0002 rien à annuler', '404';
  assert pg_temp.refus($q$select public.refuser('P0002', null, 404)$q$) = 'P0002 ', 'message vide';
  assert pg_temp.refus($q$select public.refuser('55000', 'x', 500)$q$) like '22023 %', 'jamais un 5xx';
  assert pg_temp.refus($q$select public.refuser('55000', 'x', 200)$q$) like '22023 %', 'jamais un 2xx';
  assert pg_temp.refus($q$select public.refuser('5500', 'x', 409)$q$) like '22023 %', 'un code de cinq caractères';
  assert not has_function_privilege('anon', 'public.refuser(text, text, integer)', 'execute'), 'anon : rien';
  assert (select not prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.refuser(text, text, integer)'::regprocedure),
    'refuser : droits de l''appelant, search_path vide';

  -- Plus aucun refus 55000 / P0002 hors de refuser dans le schéma public, sous aucune écriture (un refus ajouté de travers
  -- fait échouer ce test).
  for r in select x.fn from pg_temp.refus_en_5xx() x loop
    raise exception 'un refus 55000/P0002 lève encore en 5xx : % (passez par public.refuser)', r.fn;
  end loop;

  -- Chaque refus, à la lettre, et le bon nombre par fonction.
  for r in select * from t_refus_attendus loop
    assert strpos(pg_get_functiondef(to_regprocedure('public.' || r.fn)),
      format('perform public.refuser(%L, %s, %s);', r.code,
        case when r.calcule is null then quote_literal(r.message) else format('coalesce((%s)::text, %L)', r.calcule, '') end, r.statut)) > 0,
      format('%s : refus %s « %s » introuvable', r.fn, r.code, coalesce(r.message, r.calcule));
  end loop;
  for r in select a.fn, count(*) as n from t_refus_attendus a group by a.fn loop
    assert (select count(*) from regexp_matches(pg_get_functiondef(to_regprocedure('public.' || r.fn)), 'perform public\.refuser\(', 'g')) = r.n,
      format('%s : %s refus attendus', r.fn, r.n);
  end loop;
  assert (select count(*) from t_refus_attendus) = {{TOTAL}} - 2, 'la liste, sans les deux fonctions retirées';
end;
$$;

-- Les écritures rejouées par la relecture (17.11.2026) : chacune serait un refus en 5xx, et chacune est vue (le test et la
-- garde de la migration échoueraient). Fonctions d'essai, retirées avec la transaction.
create function public.refus_essai_1() returns void language plpgsql as $f$ begin raise exception '[Essai] é' using errcode = '55000'; end $f$;
create function public.refus_essai_2() returns void language plpgsql as $f$ begin raise exception '[Essai] é' using errcode = 'object_not_in_prerequisite_state'; end $f$;
create function public.refus_essai_3() returns void language plpgsql as $f$ begin raise exception '[Essai] é' using errcode = 'no_data_found'; end $f$;
create function public.refus_essai_4() returns void language plpgsql as $f$ begin raise sqlstate '55000' using message = '[Essai] é'; end $f$;
create function public.refus_essai_5() returns void language plpgsql as $f$ begin raise exception sqlstate 'P0002' using message = '[Essai] é'; end $f$;
create function public.refus_essai_6() returns void language plpgsql as $f$ begin raise no_data_found using message = '[Essai] é'; end $f$;
create function public.refus_essai_7() returns void language plpgsql as $f$ begin raise exception object_not_in_prerequisite_state using message = '[Essai] é'; end $f$;
-- Ce qui n'en est pas un : un refus en 4xx, et un gestionnaire qui attrape (pas qui lève).
create function public.refus_essai_8() returns void language plpgsql as $f$ begin raise exception '[Essai]' using errcode = '22023'; end $f$;
create function public.refus_essai_9() returns void language plpgsql as $f$ begin perform 1; exception when no_data_found then null; end $f$;
do $$
begin
  assert array(select x.fn from pg_temp.refus_en_5xx() x)
       = array['refus_essai_1()', 'refus_essai_2()', 'refus_essai_3()', 'refus_essai_4()', 'refus_essai_5()', 'refus_essai_6()', 'refus_essai_7()'],
    format('écritures vues : %s', array(select x.fn from pg_temp.refus_en_5xx() x));
  -- Le même résultat sans public dans le search_path (le texte de regprocedure change : la comparaison se fait par oid).
  perform set_config('search_path', 'pg_catalog', true);
  assert (select count(*) from pg_temp.refus_en_5xx()) = 7, 'sans public dans le search_path : les mêmes';
  perform set_config('search_path', '"$user", public, extensions', true);
end;
$$;
drop function public.refus_essai_1(), public.refus_essai_2(), public.refus_essai_3(), public.refus_essai_4(), public.refus_essai_5(),
  public.refus_essai_6(), public.refus_essai_7(), public.refus_essai_8(), public.refus_essai_9();

-- De vrais refus, lus par l'aide de test : un geste qui n'existe pas (P0002, accentué), une relance qui n'existe pas.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000f901', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-refus-lisibles@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000f901';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f901","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert pg_temp.refus($q$select public.tri_annuler_geste('00000000-0000-4000-8000-0000000009ff')$q$)
         = 'P0002 rien à annuler : ce geste est déjà défait ou remplacé', 'tri_annuler_geste : P0002, message intact';
  assert pg_temp.refus($q$select public.relance_postale_retirer('00000000-0000-4000-8000-0000000009ff')$q$) = 'P0002 relance introuvable', 'relance introuvable';
  -- Les refus en 4xx ne changent pas (le SQLSTATE d'avant).
  assert pg_temp.refus($q$select public.chantiers_page(p_limite => 999)$q$) = '22023 chantiers_page : de 0 à 500 lignes par page', '22023 inchangé';
end;
$$;
reset role;

select 'refus lisibles : tous les essais passent' as resultat;
rollback;
