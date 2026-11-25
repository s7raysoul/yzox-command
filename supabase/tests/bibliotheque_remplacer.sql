-- Essais de public.bibliotheque_remplacer (migration 20261126100000) : « Remplacer » la bibliothèque de prix d'une
-- entreprise en une transaction. Sur la base locale, sans rien y laisser : transaction annulée, entreprises et comptes
-- « [Essai] ». Les prix réels (les autres entreprises) ne sont jamais touchés : leur empreinte est relevée au début et
-- comparée à la fin.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/bibliotheque_remplacer.sql
--
-- L'essai « échec après la suppression » pose un déclencheur piège sur price_items, dans un point de reprise annulé aussitôt :
-- le temps de cet essai (quelques millisecondes), une écriture de price_items par un autre attendrait.

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

-- Les prix réels, avant tout.
create temp table essai_avant as
select count(*) as n,
       md5(coalesce(string_agg(id::text||'|'||company_id::text||'|'||coalesce(cfc,'~')||'|'||designation||'|'||coalesce(unit,'~')||'|'
           ||unit_price::text||'|'||coalesce(notes,'~')||'|'||created_at::text||'|'||updated_at::text, ';' order by id), '')) as empreinte
from public.price_items;
grant select on essai_avant to authenticated, anon;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b10000-0000-4000-8000-00000000bb01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-bibliotheque@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b10000-0000-4000-8000-00000000bb01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000bba0', '[Essai] Bibliothèque A', '[Essai] BA', '{9995}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000bbb0', '[Essai] Bibliothèque B', '[Essai] BB', '{9995}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000bbc0', '[Essai] Bibliothèque C', '[Essai] BC', '{9995}', '{VD}', true);
-- A : deux anciens prix (dont un avec des valeurs nulles) ; B : trois prix, jamais touchés ; C : aucun prix.
insert into public.price_items (company_id, cfc, designation, unit, unit_price, notes) values
  ('00000000-0000-4000-8000-00000000bba0', '281', '[Essai] ancien chape', 'm2', 45.5, '[Essai] note « ancienne »'),
  ('00000000-0000-4000-8000-00000000bba0', null, '[Essai] ancien sans CFC', null, 0, null),
  ('00000000-0000-4000-8000-00000000bbb0', '211', '[Essai] B béton', 'm3', 180, null),
  ('00000000-0000-4000-8000-00000000bbb0', '211', '[Essai] B coffrage', 'm2', 38.25, '[Essai]'),
  ('00000000-0000-4000-8000-00000000bbb0', null, '[Essai] B divers', 'gl', 1200, null);

-- Une entreprise relevée au caractère près : identifiants, textes, prix, dates.
create function pg_temp.empreinte(c uuid) returns text language sql as $f$
  select coalesce(string_agg(id::text||'|'||coalesce(cfc,'~')||'|'||designation||'|'||coalesce(unit,'~')||'|'||unit_price::text||'|'
         ||coalesce(notes,'~')||'|'||created_at::text||'|'||updated_at::text, ';' order by id), '')
  from public.price_items where company_id = c $f$;
-- n lignes neuves ; la ligne « piege » (rang) reçoit autre chose : 'prix' (prix négatif) ou 'piege' (désignation piégée).
create function pg_temp.lignes(n integer, piege integer default null, sorte text default 'prix') returns jsonb language sql as $f$
  select jsonb_agg(case
      when i = piege and sorte = 'prix' then jsonb_build_object('cfc', '281', 'designation', '[Essai] ligne ' || lpad(i::text, 4, '0'), 'unit', 'm2', 'unit_price', -1, 'notes', null)
      when i = piege and sorte = 'piege' then jsonb_build_object('cfc', '281', 'designation', '[Essai] piège', 'unit', 'm2', 'unit_price', 1, 'notes', null)
      when i % 3 = 0 then jsonb_build_object('designation', '[Essai] ligne ' || lpad(i::text, 4, '0'), 'unit_price', i)
      else jsonb_build_object('cfc', (200 + i % 50)::text, 'designation', '[Essai] ligne ' || lpad(i::text, 4, '0'), 'unit', 'm2',
                              'unit_price', i + 0.05, 'notes', '[Essai] n° ' || i)
    end order by i)
  from generate_series(1, n) i $f$;
create function pg_temp.membre() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5b10000-0000-4000-8000-00000000bb01","role":"authenticated"}', true) $f$;
-- Un compte connecté qui n'est pas de l'équipe (aucun profil).
create function pg_temp.etranger() returns void language sql as $f$
  select set_config('request.jwt.claims', '{"sub":"e5b10000-0000-4000-8000-00000000bb99","role":"authenticated"}', true) $f$;
grant execute on function pg_temp.empreinte(uuid), pg_temp.lignes(integer, integer, text), pg_temp.membre(), pg_temp.etranger() to authenticated, anon;

create temp table essai_b as select pg_temp.empreinte('00000000-0000-4000-8000-00000000bbb0') as e;
create temp table essai_a as select ''::text as e;
grant select, update on essai_b, essai_a to authenticated, anon;

-- =====================================================================================================================
-- 1. Les droits : exécutée par authenticated seulement ; security invoker, search_path vide.
do $$
declare f constant regprocedure := 'public.bibliotheque_remplacer(uuid, jsonb)';
begin
  assert has_function_privilege('authenticated', f, 'execute'), 'authenticated';
  assert not has_function_privilege('anon', f, 'execute'), 'anon';
  assert not has_function_privilege('public', f, 'execute'), 'public';
  assert (select not prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = f), 'invoker, search_path vide';
end;
$$;

-- =====================================================================================================================
-- 2. Anonyme et compte hors équipe : refusés, rien ne change.
set local role anon;
do $$
begin
  begin perform public.bibliotheque_remplacer('00000000-0000-4000-8000-00000000bba0', pg_temp.lignes(3)); assert false, 'anonyme';
  exception when insufficient_privilege then
    assert sqlerrm like 'permission denied for function bibliotheque_remplacer%', sqlerrm; end;
end;
$$;
reset role;
set local role authenticated;
select pg_temp.etranger() \g /dev/null
do $$
begin
  begin perform public.bibliotheque_remplacer('00000000-0000-4000-8000-00000000bba0', pg_temp.lignes(3)); assert false, 'hors équipe';
  exception when insufficient_privilege then assert sqlerrm = 'Réservé à l''équipe.', sqlerrm; end;
end;
$$;
reset role;
do $$ begin
  assert (select count(*) from public.price_items where company_id = '00000000-0000-4000-8000-00000000bba0') = 2, 'A intacte après les refus';
end; $$;

-- =====================================================================================================================
-- 3. Remplacement réussi : les lignes de A sont exactement les nouvelles, dans l'ordre ; B n'est pas touchée.
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000bba0';
  n integer;
begin
  n := public.bibliotheque_remplacer(a, pg_temp.lignes(600));
  assert n = 600, format('600 lignes écrites, pas %s', n);
  assert (select array_agg(row(cfc, designation, unit, unit_price, notes)::text order by designation)
          from public.price_items where company_id = a)
       = (select array_agg(row(t.e ->> 'cfc', t.e ->> 'designation', t.e ->> 'unit', (t.e ->> 'unit_price')::numeric, t.e ->> 'notes')::text order by t.o)
          from jsonb_array_elements(pg_temp.lignes(600)) with ordinality t(e, o)), 'exactement les nouvelles lignes';
  assert not exists (select 1 from public.price_items where company_id = a and designation like '[Essai] ancien%'), 'anciennes parties';
  assert (select count(*) filter (where cfc is null and unit is null and notes is null) from public.price_items where company_id = a) = 200,
    'clés absentes : nulles';
  -- Une entreprise sans prix se remplit aussi.
  assert public.bibliotheque_remplacer('00000000-0000-4000-8000-00000000bbc0', pg_temp.lignes(1)) = 1, 'C remplie';
  assert pg_temp.empreinte('00000000-0000-4000-8000-00000000bbb0') = (select e from essai_b), 'B intacte';
end;
$$;

-- =====================================================================================================================
-- 4. Échec au milieu : une ligne invalide parmi 600 (la 300e) ; tout est refusé avant la suppression, A est intacte au
--    caractère près. Les autres contrôles de la liste. (Toujours en membre de l'équipe.)
update essai_a set e = pg_temp.empreinte('00000000-0000-4000-8000-00000000bba0');
do $$
declare a constant uuid := '00000000-0000-4000-8000-00000000bba0';
begin
  begin perform public.bibliotheque_remplacer(a, pg_temp.lignes(600, 300)); assert false, 'ligne 300 invalide';
  exception when invalid_parameter_value then
    assert sqlerrm = 'Ligne 300 de la liste invalide : rien n''a été remplacé.', sqlerrm; end;
  assert pg_temp.empreinte(a) = (select e from essai_a), 'A intacte après la ligne invalide';

  begin perform public.bibliotheque_remplacer(a, '{}'); assert false, 'pas un tableau';
  exception when invalid_parameter_value then assert sqlerrm = 'Liste de prix illisible.', sqlerrm; end;
  begin perform public.bibliotheque_remplacer(a, null); assert false, 'nul';
  exception when invalid_parameter_value then assert sqlerrm = 'Liste de prix illisible.', sqlerrm; end;
  begin perform public.bibliotheque_remplacer(a, '[]'); assert false, 'vide';
  exception when invalid_parameter_value then assert sqlerrm = 'Aucune ligne à importer.', sqlerrm; end;
  begin perform public.bibliotheque_remplacer(a, pg_temp.lignes(5001)); assert false, '5001 lignes';
  exception when invalid_parameter_value then assert sqlerrm = 'Trop de lignes : 5000 au plus.', sqlerrm; end;
  begin perform public.bibliotheque_remplacer(gen_random_uuid(), pg_temp.lignes(2)); assert false, 'entreprise inconnue';
  exception when invalid_parameter_value then assert sqlerrm = 'Entreprise introuvable.', sqlerrm; end;
end;
$$;
-- Chaque règle de checkPriceItem, sur la 2e ligne.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000bba0';
  x jsonb;
begin
  foreach x in array array[
    '"pas un objet"'::jsonb,
    '{"designation": "[Essai] x", "unit_price": 1, "autre": 1}',           -- clé inconnue
    '{"unit_price": 1}',                                                   -- sans désignation
    '{"designation": "   ", "unit_price": 1}',                             -- désignation vide
    '{"designation": 12, "unit_price": 1}',                                -- désignation pas un texte
    jsonb_build_object('designation', repeat('x', 501), 'unit_price', 1),  -- désignation trop longue
    jsonb_build_object('designation', '[Essai] x', 'cfc', repeat('1', 31), 'unit_price', 1),
    jsonb_build_object('designation', '[Essai] x', 'unit', repeat('u', 21), 'unit_price', 1),
    jsonb_build_object('designation', '[Essai] x', 'notes', repeat('n', 1001), 'unit_price', 1),
    '{"designation": "[Essai] x", "cfc": 281, "unit_price": 1}',            -- CFC pas un texte
    '{"designation": "[Essai] x"}',                                        -- sans prix
    '{"designation": "[Essai] x", "unit_price": null}',
    '{"designation": "[Essai] x", "unit_price": "12"}',                    -- prix pas un nombre
    '{"designation": "[Essai] x", "unit_price": -0.01}',
    '{"designation": "[Essai] x", "unit_price": 10000000.01}'
  ] loop
    begin perform public.bibliotheque_remplacer(a, jsonb_build_array(pg_temp.lignes(1) -> 0, x)); assert false, x::text;
    exception when invalid_parameter_value then
      assert sqlerrm = 'Ligne 2 de la liste invalide : rien n''a été remplacé.', x::text || ' : ' || sqlerrm; end;
  end loop;
  -- Les bornes elles-mêmes passent (500, 30, 20, 1000 caractères ; 0 et 10 000 000 CHF).
  assert public.bibliotheque_remplacer('00000000-0000-4000-8000-00000000bbc0', jsonb_build_array(
    jsonb_build_object('designation', repeat('x', 500), 'cfc', repeat('1', 30), 'unit', repeat('u', 20), 'notes', repeat('n', 1000), 'unit_price', 0),
    jsonb_build_object('designation', '[Essai] y', 'cfc', null, 'unit', null, 'notes', null, 'unit_price', 10000000))) = 2, 'bornes';
  assert pg_temp.empreinte(a) = (select e from essai_a), 'A intacte après tous les refus';
end;
$$;
reset role;

-- =====================================================================================================================
-- 5. Échec après la suppression (comme une coupure ou une contrainte au milieu de l'insertion) : un déclencheur piège refuse
--    la 450e ligne ; la suppression et les 449 premières insertions sont annulées, A est intacte au caractère près.
savepoint piege;
create function public.essai_bibliotheque_piege() returns trigger language plpgsql set search_path = '' as $f$
begin
  if new.designation = '[Essai] piège' then
    raise exception '[Essai] insertion refusée au milieu' using errcode = 'YZ999';
  end if;
  return new;
end $f$;
create trigger essai_bibliotheque_piege before insert on public.price_items
  for each row execute function public.essai_bibliotheque_piege();
set local role authenticated;
select pg_temp.membre() \g /dev/null
do $$
declare a constant uuid := '00000000-0000-4000-8000-00000000bba0';
begin
  begin perform public.bibliotheque_remplacer(a, pg_temp.lignes(600, 450, 'piege')); assert false, 'piège';
  exception when sqlstate 'YZ999' then null; end;
  assert pg_temp.empreinte(a) = (select e from essai_a), 'A intacte après un échec au milieu de l''insertion';
  assert (select count(*) from public.price_items where company_id = a) = 600, 'les 600 lignes du premier remplacement';
end;
$$;
reset role;
rollback to savepoint piege;
do $$ begin
  assert not exists (select 1 from pg_trigger where tgname = 'essai_bibliotheque_piege'), 'piège retiré';
end; $$;

-- =====================================================================================================================
-- 6. Une autre entreprise n'est jamais touchée ; les prix réels non plus.
do $$ begin
  assert pg_temp.empreinte('00000000-0000-4000-8000-00000000bbb0') = (select e from essai_b), 'B intacte à la fin';
  assert (select count(*) - 600 - 2 - 3 from public.price_items) = (select n from essai_avant), 'prix réels : même nombre';
  assert (select md5(coalesce(string_agg(id::text||'|'||company_id::text||'|'||coalesce(cfc,'~')||'|'||designation||'|'||coalesce(unit,'~')||'|'
                 ||unit_price::text||'|'||coalesce(notes,'~')||'|'||created_at::text||'|'||updated_at::text, ';' order by id), ''))
          from public.price_items
          where company_id not in ('00000000-0000-4000-8000-00000000bba0', '00000000-0000-4000-8000-00000000bbb0', '00000000-0000-4000-8000-00000000bbc0'))
       = (select empreinte from essai_avant), 'prix réels : même empreinte';
end; $$;

rollback;

\echo 'bibliotheque_remplacer : tous les essais passent'
