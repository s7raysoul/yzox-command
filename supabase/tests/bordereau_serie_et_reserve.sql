-- Essais de la migration 20261116210000 (série plus récente, un seul chiffrage à la fois, fichiers orphelins) sur la base
-- locale, sans rien y laisser : transaction annulée. Entreprise, compte, chantiers, offres, séries (chemins « [Essai] »,
-- objets de stockage « [Essai] » sans fichier réel) et chiffrages « [Essai] » (code 9998).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/bordereau_serie_et_reserve.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ab0000-0000-4000-8000-00000000fb01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-serie@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ab0000-0000-4000-8000-00000000fb01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000c1a0', '[Essai] Série', '[Essai] S', '{9998}', '{VD}', true);
-- P : chiffré sur S1 ; Q : une série lisible et un PDF illisible ; R : un PDF illisible seul ; T : remise passée ; U : déposée.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline)
select x.id::uuid, 'simap', '[Essai] série ' || x.n, 'appel_offres', 'VD', 'Nyon', '[Essai] série ' || x.n, now() + x.dans
from (values ('00000000-0000-4000-8000-00000000c101', 'P', interval '20 days'), ('00000000-0000-4000-8000-00000000c102', 'Q', interval '20 days'),
             ('00000000-0000-4000-8000-00000000c103', 'R', interval '20 days'), ('00000000-0000-4000-8000-00000000c104', 'T', interval '-1 day'),
             ('00000000-0000-4000-8000-00000000c105', 'U', interval '20 days')) as x(id, n, dans);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-00000000c1a0', 'garder', gen_random_uuid(), 'entreprise' from public.projects p where p.source_ref like '[Essai] série %';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, created_at)
select ('00000000-0000-4000-8000-0000000cf10' || right(p.id::text, 1))::uuid, p.id, '00000000-0000-4000-8000-00000000c1a0', 'offre', 'brouillon',
  '{"cover_letter": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'
from public.projects p where p.source_ref like '[Essai] série %';
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, raison, deposee_le) values
  ('00000000-0000-4000-8000-0000000cd101', '00000000-0000-4000-8000-00000000c101', 'dossier-series/00000000-0000-4000-8000-00000000c101/a/[Essai] s1.xlsx',
   '[Essai] s1.xlsx', repeat('1', 64), 1, 'xlsx', true, true, null, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000cd201', '00000000-0000-4000-8000-00000000c102', 'dossier-series/00000000-0000-4000-8000-00000000c102/a/[Essai] q.xlsx',
   '[Essai] q.xlsx', repeat('2', 64), 1, 'xlsx', true, true, null, ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000cd202', '00000000-0000-4000-8000-00000000c102', 'dossier-series/00000000-0000-4000-8000-00000000c102/b/[Essai] q.pdf',
   '[Essai] q.pdf', repeat('3', 64), 1, 'pdf', false, false, 'Ce PDF ne se lit pas.', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000cd301', '00000000-0000-4000-8000-00000000c103', 'dossier-series/00000000-0000-4000-8000-00000000c103/a/[Essai] r.pdf',
   '[Essai] r.pdf', repeat('4', 64), 1, 'pdf', false, false, 'Ce PDF ne se lit pas.', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich');
insert into public.estimates (id, project_id, company_id, status, file_name, positions, serie_id, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-0000000ce101', '00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-00000000c1a0', 'done', '[Essai] s1.xlsx',
   '[{"unit_price": 1}]', '00000000-0000-4000-8000-0000000cd101', repeat('1', 64), '{"version": 1}', 'dossier');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ab0000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- 1. Une série plus récente que celle du chiffrage ; « N séries » ne compte que les lisibles.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-00000000c1a0';
  v jsonb;
begin
  select jsonb_object_agg(case right(x.project_id::text, 1) when '1' then 'P' when '2' then 'Q' when '3' then 'R' else right(x.project_id::text, 1) end, jsonb_build_array(x.bordereau, x.bordereau_raison)) into v
  from public.lettres_et_offres(array[c]) x join public.projects p on p.id = x.project_id where x.famille = 'offres_a_preparer' and p.id::text like '%c10_';
  assert v -> 'P' ->> 0 = 'chiffre', format('P : %s', v);
  -- Q : une lisible (remplissable) et un PDF illisible : pas « 2 séries : choisissez ».
  assert v -> 'Q' ->> 0 = 'aucun', format('Q : %s', v);
  -- R : un PDF illisible seul : il dit pourquoi il ne se remplit pas.
  assert v -> 'R' = '["non_remplissable", "Ce PDF ne se lit pas."]', format('R : %s', v);
end;
$$;
-- Une série corrigée arrive (lisible) sur P : à choisir.
reset role;
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000cd102', '00000000-0000-4000-8000-00000000c101', 'dossier-series/00000000-0000-4000-8000-00000000c101/b/[Essai] s2.xlsx',
   '[Essai] s2.xlsx', repeat('5', 64), 1, 'xlsx', true, true, now());
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ab0000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert (select x.bordereau || ' / ' || x.bordereau_raison from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000c1a0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-00000000c101')
    = 'a_choisir / Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.', 'série plus récente';
end;
$$;
-- Le patron garde l'ancienne (choisie) : chiffré ; il choisit la nouvelle : à relancer.
reset role;
insert into public.dossier_series_choix (project_id, company_id, serie_id)
values ('00000000-0000-4000-8000-00000000c101', '00000000-0000-4000-8000-00000000c1a0', '00000000-0000-4000-8000-0000000cd101');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ab0000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert (select x.bordereau from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000c1a0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-00000000c101') = 'chiffre', 'ancienne choisie : chiffré';
end;
$$;
reset role;
update public.dossier_series_choix set serie_id = '00000000-0000-4000-8000-0000000cd102', choisie_le = now()
where project_id = '00000000-0000-4000-8000-00000000c101' and company_id = '00000000-0000-4000-8000-00000000c1a0';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ab0000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert (select x.bordereau from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000c1a0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-00000000c101') = 'a_relancer', 'nouvelle choisie : à relancer';
end;
$$;

-- =====================================================================================================================
-- 2. Un seul chiffrage à la fois.
do $$
declare
  c constant uuid := '00000000-0000-4000-8000-00000000c1a0';
  q constant uuid := '00000000-0000-4000-8000-00000000c102';
begin
  assert public.chiffrage_reserver(q, c, repeat('2', 64)), 'première réservation';
  -- 20261116220000 : la réservation pose sa marque (reserve_le, reserve_empreinte) ; source_empreinte ne change pas.
  assert (select status = 'processing' and reserve_empreinte = repeat('2', 64) and reserve_le is not null and source_empreinte is null
          from public.estimates where project_id = q and company_id = c), 'en cours';
  assert not public.chiffrage_reserver(q, c, repeat('2', 64)), 'seconde réservation : refusée';
  -- Un chiffrage terminé se relance (P : déjà fait) ; la confirmation est effacée au passage.
  assert public.chiffrage_reserver('00000000-0000-4000-8000-00000000c101', c), 'relance d''un chiffrage terminé';
  -- Remise passée, offre déposée : non.
  assert not public.chiffrage_reserver('00000000-0000-4000-8000-00000000c104', c), 'remise passée';
  perform public.offre_deposer('00000000-0000-4000-8000-0000000cf105', 'simap');
  assert not public.chiffrage_reserver('00000000-0000-4000-8000-00000000c105', c), 'offre déposée';
  begin perform public.chiffrage_reserver(q, c, 'pas une empreinte'); assert false, 'empreinte';
  exception when invalid_parameter_value then null; end;
end;
$$;
-- Un chiffrage en cours depuis plus de 15 minutes est tenu pour perdu : il se reprend.
reset role;
alter table public.estimates disable trigger estimates_updated_at;
-- 20261116220000 : la réservation se juge sur sa marque (reserve_le).
update public.estimates set updated_at = now() - interval '20 minutes', reserve_le = now() - interval '20 minutes' where project_id = '00000000-0000-4000-8000-00000000c102';
alter table public.estimates enable trigger estimates_updated_at;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ab0000-0000-4000-8000-00000000fb01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert public.chiffrage_reserver('00000000-0000-4000-8000-00000000c102', '00000000-0000-4000-8000-00000000c1a0'), 'chiffrage perdu : repris';
end;
$$;
-- Le serveur (clé de service) réserve aussi ; anon jamais.
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
begin
  assert public.chiffrage_reserver('00000000-0000-4000-8000-00000000c103', '00000000-0000-4000-8000-00000000c1a0'), 'serveur';
end;
$$;
reset role;
do $$
begin
  assert not has_function_privilege('anon', 'public.chiffrage_reserver(uuid, uuid, text)', 'execute')
    and has_function_privilege('authenticated', 'public.chiffrage_reserver(uuid, uuid, text)', 'execute')
    and has_function_privilege('service_role', 'public.dossier_series_orphelins(interval)', 'execute')
    and not has_function_privilege('authenticated', 'public.dossier_series_orphelins(interval)', 'execute'), 'droits';
end;
$$;

-- =====================================================================================================================
-- 3. Les fichiers orphelins : sans ligne de dossier_series (chantier supprimé, série supprimée), assez anciens.
insert into storage.objects (bucket_id, name, created_at) values
  ('dossiers', 'dossier-series/00000000-0000-4000-8000-00000000c103/a/[Essai] r.pdf', now() - interval '2 hours'),
  ('dossiers', 'dossier-series/00000000-0000-4000-8000-00000000c1ff/a/[Essai] perdu.xlsx', now() - interval '2 hours'),
  ('dossiers', 'dossier-series/00000000-0000-4000-8000-00000000c1fe/a/[Essai] en-cours.xlsx', now() - interval '5 minutes');
do $$
declare
  v text[];
begin
  select array_agg(o.path order by o.path) into v from public.dossier_series_orphelins() o where o.path like '%[Essai]%';
  assert v = array['dossier-series/00000000-0000-4000-8000-00000000c1ff/a/[Essai] perdu.xlsx'], format('orphelins : %s', v);
  -- Le chantier R supprimé : ses lignes partent, son fichier devient orphelin.
  delete from public.projects where id = '00000000-0000-4000-8000-00000000c103';
  select array_agg(o.path order by o.path) into v from public.dossier_series_orphelins() o where o.path like '%[Essai]%';
  assert v = array['dossier-series/00000000-0000-4000-8000-00000000c103/a/[Essai] r.pdf', 'dossier-series/00000000-0000-4000-8000-00000000c1ff/a/[Essai] perdu.xlsx'],
    format('après suppression du chantier : %s', v);
end;
$$;

rollback;

\echo 'bordereau_serie_et_reserve : tous les essais passent'
