-- Essais de la migration 20261115270000 (pour les écrans) sur la base locale, sans rien y laisser : transaction annulée.
-- Entreprises, compte, chantiers et lettres « [Essai] » (codes 9981 et 9982). Les cinq pièces : le « plus tard » revenu,
-- tri_decider sans écraser, la liste des écarts en bloc, la suite d'une liste par clé, le texte selon le canal.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/pour_les_ecrans.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

do $$
begin
  assert to_regprocedure('public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb)') is not null
    and to_regprocedure('public.tri_decider(uuid, uuid[], text, text, text, date, boolean)') is null
    and to_regprocedure('public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean)') is null, 'tri_decider : une seule signature';
  assert to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)') is not null
    and to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz)') is null
    and to_regprocedure('public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text)') is null,
    'chantiers_page : une seule signature (20261117300000 : douze paramètres)';
  assert has_function_privilege('authenticated', 'public.tri_ecarts_en_bloc(uuid, integer)', 'execute')
    and not has_function_privilege('anon', 'public.tri_ecarts_en_bloc(uuid, integer)', 'execute'), 'tri_ecarts_en_bloc : l''équipe';
  assert not has_function_privilege('anon', 'public.tri_decider(uuid, uuid[], text, text, text, date, boolean, boolean, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.chantiers_page(uuid[], text, integer, integer, integer, text, boolean, timestamptz, text, text[], text, text, text)', 'execute'),
    'pas de droits pour anon';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000e001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-ecrans@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre', full_name = '[Essai] Membre' where id = 'e5a40000-0000-4000-8000-00000000e001';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000097a0', '[Essai] A', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000097b0', '[Essai] B', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000097c0', '[Essai] C hors métier', '{9982}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000097d0', '[Essai] D', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000097e0', '[Essai] E', '{9981}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000097f0', '[Essai] F', '{9981}', '{VD}', true);

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, decision)
select ('00000000-0000-4000-8000-0000000097' || lpad(g::text, 2, '0'))::uuid, 'vd_camac', '[Essai] R' || g, 'enquete', 'VD', 'Vevey',
  '[Essai] R' || g, (now() at time zone 'Europe/Zurich')::date + 20, case when g = 2 then 'Permis délivré' end
from generate_series(1, 42) g;
insert into public.project_analyses (project_id, summary, size, trades, model)
select p.id, '[Essai]', 'petit', '[{"cfc": "9981", "confidence": "haute"}]'::jsonb, '[Essai]' from public.projects p where p.source_ref like '[Essai] R%';

-- 1. R1 : A et C (hors métier, score 0) reportées au 14.11 quand on lit le 16.11 (aujourd'hui moins
-- deux jours, à Zurich) ; D reportée dans cinq jours ; B a gardé. R2 : A reportée au permis, permis délivré.
insert into public.project_company_triage (project_id, company_id, decision, snooze_until, snooze_until_permit, geste, geste_n, origine, decided_at)
select x.p::uuid, x.c::uuid, x.d, x.jusqu, x.permis, gen_random_uuid(), 1, 'entreprise', ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich'
from (values
  ('00000000-0000-4000-8000-000000009701', '00000000-0000-4000-8000-0000000097a0', 'plus_tard', (now() at time zone 'Europe/Zurich')::date - 2, false),
  ('00000000-0000-4000-8000-000000009701', '00000000-0000-4000-8000-0000000097c0', 'plus_tard', (now() at time zone 'Europe/Zurich')::date - 2, false),
  ('00000000-0000-4000-8000-000000009701', '00000000-0000-4000-8000-0000000097d0', 'plus_tard', (now() at time zone 'Europe/Zurich')::date + 5, false),
  ('00000000-0000-4000-8000-000000009701', '00000000-0000-4000-8000-0000000097b0', 'garder', null, false),
  ('00000000-0000-4000-8000-000000009702', '00000000-0000-4000-8000-0000000097a0', 'plus_tard', null, true)) as x(p, c, d, jusqu, permis);
select public.tri_resumer('00000000-0000-4000-8000-000000009701'), public.tri_resumer('00000000-0000-4000-8000-000000009702') \g /dev/null

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000e001","role":"authenticated"}', true) \g /dev/null
create function pg_temp.ligne(p uuid) returns jsonb language sql as $f$
  select public.chantiers_page(null, null, 10, 0, null, 'p:' || p) -> 'lignes' -> 0
$f$;
create function pg_temp.dec(l jsonb, c uuid) returns jsonb language sql as $f$
  select e from jsonb_array_elements(l -> 'decisions') e where e ->> 'entreprise' = c::text
$f$;
create function pg_temp.ent(l jsonb, c uuid) returns jsonb language sql as $f$
  select e from jsonb_array_elements(l -> 'entreprises_chantier') e where e ->> 'id' = c::text
$f$;

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000097a0';
  b constant uuid := '00000000-0000-4000-8000-0000000097b0';
  c constant uuid := '00000000-0000-4000-8000-0000000097c0';
  d constant uuid := '00000000-0000-4000-8000-0000000097d0';
  l jsonb := pg_temp.ligne('00000000-0000-4000-8000-000000009701');
begin
  assert (pg_temp.dec(l, a) ->> 'revenu')::boolean and (pg_temp.dec(l, a) ->> 'decision') = 'plus_tard', 'R1 : A revenue, sa ligne reste dite';
  assert (pg_temp.dec(l, c) ->> 'revenu')::boolean, 'R1 : C revenue';
  assert not (pg_temp.dec(l, d) ->> 'revenu')::boolean and not (pg_temp.dec(l, b) ->> 'revenu')::boolean, 'R1 : D et B décidées';
  assert pg_temp.ent(l, a) ->> 'decision' is null and pg_temp.ent(l, a) ->> 'geste' is null, 'R1 : A sans décision dans entreprises_chantier';
  assert pg_temp.ent(l, c) is not null and pg_temp.ent(l, c) ->> 'decision' is null, 'R1 : C (score 0) figure, sans décision';
  assert pg_temp.ent(l, d) ->> 'decision' = 'plus_tard' and pg_temp.ent(l, b) ->> 'decision' = 'garder', 'R1 : D reportée, B gardé';
  assert l -> 'encore_a_trier_pour' @> to_jsonb(array[a, c]) and not (l -> 'encore_a_trier_pour' @> to_jsonb(array[d]))
    and not (l -> 'encore_a_trier_pour' @> to_jsonb(array[b])), format('R1 : à trier pour A et C, pas D ni B (%s)', l -> 'encore_a_trier_pour');
  l := pg_temp.ligne('00000000-0000-4000-8000-000000009702');
  assert (pg_temp.dec(l, a) ->> 'revenu')::boolean and pg_temp.ent(l, a) ->> 'decision' is null, 'R2 : permis délivré, A revenue';
  -- 20261115280000 : la règle unique (tri_a_trier, la vue de Nouveau) : A et C à trier, D (report en cours) et B (gardé) non.
  assert public.tri_a_trier('00000000-0000-4000-8000-000000009701', a) and public.tri_a_trier('00000000-0000-4000-8000-000000009701', c)
    and not public.tri_a_trier('00000000-0000-4000-8000-000000009701', d) and not public.tri_a_trier('00000000-0000-4000-8000-000000009701', b),
    'tri_a_trier : A et C, pas D ni B';
end;
$$;

-- 2. tri_decider sans écraser : l'écran a lu R3 sans décision ; entre-temps, A garde (autre onglet) ; puis le geste de
-- l'écran pour « celles qui n'ont pas décidé » (A, B, C) : A est laissée, B et C écrites.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000097a0';
  b constant uuid := '00000000-0000-4000-8000-0000000097b0';
  c constant uuid := '00000000-0000-4000-8000-0000000097c0';
  d constant uuid := '00000000-0000-4000-8000-0000000097d0';
  r3 constant uuid := '00000000-0000-4000-8000-000000009703';
  j jsonb;
begin
  j := public.tri_decider(r3, array[a], 'garder');
  assert j -> 'ecrites' = to_jsonb(array[a]) and j -> 'laissees' = '[]'::jsonb, 'geste 1 : écrit pour A';
  j := public.tri_decider(r3, array[c, a, b], 'ecarter', 'autre', null, null, false, true);
  assert j -> 'ecrites' = to_jsonb(array[b, c]) and j -> 'laissees' = to_jsonb(array[a]), format('geste 2 : B et C écrites, A laissée (%s)', j);
  assert (select decision from public.project_company_triage where project_id = r3 and company_id = a) = 'garder', 'A garde toujours';
  assert (select count(*) from public.project_company_triage where project_id = r3 and geste = (j ->> 'geste')::uuid and geste_n = 2) = 2,
    'geste 2 : deux lignes, geste_n 2';
  j := public.tri_decider(r3, array[a, b], 'plus_tard', null, null, (now() at time zone 'Europe/Zurich')::date + 3, false, true);
  assert j ->> 'geste' is null and j -> 'ecrites' = '[]'::jsonb and j -> 'laissees' = to_jsonb(array[a, b])
    and (select decision from public.project_company_triage where project_id = r3 and company_id = b) = 'ecarter', 'toutes décidées : rien d''écrit';
  -- Un « plus tard » revenu n'est pas une décision en vigueur : A (revenue sur R1) est écrite, D (reportée) laissée.
  j := public.tri_decider('00000000-0000-4000-8000-000000009701', array[a, d], 'ecarter', 'autre', null, null, false, true);
  assert j -> 'ecrites' = to_jsonb(array[a]) and j -> 'laissees' = to_jsonb(array[d]), format('R1 : A revenue écrite, D laissée (%s)', j);
  -- Sans le paramètre : comme avant, le geste écrit pour toutes (et le dit).
  j := public.tri_decider(r3, array[a], 'ecarter', 'autre');
  assert j -> 'ecrites' = to_jsonb(array[a]) and j -> 'laissees' = '[]'::jsonb
    and (select decision from public.project_company_triage where project_id = r3 and company_id = a) = 'ecarter', 'défaut : écrase comme avant';
end;
$$;

-- 3. La liste des écarts en bloc.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000097a0';
  b constant uuid := '00000000-0000-4000-8000-0000000097b0';
  j jsonb;
  e record;
  un uuid;
begin
  j := public.tri_compter_sous_note(a, 3);
  j := public.tri_ecarter_sous_note(a, 3, j ->> 'empreinte');
  assert (j ->> 'n')::int > 1, format('écart en bloc pour A : %s avis', j ->> 'n');
  select * into e from public.tri_ecarts_en_bloc(a) x where x.geste = (j ->> 'geste')::uuid;
  assert e.entreprise = a and e.note = 3 and e.n = (j ->> 'n')::int and e.restants = e.n
    and e.decide_par = 'e5a40000-0000-4000-8000-00000000e001' and e.decide_par_nom = '[Essai] Membre'
    and e.decide_le = (j ->> 'decided_at')::timestamptz, format('le geste en bloc : %s', row_to_json(e));
  -- Un des avis repris (gardé pour A) : n reste, restants baisse d'un.
  select l.project_id into un from public.project_company_triage l where l.geste = (j ->> 'geste')::uuid order by l.project_id limit 1;
  perform public.tri_decider(un, array[a], 'garder');
  select * into e from public.tri_ecarts_en_bloc(a) x where x.geste = (j ->> 'geste')::uuid;
  assert e.n = (j ->> 'n')::int and e.restants = e.n - 1, format('après une reprise : n %s, restants %s', e.n, e.restants);
  assert not exists (select 1 from public.tri_ecarts_en_bloc(b) x where x.geste = (j ->> 'geste')::uuid)
    and exists (select 1 from public.tri_ecarts_en_bloc() x where x.geste = (j ->> 'geste')::uuid), 'par entreprise, ou toutes';
  -- Un écart à la main (tri_decider) n'est pas un écart en bloc.
  assert not exists (select 1 from public.tri_ecarts_en_bloc(a) x
                     where x.geste = (select geste from public.project_company_triage where project_id = '00000000-0000-4000-8000-000000009703' and company_id = a)),
    'un écart à la main n''y est pas';
  begin
    perform public.tri_ecarts_en_bloc(a, 0);
    assert false, 'p_jours 0';
  exception when invalid_parameter_value then null;
  end;
  -- Annuler le geste défait les restants : il n'apparaît plus.
  perform public.tri_annuler_geste((j ->> 'geste')::uuid);
  assert not exists (select 1 from public.tri_ecarts_en_bloc(a) x where x.geste = (j ->> 'geste')::uuid), 'annulé : plus dans la liste';
end;
$$;

-- 4. La suite d'une liste par clé : tout Nouveau de E, en cinq pages environ (quel que soit le nombre d'avis de la base : 42
-- chantiers d'essai au moins), en écartant entre deux pages trois avis pas encore
-- vus et deux déjà vus (dont la dernière ligne de la page, d'où l'on reprend). Chaque avis restant est vu une fois. La même
-- chose par position (p_apres) pour F saute des avis.
create temp table t_vus (qui text, cle text, n integer default 1, primary key (qui, cle)) on commit drop;
create function pg_temp.parcourir(p_qui text, p_ent uuid, p_par_cle boolean, p_lim integer) returns void language plpgsql as $f$
declare
  j jsonb;
  k text;
  pos integer := 0;
  devant text[];
  derriere text[];
  x text;
begin
  loop
    j := public.chantiers_page(array[p_ent], 'nouveau', p_lim, case when p_par_cle then 0 else pos end, null, null, false, null,
      case when p_par_cle then k end);
    insert into t_vus (qui, cle) select p_qui, l ->> 'cle' from jsonb_array_elements(j -> 'lignes') l
    on conflict (qui, cle) do update set n = t_vus.n + 1;
    exit when not (j ->> 'suite')::boolean;
    pos := pos + jsonb_array_length(j -> 'lignes');
    k := j ->> 'suite_cle';
    -- Trois avis pas encore vus (les premiers de la suite), et deux déjà vus : le dernier de la page et le premier.
    devant := array(select l ->> 'cle' from jsonb_array_elements(
      public.chantiers_page(array[p_ent], 'nouveau', 3, pos, null, null, false) -> 'lignes') l);
    derriere := array[j -> 'lignes' -> (jsonb_array_length(j -> 'lignes') - 1) ->> 'cle', j -> 'lignes' -> 0 ->> 'cle'];
    foreach x in array devant || derriere loop
      perform public.tri_decider(substring(x from 3)::uuid, array[p_ent], 'ecarter', 'autre');
      if x = any (devant) then
        insert into t_vus (qui, cle, n) values (p_qui || ':ecarte_devant', x, 1) on conflict do nothing;
      end if;
    end loop;
  end loop;
end;
$f$;
do $$
declare
  e constant uuid := '00000000-0000-4000-8000-0000000097e0';
  f constant uuid := '00000000-0000-4000-8000-0000000097f0';
  p1 jsonb;
  p2 jsonb;
  k text;
  restants integer;
  vus_une_fois integer;
  sautes integer;
  lim integer;
begin
  -- Des pages d'environ un cinquième de la liste (au moins 3 lignes) : plusieurs pages, quel que soit le volume réel.
  lim := least(500, greatest(3, ceil((public.chantiers_page(array[e], 'nouveau', 0, 0, null, null, false) ->> 'total')::numeric / 5)::integer));
  -- Sans changement, la page suivante par clé est la page suivante par position.
  p1 := public.chantiers_page(array[e], 'nouveau', lim, 0, null, null, false);
  p2 := public.chantiers_page(array[e], 'nouveau', lim, 0, null, null, false, null, p1 ->> 'suite_cle');
  assert (select jsonb_agg(l -> 'cle') from jsonb_array_elements(p2 -> 'lignes') l)
    = (select jsonb_agg(l -> 'cle') from jsonb_array_elements(public.chantiers_page(array[e], 'nouveau', lim, lim, null, null, false) -> 'lignes') l),
    'page 2 : par clé = par position';
  assert (p1 ->> 'suite')::boolean and (p2 ->> 'suite')::boolean, format('au moins trois pages (%s lignes par page)', lim);

  perform pg_temp.parcourir('E', e, true, lim);
  select count(*) into restants from public.chantiers_rail_partiel(array[e], null, null, false, null) x where 'nouveau' = any (x.listes);
  select count(*) into vus_une_fois from public.chantiers_rail_partiel(array[e], null, null, false, null) x
  where 'nouveau' = any (x.listes) and exists (select 1 from t_vus v where v.qui = 'E' and v.cle = x.cle and v.n = 1);
  assert vus_une_fois = restants, format('par clé : %s avis restants, %s vus exactement une fois', restants, vus_une_fois);
  assert not exists (select 1 from t_vus where qui = 'E' and n > 1), 'par clé : aucun avis vu deux fois';
  assert not exists (select 1 from t_vus v join t_vus d on d.cle = v.cle and d.qui = 'E:ecarte_devant' where v.qui = 'E'),
    'par clé : les avis écartés avant d''être vus ne sont pas montrés';

  perform pg_temp.parcourir('F', f, false, lim);
  select count(*) into sautes from public.chantiers_rail_partiel(array[f], null, null, false, null) x
  where 'nouveau' = any (x.listes) and not exists (select 1 from t_vus v where v.qui = 'F' and v.cle = x.cle);
  assert sautes > 0, 'par position, la même suite de gestes saute des avis (le défaut corrigé par la clé)';
  raise warning 'parcours de Nouveau : par clé, % avis restants, tous vus une fois ; par position, % avis restants jamais vus',
    restants, sautes;

  -- Une clé illisible, ou avec une position ou un chantier : refusée ; après la fin : page vide, la clé rendue.
  begin
    perform public.chantiers_page(array[e], 'nouveau', 10, 0, null, null, false, null, 'pas une clé');
    assert false, 'clé illisible';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.chantiers_page(array[e], 'nouveau', 10, 5, null, null, false, null, p1 ->> 'suite_cle');
    assert false, 'clé et position';
  exception when invalid_parameter_value then null;
  end;
  -- La clé de la dernière page (lue jusqu'au bout), puis la page d'après.
  k := null;
  loop
    p2 := public.chantiers_page(array[e], 'nouveau', 500, 0, null, null, false, null, k);
    k := p2 ->> 'suite_cle';
    exit when not (p2 ->> 'suite')::boolean;
  end loop;
  p2 := public.chantiers_page(array[e], 'nouveau', 10, 0, null, null, false, null, k);
  assert jsonb_array_length(p2 -> 'lignes') = 0 and not (p2 ->> 'suite')::boolean and p2 ->> 'suite_cle' = k, 'après la fin : vide, la clé rendue';
end;
$$;
reset role;

-- 5. Le texte selon le canal : B a gardé R4 à R10, une lettre sur chacun.
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-0000000097b0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.id::text between '00000000-0000-4000-8000-000000009704' and '00000000-0000-4000-8000-000000009710';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_email, recipient_name,
  recipient_address, recipient_phone)
select ('00000000-0000-4000-8000-00000009e1' || x.n)::uuid, ('00000000-0000-4000-8000-0000000097' || x.n)::uuid,
  '00000000-0000-4000-8000-0000000097b0', 'prise_de_contact', 'brouillon', x.contenu::jsonb, x.canal, 'essai@example.invalid',
  '[Essai] Bureau', E'[Essai] Rue 1\n1800 Vevey', '000 000 00 00'
from (values
  ('04', 'courrier', '{"email_subject": "", "email_body": "", "cover_letter": "[Essai] Madame, Monsieur, lettre complète."}'),
  ('05', 'courrier', '{"email_subject": "", "email_body": "[à compléter : téléphone]", "cover_letter": "[Essai] Lettre complète."}'),
  ('06', 'courrier', '{"email_subject": "x", "email_body": "x", "cover_letter": "[Essai] Lettre, [à compléter : effectif engagé]."}'),
  ('07', 'telephone', '{"email_subject": "", "email_body": "[Essai] Bonjour, ce qui se dit.", "cover_letter": "[à compléter : x]"}'),
  ('08', 'telephone', '{"email_subject": "[Essai] Objet", "email_body": "", "cover_letter": "[Essai] Lettre."}'),
  ('09', 'email', '{"email_subject": "[Essai] Objet", "email_body": "", "cover_letter": "[Essai] Lettre."}'),
  ('10', null, '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte.", "cover_letter": "[Essai] Lettre [à compléter : x]."}')
) as x(n, canal, contenu);
do $$
declare
  v record;
  -- n : (prête, texte vide, trous, « [à compléter] » comptés dans les textes jugés)
  attendu jsonb := '{"04": [true, false, 0, 0], "05": [true, false, 0, 0], "06": [false, false, 1, 1], "07": [true, false, 0, 0],
                     "08": [true, true, 0, 0], "09": [false, true, 0, 0], "10": [true, false, 1, 0]}';
  -- 20261116180000 : 08 (par téléphone, sans texte) est prête : rien d'écrit ne part, l'appel n'attend que le numéro.
  -- 20261116160000 : 10 (sans canal, donc par e-mail) a un passage dans sa lettre Word seulement : il ne bloque que
  -- l'impression, la lettre peut partir.
begin
  for v in select right(r.project_id::text, 2) as n, r.letter_ready, r.empty_text, r.holes, r.placeholders, r.draft_id
           from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r
           where r.project_id::text between '00000000-0000-4000-8000-000000009704' and '00000000-0000-4000-8000-000000009710' loop
    assert jsonb_build_array(v.letter_ready, v.empty_text, v.holes, v.placeholders) = attendu -> v.n,
      format('lettre %s : prête %s, vide %s, trous %s, à compléter %s', v.n, v.letter_ready, v.empty_text, v.holes, v.placeholders);
    assert v.holes = (select count(*) from public.draft_holes(v.draft_id)), format('lettre %s : trous = draft_holes', v.n);
  end loop;
  assert (select champ from public.draft_holes('00000000-0000-4000-8000-00000009e106')) = 'cover_letter', 'courrier : le trou est dans la lettre';
  -- Le rail suit (manque_texte = les trous) pour B.
  assert (select manque_texte from public.chantiers_rail(array['00000000-0000-4000-8000-0000000097b0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-000000009706') = 1
     and (select manque_texte from public.chantiers_rail(array['00000000-0000-4000-8000-0000000097b0'::uuid]) x
          where x.project_id = '00000000-0000-4000-8000-000000009705') = 0, 'rail : manque_texte selon le canal';
  -- Sans canal ni lettre d'essai, content_texts lit comme avant (deux paramètres).
  assert (select array_agg(champ order by ord_champ) from public.content_texts('{"email_subject": "a", "email_body": "b", "cover_letter": "c"}', 'prise_de_contact'))
    = array['email_subject', 'email_body', 'cover_letter'], 'content_texts : sans canal, comme avant';
end;
$$;

rollback;

\echo 'pour_les_ecrans : tous les essais passent'
