-- Essais de la migration 20261117320000 (la liste d'une commune montre tout ; la note minimale et la Carte) sur la base
-- locale, sans rien y laisser : transaction annulée. Une entreprise « [Essai] » et six chantiers « [Essai] » de la commune
-- « Quetzalville » (VD) ou de Nyon. Les dates sont celles de Zurich (le test ne dépend pas de l'heure).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/commune_et_carte.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

create temp table t_ctx on commit drop as select (now() at time zone 'Europe/Zurich')::date as jz;
grant select on t_ctx to authenticated;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000f501', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-commune@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000f501';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f5a0', '[Essai] Commune P', '[Essai] P', '{9991}', '{VD}', true);
-- Q1 ouverte ; Q2 fermée il y a 3 jours (« clos ») ; Q3 enquête fermée il y a 30 jours ; Q4 appel d'offres fermé il y a 20 jours
-- (Q3 et Q4 : aucune ligne du rail, « termine »). Q5, Q6 (Nyon, carte) : notées 0, Q5 gardée par P, Q6 Nouveau.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, lv95_east, lv95_north, published_on, inquiry_end, offer_deadline)
select x.id::uuid, x.src, '[Essai] commune ' || x.n, x.k, 'VD', x.c, '[Essai] commune ' || x.n, 2507000, 1137000, t.jz - x.pub, t.jz + x.fin,
  case when x.k = 'appel_offres' then ((now() at time zone 'Europe/Zurich') - interval '20 days') at time zone 'Europe/Zurich' end
from t_ctx t, (values
  ('00000000-0000-4000-8000-00000000f511', 'vd_camac', 'enquete', 'Quetzalville', 'Q1', 2, 20),
  ('00000000-0000-4000-8000-00000000f512', 'vd_camac', 'enquete', 'Quetzalville (VD)', 'Q2', 25, -3),
  ('00000000-0000-4000-8000-00000000f513', 'vd_camac', 'enquete', 'quetzalville', 'Q3', 50, -30),
  ('00000000-0000-4000-8000-00000000f514', 'simap', 'appel_offres', 'Quetzalville', 'Q4', 40, null),
  ('00000000-0000-4000-8000-00000000f515', 'vd_camac', 'enquete', 'Nyon', 'Q5', 2, 20),
  ('00000000-0000-4000-8000-00000000f516', 'vd_camac', 'enquete', 'Nyon', 'Q6', 2, 20)
) as x(id, src, k, c, n, pub, fin);
update public.projects set inquiry_end = null where id = '00000000-0000-4000-8000-00000000f514';
-- Une analyse « hors travaux » : note 0 pour toutes les entreprises.
insert into public.project_analyses (project_id, model, is_relevant_work, summary)
select id, '[Essai]', false, '[Essai] hors travaux' from public.projects where id in ('00000000-0000-4000-8000-00000000f515', '00000000-0000-4000-8000-00000000f516');
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
values ('00000000-0000-4000-8000-00000000f515', '00000000-0000-4000-8000-00000000f5a0', 'garder', gen_random_uuid(), 'entreprise');

create function pg_temp.cles(j jsonb) returns text[] language sql as $f$
  select array(select x ->> 'cle' from jsonb_array_elements(j -> 'lignes') with ordinality t(x, o) order by o)
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f501","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- La liste d'une commune montre tout : les avis sans ligne du rail à la fin, état « termine ».
do $$
declare
  j jsonb;
  l jsonb;
  k text;
  toutes text[] := '{}';
begin
  j := public.chantiers_page(p_commune => 'Quetzalville', p_canton => 'VD', p_limite => 500);
  assert (j ->> 'total')::int = 4 and (j -> 'commune' ->> 'chantiers')::int = 4 and (j -> 'commune' ->> 'termines')::int = 2,
    format('4 rendus, 4 connus, 2 terminés : %s %s', j ->> 'total', j -> 'commune');
  -- Q1 et Q2 (le rail, dans son ordre), puis Q4 (fermé il y a 20 jours), puis Q3 (il y a 30 jours).
  assert (pg_temp.cles(j))[3:4] = array['p:00000000-0000-4000-8000-00000000f514', 'p:00000000-0000-4000-8000-00000000f513'],
    format('termine à la fin, le plus récent d''abord : %s', pg_temp.cles(j));
  assert (pg_temp.cles(j))[1:2] @> array['p:00000000-0000-4000-8000-00000000f511', 'p:00000000-0000-4000-8000-00000000f512'], 'le rail d''abord';
  select x into l from jsonb_array_elements(j -> 'lignes') x where x ->> 'cle' = 'p:00000000-0000-4000-8000-00000000f513';
  assert l ->> 'hors_rail' = 'termine' and l ->> 'sous_etat' = 'termine' and l ->> 'etape' is null and l -> 'listes' = '[]'
    and (l ->> 'rang')::int = 0 and l ->> 'sorte' = 'enquete' and l ->> 'echeance_type' = 'fin_enquete'
    and (l ->> 'echeance_on')::date = (select jz - 30 from t_ctx) and l ->> 'commune' = 'quetzalville' and l ->> 'titre' = '[Essai] commune Q3'
    and l -> 'company_ids' = '[]' and l -> 'decisions' = '[]' and l -> 'devis' = '[]', format('ligne Q3 : %s', l);
  select x into l from jsonb_array_elements(j -> 'lignes') x where x ->> 'cle' = 'p:00000000-0000-4000-8000-00000000f514';
  assert l ->> 'sorte' = 'appel_offres' and l ->> 'echeance_type' = 'offre' and l ->> 'delai_offre_heure' is not null
    and (l ->> 'entre_le')::timestamptz = (select offer_deadline from public.projects where id = '00000000-0000-4000-8000-00000000f514'), format('ligne Q4 : %s', l);
  -- Les mêmes clés qu'une ligne du rail.
  assert (select array_agg(c order by c) from jsonb_object_keys(l) c)
       = (select array_agg(c order by c) from jsonb_object_keys((select x from jsonb_array_elements(j -> 'lignes') x
                                                                  where x ->> 'cle' = 'p:00000000-0000-4000-8000-00000000f511')) c), 'mêmes champs';
  -- Les nombres ne comptent pas les « termine » (aucune liste).
  assert not (j -> 'chiffres' -> 'hors_rail') ? 'termine' and not (j -> 'chiffres') ? 'termine', 'pas dans les nombres';
  -- Avec une liste : seulement elle ; avec une note minimale : les « termine » (sans note) restent.
  assert pg_temp.cles(public.chantiers_page(p_commune => 'Quetzalville', p_canton => 'VD', p_liste => 'clos', p_chiffres => false))
         = array['p:00000000-0000-4000-8000-00000000f512'], 'liste clos';
  assert not ('p:00000000-0000-4000-8000-00000000f513' = any (pg_temp.cles(public.chantiers_page(p_commune => 'Quetzalville', p_canton => 'VD', p_liste => 'nouveau', p_chiffres => false)))),
    'liste nouveau : pas de termine';
  assert (pg_temp.cles(public.chantiers_page(p_commune => 'Quetzalville', p_canton => 'VD', p_note_min => 5, p_chiffres => false)))
         @> array['p:00000000-0000-4000-8000-00000000f513', 'p:00000000-0000-4000-8000-00000000f514'], 'note minimale : termine restent';
  -- Par pages de 1, avec la clé de suite : les quatre, une fois chacun, dans le même ordre.
  k := null;
  loop
    j := public.chantiers_page(p_commune => 'Quetzalville', p_canton => 'VD', p_limite => 1, p_chiffres => false, p_apres_cle => k);
    toutes := toutes || pg_temp.cles(j);
    exit when not (j ->> 'suite')::boolean;
    k := j ->> 'suite_cle';
  end loop;
  assert toutes = pg_temp.cles(public.chantiers_page(p_commune => 'Quetzalville', p_canton => 'VD', p_limite => 500, p_chiffres => false)),
    format('pages de 1 : %s', toutes);
  -- Les autres lectures ne voient jamais de « termine ».
  assert not exists (select 1 from jsonb_array_elements(public.chantiers_page(p_limite => 500, p_chiffres => false) -> 'lignes') x where x ->> 'hors_rail' = 'termine'), 'rail';
  assert not exists (select 1 from jsonb_array_elements(public.chantiers_page(p_cles => array['p:00000000-0000-4000-8000-00000000f513'], p_chiffres => false) -> 'lignes') x), 'p_cles : Q3 sans ligne';
  assert not exists (select 1 from public.chantiers_rail(null) x where x.hors_rail = 'termine'), 'chantiers_rail';
end;
$$;

-- Trois communes réelles : rendus = connus.
do $$
declare
  k text;
  j jsonb;
begin
  foreach k in array array['Fribourg|FR', 'Lausanne|VD', 'Yverdon-les-Bains|VD'] loop
    j := public.chantiers_page(p_commune => split_part(k, '|', 1), p_canton => split_part(k, '|', 2), p_limite => 500, p_chiffres => false);
    assert (j ->> 'total')::int = (j -> 'commune' ->> 'chantiers')::int and jsonb_array_length(j -> 'lignes') = (j ->> 'total')::int,
      format('%s : %s rendus, %s connus', k, j ->> 'total', j -> 'commune' ->> 'chantiers');
  end loop;
end;
$$;

-- =====================================================================================================================
-- La Carte : la note minimale ne cache que Nouveau (ou sans étape) ; aucune entreprise : aucun point.
do $$
declare
  p constant uuid[] := array['00000000-0000-4000-8000-00000000f5a0']::uuid[];
  q5 constant uuid := '00000000-0000-4000-8000-00000000f515';
  q6 constant uuid := '00000000-0000-4000-8000-00000000f516';
  since date := (select jz - 5 from t_ctx);
begin
  assert (select note = 0 and etape = 'garde' from public.map_points(since, p) where id = q5), 'Q5 : gardé, note 0';
  assert (select note = 0 and etape = 'nouveau' from public.map_points(since, p) where id = q6), 'Q6 : nouveau, note 0';
  assert exists (select 1 from public.map_points(since, p, null, null, 3) where id = q5), 'note 3 : le gardé reste';
  assert not exists (select 1 from public.map_points(since, p, null, null, 3) where id = q6), 'note 3 : le nouveau part';
  assert exists (select 1 from public.map_points(since, p, null, null, 0) where id = q6), 'note 0 : tout';
  assert not exists (select 1 from public.map_points(since, '{}'::uuid[])), 'aucune entreprise : aucun point';
  assert not exists (select 1 from public.map_points(since, '{}'::uuid[], null, null, 3)), 'aucune entreprise, avec une note : aucun point';
  assert exists (select 1 from public.map_points(since, null::uuid[]) where id = q5), 'null : toutes';
end;
$$;
reset role;

select 'commune et carte : tous les essais passent' as resultat;
rollback;
