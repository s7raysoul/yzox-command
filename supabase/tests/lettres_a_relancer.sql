-- Essais de la migration 20261117530000 (« à relancer » dans l'alerte du matin et la pastille) sur la base locale, sans rien y
-- laisser : transaction annulée. Entreprise, compte, chantiers et lettres « [Essai] » (code 9969), plus les lignes réelles de la
-- base locale (comparées, jamais à une valeur fixe). Les dates sont prises au jour de Zurich.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/lettres_a_relancer.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c50000-0000-4000-8000-00000000dc01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-lettres-a-relancer@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c50000-0000-4000-8000-00000000dc01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000dca0', '[Essai] Relancer', '[Essai] RL', '{9969}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-00000000dc0' || n)::uuid, 'vd_camac', '[Essai] relancer ' || n, 'enquete', 'VD', 'Nyon', '[Essai] relancer ' || n,
  (now() at time zone 'Europe/Zurich')::date + 10
from generate_series(1, 3) n;
insert into public.project_company_triage (project_id, company_id, decision, geste, origine) values
  ('00000000-0000-4000-8000-00000000dc02', '00000000-0000-4000-8000-00000000dca0', 'garder', gen_random_uuid(), 'entreprise');
-- À relancer : R1, partie, sa date de relance arrivée sans relance préparée ; R2, « Personne n'a répondu ». Pas à relancer :
-- R3, partie, date arrivée, mais gagnée (plus de relance).
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, recipient_email, next_action_on) values
  ('00000000-0000-4000-8000-0000000dc0a1', '00000000-0000-4000-8000-00000000dc01', '00000000-0000-4000-8000-00000000dca0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local', (now() at time zone 'Europe/Zurich')::date - 1),
  ('00000000-0000-4000-8000-0000000dc0a3', '00000000-0000-4000-8000-00000000dc03', '00000000-0000-4000-8000-00000000dca0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local', (now() at time zone 'Europe/Zurich')::date - 1);
update public.offer_drafts set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000dc0a3';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, outcome, outcome_updated_at) values
  ('00000000-0000-4000-8000-0000000dc0a2', '00000000-0000-4000-8000-00000000dc02', '00000000-0000-4000-8000-00000000dca0', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'telephone', 'pas_joint', now());

-- Un seul nombre : day_counts.lettres_a_relancer = lettres_et_offres_comptes (« a_relancer ») = les lignes de la famille, pour
-- toutes les entreprises et pour une seule (avec sa portée « toutes »), lu par l'équipe puis par la clé de service.
create function pg_temp.verifier(qui text) returns void language plpgsql as $f$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000dca0';
  t constant date := (now() at time zone 'Europe/Zurich')::date;
  c jsonb;
begin
  -- Sur une base saine, le nombre est là (un nombre, jamais null) : si la règle casse (une colonne disparue, un droit
  -- retiré…), la panne rattrapée rendrait null et l'accueil se tairait ; cet essai, lui, échoue.
  c := public.day_counts(t);
  assert jsonb_typeof(c -> 'lettres_a_relancer') = 'number', format('%s, toutes : pas de nombre (%s)', qui, c -> 'lettres_a_relancer');
  assert jsonb_typeof(public.day_counts(t, e) -> 'lettres_a_relancer') = 'number'
     and jsonb_typeof(public.day_counts(t, e) -> 'toutes' -> 'lettres_a_relancer') = 'number', format('%s, une entreprise : pas de nombre', qui);
  assert public.lettres_a_relancer_du_jour(e) is not null and jsonb_typeof(public.lettres_a_relancer_du_jour(e) -> 'toutes') = 'number'
     and jsonb_typeof(public.lettres_a_relancer_du_jour(e) -> 'entreprise') = 'number', format('%s : lettres_a_relancer_du_jour rend ses nombres', qui);
  assert (c ->> 'lettres_a_relancer')::integer = (select count(*) from public.lettres_et_offres(null) l where l.famille = 'a_relancer')
     and (c ->> 'lettres_a_relancer')::integer = (select k.nombre from public.lettres_et_offres_comptes(null) k where k.famille = 'a_relancer'),
    format('%s, toutes : %s', qui, c ->> 'lettres_a_relancer');
  c := public.day_counts(t, e);
  assert (c ->> 'lettres_a_relancer')::integer = 2, format('%s, l''entreprise d''essai : %s (R1 et R2 ; pas R3, gagnée)', qui, c ->> 'lettres_a_relancer');
  assert (c ->> 'lettres_a_relancer')::integer = (select count(*) from public.lettres_et_offres(array[e]) l where l.famille = 'a_relancer'), qui || ' : lignes';
  assert (c -> 'toutes' ->> 'lettres_a_relancer') = (public.day_counts(t) ->> 'lettres_a_relancer'), qui || ' : sa portée « toutes »';
  -- 20261117556000 : les relances préparées ne sont plus comptées ici (followups_to_validate, plus montré par la v4).
  assert not c ? 'followups_to_validate', qui || ' : plus de followups_to_validate';
end;
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c50000-0000-4000-8000-00000000dc01","role":"authenticated"}', true) \g /dev/null
select pg_temp.verifier('équipe') \g /dev/null
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
select pg_temp.verifier('clé de service') \g /dev/null
reset role;

-- Hors de l'équipe : 0 ; anon : rien.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c50000-0000-4000-8000-00000000dcff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert (public.day_counts((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000000dca0') ->> 'lettres_a_relancer')::integer = 0, 'hors équipe : 0';
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform * from public.lettres_et_offres_comptes(); assert false, 'anon'; exception when insufficient_privilege then null; end;
end; $$;
reset role;

-- Une seule lecture : le tri par entreprise donne le même nombre que la liste lue pour l'entreprise seule, pour chaque
-- entreprise active, une entreprise désactivée et un identifiant inconnu (0).
reset role;
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000dcb0', '[Essai] Relancer inactive', '[Essai] RI', '{9969}', '{VD}', false);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c50000-0000-4000-8000-00000000dc01","role":"authenticated"}', true) \g /dev/null
do $$
declare c record;
begin
  for c in select x.id from public.companies x where x.is_active
           union all select '00000000-0000-4000-8000-00000000dcb0' union all select '00000000-0000-4000-8000-0000000dcfff' loop
    assert (public.lettres_a_relancer_du_jour(c.id) ->> 'entreprise')::integer
         = (select k.nombre from public.lettres_et_offres_comptes(array[c.id]) k where k.famille = 'a_relancer'),
      format('%s : tri = liste de l''entreprise', c.id);
  end loop;
  assert (public.lettres_a_relancer_du_jour('00000000-0000-4000-8000-00000000dcb0') ->> 'entreprise')::integer = 0, 'désactivée : 0';
  assert (public.lettres_a_relancer_du_jour('00000000-0000-4000-8000-0000000dcfff') ->> 'entreprise')::integer = 0, 'inconnue : 0';
  assert public.lettres_a_relancer_du_jour(null) -> 'entreprise' = 'null'::jsonb, 'sans entreprise : pas de nombre d''entreprise';
end;
$$;
reset role;

-- Une panne de la règle n'éteint pas day_counts : « lettres_a_relancer » vaut null (jamais un zéro affirmé), dans la portée
-- et dans « toutes » ; les autres clés restent. La panne est provoquée en remplaçant, dans cette transaction annulée, la
-- règle que lisent la liste et le comptage (lettres_a_suivre, 20261117520000) par une version qui casse.
create or replace function public.lettres_a_suivre(p_companies uuid[] default null)
returns table (draft_id uuid, company_id uuid, famille text, famille_ordre integer, urgence timestamp with time zone,
  ouverte_le timestamp with time zone, envoi_non_confirme boolean, rp_id uuid, rp_prete boolean, rp_trous integer,
  rp_sans_dest boolean, rp_numero integer, rp_derniere date)
language plpgsql stable set search_path = '' as $f$
begin
  raise exception '[Essai] panne provoquée';
end;
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c50000-0000-4000-8000-00000000dc01","role":"authenticated"}', true) \g /dev/null
set local client_min_messages = error;
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-00000000dca0';
  t constant date := (now() at time zone 'Europe/Zurich')::date;
  c jsonb;
begin
  begin perform * from public.lettres_et_offres(array[e]); assert false, 'la liste devait casser';
  exception when raise_exception then null; end;
  assert public.lettres_a_relancer_du_jour(e) is null, 'la lecture rattrapée : null';
  c := public.day_counts(t, e);
  assert c ? 'lettres_a_relancer' and c -> 'lettres_a_relancer' = 'null'::jsonb, format('portée : %s', c -> 'lettres_a_relancer');
  assert c -> 'toutes' ? 'lettres_a_relancer' and c -> 'toutes' -> 'lettres_a_relancer' = 'null'::jsonb, 'toutes : null';
  assert (select count(*) from jsonb_object_keys(c)) = 18 and jsonb_typeof(c -> 'drafts_letters_ready') = 'number'
     and jsonb_typeof(c -> 'companies_sheet_incomplete') = 'number', 'les autres clés restent';
  assert public.day_counts(t) -> 'lettres_a_relancer' = 'null'::jsonb and (select count(*) from jsonb_object_keys(public.day_counts(t))) = 17,
    'sans entreprise : null, 17 clés (20261117556000)';
end;
$$;
reset role;

rollback;

\echo 'lettres_a_relancer : tous les essais passent'
