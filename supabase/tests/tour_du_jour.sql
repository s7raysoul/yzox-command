-- Essais de la migration 20261117350000 (tour_du_jour : les décisions les plus pressées, rangées par échéance) sur la base
-- locale, sans rien y laisser : transaction annulée. Entreprise, compte et chantiers « [Essai] » (code 9985).
-- Les dates sont prises au jour de Zurich (jamais current_date) : le test tient à toute heure ; rejoué avec l'horloge
-- d'essai (supabase/tests/outils/horloge_essai.sql) à 00 h 15, 12 h 00 et 23 h 45.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/tour_du_jour.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b80000-0000-4000-8000-00000000f801', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tour-du-jour@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b80000-0000-4000-8000-00000000f801';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f8a0', '[Essai] Tour', '[Essai] T', '{271}', '{VD}', true);
-- M : enquête mal notée (1 sur 5) qui ferme demain ; D : enquête dans 2 jours, déjà écartée par T ; F : enquête dans 9 jours
-- (hors fenêtre) ; H : enquête fermée hier ; A : appel d'offres dont le délai tombe demain à 10 h ; S : enquête sans fin.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline, published_on, created_at)
select ('00000000-0000-4000-8000-0000000f80' || x.n)::uuid, x.src, '[Essai] tour ' || x.n, x.kind, 'VD', 'Nyon', '[Essai] tour ' || x.n,
  case when x.kind = 'enquete' and x.j is not null then (now() at time zone 'Europe/Zurich')::date + x.j end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich')::date + x.j + time '10:00') at time zone 'Europe/Zurich' end,
  (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days'
from (values ('01', 'vd_camac', 'enquete', 1), ('02', 'vd_camac', 'enquete', 2), ('03', 'vd_camac', 'enquete', 9),
             ('04', 'vd_camac', 'enquete', -1), ('05', 'simap', 'appel_offres', 1), ('06', 'vd_camac', 'enquete', null)) x(n, src, kind, j);
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model)
select p.id, '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'
from public.projects p where p.source_ref like '[Essai] tour %';
insert into public.project_company_triage (project_id, company_id, decision, reason, geste, origine)
values ('00000000-0000-4000-8000-0000000f8002', '00000000-0000-4000-8000-00000000f8a0', 'ecarter', 'autre', gen_random_uuid(), 'entreprise');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b80000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null

-- Les clés des listes a_trier et offres_a_decider de chantiers_page, page après page (500), pour un choix ; et la même règle
-- du tour (fenêtre, appel d'offres à décider toujours) appliquée aux lignes rendues.
create function pg_temp.liste_du_tour(p_choix uuid[], p_jours integer) returns table (cle text) language plpgsql as $f$
declare
  l text; v_apres integer; v_page jsonb; x jsonb;
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
begin
  for l in select unnest(array['a_trier', 'offres_a_decider']) loop
    v_apres := 0;
    loop
      v_page := public.chantiers_page(p_companies => p_choix, p_liste => l, p_limite => 500, p_apres => v_apres, p_chiffres => false);
      for x in select value from jsonb_array_elements(v_page -> 'lignes') loop
        if x ->> 'project_id' is not null
           and ('offres_a_decider' = any (array(select jsonb_array_elements_text(x -> 'listes')))
                or (case x ->> 'sorte' when 'appel_offres' then (x ->> 'delai_offre_jour')::date when 'enquete' then (x ->> 'inquiry_end')::date end)
                     between v_jour and v_jour + p_jours) then
          cle := x ->> 'cle'; return next;
        end if;
      end loop;
      exit when not (v_page ->> 'suite')::boolean;
      v_apres := v_apres + 500;
    end loop;
  end loop;
end;
$f$;

do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000f8a0';
  m constant text := 'p:00000000-0000-4000-8000-0000000f8001';
  tout jsonb := public.tour_du_jour(null, 7, 100);
  pour_t jsonb := public.tour_du_jour(array[t], 7, 100);
  cles_t text[] := array(select l ->> 'cle' from jsonb_array_elements(pour_t -> 'lignes') l);
  cles_tout text[] := array(select l ->> 'cle' from jsonb_array_elements(tout -> 'lignes') l);
  r record;
  prec record;
  n integer;
  premier boolean := true;
begin
  -- 1. L'enquête mal notée qui ferme demain : au-delà des cent mieux notées de Nouveau, mais dans le tour.
  assert (select l ->> 'note_tri' from jsonb_array_elements(pour_t -> 'lignes') l where l ->> 'cle' = m) = '1', 'M : notée 1';
  assert not exists (select 1 from jsonb_array_elements((public.chantiers_page(p_companies => array[t], p_liste => 'a_trier', p_limite => 100, p_chiffres => false)) -> 'lignes') l
                     where l ->> 'cle' = m)
    or (public.chantiers_page(p_companies => array[t], p_liste => 'a_trier', p_limite => 0, p_chiffres => false) ->> 'total')::int <= 100,
    'M : hors des cent mieux notées (quand Nouveau en compte plus de cent)';
  assert m = any (cles_t) and m = any (cles_tout), 'M : dans le tour';
  -- La fenêtre : hors fenêtre (9 jours), fermée hier, sans fin : pas dans le tour ; l'appel d'offres de demain : dedans.
  assert not ('p:00000000-0000-4000-8000-0000000f8003' = any (cles_t)), 'F : hors fenêtre';
  assert not ('p:00000000-0000-4000-8000-0000000f8004' = any (cles_t)), 'H : fermée hier';
  assert not ('p:00000000-0000-4000-8000-0000000f8006' = any (cles_t)), 'S : sans fin';
  assert 'p:00000000-0000-4000-8000-0000000f8005' = any (cles_t), 'A : appel d''offres de demain';
  -- Déjà décidé pour T : pas dans son tour ; encore à décider pour les autres : dans celui de « Toutes ».
  assert not ('p:00000000-0000-4000-8000-0000000f8002' = any (cles_t)), 'D : déjà écarté par T';
  assert 'p:00000000-0000-4000-8000-0000000f8002' = any (cles_tout), 'D : à décider pour les autres';

  -- 2. L'ordre : l'échéance en secondes, puis la note (la plus haute, sans note en dernier), puis la clé.
  n := 0;
  for r in
    select l ->> 'cle' as cle, coalesce((l ->> 'note_tri')::int, -1) as note,
      coalesce(extract(epoch from case l ->> 'sorte' when 'appel_offres' then (l ->> 'offer_deadline')::timestamptz
        when 'enquete' then ((l ->> 'inquiry_end')::date + 1)::timestamp at time zone 'Europe/Zurich' end), 'Infinity'::numeric) as k
    from jsonb_array_elements(tout -> 'lignes') with ordinality as x(l, o) order by o
  loop
    if not premier then
      assert prec.k < r.k or (prec.k = r.k and (prec.note > r.note or (prec.note = r.note and prec.cle < r.cle))),
        format('ordre : %s puis %s', prec.cle, r.cle);
    end if;
    prec := r; premier := false; n := n + 1;
  end loop;
  -- L'appel d'offres de demain 10 h passe avant l'enquête qui ferme demain (minuit le lendemain).
  assert array_position(cles_tout, 'p:00000000-0000-4000-8000-0000000f8005') < array_position(cles_tout, m), 'A avant M';

  -- 3. Le plafond et le total ; p_limite = 0 : le total seul.
  assert jsonb_array_length(public.tour_du_jour(null) -> 'lignes') = least(12, (tout ->> 'total')::int), 'douze au plus';
  assert (public.tour_du_jour(null) ->> 'total') = (tout ->> 'total'), 'même total sous le plafond';
  assert public.tour_du_jour(null, 7, 0) = jsonb_build_object('jour', (now() at time zone 'Europe/Zurich')::date, 'total', (tout ->> 'total')::int, 'lignes', '[]'::jsonb),
    'p_limite 0 : le total seul';
  assert (pour_t ->> 'total')::int <= 100 and jsonb_array_length(pour_t -> 'lignes') = (pour_t ->> 'total')::int
    or jsonb_array_length(pour_t -> 'lignes') = 100, 'p_limite 100';
  -- Les champs de chantiers_page.
  assert (select bool_and(l ? 'entreprises_chantier' and l ? 'notes' and l ? 'decisions' and l ? 'listes' and l ? 'note_tri')
          from jsonb_array_elements(tout -> 'lignes') l), 'champs de chantiers_page';

  -- 4. Un seul nombre par sujet : le total est le nombre de lignes des listes de chantiers_page qui pressent.
  assert (public.tour_du_jour(array[t], 7, 0) ->> 'total')::int = (select count(distinct x.cle) from pg_temp.liste_du_tour(array[t], 7) x),
    format('total pour T : %s, listes : %s', public.tour_du_jour(array[t], 7, 0) ->> 'total', (select count(distinct x.cle) from pg_temp.liste_du_tour(array[t], 7) x));
  assert (tout ->> 'total')::int = (select count(distinct x.cle) from pg_temp.liste_du_tour(null, 7) x),
    format('total pour toutes : %s, listes : %s', tout ->> 'total', (select count(distinct x.cle) from pg_temp.liste_du_tour(null, 7) x));
  -- La fenêtre en jours : 0 (aujourd'hui seul) ne prend ni M ni A (demain), sauf A s'il est à décider.
  assert not (m = any (array(select l ->> 'cle' from jsonb_array_elements(public.tour_du_jour(array[t], 0, 100) -> 'lignes') l))), 'fenêtre 0';

  -- 5. Les refus : 22023.
  begin perform public.tour_du_jour(null, 61, 12); assert false, 'fenêtre trop longue';
  exception when invalid_parameter_value then null; end;
  begin perform public.tour_du_jour(null, 7, 101); assert false, 'plafond trop haut';
  exception when invalid_parameter_value then null; end;
end;
$$;
reset role;
set local role anon;
do $$ begin
  begin perform public.tour_du_jour(); assert false, 'anon lit le tour';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'tour_du_jour : tous les essais passent'
