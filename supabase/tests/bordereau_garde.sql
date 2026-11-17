-- Essais de la migration 20261116170000 (le bordereau d'un appel d'offres : séries de prix gardées, lecture et empreinte du
-- chiffrage, états du bordereau) sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte,
-- chantiers, offres, séries (chemins « [Essai] », aucun fichier réel) et chiffrages « [Essai] » (code 9991).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/bordereau_garde.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

create temp table t_prix as select count(*) as n, md5(string_agg(t::text, ',' order by id)) as empreinte from public.price_items t;
grant select on t_prix to authenticated;

do $$
begin
  -- Droits : l'équipe lit les séries ; personne d'autre que le serveur n'y écrit ; le nettoyage est au serveur.
  assert has_table_privilege('authenticated', 'public.dossier_series', 'select')
    and not has_table_privilege('authenticated', 'public.dossier_series', 'insert')
    and not has_table_privilege('authenticated', 'public.dossier_series', 'update')
    and not has_table_privilege('authenticated', 'public.dossier_series', 'delete')
    and not has_table_privilege('anon', 'public.dossier_series', 'select'), 'séries : lecture par l''équipe seulement';
  assert (select relrowsecurity from pg_class where oid = 'public.dossier_series'::regclass), 'séries : règles d''accès';
  assert has_function_privilege('service_role', 'public.dossier_series_a_nettoyer(integer)', 'execute')
    and not has_function_privilege('authenticated', 'public.dossier_series_a_nettoyer(integer)', 'execute'), 'nettoyage : le serveur';
  -- Rien de ce lot n'écrit price_items.
  assert not exists (select 1 from pg_proc where proname in ('dossier_series_a_nettoyer', 'estimates_offre_deposee', 'lettres_et_offres')
                     and prosrc ~* 'price_items'), 'aucune fonction du lot ne touche price_items';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a70000-0000-4000-8000-00000000f701', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-bordereau@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a70000-0000-4000-8000-00000000f701';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000097c0', '[Essai] Bordereau', '[Essai] B', '{9991}', '{VD}', true);
-- P1 rien ; P2 dossier lu sans série ; P3 deux séries ; P4 un PDF ; P5 un .xlsx chiffré ; P6 un chiffrage d'avant ; P7 une
-- offre déposée sans chiffrage.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline)
select ('00000000-0000-4000-8000-00000000970' || x.n)::uuid, 'simap', '[Essai] bordereau ' || x.n, 'appel_offres', 'VD', 'Nyon',
  '[Essai] bordereau ' || x.n, ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich'
from generate_series(1, 7) as x(n);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-0000000097c0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.source_ref like '[Essai] bordereau %';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, created_at)
select ('00000000-0000-4000-8000-00000009f70' || x.n)::uuid, ('00000000-0000-4000-8000-00000000970' || x.n)::uuid,
  '00000000-0000-4000-8000-0000000097c0', 'offre', 'brouillon', '{"cover_letter": "[Essai] Lettre."}', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'
from generate_series(1, 7) as x(n);
insert into public.tender_dossiers (project_id, status, files) values ('00000000-0000-4000-8000-000000009702', 'done', '[]');
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, postes, lisible, remplissable, raison, deposee_le) values
  ('00000000-0000-4000-8000-00000009a031', '00000000-0000-4000-8000-000000009703', 'dossier-series/00000000-0000-4000-8000-000000009703/00000000-0000-4000-8000-00000009a031/[Essai] serie-a.xlsx',
   '[Essai] serie-a.xlsx', repeat('a', 64), 1000, 'xlsx', 10, true, true, null, ((now() at time zone 'Europe/Zurich') - interval '200 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-00000009a032', '00000000-0000-4000-8000-000000009703', 'dossier-series/00000000-0000-4000-8000-000000009703/00000000-0000-4000-8000-00000009a032/[Essai] serie-b.xlsx',
   '[Essai] serie-b.xlsx', repeat('b', 64), 1000, 'xlsx', 12, true, true, null, now()),
  ('00000000-0000-4000-8000-00000009a041', '00000000-0000-4000-8000-000000009704', 'dossier-series/00000000-0000-4000-8000-000000009704/00000000-0000-4000-8000-00000009a041/[Essai] serie.pdf',
   '[Essai] serie.pdf', repeat('c', 64), 1000, 'pdf', 8, true, false, 'Un PDF ne se remplit pas : remplissez le bordereau à la main.', now()),
  ('00000000-0000-4000-8000-00000009a051', '00000000-0000-4000-8000-000000009705', 'dossier-series/00000000-0000-4000-8000-000000009705/00000000-0000-4000-8000-00000009a051/[Essai] serie.xlsx',
   '[Essai] serie.xlsx', repeat('d', 64), 1000, 'xlsx', 2, true, true, null, ((now() at time zone 'Europe/Zurich') - interval '200 days') at time zone 'Europe/Zurich');
insert into public.estimates (project_id, company_id, status, file_name, positions, serie_id, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-000000009705', '00000000-0000-4000-8000-0000000097c0', 'done', '[Essai] serie.xlsx',
   '[{"designation": "[Essai] poste 1", "unit_price": 10}, {"designation": "[Essai] poste 2", "unit_price": null}]',
   '00000000-0000-4000-8000-00000009a051', repeat('d', 64), '{"version": 1, "fichier": {"empreinte": "dddd"}}', 'dossier'),
  ('00000000-0000-4000-8000-000000009706', '00000000-0000-4000-8000-0000000097c0', 'done', '[Essai] ancienne.xlsx',
   '[{"designation": "[Essai] poste", "unit_price": 5}]', null, null, null, null);

-- Contraintes : un PDF n'est jamais remplissable ; une seule choisie par projet ; une empreinte une fois par projet ; le
-- chemin du projet ; une raison quand il ne se remplit pas.
do $$
declare
  p3 constant uuid := '00000000-0000-4000-8000-000000009703';
begin
  begin
    update public.dossier_series set remplissable = true, raison = null where id = '00000000-0000-4000-8000-00000009a041';
    assert false, 'PDF remplissable';
  exception when check_violation then null;
  end;
  begin
    -- 20261116250000 : le choix d'une série est celui d'une entreprise (dossier_series_choix).
    insert into public.dossier_series_choix (project_id, company_id, serie_id) values
      (p3, '00000000-0000-4000-8000-0000000097c0', '00000000-0000-4000-8000-00000009a031'),
      (p3, '00000000-0000-4000-8000-0000000097c0', '00000000-0000-4000-8000-00000009a032');
    assert false, 'deux choisies';
  exception when unique_violation then null;
  end;
  begin
    insert into public.dossier_series (project_id, path, name, empreinte, taille, format, lisible, remplissable)
    values (p3, 'dossier-series/' || p3 || '/x/[Essai] copie.xlsx', '[Essai] copie.xlsx', repeat('a', 64), 1, 'xlsx', true, true);
    assert false, 'même empreinte';
  exception when unique_violation then null;
  end;
  begin
    insert into public.dossier_series (project_id, path, name, empreinte, taille, format, lisible, remplissable)
    values (p3, 'dossier-plans/' || p3 || '/x/[Essai] e.xlsx', '[Essai] e.xlsx', repeat('e', 64), 1, 'xlsx', true, true);
    assert false, 'chemin d''un autre dossier';
  exception when check_violation then null;
  end;
  begin
    insert into public.dossier_series (project_id, path, name, empreinte, taille, format, lisible)
    values (p3, 'dossier-series/' || p3 || '/x/[Essai] f.xls', '[Essai] f.xls', repeat('f', 64), 1, 'xls', true);
    assert false, 'pas remplissable sans raison';
  exception when check_violation then null;
  end;
end;
$$;

-- Le nettoyage du matin : la série de P3 de plus de 120 jours ; pas celle de P5, chiffrée pour une offre en préparation.
set local role service_role;
do $$
begin
  assert (select array_agg(n.id) from public.dossier_series_a_nettoyer() n where n.project_id::text like '00000000-0000-4000-8000-00000000970%')
    = array['00000000-0000-4000-8000-00000009a031'::uuid], 'nettoyage : la vieille série de P3 seule';
end;
$$;
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a70000-0000-4000-8000-00000000f701","role":"authenticated"}', true) \g /dev/null

do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000097c0';
  v jsonb;
begin
  -- Un membre lit les séries, n'y écrit pas.
  assert (select count(*) from public.dossier_series where project_id::text like '00000000-0000-4000-8000-00000000970%') = 4, 'membre : lit';
  begin
    insert into public.dossier_series_choix (project_id, company_id, serie_id)
    values ('00000000-0000-4000-8000-000000009703', '00000000-0000-4000-8000-0000000097c0', '00000000-0000-4000-8000-00000009a032');
    assert false, 'membre : choisir';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.dossier_series where id = '00000000-0000-4000-8000-00000009a032';
    assert false, 'membre : supprimer';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.dossier_series_a_nettoyer();
    assert false, 'membre : nettoyage';
  exception when insufficient_privilege then null;
  end;

  -- Les états du bordereau, chacun avec sa raison ; prix_postes et prix_sans_valeur : les lignes du chiffrage.
  select jsonb_object_agg(right(x.project_id::text, 1), jsonb_build_array(x.bordereau, x.bordereau_raison is not null, x.prix_postes, x.prix_sans_valeur)) into v
  from public.lettres_et_offres(array[c]) x where x.famille = 'offres_a_preparer';
  assert v = '{"1": ["aucun", false, null, null], "2": ["aucun_fichier", true, null, null], "3": ["a_choisir", true, null, null],
               "4": ["non_remplissable", true, null, null], "5": ["chiffre", false, 2, 1], "6": ["a_relancer", true, 1, 0],
               "7": ["aucun", false, null, null]}'::jsonb, format('états : %s', v);
  assert (select x.bordereau_raison from public.lettres_et_offres(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000009703')
    = '2 séries de prix dans le dossier : choisissez celle à chiffrer.', 'a_choisir : la raison';
end;
$$;

-- Le serveur choisit une série de P3 : plus rien à choisir ; une autre empreinte pour P5 : à relancer.
reset role;
insert into public.dossier_series_choix (project_id, company_id, serie_id)
values ('00000000-0000-4000-8000-000000009703', '00000000-0000-4000-8000-0000000097c0', '00000000-0000-4000-8000-00000009a032');
update public.estimates set source_empreinte = repeat('9', 64) where project_id = '00000000-0000-4000-8000-000000009705';
set local role authenticated;
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-0000000097c0';
begin
  assert (select x.bordereau from public.lettres_et_offres(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000009703') = 'aucun', 'choisie : à chiffrer';
  assert (select x.bordereau || ' / ' || x.bordereau_raison from public.lettres_et_offres(array[c]) x where x.project_id = '00000000-0000-4000-8000-000000009705')
    = 'a_relancer / Le fichier gardé n''est pas celui qui a été chiffré : relancez le chiffrage.', 'autre empreinte : à relancer';

  -- Une offre déposée ne voit jamais son chiffrage relancé : ni relance, ni remplacement, ni nouveau chiffrage.
  perform public.offre_deposer('00000000-0000-4000-8000-00000009f705', 'simap');
  perform public.offre_deposer('00000000-0000-4000-8000-00000009f707', 'simap');
  begin
    update public.estimates set status = 'processing' where project_id = '00000000-0000-4000-8000-000000009705';
    assert false, 'relancer le chiffrage d''une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'L''offre est déposée : son chiffrage ne se relance plus.', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  begin
    delete from public.estimates where project_id = '00000000-0000-4000-8000-000000009705';
    assert false, 'supprimer le chiffrage d''une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  begin
    insert into public.estimates (project_id, company_id, status) values ('00000000-0000-4000-8000-000000009707', c, 'processing');
    assert false, 'chiffrer une offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  -- Le chiffrage d'une offre pas déposée se relance.
  update public.estimates set status = 'processing' where project_id = '00000000-0000-4000-8000-000000009706';
end;
$$;

-- La série d'une offre déposée supprimée (par le serveur) : le chiffrage garde tout, serie_id passe à vide. Le chantier
-- supprimé emporte offre et chiffrage.
reset role;
do $$
begin
  delete from public.dossier_series where id = '00000000-0000-4000-8000-00000009a051';
  assert (select serie_id is null and status = 'done' and source_empreinte = repeat('9', 64) from public.estimates
          where project_id = '00000000-0000-4000-8000-000000009705'), 'série supprimée : serie_id vide, le reste intact';
  delete from public.projects where id = '00000000-0000-4000-8000-000000009705';
  assert not exists (select 1 from public.estimates where project_id = '00000000-0000-4000-8000-000000009705'), 'cascade';
  -- price_items : inchangée.
  assert (select (count(*), md5(string_agg(t::text, ',' order by id))) from public.price_items t) = (select (n, empreinte) from t_prix),
    'price_items inchangée';
end;
$$;

rollback;

\echo 'bordereau_garde : tous les essais passent'
