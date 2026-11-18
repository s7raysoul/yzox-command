-- Essais de la migration 20261117550000 (le devis après « Ne pas relancer » : un rappel, une fois, un mois plus tard) sur la
-- base locale, sans rien y laisser : transaction annulée. Entreprises, compte et devis « [Essai] » (code 9958), plus les lignes
-- réelles de la base locale (comparées, jamais à une valeur fixe). Le jour de référence est p_today (p ci-dessous) : chaque
-- écart est daté depuis lui, et le même devis est lu à 29 et à 30 jours en changeant p_today, jamais l'horloge.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_rappel_un_mois.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;
create function pg_temp.statut_de(p_etat text, p_detail text) returns integer language sql immutable as $aide$
  select case when p_etat = 'PGRST' then (p_detail::jsonb ->> 'status')::integer end
$aide$;
-- Le jour de référence, et le moment d'un écart « il y a n jours » (à midi, jour de Zurich).
create temp table t_ref on commit drop as select (now() at time zone 'Europe/Zurich')::date as p;
grant select on t_ref to authenticated, service_role;
create function pg_temp.il_y_a(n integer) returns timestamptz language sql stable as $f$
  select ((select p from t_ref) - n)::timestamp at time zone 'Europe/Zurich' + interval '12 hours'
$f$;

-- 1. La structure : les colonnes, le déclencheur après follow_ups_suivi_termine, les droits des deux fonctions.
do $$
begin
  assert (select array_agg(attname::text order by attname) from pg_attribute where attrelid = 'public.follow_ups'::regclass
          and attname in ('ecartee_le', 'ecartee_par') and not attisdropped) = array['ecartee_le', 'ecartee_par'], 'follow_ups : deux colonnes';
  assert (select array_agg(attname::text order by attname) from pg_attribute where attrelid = 'public.quotes'::regclass
          and attname in ('laisse_le', 'laisse_par') and not attisdropped) = array['laisse_le', 'laisse_par'], 'quotes : deux colonnes';
  assert 'follow_ups_trace_ecart' > 'follow_ups_suivi_termine', 'le déclencheur passe après follow_ups_suivi_termine';
  assert not exists (select 1 from public.follow_ups where status = 'ignore' and (ecartee_le is null or ecartee_par is null)), 'relances écartées : datées';
  assert not exists (select 1 from public.follow_ups where status <> 'ignore' and (ecartee_le is not null or ecartee_par is not null)), 'les autres : rien';
  assert has_function_privilege('authenticated', 'public.devis_laisser(uuid, uuid)', 'execute')
     and not has_function_privilege('anon', 'public.devis_laisser(uuid, uuid)', 'execute')
     and not has_function_privilege('service_role', 'public.devis_laisser(uuid, uuid)', 'execute'), 'devis_laisser : l''équipe seule';
  assert has_function_privilege('authenticated', 'public.devis_annuler_laisser(uuid, uuid, timestamptz)', 'execute')
     and not has_function_privilege('anon', 'public.devis_annuler_laisser(uuid, uuid, timestamptz)', 'execute')
     and not has_function_privilege('service_role', 'public.devis_annuler_laisser(uuid, uuid, timestamptz)', 'execute'), 'annuler : l''équipe seule';
  assert (select bool_and(prosecdef and proconfig = array['search_path=""']) from pg_proc
          where proname in ('devis_laisser', 'devis_annuler_laisser') and pronamespace = 'public'::regnamespace), 'les deux fonctions : droits du propriétaire, search_path vide';
  assert (select not prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.follow_ups_trace_ecart()'::regprocedure), 'déclencheur : droits de l''appelant';
  -- L'équipe n'écrit pas elle-même « Le laisser ».
  assert not has_column_privilege('authenticated', 'public.quotes', 'laisse_le', 'update')
     and not has_column_privilege('authenticated', 'public.quotes', 'laisse_par', 'update'), 'laisse_le : seulement par la fonction';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c90000-0000-4000-8000-00000000e001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-rappel-devis@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c90000-0000-4000-8000-00000000e001';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000e0a0', '[Essai] Rappel A', '[Essai] RA', '{9958}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000e0b0', '[Essai] Rappel B', '[Essai] RB', '{9958}', '{VD}', true);

-- Des devis envoyés il y a 40 jours (par rapport à p), en attente, dans leur dernière version. Entreprise A :
--  1 écarté il y a 30 jours · 2 écarté il y a 29 jours · 3 écarté il y a 30 jours, gagné · 4 écarté il y a 30 jours, perdu ·
--  5 écarté il y a 30 jours, une date posée depuis · 6 écarté il y a 30 jours, laissé · 7 écarté il y a 30 jours, une autre
--  relance à valider · 8 renvoyé (ses relances effacées), écarté de nouveau il y a 10 jours · 9 une relance écartée d'office il
--  y a 30 jours. Entreprise B : 10 écarté il y a 30 jours.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, client_email,
  outcome, outcome_amount, next_action_on, sent_at, sent_version, sent_channel, sent_to)
select ('00000000-0000-4000-8000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
  case when n = 10 then '00000000-0000-4000-8000-00000000e0b0'::uuid else '00000000-0000-4000-8000-00000000e0a0' end,
  '[Essai] rappel ' || n, '[Essai]', 'done', '[{"unit_price": 100, "quantity": 1}]', 100 * n, 1, '[Essai] M. Rochat', 'client@exemple.local',
  'devis', 100 * n, null, pg_temp.il_y_a(40) - (n || ' minutes')::interval, 1, 'main_propre', 'client@exemple.local'
from generate_series(1, 10) n;
insert into public.follow_ups (id, quote_id, reason, status, subject, body, recipient_email)
select ('00000000-0000-4000-8000-0000000e01' || lpad(n::text, 2, '0'))::uuid, ('00000000-0000-4000-8000-0000000e00' || lpad(n::text, 2, '0'))::uuid,
  'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local'
from generate_series(1, 10) n;

-- « Ne pas relancer » (relance_ecarter, par l'équipe) date l'écart et le signe « par le patron » ; toute autre écriture qui
-- écarte (ici 9, le code ou un déclencheur) est un écart d'office, même si elle se dit « patron ».
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c90000-0000-4000-8000-00000000e001","role":"authenticated"}', true) \g /dev/null
select public.relance_ecarter(f.id, q.company_id)
from public.follow_ups f join public.quotes q on q.id = f.quote_id
where f.quote_id::text like '00000000-0000-4000-8000-0000000e00%' and f.id <> '00000000-0000-4000-8000-0000000e0109' \g /dev/null
update public.follow_ups set status = 'ignore', ecartee_par = 'patron' where id = '00000000-0000-4000-8000-0000000e0109';
reset role;
do $$
begin
  assert (select bool_and(ecartee_par = 'patron' and ecartee_le = now()) from public.follow_ups
          where quote_id::text like '00000000-0000-4000-8000-0000000e00%' and id <> '00000000-0000-4000-8000-0000000e0109'), 'écart du patron, à l''instant';
  assert (select ecartee_par = 'office' from public.follow_ups where id = '00000000-0000-4000-8000-0000000e0109'), 'écart d''office, même dit « patron »';
end;
$$;
-- Les dates d'écart, depuis p. La trace ne s'écrit pas à la main (follow_ups_trace_ecart, sur toute écriture) : le temps de
-- ces données d'essai, le déclencheur est suspendu (transaction annulée).
alter table public.follow_ups disable trigger follow_ups_trace_ecart;
update public.follow_ups set ecartee_le = pg_temp.il_y_a(case when quote_id = '00000000-0000-4000-8000-0000000e0002' then 29 else 30 end)
where quote_id::text like '00000000-0000-4000-8000-0000000e00%';
alter table public.follow_ups enable trigger follow_ups_trace_ecart;

update public.quotes set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000e0003';
update public.quotes set outcome = 'perdu', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000e0004';
update public.quotes set next_action_on = (select p from t_ref) + 5 where id = '00000000-0000-4000-8000-0000000e0005';
update public.quotes set laisse_le = now() where id = '00000000-0000-4000-8000-0000000e0006';
insert into public.follow_ups (quote_id, reason, status, subject, body, recipient_email) values
  ('00000000-0000-4000-8000-0000000e0007', 'a_la_demande', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local');
-- 8 : renvoyé (src/quotes/send.ts efface ses relances), puis une nouvelle relance écartée il y a 10 jours.
delete from public.follow_ups where quote_id = '00000000-0000-4000-8000-0000000e0008';
update public.quotes set sent_at = pg_temp.il_y_a(20) where id = '00000000-0000-4000-8000-0000000e0008';
insert into public.follow_ups (quote_id, reason, status, subject, body, recipient_email) values
  ('00000000-0000-4000-8000-0000000e0008', 'sans_reponse', 'ignore', '[Essai]', '[Essai]', 'client@exemple.local');
alter table public.follow_ups disable trigger follow_ups_trace_ecart;
update public.follow_ups set ecartee_le = pg_temp.il_y_a(10), ecartee_par = 'patron' where quote_id = '00000000-0000-4000-8000-0000000e0008';
alter table public.follow_ups enable trigger follow_ups_trace_ecart;

-- Les gestes des devis d'essai, pour un jour de référence et une entreprise (ou toutes).
create function pg_temp.gestes(p_jour date, p_ent uuid) returns text language sql stable as $f$
  select coalesce(string_agg(right(g.id::text, 2) || ':' || g.kind, ' ' order by g.id), '')
  from public.day_gestures(p_jour, p_ent) g where g.ref = 'devis' and g.id::text like '00000000-0000-4000-8000-0000000e00%'
$f$;
create function pg_temp.verifier(qui text) returns void language plpgsql as $f$
declare
  p constant date := (select p from t_ref);
  a constant uuid := '00000000-0000-4000-8000-00000000e0a0';
  b constant uuid := '00000000-0000-4000-8000-00000000e0b0';
  r record;
  c jsonb;
  k text;
begin
  -- 30 jours : le rappel (1, et 10 pour B) ; 29 jours : rien (2) ; gagné : son « Signé » (3) ; perdu (4), daté (5), laissé
  -- (6) : rien ; une relance à valider : suivi, pas le rappel (7) ; renvoyé puis écarté il y a 10 jours : rien encore (8) ;
  -- écart d'office : pas celui du patron, le devis réclame une suite comme s'il n'avait rien d'écarté (9).
  assert pg_temp.gestes(p, a) = '01:rappel_devis 03:signe 07:suivi 09:sans_suite', format('%s, A : %s', qui, pg_temp.gestes(p, a));
  assert pg_temp.gestes(p, b) = '10:rappel_devis', format('%s, B : %s', qui, pg_temp.gestes(p, b));
  assert pg_temp.gestes(p, null) = '01:rappel_devis 03:signe 07:suivi 09:sans_suite 10:rappel_devis', format('%s, toutes : %s', qui, pg_temp.gestes(p, null));
  -- Le jour de référence décide, pas l'horloge : la veille, 1 n'a que 29 jours ; le lendemain, 2 en a 30 ; dans 20 jours,
  -- 8 (écarté il y a 10 jours) a son mois.
  assert pg_temp.gestes(p - 1, a) = '03:signe 07:suivi 09:sans_suite', format('%s, la veille : %s', qui, pg_temp.gestes(p - 1, a));
  assert pg_temp.gestes(p + 1, a) like '01:rappel_devis 02:rappel_devis 03:signe %', format('%s, le lendemain : %s', qui, pg_temp.gestes(p + 1, a));
  assert pg_temp.gestes(p + 20, a) like '%08:rappel_devis%', format('%s, dans 20 jours : %s', qui, pg_temp.gestes(p + 20, a));
  -- Ce que porte le rappel : le montant, le moment de l'écart, pas d'échéance.
  select * into r from public.day_gestures(p, a) g where g.id = '00000000-0000-4000-8000-0000000e0001';
  assert r.amount_ht = 100 and r.amount_ttc is null and r.due_on is null and r.event_at = pg_temp.il_y_a(30)
    and r.company_id = a and r.company_ids = array[a], format('%s : le rappel (%s)', qui, to_jsonb(r));
  -- Un geste par devis, ici comme dans toute la base.
  assert not exists (select 1 from public.day_gestures(p) g where g.ref = 'devis' group by g.id having count(*) > 1), qui || ' : un geste par devis';
  -- day_counts : g_rappel_devis = les lignes de day_gestures, pour A, B et toutes ; les autres nombres égaux aussi.
  c := public.day_counts(p, a);
  assert (c ->> 'g_rappel_devis')::int = 1 and (public.day_counts(p, b) ->> 'g_rappel_devis')::int = 1, format('%s : %s', qui, c ->> 'g_rappel_devis');
  foreach k in array array['rappel_devis', 'suivi', 'sans_suite'] loop
    assert (public.day_counts(p) ->> ('g_' || k))::int = (select count(*) from public.day_gestures(p) g where g.kind = k)
       and (c -> 'toutes' ->> ('g_' || k))::int = (public.day_counts(p) ->> ('g_' || k))::int
       and (c ->> ('g_' || k))::int = (select count(*) from public.day_gestures(p, a) g where g.kind = k), format('%s : %s', qui, k);
  end loop;
  -- 20261117556000 : day_counts ne rend plus que les 17 clés que la v4 lit (18 avec « toutes »).
  assert (select count(*) from jsonb_object_keys(public.day_counts(p))) = 17 and (select count(*) from jsonb_object_keys(c)) = 18,
    qui || ' : 17 clés, 18 avec une entreprise';
end;
$f$;
create function pg_temp.rail(p_ent uuid) returns text language sql stable as $f$
  select string_agg(right(x.quote_id::text, 2) || ':' || coalesce(x.blocage, '-'), ' ' order by x.quote_id)
  from public.chantiers_rail_partiel(array[p_ent], null, null, false, null) x where x.quote_id::text like '00000000-0000-4000-8000-0000000e00%'
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c90000-0000-4000-8000-00000000e001","role":"authenticated"}', true) \g /dev/null
select pg_temp.verifier('équipe') \g /dev/null
do $$
begin
  -- La liste des chantiers : le devis du rappel ne réclame rien de plus (ni « Pas de date de relance ») ; le laissé non plus ;
  -- l'écart d'office (9) n'est pas celui du patron : « Pas de date de relance » ; « Relances » = les suivis de day_gestures
  -- (à l'heure de l'horloge, celle de la liste).
  assert pg_temp.rail('00000000-0000-4000-8000-00000000e0a0') like '01:- 02:- 03:- 04:- 05:- 06:- 07:relance_due 08:- 09:relance_a_dater', pg_temp.rail('00000000-0000-4000-8000-00000000e0a0');
  assert ((public.chantiers_page(array['00000000-0000-4000-8000-00000000e0a0'::uuid], null, 0, 0) -> 'chiffres') ->> 'relances')::int
       = (public.day_counts((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000000e0a0') ->> 'g_suivi')::int, 'relances = suivis';
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
select pg_temp.verifier('clé de service') \g /dev/null
reset role;

-- 2. « Le laisser » et son « Annuler » (l'équipe), et leurs refus.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c90000-0000-4000-8000-00000000e001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  p constant date := (select p from t_ref);
  a constant uuid := '00000000-0000-4000-8000-00000000e0a0';
  b constant uuid := '00000000-0000-4000-8000-00000000e0b0';
  d1 constant uuid := '00000000-0000-4000-8000-0000000e0001';
  j jsonb;
  le timestamptz;
  v_detail text;
  procedure_ text;
begin
  j := public.devis_laisser(d1, a);
  le := (j ->> 'laisse_le')::timestamptz;
  assert j ->> 'devis' = d1::text and le = now(), format('laissé : %s', j);
  assert (select laisse_le = le and laisse_par = 'e5c90000-0000-4000-8000-00000000e001' from public.quotes where id = d1), 'laissé : le moment et l''auteur';
  assert pg_temp.gestes(p, a) = '03:signe 07:suivi 09:sans_suite', 'laissé : plus de rappel';
  assert pg_temp.gestes(p + 60, a) not like '%01:%', 'laissé : plus jamais rien de lui-même';
  -- Refus : déjà laissé ; l'annulation d'une autre marque ; une autre entreprise ; inconnu ; pas parti ; gagné ; perdu.
  foreach procedure_ in array array[
    format('select public.devis_laisser(%L, %L)', d1, a),
    format('select public.devis_annuler_laisser(%L, %L, %L)', d1, a, le - interval '1 second'),
    format('select public.devis_laisser(%L, %L)', '00000000-0000-4000-8000-0000000e0002', b),
    format('select public.devis_laisser(%L, %L)', '00000000-0000-4000-8000-0000000e00ff', a),
    format('select public.devis_laisser(%L, %L)', '00000000-0000-4000-8000-0000000e0003', a),
    format('select public.devis_laisser(%L, %L)', '00000000-0000-4000-8000-0000000e0004', a)] loop
    begin
      execute procedure_;
      assert false, 'refus attendu : ' || procedure_;
    exception when sqlstate 'PGRST' then
      get stacked diagnostics v_detail = pg_exception_detail;
      assert (pg_temp.code_de(sqlstate, sqlerrm), pg_temp.statut_de(sqlstate, v_detail)) in (('55000', 409), ('P0002', 404)),
        format('%s : %s', procedure_, sqlerrm);
    end;
  end loop;
  begin perform public.devis_laisser('00000000-0000-4000-8000-0000000e0002', b); assert false;
  exception when sqlstate 'PGRST' then assert pg_temp.message_de(sqlstate, sqlerrm) = 'Devis introuvable.', sqlerrm; end;
  begin perform public.devis_laisser('00000000-0000-4000-8000-0000000e0004', a); assert false;
  exception when sqlstate 'PGRST' then assert pg_temp.message_de(sqlstate, sqlerrm) = 'Ce devis est perdu : il ne réclame déjà plus rien.', sqlerrm; end;
  begin perform public.devis_laisser('00000000-0000-4000-8000-0000000e0003', a); assert false;
  exception when sqlstate 'PGRST' then assert pg_temp.message_de(sqlstate, sqlerrm) = 'Ce devis est signé : il ne réclame déjà plus rien.', sqlerrm; end;
  begin perform public.devis_laisser(d1, a); assert false;
  exception when sqlstate 'PGRST' then assert pg_temp.message_de(sqlstate, sqlerrm) = 'Ce devis est déjà laissé : rechargez la page.', sqlerrm; end;
  -- « Annuler » : le rappel revient.
  j := public.devis_annuler_laisser(d1, a, le);
  assert (select laisse_le is null and laisse_par is null from public.quotes where id = d1), 'annulé';
  assert pg_temp.gestes(p, a) = '01:rappel_devis 03:signe 07:suivi 09:sans_suite', 'annulé : le rappel revient';
  begin perform public.devis_annuler_laisser(d1, a, le); assert false;
  exception when sqlstate 'PGRST' then assert pg_temp.message_de(sqlstate, sqlerrm) = 'Ce devis n''est pas laissé : rechargez la page.', sqlerrm; end;
  -- Les réponses au rappel : une date posée, il redevient daté (rien aujourd'hui, suivi le jour venu) ; gagné : son « Signé ».
  update public.quotes set next_action_on = p + 3 where id = d1;
  assert pg_temp.gestes(p, a) = '03:signe 07:suivi 09:sans_suite' and pg_temp.gestes(p + 3, a) like '01:suivi %', 'une date : daté';
  update public.quotes set next_action_on = null, outcome = 'gagne', outcome_updated_at = now() where id = d1;
  assert pg_temp.gestes(p, a) like '01:signe %', 'gagné : plus de rappel';
  -- Laissé, pour l'essai du renvoi plus bas.
  j := public.devis_laisser('00000000-0000-4000-8000-0000000e0002', a);
end;
$$;
reset role;
-- Un renvoi lève « laissé » (une nouvelle date d'envoi, écrite par l'enregistrement de l'envoi, src/quotes/send.ts, avec la
-- clé de service) ; une correction du devis (sa version) ne le lève pas.
do $$
begin
  update public.quotes set version = 2 where id = '00000000-0000-4000-8000-0000000e0002';
  assert (select laisse_le is not null from public.quotes where id = '00000000-0000-4000-8000-0000000e0002'), 'corrigé : toujours laissé';
  update public.quotes set sent_at = now(), sent_version = 2 where id = '00000000-0000-4000-8000-0000000e0002';
  assert (select laisse_le is null and laisse_par is null from public.quotes where id = '00000000-0000-4000-8000-0000000e0002'), 'renvoyé : plus laissé';
end;
$$;
-- Un devis pas encore parti : refusé.
update public.quotes set sent_at = null, sent_version = null where id = '00000000-0000-4000-8000-0000000e0005';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c90000-0000-4000-8000-00000000e001","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin perform public.devis_laisser('00000000-0000-4000-8000-0000000e0005', '00000000-0000-4000-8000-00000000e0a0'); assert false;
  exception when sqlstate 'PGRST' then
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'Ce devis n''est pas encore parti : il n''y a rien à laisser.', sqlerrm;
  end;
end;
$$;
-- Hors de l'équipe : 42501 ; anon et la clé de service : pas le droit d'appeler.
select set_config('request.jwt.claims', '{"sub":"e5c90000-0000-4000-8000-00000000efff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  begin perform public.devis_laisser('00000000-0000-4000-8000-0000000e0002', '00000000-0000-4000-8000-00000000e0a0'); assert false, 'hors équipe';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.devis_laisser('00000000-0000-4000-8000-0000000e0002', '00000000-0000-4000-8000-00000000e0a0'); assert false, 'anon';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role service_role;
do $$ begin
  begin perform public.devis_annuler_laisser('00000000-0000-4000-8000-0000000e0002', '00000000-0000-4000-8000-00000000e0a0', now()); assert false, 'clé de service';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

-- 3. L'écart d'office d'une lettre (follow_ups_suivi_termine) se dit 'office' ; « Pas de date de relance » revient à la
-- lettre rouverte (et une reprise, à valider, efface l'écart).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000e0c1', 'vd_camac', '[Essai] rappel lettre', 'enquete', 'VD', 'Nyon', '[Essai] rappel lettre', (now() at time zone 'Europe/Zurich')::date + 10);
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_email, sent_at, sent_via) values
  ('00000000-0000-4000-8000-0000000e0c01', '00000000-0000-4000-8000-00000000e0c1', '00000000-0000-4000-8000-00000000e0a0', 'prise_de_contact', 'envoye', 'email',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'client@exemple.local', now() - interval '12 days', 'app');
insert into public.follow_ups (id, draft_id, reason, status, subject, body, recipient_email, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000e0c02', '00000000-0000-4000-8000-0000000e0c01', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', 'client@exemple.local', now(), 'Envoi en cours');
update public.offer_drafts set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000e0c01';
update public.follow_ups set status = 'a_valider', sent_at = null, send_error = '[Essai] Envoi impossible' where id = '00000000-0000-4000-8000-0000000e0c02';
update public.offer_drafts set outcome = null, outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000e0c01';
do $$
begin
  assert (select status = 'ignore' and ecartee_par = 'office' and ecartee_le = now() from public.follow_ups where id = '00000000-0000-4000-8000-0000000e0c02'),
    'écart d''office : dit office';
  assert (select x.blocage from public.chantiers_rail_partiel(array['00000000-0000-4000-8000-00000000e0a0'::uuid], array['00000000-0000-4000-8000-00000000e0c1'::uuid], null, false, null) x)
    = 'relance_a_dater', 'lettre rouverte : « Pas de date de relance »';
  update public.follow_ups set status = 'a_valider', send_error = null where id = '00000000-0000-4000-8000-0000000e0c02';
  assert (select ecartee_le is null and ecartee_par is null from public.follow_ups where id = '00000000-0000-4000-8000-0000000e0c02'), 'reprise : l''écart s''efface';
end;
$$;

rollback;

\echo 'devis_rappel_un_mois : tous les essais passent'
