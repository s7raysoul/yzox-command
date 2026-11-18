-- Essais de la migration 20261117400000 (refus lisibles) sur la base locale, sans rien y laisser : transaction annulée.
-- Produit par scripts/refus-lisibles.mjs à partir du gabarit scripts/refus-lisibles-test.sql (ne pas éditer ce fichier :
-- éditer le gabarit, relancer l'outil). La liste des 73 refus vient des définitions d'avant la migration : chaque
-- message doit se retrouver à la lettre dans « perform public.refuser(…) ».
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/refus_lisibles.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

create temp table t_refus_attendus (fn text, code text, statut integer, message text, calcule text) on commit drop;
insert into t_refus_attendus values
  ('bordereau_confirmer(uuid,integer,text,text,timestamp with time zone)', 'P0002', 404, 'chiffrage introuvable', null),
  ('bordereau_confirmer(uuid,integer,text,text,timestamp with time zone)', '55000', 409, 'L''offre est déposée : son chiffrage ne se relance plus.', null),
  ('bordereau_confirmer(uuid,integer,text,text,timestamp with time zone)', '55000', 409, 'Le chiffrage n''est pas prêt : relancez-le avant de confirmer la colonne.', null),
  ('bordereau_confirmer(uuid,integer,text,text,timestamp with time zone)', 'P0002', 404, 'feuille introuvable dans la lecture du bordereau', null),
  ('bordereau_telecharge(uuid,integer,integer)', 'P0002', 404, 'chiffrage introuvable', null),
  ('bordereau_telecharge(uuid,integer,integer)', '55000', 409, 'L''offre est déposée : son chiffrage ne se relance plus.', null),
  ('chiffrage_reserver(uuid,uuid,text)', 'P0002', 404, 'chantier ou entreprise introuvable', null),
  ('estimates_offre_deposee()', '55000', 409, 'L''offre est déposée : son chiffrage ne se relance plus.', null),
  ('follow_ups_lettre_partie()', '55000', 409, 'Cette lettre n''est pas partie (ou personne n''a répondu au téléphone) : pas de relance écrite, rappelez.', null),
  ('lettre_exportee_remettre(uuid,timestamp with time zone)', 'P0002', 404, 'lettre introuvable', null),
  ('lettre_exportee(uuid)', 'P0002', 404, 'lettre introuvable', null),
  ('lettre_imprimee(uuid)', 'P0002', 404, 'lettre introuvable', null),
  ('lettre_imprimee(uuid)', '55000', 409, 'Cette lettre ne part pas par la poste.', null),
  ('lettre_ouverte_messagerie(uuid,boolean)', 'P0002', 404, 'lettre introuvable', null),
  ('lettre_ouverte_messagerie(uuid,boolean)', '55000', 409, 'Cette lettre est déjà partie.', null),
  ('lettre_ouverte_messagerie(uuid,boolean)', '55000', 409, 'Cette lettre a été écartée.', null),
  ('lettre_ouverte_messagerie(uuid,boolean)', '55000', 409, 'Cette lettre ne part pas par e-mail.', null),
  ('offer_drafts_depart_garde()', '55000', 409, 'Cette lettre est partie : sa mise en page et sa date ne changent plus.', null),
  ('offer_drafts_depot_garde()', '55000', 409, 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', null),
  ('offer_drafts_depot_garde()', '55000', 409, 'L''offre de cette entreprise est déposée : elle ne change ni de chantier ni d''entreprise.', null),
  ('offer_drafts_relance_garde()', '55000', 409, 'Cette lettre porte une deuxième lettre postée : elle ne se supprime pas.', null),
  ('offre_deposer(uuid,text,timestamp with time zone,jsonb)', 'P0002', 404, 'offre introuvable', null),
  ('offre_deposer(uuid,text,timestamp with time zone,jsonb)', '55000', 409, 'Cette offre a été écartée : reprenez-la avant de la dire déposée.', null),
  ('offre_retirer_depot(uuid)', 'P0002', 404, 'offre introuvable', null),
  ('offre_retirer_depot(uuid)', 'P0002', 404, 'rien à retirer : cette offre n''est pas déposée', null),
  ('offre_retirer_depot(uuid)', '55000', 409, 'Un résultat est noté pour cette offre : retirez-le d''abord.', null),
  ('project_triage_verrou()', '55000', 409, 'Ce chantier a des décisions prises pour une seule entreprise : annulez-les d''abord.', null),
  ('regler_collecte_du_matin(boolean,uuid)', 'P0002', 404, 'auteur introuvable', null),
  ('relance_postale_imprimee(uuid,text,text)', 'P0002', 404, 'relance introuvable', null),
  ('relance_postale_imprimee(uuid,text,text)', '55000', 409, 'Cette relance est annulée : le suivi de la lettre est terminé.', null),
  ('relance_postale_imprimee(uuid,text,text)', '55000', 409, 'Le suivi de cette lettre est terminé : pas de relance.', null),
  ('relance_postale_imprimee(uuid,text,text)', '55000', 409, null, 'v_manque'),
  ('relance_postale_modifier(uuid,jsonb)', 'P0002', 404, 'relance introuvable', null),
  ('relance_postale_modifier(uuid,jsonb)', '55000', 409, 'Cette relance est postée : elle ne change plus.', null),
  ('relance_postale_modifier(uuid,jsonb)', '55000', 409, 'Cette relance est annulée : le suivi de la lettre est terminé.', null),
  ('relance_postale_postee(uuid,date)', 'P0002', 404, 'relance introuvable', null),
  ('relance_postale_postee(uuid,date)', '55000', 409, 'Cette relance est déjà notée postée.', null),
  ('relance_postale_postee(uuid,date)', '55000', 409, 'Cette relance est annulée : le suivi de la lettre est terminé.', null),
  ('relance_postale_postee(uuid,date)', '55000', 409, 'Le suivi de cette lettre est terminé : pas de relance.', null),
  ('relance_postale_postee(uuid,date)', '55000', 409, null, 'v_manque'),
  ('relance_postale_postee(uuid,date)', '55000', 409, 'Imprimez-la d''abord : le texte a changé depuis l''impression.', null),
  ('relance_postale_preparer(uuid,text,text)', 'P0002', 404, 'lettre introuvable', null),
  ('relance_postale_preparer(uuid,text,text)', '55000', 409, 'Cette lettre n''est pas partie par la poste : pas de relance par la poste.', null),
  ('relance_postale_preparer(uuid,text,text)', '55000', 409, 'Le suivi de cette lettre est terminé : pas de relance.', null),
  ('relance_postale_preparer(uuid,text,text)', '55000', 409, 'Une relance par la poste est déjà en préparation pour cette lettre.', null),
  ('relance_postale_retirer(uuid)', 'P0002', 404, 'relance introuvable', null),
  ('relance_postale_retirer(uuid)', '55000', 409, 'Cette relance est postée : elle ne se retire plus.', null),
  ('relances_postales_garde()', '55000', 409, 'Cette relance est postée : elle ne change plus.', null),
  ('relances_postales_garde()', '55000', 409, 'Cette relance est annulée : le suivi de la lettre est terminé.', null),
  ('relances_postales_suppression_garde()', '55000', 409, 'Cette relance est postée : elle ne se supprime pas.', null),
  ('serie_choisir(uuid,uuid,uuid)', 'P0002', 404, 'chantier ou entreprise introuvable', null),
  ('serie_choisir(uuid,uuid,uuid)', '55000', 409, 'L''offre est déposée : son chiffrage ne se relance plus.', null),
  ('serie_choisir(uuid,uuid,uuid)', 'P0002', 404, 'série introuvable pour ce chantier', null),
  ('serie_choisir(uuid,uuid,uuid)', 'P0002', 404, 'offre introuvable pour cette entreprise sur ce chantier', null),
  ('tri_annuler_geste(uuid)', '55000', 409, 'Cette décision « Garder » vient du dépôt de l''offre : retirez d''abord le dépôt, puis remettez le chantier à trier.', null),
  ('tri_annuler_geste(uuid)', 'P0002', 404, 'rien à annuler : ce geste est déjà défait ou remplacé', null),
  ('tri_annuler_geste(uuid)', '55000', 409, null, 'v_refus'),
  ('tri_annuler_geste(uuid)', 'P0002', 404, 'rien à annuler : ce geste est déjà défait ou remplacé', null),
  ('tri_compter_sous_note(uuid,integer)', 'P0002', 404, 'entreprise introuvable', null),
  ('tri_decider(uuid,uuid[],text,text,text,date,boolean,boolean,jsonb)', 'P0002', 404, 'entreprise introuvable', null),
  ('tri_decider(uuid,uuid[],text,text,text,date,boolean,boolean,jsonb)', 'P0002', 404, 'chantier introuvable', null),
  ('tri_decider(uuid,uuid[],text,text,text,date,boolean,boolean,jsonb)', '55000', 409, 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', null),
  ('tri_ecarter_sous_note(uuid,integer,text)', 'P0002', 404, 'entreprise introuvable', null),
  ('tri_mettre_de_cote(text,uuid[],uuid[])', 'P0002', 404, 'entreprise introuvable', null),
  ('tri_retirer_decision(uuid,uuid)', 'P0002', 404, 'chantier introuvable', null),
  ('tri_retirer_decision(uuid,uuid)', 'P0002', 404, 'entreprise introuvable', null),
  ('tri_retirer_decision(uuid,uuid)', '55000', 409, 'Une offre de ce chantier est déposée : retirez d''abord le dépôt.', null),
  ('tri_retirer_decision(uuid,uuid)', '55000', 409, 'L''offre de cette entreprise est déposée : retirez d''abord le dépôt.', null),
  ('tri_retirer_decision(uuid,uuid)', '55000', 409, 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent.', null),
  ('tri_retirer_decision(uuid,uuid)', '55000', 409, 'Ce chantier a déjà une lettre envoyée, un message commun ou un devis pour cette entreprise : sa décision reste.', null),
  ('tri_retirer_decision(uuid,uuid)', 'P0002', 404, 'rien à retirer : aucune décision sur ce chantier', null),
  ('tri_retirer_decision(uuid,uuid)', 'P0002', 404, 'rien à retirer : aucune décision pour cette entreprise sur ce chantier', null),
  ('undo_liasse(uuid)', 'P0002', 404, 'visa introuvable', null);

-- 20261117560000 : tri_mettre_de_cote et undo_liasse (l'ancien Tri) sont retirées ; leurs refus partent avec elles.
do $$
begin
  assert (select count(*) from t_refus_attendus) = 73, 'la liste d''avant la migration';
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
  where n.nspname = 'public' and p.prosrc ~* 'errcode\s*=\s*''(55000|P0002|object_not_in_prerequisite_state|no_data_found)''|raise\s+(exception\s+)?sqlstate\s+''(55000|P0002)''|raise\s+(exception\s+)?(object_not_in_prerequisite_state|no_data_found)\M'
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
  assert (select count(*) from t_refus_attendus) = 73 - 2, 'la liste, sans les deux fonctions retirées';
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
