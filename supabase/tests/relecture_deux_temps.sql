-- Essais de temps de la migration 20261116190000 (les lectures à 410 lettres, perf400 et perf400b de la seconde relecture)
-- sur la base locale, sans rien y laisser : transaction annulée. 400 chantiers et lettres « [Essai] » (code 9995), copiés
-- des vraies lettres locales. Bornes larges (environ trois fois les temps mesurés le 16.11.2026 : draft_readiness 72 ms,
-- draft_holes 215 ms, chantiers_chiffres 310 ms, chantiers_page 690 ms, day_counts 430 ms) : l'essai attrape un retour
-- en arrière (180000 : 820, 2180, 1000, 1380, 3000 ms), pas une machine plus lente.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/relecture_deux_temps.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000a2e0', '[Essai] Temps', '[Essai] T', '{9995}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select gen_random_uuid(), 'vd_camac', '[Essai] temps ' || n, 'enquete', 'VD', 'Nyon', '[Essai] temps', (now() at time zone 'Europe/Zurich')::date + 20
from generate_series(1, 400) n;
insert into public.offer_drafts (project_id, company_id, kind, status, content, channel, recipient_email)
select p.id, '00000000-0000-4000-8000-00000000a2e0', o.kind, 'brouillon', o.content, o.channel, o.recipient_email
from (select id, row_number() over () as rn from public.projects where source_ref like '[Essai] temps %') p
join (select kind, content, channel, recipient_email, row_number() over () - 1 as rn from public.offer_drafts where kind = 'prise_de_contact') o
  on o.rn = p.rn % greatest(1, (select count(*) from public.offer_drafts where kind = 'prise_de_contact'));
insert into auth.users (id, instance_id, aud, role, email) values
  ('e5a90000-0000-4000-8000-00000000f902', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-temps@exemple.local');
update public.profiles set role = 'membre' where id = 'e5a90000-0000-4000-8000-00000000f902';

create function pg_temp.duree(p_sql text) returns numeric language plpgsql as $f$
declare
  t0 timestamptz;
  meilleur numeric;
  d numeric;
  r text;
begin
  -- Le meilleur de deux passages (le premier peut charger les caches).
  for i in 1 .. 2 loop
    t0 := clock_timestamp();
    -- Les lignes entières (un count(*) laisserait la base sauter le calcul des colonnes).
    execute 'select md5(string_agg(x::text, '''')) from (' || p_sql || ') x' into r;
    d := extract(epoch from clock_timestamp() - t0) * 1000;
    meilleur := least(coalesce(meilleur, d), d);
  end loop;
  return round(meilleur);
end;
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a90000-0000-4000-8000-00000000f902","role":"authenticated"}', true) \g /dev/null

do $$
declare
  n integer := (select count(*) from public.offer_drafts where status in ('brouillon', 'pret'));
  v jsonb;
begin
  assert n >= 400, format('%s lettres', n);
  v := jsonb_build_object(
    'draft_readiness', pg_temp.duree('select * from public.draft_readiness((now() at time zone ''Europe/Zurich'')::date)'),
    'draft_holes', pg_temp.duree('select * from public.draft_holes()'),
    'chantiers_chiffres', pg_temp.duree('select public.chantiers_chiffres(null, null, null)'),
    'chantiers_page', pg_temp.duree('select public.chantiers_page(null, null, 300, 0, null, null, true, null, null)'),
    'day_counts', pg_temp.duree('select public.day_counts((now() at time zone ''Europe/Zurich'')::date)'));
  raise warning 'temps à % lettres (ms) : %', n, v;
  assert (v ->> 'draft_readiness')::numeric < 250 and (v ->> 'draft_holes')::numeric < 700 and (v ->> 'chantiers_chiffres')::numeric < 1000
    and (v ->> 'chantiers_page')::numeric < 2000 and (v ->> 'day_counts')::numeric < 1500, format('trop lent : %s', v);
end;
$$;

rollback;

\echo 'relecture_deux_temps : tous les essais passent'
