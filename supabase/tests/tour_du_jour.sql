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
-- 20261117420000 : B : appel d'offres noté 5 (un lot du métier) à rendre demain à 12 h, son adjudicateur ; G : enquête
-- fribourgeoise (maître d'ouvrage et requérant) ; N : enquête neuchâteloise (requérant seul) ; dans 3 jours.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, published_on, created_at, raw, contracting_authority)
values ('00000000-0000-4000-8000-0000000f8007', 'simap', '[Essai] tour 07', 'appel_offres', 'VD', 'Nyon', '[Essai] tour 07',
  ((now() at time zone 'Europe/Zurich')::date + 1 + time '12:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3,
  now() - interval '3 days',
  jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', '271'))))),
  '[Essai] Commune de Nyon');
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model) values
  ('00000000-0000-4000-8000-0000000f8007', '[Essai]', 'petit', 'transformation', true, '[{"cfc": "271", "confidence": "haute", "reason": "[Essai]"}]', '[Essai]');
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, published_on, created_at, owner, applicant) values
  ('00000000-0000-4000-8000-0000000f8008', 'fr_fo', '[Essai] tour 08', 'enquete', 'FR', 'Bulle', '[Essai] tour 08',
   (now() at time zone 'Europe/Zurich')::date + 3, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   '[Essai] Maître d''ouvrage', '[Essai] Requérant'),
  ('00000000-0000-4000-8000-0000000f8009', 'ne_sitn', '[Essai] tour 09', 'enquete', 'NE', 'Neuchâtel', '[Essai] tour 09',
   (now() at time zone 'Europe/Zurich')::date + 3, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   null, '[Essai] Requérant seul');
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
  -- 20261117470000 : les bons (lignes) et les mal notés (mal_notes.lignes) ; ensemble, les pressés (presses).
  tout jsonb := public.tour_du_jour(null, 7, 100, 0, 100);
  pour_t jsonb := public.tour_du_jour(array[t], 7, 100, 0, 100);
  lignes_t jsonb := (pour_t -> 'lignes') || (pour_t -> 'mal_notes' -> 'lignes');
  cles_t text[] := array(select l ->> 'cle' from jsonb_array_elements((pour_t -> 'lignes') || (pour_t -> 'mal_notes' -> 'lignes')) l);
  -- Tous les pressés (bons au-delà des cent premières compris), dans l'ordre du tour.
  presses_t text[] := array(select e.cle from public.tour_ensembles(array[t], 7) e where e.groupe is not null order by e.rang);
  cles_tout text[] := array(select e.cle from public.tour_ensembles(null, 7) e where e.groupe is not null order by e.rang);
  g text;
  r record;
  prec record;
  n integer;
  premier boolean := true;
begin
  -- 1. L'enquête mal notée qui ferme demain : au-delà des cent mieux notées de Nouveau, mais dans le tour.
  assert (select l ->> 'note_tri' from jsonb_array_elements(lignes_t) l where l ->> 'cle' = m) = '1', 'M : notée 1';
  -- 20261117470000 : M et A (notés 1 pour T) sont dans la carte groupée de T, B (5) dans ses cartes.
  assert m in (select l ->> 'cle' from jsonb_array_elements(pour_t -> 'mal_notes' -> 'lignes') l)
     and 'p:00000000-0000-4000-8000-0000000f8007' in (select l ->> 'cle' from jsonb_array_elements(pour_t -> 'lignes') l), 'M mal noté, B bon';
  assert not exists (select 1 from jsonb_array_elements((public.chantiers_page(p_companies => array[t], p_liste => 'a_trier', p_limite => 100, p_chiffres => false)) -> 'lignes') l
                     where l ->> 'cle' = m)
    or (public.chantiers_page(p_companies => array[t], p_liste => 'a_trier', p_limite => 0, p_chiffres => false) ->> 'total')::int <= 100,
    'M : hors des cent mieux notées (quand Nouveau en compte plus de cent)';
  assert m = any (presses_t) and m = any (cles_tout), 'M : dans le tour';
  -- La fenêtre : hors fenêtre (9 jours), fermée hier, sans fin : pas dans le tour ; l'appel d'offres de demain : dedans.
  assert not ('p:00000000-0000-4000-8000-0000000f8003' = any (presses_t)), 'F : hors fenêtre';
  assert not ('p:00000000-0000-4000-8000-0000000f8004' = any (presses_t)), 'H : fermée hier';
  assert not ('p:00000000-0000-4000-8000-0000000f8006' = any (presses_t)), 'S : sans fin';
  assert 'p:00000000-0000-4000-8000-0000000f8005' = any (presses_t), 'A : appel d''offres de demain';
  -- Déjà décidé pour T : pas dans son tour ; encore à décider pour les autres : dans celui de « Toutes ».
  assert not ('p:00000000-0000-4000-8000-0000000f8002' = any (presses_t)), 'D : déjà écarté par T';
  assert 'p:00000000-0000-4000-8000-0000000f8002' = any (cles_tout), 'D : à décider pour les autres';

  -- 2. L'ordre (20261117420000) : le jour de l'échéance, puis la note (la plus haute, sans note en dernier), puis l'heure
  -- de l'échéance, puis la clé.
  -- 20261117470000 : dans les bons, puis dans les mal notés (chacun dans l'ordre du tour).
  foreach g in array array['lignes', 'mal_notes'] loop
  premier := true;
  n := 0;
  for r in
    select l ->> 'cle' as cle, coalesce((l ->> 'note_tri')::int, -1) as note,
      case l ->> 'sorte' when 'appel_offres' then (l ->> 'delai_offre_jour')::date when 'enquete' then (l ->> 'inquiry_end')::date end as jour,
      coalesce(extract(epoch from case l ->> 'sorte' when 'appel_offres' then (l ->> 'offer_deadline')::timestamptz
        when 'enquete' then ((l ->> 'inquiry_end')::date + 1)::timestamp at time zone 'Europe/Zurich' end), 'Infinity'::numeric) as k
    from jsonb_array_elements(case g when 'lignes' then tout -> 'lignes' else tout -> 'mal_notes' -> 'lignes' end) with ordinality as x(l, o) order by o
  loop
    if not premier then
      assert prec.jour < r.jour or (prec.jour = r.jour and (prec.note > r.note or (prec.note = r.note
        and (prec.k < r.k or (prec.k = r.k and prec.cle < r.cle))))),
        format('ordre : %s puis %s', prec.cle, r.cle);
    end if;
    prec := r; premier := false; n := n + 1;
  end loop;
  end loop;
  -- Le même jour (demain) : B, noté 5 à 12 h, passe avant A, noté 1 à 10 h ; A (noté 1, 10 h) avant M (noté 1, minuit).
  assert array_position(cles_t, 'p:00000000-0000-4000-8000-0000000f8007') < array_position(cles_t, 'p:00000000-0000-4000-8000-0000000f8005'),
    'B (5, 12 h) avant A (1, 10 h)';
  assert array_position(cles_t, 'p:00000000-0000-4000-8000-0000000f8005') < array_position(cles_t, m), 'A avant M';
  -- Qui a déposé : l'adjudicateur ; le maître d'ouvrage, sinon le requérant ; rien d'inventé.
  assert (select l ->> 'deposant' = '[Essai] Commune de Nyon' and l ->> 'deposant_qualite' = 'adjudicateur'
          from jsonb_array_elements(lignes_t) l where l ->> 'cle' = 'p:00000000-0000-4000-8000-0000000f8007'), 'B : adjudicateur';
  -- (G et N ferment dans 3 jours : au-delà des cent premières du tour local ; lus par deposant_du_projet, la règle des lignes
  -- du tour, 20261117500000.)
  assert public.deposant_du_projet('00000000-0000-4000-8000-0000000f8008') = '{"deposant": "[Essai] Maître d''ouvrage", "deposant_qualite": "maitre_ouvrage"}'::jsonb,
    'G : maître d''ouvrage';
  assert public.deposant_du_projet('00000000-0000-4000-8000-0000000f8009') = '{"deposant": "[Essai] Requérant seul", "deposant_qualite": "requerant"}'::jsonb,
    'N : requérant';
  assert (select l ? 'deposant' and l -> 'deposant' = 'null'::jsonb and l -> 'deposant_qualite' = 'null'::jsonb
          from jsonb_array_elements(lignes_t) l where l ->> 'cle' = m), 'M : rien dans l''avis, nul';
  -- 20261117500000 : plus dans les listes de chantiers_page (seul le tour l'affiche), ni pour un appel d'offres ni pour une
  -- mise à l'enquête.
  assert (select bool_and(not (l ? 'deposant') and not (l ? 'deposant_qualite'))
          from jsonb_array_elements((public.chantiers_page(p_companies => array[t], p_cles => array['p:00000000-0000-4000-8000-0000000f8007',
            'p:00000000-0000-4000-8000-0000000f8008', 'p:00000000-0000-4000-8000-0000000f8009'], p_chiffres => false)) -> 'lignes') l), 'chantiers_page : sans deposant';
  -- Dans la carte groupée aussi (M, notée 1 pour T : rien dans l'avis, nul ; la clé est là).
  assert (select l ? 'deposant' from jsonb_array_elements(pour_t -> 'mal_notes' -> 'lignes') l where l ->> 'cle' = m), 'carte groupée : deposant';

  -- 3. Le plafond et le total ; p_limite = 0 : le total seul.
  assert jsonb_array_length(public.tour_du_jour(null, 7) -> 'lignes') = least(12, (tout ->> 'total')::int), 'douze au plus';
  assert (public.tour_du_jour(null, 7) ->> 'total') = (tout ->> 'total'), 'même total sous le plafond';
  assert (public.tour_du_jour(null, 7, 0) - 'mal_notes' - 'suite') = (tout - 'lignes' - 'mal_notes' - 'suite') || jsonb_build_object('lignes', '[]'::jsonb),
    'p_limite 0 : les nombres seuls';
  assert (pour_t ->> 'total')::int <= 100 and jsonb_array_length(pour_t -> 'lignes') = (pour_t ->> 'total')::int
    or jsonb_array_length(pour_t -> 'lignes') = 100, 'p_limite 100';
  -- Les champs de chantiers_page.
  assert (select bool_and(l ? 'entreprises_chantier' and l ? 'notes' and l ? 'decisions' and l ? 'listes' and l ? 'note_tri')
          from jsonb_array_elements(tout -> 'lignes') l), 'champs de chantiers_page';

  -- 4. Un seul nombre par sujet : le total est le nombre de lignes des listes de chantiers_page qui pressent.
  -- 20261117470000 : les pressés (presses = total des bons + mal_notes.total).
  assert (public.tour_du_jour(array[t], 7, 0) ->> 'presses')::int = (select count(distinct x.cle) from pg_temp.liste_du_tour(array[t], 7) x),
    format('pressés pour T : %s, listes : %s', public.tour_du_jour(array[t], 7, 0) ->> 'presses', (select count(distinct x.cle) from pg_temp.liste_du_tour(array[t], 7) x));
  assert (tout ->> 'presses')::int = (select count(distinct x.cle) from pg_temp.liste_du_tour(null, 7) x),
    format('pressés pour toutes : %s, listes : %s', tout ->> 'presses', (select count(distinct x.cle) from pg_temp.liste_du_tour(null, 7) x));
  -- La fenêtre en jours : 0 (aujourd'hui seul) ne prend ni M ni A (demain), sauf A s'il est à décider.
  assert not (m = any (array(select e.cle from public.tour_ensembles(array[t], 0) e where e.groupe is not null))), 'fenêtre 0';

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
