-- Essais de la migration 20261117555000 (« Vitesse du rail ») sur la base locale, sans rien y laisser : tout tourne dans une
-- transaction annulée, sans aucune ligne factice. On compare des lectures entre elles sur les vraies lignes, jamais à une
-- valeur fixe :
--   1. la fonction garde sa signature, ses droits et ses réglages ;
--   2. la note d'une ligne Nouveau (note_tri) est la meilleure note des entreprises choisies pour qui l'avis est encore
--      Nouveau (nouveaux_par_entreprise, notes_par_entreprise), pour toutes les entreprises, chacune, deux, une inconnue
--      (la note est maintenant jointe une fois, avant le choix d'entreprises) ;
--   3. la lecture de quelques chantiers (un chantier, plusieurs) rend, colonne par colonne, la ligne de la liste complète
--      (l'état des lettres est maintenant lu lettre par lettre pour ces chantiers) ; de même chantiers_page pour un chantier.
--   4. day_gestures : « l'offre gardée » (offre_gardee) sort pour les mêmes chantiers que la règle lue sur l'état de toutes
--      les lettres (l'état n'est plus lu que pour les lettres des chantiers gardés à l'ancien Tri).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/vitesse_du_rail.sql

\set ON_ERROR_STOP on
-- Une seule photo de la base pour tout le fichier.
begin isolation level repeatable read;
set local client_min_messages = warning;

-- 1. Signature, droits, réglages.
do $$
declare
  f regprocedure := to_regprocedure('public.chantiers_rail_partiel(uuid[], uuid[], uuid, boolean, timestamptz)');
begin
  assert f is not null, 'chantiers_rail_partiel existe';
  assert not has_function_privilege('anon', f, 'execute'), 'anon n''exécute pas chantiers_rail_partiel';
  assert has_function_privilege('authenticated', f, 'execute'), 'authenticated exécute chantiers_rail_partiel';
  assert has_function_privilege('service_role', f, 'execute'), 'service_role exécute chantiers_rail_partiel';
  assert (select not p.prosecdef and p.provolatile = 's'
            and p.proconfig @> array['search_path=""', 'plan_cache_mode=force_custom_plan']
          from pg_proc p where p.oid = f), 'chantiers_rail_partiel : stable, security invoker, search_path vide, plan sur mesure';
end;
$$;

-- Pour que l'état des lettres compte (la branche des brouillons ne vaut que pour une entreprise qui a gardé le chantier) :
-- dans cette transaction annulée seulement, « garder » pour l'entreprise de chaque brouillon qui n'a encore rien décidé,
-- un sur deux ; l'autre reste Nouveau.
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select d.project_id, d.company_id, 'garder', gen_random_uuid(), 'entreprise'
from (select d.project_id, d.company_id, row_number() over (order by d.id) as n from public.offer_drafts d
      where d.status in ('brouillon', 'pret') and d.depose_le is null
        and not exists (select 1 from public.project_company_triage t
                        where t.project_id = d.project_id and (t.company_id = d.company_id or t.company_id is null))) d
where d.n % 2 = 1;

-- 2. La note d'une ligne Nouveau, pour chaque choix d'entreprises.
create temp table t_choix on commit drop as
  select 'toutes' as nom, null::uuid[] as ids
  union all select 'une ' || c.id, array[c.id] from public.companies c
  union all select 'deux', (select array_agg(id order by id) from (select id from public.companies where is_active order by id limit 2) x)
  union all select 'inconnue', array['00000000-0000-4000-8000-000000000000'::uuid];

do $$
declare
  c record;
  n_lignes integer := 0;
  n_notees integer := 0;
  faux text;
begin
  for c in select * from t_choix loop
    select count(*), count(r.note_tri),
      string_agg(r.cle || ' : ' || coalesce(r.note_tri::text, 'nulle') || ' au lieu de ' || coalesce(a.attendue::text, 'nulle'), ', ')
        filter (where r.note_tri is distinct from a.attendue)
    into strict n_lignes, n_notees, faux
    from public.chantiers_rail_partiel(c.ids, null, null, false) r
    cross join lateral (
      select max(np.note)::int as attendue
      from public.nouveaux_par_entreprise f
      join public.companies co on co.id = f.company_id and co.is_active
      left join public.notes_par_entreprise np on np.project_id = f.project_id and np.company_id = f.company_id
      where f.project_id = r.project_id and (c.ids is null or f.company_id = any (c.ids))
    ) a
    where r.etape = 'nouveau';
    assert faux is null, format('%s : note de Nouveau fausse : %s', c.nom, left(faux, 500));
    if c.nom = 'inconnue' then
      assert n_lignes = 0, 'une entreprise inconnue n''a aucune ligne Nouveau';
    end if;
  end loop;
  -- La base réelle a des avis ouverts notés : l'essai a porté sur quelque chose.
  select count(*), count(r.note_tri) into n_lignes, n_notees
  from public.chantiers_rail_partiel(null, null, null, false) r where r.etape = 'nouveau';
  raise notice 'vitesse_du_rail : % lignes Nouveau, dont % notées (toutes les entreprises)', n_lignes, n_notees;
end;
$$;

-- 3. Quelques chantiers lus à part = leurs lignes dans la liste complète (toutes les colonnes), pour chaque choix.
create temp table t_complet on commit drop as
  select c.nom, row_to_json(r.*)::jsonb as ligne, r.cle, r.project_id
  from t_choix c cross join lateral public.chantiers_rail_partiel(c.ids, null, null, false) r;

-- Les chantiers à lettre (brouillon, message commun, envoi), où l'état des lettres compte, et d'autres pour comparer.
create temp table t_projets on commit drop as
  select p.id from public.projects p
  where exists (select 1 from public.offer_drafts d where d.project_id = p.id)
     or exists (select 1 from public.project_contacts pc where pc.project_id = p.id)
  union
  select id from (select id from public.projects order by md5(id::text) limit 40) x;

do $$
declare
  c record;
  p uuid;
  faux text;
  n integer := 0;
begin
  for c in select * from t_choix where nom in ('toutes', 'deux') or nom = (select 'une ' || min(id::text) from public.companies) loop
    -- Un chantier à la fois.
    for p in select id from t_projets order by id loop
      select string_agg(coalesce(x.cle, y.cle), ', ') into faux
      from (select row_to_json(r.*)::jsonb as ligne, r.cle from public.chantiers_rail_partiel(c.ids, array[p], null, false) r) x
      full join (select t.ligne, t.cle from t_complet t where t.nom = c.nom and t.project_id = p) y on y.cle = x.cle
      where x.ligne is distinct from y.ligne;
      assert faux is null, format('%s : le chantier %s lu seul diffère de la liste : %s', c.nom, p, faux);
      n := n + 1;
    end loop;
    -- Tous ces chantiers d'un coup.
    select string_agg(coalesce(x.cle, y.cle), ', ') into faux
    from (select row_to_json(r.*)::jsonb as ligne, r.cle
          from public.chantiers_rail_partiel(c.ids, array(select id from t_projets), null, false) r) x
    full join (select t.ligne, t.cle from t_complet t where t.nom = c.nom and t.project_id in (select id from t_projets)) y on y.cle = x.cle
    where x.ligne is distinct from y.ligne;
    assert faux is null, format('%s : les chantiers lus ensemble diffèrent de la liste : %s', c.nom, left(faux, 500));
  end loop;
  -- La page d'un chantier rend la ligne de la page complète (mêmes champs).
  for p in select id from t_projets order by id limit 20 loop
    select string_agg(x.cle, ', ') into faux
    from (select l.value ->> 'cle' as cle, l.value as ligne
          from jsonb_array_elements(public.chantiers_page(null, p_cle => 'p:' || p, p_chiffres => false) -> 'lignes') l) x
    join (select l.value ->> 'cle' as cle, l.value as ligne
          from jsonb_array_elements(public.chantiers_page(null, p_cles => array['p:' || p], p_chiffres => false) -> 'lignes') l) y
      on y.cle = x.cle
    where x.ligne is distinct from y.ligne;
    assert faux is null, format('la page du chantier %s diffère : %s', p, faux);
  end loop;
  raise notice 'vitesse_du_rail : % lectures d''un chantier comparées à la liste', n;
  -- L'essai a porté sur des lignes que l'état des lettres décrit (leur lettre à ouvrir).
  assert exists (select 1 from t_complet t where t.nom = 'toutes' and t.ligne ->> 'lettre_sorte' in ('prise_de_contact', 'offre')),
    'au moins une ligne avec sa lettre à ouvrir (sinon l''essai 3 ne voit pas l''état des lettres)';
end;
$$;

-- 4. L'offre gardée de day_gestures. Dans cette transaction annulée seulement, par le chemin normal (une décision « garder »
-- pour une entreprise, puis le résumé du chantier écrit par tri_resumer, la fonction du propriétaire, comme tri_decider) :
-- « garder » à l'ancien Tri (project_triage) pour chaque appel d'offres ouvert qui a une lettre (pour l'entreprise de sa
-- lettre), et pour deux autres (comme les 2 lignes de la production).
create temp table t_gardes on commit drop as
  select distinct on (p.id) p.id, coalesce(d.company_id, (select c.id from public.companies c where c.is_active order by c.id limit 1)) as company_id
  from public.projects p
  left join public.offer_drafts d on d.project_id = p.id
  where p.kind = 'appel_offres' and (p.offer_deadline is null or p.offer_deadline > now())
    and not exists (select 1 from public.project_triage t where t.project_id = p.id)
    and not exists (select 1 from public.project_company_triage l where l.project_id = p.id)
    and (d.id is not null or p.id in (select id from public.projects where kind = 'appel_offres' and offer_deadline > now() order by id limit 2))
  order by p.id, d.company_id;
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select g.id, g.company_id, 'garder', gen_random_uuid(), 'entreprise' from t_gardes g;
select count(*) from (select public.tri_resumer(g.id) from t_gardes g) x \g /dev/null

do $$
declare
  j date := (now() at time zone 'Europe/Zurich')::date;
  faux text;
  n_gardees integer;
  n_pretes integer;
begin
  -- La règle de kept (20261117550000), sur l'état de toutes les lettres.
  with ready as (select distinct r.project_id from public.draft_readiness(j) r where r.sendable),
  attendu as (
    select t.project_id from public.project_triage t join public.projects p on p.id = t.project_id
    where t.decision = 'garder' and p.kind = 'appel_offres' and (p.offer_deadline is null or p.offer_deadline > now())
      and not exists (select 1 from public.offer_drafts d where d.project_id = t.project_id and d.status = 'envoye')
      and not exists (select 1 from public.quotes q where q.project_id = t.project_id and q.sent_at is not null)
      and not exists (select 1 from ready r where r.project_id = t.project_id)
      and not exists (select 1 from public.offer_drafts d where d.project_id = t.project_id and d.kind = 'offre' and d.depose_le is not null)
  ),
  rendu as (select g.id as project_id from public.day_gestures(j) g where g.kind = 'offre_gardee')
  select string_agg(coalesce(a.project_id, r.project_id)::text, ', ') into faux
  from attendu a full join rendu r on r.project_id = a.project_id
  where a.project_id is null or r.project_id is null;
  assert faux is null, format('offre_gardee diffère de la règle : %s', faux);
  select count(*) into n_gardees from public.day_gestures(j) g where g.kind = 'offre_gardee';
  select count(distinct r.project_id) into n_pretes from public.draft_readiness(j) r
    join public.project_triage t on t.project_id = r.project_id and t.decision = 'garder' where r.sendable;
  assert n_gardees > 0, 'au moins une offre gardée (sinon l''essai 4 ne voit rien)';
  raise notice 'vitesse_du_rail : % offres gardées, % chantiers gardés avec une lettre qui peut partir', n_gardees, n_pretes;
end;
$$;

select 'vitesse_du_rail : tous les essais passent';
rollback;
