-- Essai du registre après un retrait (lot 13, tri_visas_du_jour et tri_retirer_decision), sur la base locale, sans rien y
-- laisser : transaction annulée. Entreprises, compte et chantiers « [Essai] », identifiants en e11b7000-, code de métier 7777.
-- Trois chantiers sans personne à joindre, mis de côté en bloc ; l'un retiré pour l'entreprise A : le registre annonce 2,
-- « Annuler la liasse » en défait 2, et le chantier retiré reste à trier.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/registre_apres_retrait.sql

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

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e11b7000-0000-4000-8000-00000000a101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-registre@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e11b7000-0000-4000-8000-00000000a101';

-- A : 7777 (les trois chantiers) ; B : 7778 (aucun) : la mise de côté ne vaut que pour A.
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('e11b7000-0000-4000-8000-0000000001a0', '[Essai] A', '{7777}', '{VD}', true),
  ('e11b7000-0000-4000-8000-0000000001b0', '[Essai] B', '{7778}', '{VD}', true);

insert into public.projects (id, source, source_ref, kind, canton, commune, title, architect, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref, null, (now() at time zone 'Europe/Zurich')::date + 20
from (values
  ('e11b7000-0000-4000-8000-000000000201', 'R1 sans contact'),
  ('e11b7000-0000-4000-8000-000000000202', 'R2 sans contact'),
  ('e11b7000-0000-4000-8000-000000000203', 'R3 sans contact')
) as x(id, ref);
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "7777", "confidence": "haute"}]', '[Essai]'
from public.projects p where p.id::text like 'e11b7000-0000-4000-8000-0000000002%';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e11b7000-0000-4000-8000-00000000a101","role":"authenticated"}', true);

do $$
declare
  a constant uuid := 'e11b7000-0000-4000-8000-0000000001a0';
  r1 constant uuid := 'e11b7000-0000-4000-8000-000000000201';
  r2 constant uuid := 'e11b7000-0000-4000-8000-000000000202';
  r3 constant uuid := 'e11b7000-0000-4000-8000-000000000203';
  v jsonb;
  x jsonb;
  visa uuid;
  restants integer;
  concernes integer;
begin
  v := public.tri_mettre_de_cote('sans_contact', array[r1, r2, r3]);
  visa := (v ->> 'liasse')::uuid;
  assert (v ->> 'n')::int = 3, format('trois chantiers mis de côté (%s)', v);
  select t.restants into restants from public.tri_visas_du_jour() t where t.liasse = visa;
  assert restants = 3, 'le registre annonce 3';

  -- Retrait d'un chantier pour A : il sort du visa, les deux autres restent.
  x := public.tri_retirer_decision(r1, a);
  assert jsonb_array_length(x -> 'retirees') = 1, 'une décision retirée';
  assert not exists (select 1 from public.project_company_triage where project_id = r1), 'R1 : plus de décision';
  select t.restants, t.n into restants from public.tri_visas_du_jour() t where t.liasse = visa;
  assert restants = 2, format('le registre annonce 2 (%s)', restants);
  select t.concernes into concernes from public.tri_visas_du_jour(null, a) t where t.liasse = visa;
  assert concernes = 2, 'avec A : 2';
  assert (select t.chantiers from public.tri_visas_du_jour() t where t.liasse = visa) = array[r2, r3], 'ses chantiers : R2 et R3';
  -- Un second retrait du même chantier : rien à retirer (P0002).
  begin
    perform public.tri_retirer_decision(r1, a);
    assert false, 'second retrait';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;

  -- « Annuler la liasse » en défait 2 ; R1 reste à trier.
  x := public.tri_annuler_geste(visa);
  assert jsonb_array_length(x -> 'chantiers') = 2, format('« Annuler la liasse » défait 2 chantiers (%s)', x);
  assert not exists (select 1 from public.project_company_triage where project_id in (r1, r2, r3)), 'plus aucune décision';
  assert not exists (select 1 from public.tri_visas_du_jour() t where t.liasse = visa), 'le visa annulé quitte le registre';
end;
$$;

reset role;
rollback;
\echo 'registre après un retrait : tous les essais passent'
