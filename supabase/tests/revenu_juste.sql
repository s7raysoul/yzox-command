-- Essais de la migration 20261115280000 (le revenu juste) sur la base locale, sans rien y laisser : transaction annulée.
-- Entreprises, compte, chantiers, message commun « [Essai] » (codes 9981 et 9982). Une seule règle pour « à trier »
-- (tri_a_trier, la vue de Nouveau) : délai fermé et délai ouvert, chaque nombre égale sa liste ; p_sans_ecraser et une
-- entreprise hors de Nouveau ; le même geste redemandé ; la clé de suite liée à sa liste ; le journal des écarts en bloc.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/revenu_juste.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

do $$
begin
  assert to_regprocedure('public.tri_report_echu(uuid, text, date, boolean)') is null, 'tri_report_echu retirée';
  assert has_function_privilege('authenticated', 'public.tri_a_trier(uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.tri_a_trier(uuid, uuid)', 'execute'), 'tri_a_trier : l''équipe';
  assert not has_table_privilege('authenticated', 'public.triage_ecarts_en_bloc', 'insert')
    and not has_table_privilege('anon', 'public.triage_ecarts_en_bloc', 'select'), 'journal : lecture de l''équipe seulement';
  assert pg_get_functiondef('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)'::regprocedure)
    !~ 'Accordé', 'chantiers_page : plus de copie de la règle';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000e101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-revenu@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre', full_name = '[Essai] Membre' where id = 'e5a40000-0000-4000-8000-00000000e101';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000095a0', '[Essai] A', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000095b0', '[Essai] B', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000095c0', '[Essai] C', '{9981}', '{VD}', true);
-- F1 : enquête close depuis trois jours ; O1 à O5 : ouvertes ; O4 : permis délivré.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, decision)
select x.id::uuid, 'vd_camac', '[Essai] ' || x.ref, 'enquete', 'VD', 'Vevey', '[Essai] ' || x.ref,
  (now() at time zone 'Europe/Zurich')::date + x.fin, x.permis
from (values
  ('00000000-0000-4000-8000-000000009501', 'F1 close', -3, null),
  ('00000000-0000-4000-8000-000000009502', 'O1 ouverte', 20, null),
  ('00000000-0000-4000-8000-000000009503', 'O2 message commun', 20, null),
  ('00000000-0000-4000-8000-000000009504', 'O3 rejeu', 20, null),
  ('00000000-0000-4000-8000-000000009505', 'O4 permis délivré', 20, 'Permis délivré'),
  ('00000000-0000-4000-8000-000000009506', 'O5 écart à la main', 20, null),
  ('00000000-0000-4000-8000-000000009507', 'O6 attendu', 20, null),
  ('00000000-0000-4000-8000-000000009508', 'O7 attendu sans écraser', 20, null)) as x(id, ref, fin, permis);
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9981", "confidence": "haute"}]'::jsonb, '[Essai]' from public.projects p where p.source_ref like '[Essai] %';
-- A reportée à hier sur F1 et O1 ; A reportée au permis sur O4 ; un message commun de B sur O2 (sans décision de tri).
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, snooze_until_permit, geste, geste_n, origine, decided_at)
select x.p::uuid, '00000000-0000-4000-8000-0000000095a0', 'plus_tard', x.jusqu, x.permis, gen_random_uuid(), 1, 'entreprise', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich'
from (values
  ('00000000-0000-4000-8000-000000009501', (now() at time zone 'Europe/Zurich')::date - 1, false),
  ('00000000-0000-4000-8000-000000009502', (now() at time zone 'Europe/Zurich')::date - 1, false),
  ('00000000-0000-4000-8000-000000009505', null::date, true)) as x(p, jusqu, permis);
insert into public.project_contacts (project_id, lead_company_id, company_ids, status)
values ('00000000-0000-4000-8000-000000009503', '00000000-0000-4000-8000-0000000095b0', array['00000000-0000-4000-8000-0000000095b0'::uuid], 'preparation');
select public.tri_resumer(p.id) from public.projects p where p.source_ref like '[Essai] %' \g /dev/null

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000e101","role":"authenticated"}', true) \g /dev/null
create function pg_temp.ligne(p uuid, sel uuid[]) returns jsonb language sql as $f$
  select public.chantiers_page(sel, null, 10, 0, null, 'p:' || p) -> 'lignes' -> 0
$f$;
create function pg_temp.dec(l jsonb, c uuid) returns jsonb language sql as $f$
  select e from jsonb_array_elements(l -> 'decisions') e where e ->> 'entreprise' = c::text
$f$;
create function pg_temp.ent(l jsonb, c uuid) returns jsonb language sql as $f$
  select e from jsonb_array_elements(l -> 'entreprises_chantier') e where e ->> 'id' = c::text
$f$;
-- Chaque nombre égale sa liste (pour un choix d'entreprises), et revenu dit vrai sur toutes les lignes des listes Nouveau et
-- Plus tard (lues jusqu'au bout, par clé).
create function pg_temp.nombres(sel uuid[], p_cas text) returns void language plpgsql as $f$
declare
  c jsonb := public.chantiers_page(sel, null, 0, 0) -> 'chiffres';
  k text;
  j jsonb;
  cle text;
  v jsonb;
begin
  foreach k in array array['nouveau', 'plus_tard', 'encore_a_trier', 'a_trier', 'fin_proche'] loop
    assert coalesce(c -> 'etapes' ->> k, c -> 'hors_rail' ->> k, c ->> k)::int
      = (public.chantiers_page(sel, k, 0, 0, null, null, false) ->> 'total')::int, format('%s : %s, nombre = liste', p_cas, k);
  end loop;
  -- revenu se juge entreprise par entreprise : en « Toutes », une ligne Nouveau peut porter le report d'une autre entreprise.
  if sel is null then
    return;
  end if;
  foreach k in array array['nouveau', 'plus_tard'] loop
    cle := null;
    loop
      j := public.chantiers_page(sel, k, 500, 0, null, null, false, null, cle);
      for v in select e from jsonb_array_elements(j -> 'lignes') l cross join jsonb_array_elements(l -> 'decisions') e
               where e ->> 'decision' = 'plus_tard' and e ->> 'entreprise' = any (array(select x::text from unnest(sel) x)) loop
        assert (v ->> 'revenu')::boolean = (k = 'nouveau'), format('%s : liste %s, revenu %s', p_cas, k, v ->> 'revenu');
      end loop;
      cle := j ->> 'suite_cle';
      exit when not (j ->> 'suite')::boolean;
    end loop;
  end loop;
end;
$f$;

-- 1. Délai fermé, délai ouvert.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  f1 constant uuid := '00000000-0000-4000-8000-000000009501';
  o1 constant uuid := '00000000-0000-4000-8000-000000009502';
  o4 constant uuid := '00000000-0000-4000-8000-000000009505';
  l jsonb;
begin
  assert not public.tri_a_trier(f1, a) and public.tri_a_trier(o1, a) and public.tri_a_trier(o4, a), 'tri_a_trier : close non, ouverte oui, permis oui';
  l := pg_temp.ligne(f1, array[a]);
  assert not (pg_temp.dec(l, a) ->> 'revenu')::boolean and pg_temp.ent(l, a) ->> 'decision' = 'plus_tard'
    and l ->> 'hors_rail' = 'plus_tard' and l -> 'listes' ? 'plus_tard' and not (l -> 'listes' ? 'nouveau'),
    format('F1 close : pas revenue, reste « plus tard » (%s)', l -> 'listes');
  l := pg_temp.ligne(o1, array[a]);
  assert (pg_temp.dec(l, a) ->> 'revenu')::boolean and pg_temp.ent(l, a) ->> 'decision' is null and l -> 'listes' ? 'nouveau',
    'O1 ouverte : revenue, dans Nouveau, sans décision';
  l := pg_temp.ligne(o4, array[a]);
  assert (pg_temp.dec(l, a) ->> 'revenu')::boolean and l -> 'listes' ? 'nouveau', 'O4 : permis délivré, revenue';
  perform pg_temp.nombres(array[a], 'A');
  perform pg_temp.nombres(null, 'toutes');
end;
$$;

-- 2. Sans écraser : la règle unique. A est laissée sur F1 (close), écrite sur O1 (revenue) ; B, qui a un message commun sur
-- O2 sans décision de tri, est laissée (hors de Nouveau pour elle) ; C, à trier, est écrite.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  b constant uuid := '00000000-0000-4000-8000-0000000095b0';
  c constant uuid := '00000000-0000-4000-8000-0000000095c0';
  j jsonb;
begin
  j := public.tri_decider('00000000-0000-4000-8000-000000009501', array[a], 'garder', null, null, null, false, true);
  assert j ->> 'geste' is null and j -> 'laissees' = to_jsonb(array[a]), format('F1 close : A laissée (%s)', j);
  j := public.tri_decider('00000000-0000-4000-8000-000000009502', array[a], 'garder', null, null, null, false, true);
  assert j -> 'ecrites' = to_jsonb(array[a]), format('O1 ouverte : A écrite (%s)', j);
  assert not public.tri_a_trier('00000000-0000-4000-8000-000000009503', b), 'O2 : B hors de Nouveau (message commun)';
  j := public.tri_decider('00000000-0000-4000-8000-000000009503', array[b, c], 'garder', null, null, null, false, true);
  assert j -> 'ecrites' = to_jsonb(array[c]) and j -> 'laissees' = to_jsonb(array[b]), format('O2 : C écrite, B laissée (%s)', j);
end;
$$;

-- 3. Le même geste redemandé (double clic, nouvelle tentative) : sans écraser, le geste d'origine et ses ecrites et laissees.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  b constant uuid := '00000000-0000-4000-8000-0000000095b0';
  c constant uuid := '00000000-0000-4000-8000-0000000095c0';
  o3 constant uuid := '00000000-0000-4000-8000-000000009504';
  o4 constant uuid := '00000000-0000-4000-8000-000000009505';
  gc jsonb;
  j1 jsonb;
  j2 jsonb;
  g0 uuid;
begin
  gc := public.tri_decider(o3, array[c], 'ecarter', 'trop_loin');
  j1 := public.tri_decider(o3, array[a, b, c], 'garder', null, null, null, false, true);
  assert j1 -> 'ecrites' = to_jsonb(array[a, b]) and j1 -> 'laissees' = to_jsonb(array[c]) and not (j1 ->> 'inchange')::boolean, 'geste 1';
  j2 := public.tri_decider(o3, array[a, b, c], 'garder', null, null, null, false, true);
  assert j2 ->> 'geste' = j1 ->> 'geste' and (j2 ->> 'inchange')::boolean and j2 -> 'ecrites' = j1 -> 'ecrites'
    and j2 -> 'laissees' = j1 -> 'laissees' and jsonb_array_length(j2 -> 'lignes') = 2, format('rejeu sans écraser : le geste d''origine (%s)', j2);
  assert (select count(*) from public.project_company_triage where geste = (j1 ->> 'geste')::uuid) = 2, 'rejeu : rien de réécrit';
  -- Sans le paramètre, sur les entreprises écrites : le même geste aussi.
  j2 := public.tri_decider(o3, array[b, a], 'garder');
  assert j2 ->> 'geste' = j1 ->> 'geste' and (j2 ->> 'inchange')::boolean and j2 -> 'laissees' = '[]'::jsonb, 'rejeu sans le paramètre';
  -- C redevient à trier (son écart annulé) : le même appel n'est plus un rejeu, il écrit pour C seule.
  perform public.tri_annuler_geste((gc ->> 'geste')::uuid);
  j2 := public.tri_decider(o3, array[a, b, c], 'garder', null, null, null, false, true);
  assert j2 ->> 'geste' <> j1 ->> 'geste' and j2 -> 'ecrites' = to_jsonb(array[c]) and j2 -> 'laissees' = to_jsonb(array[a, b]),
    format('C à trier : nouveau geste pour C (%s)', j2);
  -- Un report au permis revenu (permis délivré), redemandé : un nouveau geste, la ligne est réécrite.
  select geste into g0 from public.project_company_triage where project_id = o4 and company_id = a;
  j1 := public.tri_decider(o4, array[a], 'plus_tard', null, null, null, true);
  assert not (j1 ->> 'inchange')::boolean and j1 ->> 'geste' <> g0::text
    and (select geste from public.project_company_triage where project_id = o4 and company_id = a) = (j1 ->> 'geste')::uuid,
    'report au permis revenu, redemandé : nouveau geste';
end;
$$;

-- 4. La clé de suite liée à sa liste ; une clé forgée rend 22023 (jamais 22003).
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  b constant uuid := '00000000-0000-4000-8000-0000000095b0';
  k text := public.chantiers_page(array[a], 'nouveau', 5, 0, null, null, false) ->> 'suite_cle';
  essai record;
  forgee text := translate(rtrim(encode(convert_to('v2|0123456789ab|99999999999|0|0|p:ffffffff-ffff-4fff-8fff-ffffffffffff', 'UTF8'), 'base64'), '='), E'+/\n', '-_');
  etat text;
  msg text;
begin
  assert jsonb_array_length(public.chantiers_page(array[a], 'nouveau', 5, 0, null, null, false, null, k) -> 'lignes') > 0, 'la clé reprend sa liste';
  for essai in select * from (values
      ('autre liste', array[a], 'plus_tard', null::int, k),
      ('autres entreprises', array[b], 'nouveau', null, k),
      ('toutes', null, 'nouveau', null, k),
      ('autre note minimale', array[a], 'nouveau', 3, k),
      ('forgée hors limites', array[a], 'nouveau', null, forgee)) as x(cas, sel, liste, note_min, cle) loop
    begin
      perform public.chantiers_page(essai.sel, essai.liste, 5, 0, essai.note_min, null, false, null, essai.cle);
      assert false, format('clé refusée : %s', essai.cas);
    exception when others then
      get stacked diagnostics etat = returned_sqlstate, msg = message_text;
      assert etat = '22023', format('clé %s : %s %s', essai.cas, etat, msg);
    end;
  end loop;
end;
$$;

-- 5. Le journal des écarts en bloc : un écart à la main qui tape le texte de la trace n'y est pas ; un vrai écart en bloc y
-- est, avec son nombre d'origine ; annulé, il n'apparaît plus.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  b constant uuid := '00000000-0000-4000-8000-0000000095b0';
  j jsonb;
  e record;
begin
  j := public.tri_decider('00000000-0000-4000-8000-000000009506', array[a], 'ecarter', 'autre',
    'Écarté en bloc le ' || to_char((now() at time zone 'Europe/Zurich')::date, 'DD.MM.YYYY') || ' : notes sous 3');
  assert not exists (select 1 from public.tri_ecarts_en_bloc(a) x where x.geste = (j ->> 'geste')::uuid), 'écart à la main avec le texte : pas listé';
  j := public.tri_compter_sous_note(b, 3);
  j := public.tri_ecarter_sous_note(b, 3, j ->> 'empreinte');
  assert (j ->> 'n')::int > 0, 'un écart en bloc pour B';
  select * into e from public.tri_ecarts_en_bloc(b) x where x.geste = (j ->> 'geste')::uuid;
  assert e.n = (j ->> 'n')::int and e.restants = e.n and e.note = 3 and e.entreprise = b and e.decide_par_nom = '[Essai] Membre',
    format('écart en bloc listé : %s', row_to_json(e));
  assert exists (select 1 from public.triage_ecarts_en_bloc t where t.geste = (j ->> 'geste')::uuid and t.n = (j ->> 'n')::int), 'au journal';
  begin
    insert into public.triage_ecarts_en_bloc (geste, company_id, note, n) values (gen_random_uuid(), b, 3, 1);
    assert false, 'journal : écriture directe refusée';
  exception when insufficient_privilege then null;
  end;
  perform public.tri_annuler_geste((j ->> 'geste')::uuid);
  assert not exists (select 1 from public.tri_ecarts_en_bloc(b) x where x.geste = (j ->> 'geste')::uuid), 'annulé : plus listé';
end;
$$;

-- 6. p_attendu : la décision que l'écran a lue. Deux gestes : l'écran lit O6 sans décision pour A ; entre-temps, A garde
-- (autre onglet) ; le geste de l'écran (écarter, attendu : aucune) est refusé (YZ002), rien n'est écrit.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000095a0';
  b constant uuid := '00000000-0000-4000-8000-0000000095b0';
  o6 constant uuid := '00000000-0000-4000-8000-000000009507';
  o7 constant uuid := '00000000-0000-4000-8000-000000009508';
  j jsonb;
  etat text;
  msg text;
  detail text;
  vide jsonb;
begin
  perform public.tri_decider(o6, array[a], 'garder');
  begin
    perform public.tri_decider(o6, array[a], 'ecarter', 'trop_loin', null, null, false, false, jsonb_build_object(a, null));
    assert false, 'geste sur une vue périmée : refusé';
  exception when sqlstate 'YZ002' then
    get stacked diagnostics msg = message_text, detail = pg_exception_detail;
    assert msg = 'Cette entreprise a décidé entre-temps : rechargez.', 'YZ002 : le texte';
    assert detail::jsonb = jsonb_build_array(jsonb_build_object('entreprise', a, 'attendu', null, 'en_vigueur', 'garder')), format('YZ002 : le détail %s', detail);
  end;
  assert (select decision from public.project_company_triage where project_id = o6 and company_id = a) = 'garder', 'refusé : rien d''écrit';
  -- La décision lue est la bonne : le remplacement voulu s'écrit.
  j := public.tri_decider(o6, array[a], 'ecarter', 'trop_loin', null, null, false, false, jsonb_build_object(a, 'garder'));
  assert j -> 'ecrites' = to_jsonb(array[a]) and (select decision from public.project_company_triage where project_id = o6 and company_id = a) = 'ecarter',
    'attendu juste : écrit';
  -- Rejoué (double clic) : le même geste, pas de refus, même si la décision a changé depuis la lecture.
  j := public.tri_decider(o6, array[a], 'ecarter', 'trop_loin', null, null, false, false, jsonb_build_object(a, 'garder'));
  assert (j ->> 'inchange')::boolean, 'rejeu avec attendu : le même geste';
  -- Un « plus tard » revenu compte comme aucune (O4 : A reportée au permis, permis délivré).
  assert public.tri_a_trier('00000000-0000-4000-8000-000000009505', a), 'O4 : A revenue';
  j := public.tri_decider('00000000-0000-4000-8000-000000009505', array[a], 'ecarter', 'autre', null, null, false, false, jsonb_build_object(a, null));
  assert j -> 'ecrites' = to_jsonb(array[a]), 'revenu = aucune';
  -- Avec p_sans_ecraser : seules les entreprises écrites sont contrôlées. B a gardé sans que l'écran le sache : laissée,
  -- pas de refus ; A (à trier) attendue sans décision : écrite.
  perform public.tri_decider(o7, array[b], 'garder');
  j := public.tri_decider(o7, array[a, b], 'ecarter', 'autre', null, null, false, true, jsonb_build_object(a, null, b, null));
  assert j -> 'ecrites' = to_jsonb(array[a]) and j -> 'laissees' = to_jsonb(array[b]), format('sans écraser + attendu : %s', j);
  -- Valeurs refusées : une entreprise visée sans attendu, une en trop, une décision inconnue, autre chose qu'un objet.
  foreach vide in array array[jsonb_build_object(b, null), jsonb_build_object(a, null, b, null), jsonb_build_object(a, 'peut-etre'),
                              jsonb_build_object(a, 3), '[]'::jsonb] loop
    begin
      perform public.tri_decider(o6, array[a], 'garder', null, null, null, false, false, vide);
      assert false, format('attendu refusé : %s', vide);
    exception when invalid_parameter_value then null;
    end;
  end loop;
end;
$$;

rollback;

\echo 'revenu_juste : tous les essais passent'
