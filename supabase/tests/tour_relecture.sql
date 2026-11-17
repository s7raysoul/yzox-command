-- Essais de la migration 20261117500000 (relecture de « Faire le tour ») sur la base locale, sans rien y laisser : transaction
-- annulée. Entreprises T et U, compte, chantiers, analyses et lettres « [Essai] ». Les dates sont prises au jour de Zurich.
-- Le croisement de deux sessions (« Annuler » pendant qu'un geste est défait ailleurs) : supabase/tests/tour_relecture_verrous.sh.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/tour_relecture.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c10000-0000-4000-8000-00000000d801', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-tour-relecture@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c10000-0000-4000-8000-00000000d801';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000d8a0', '[Essai] Relecture tour T', '[Essai] RT', '{271}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000d8b0', '[Essai] Relecture tour U', '[Essai] RU', '{211}', '{VD}', true);
-- X1 : enquête qui ferme demain (analyse sans lot : note 1) ; X2 : appel d'offres demain 10 h (aucun lot : note 1) ; X3 :
-- appel d'offres demain 12 h, lot 271 (note 5 pour T) ; X4 : enquête dans 2 jours, pas encore lue par l'IA (sans note) ;
-- X5 : enquête dans 9 jours (pas pressée) ; X6 : appel d'offres demain 14 h, lot 211 (note 5 pour U, 1 pour T).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline, published_on, created_at, raw)
values
  ('00000000-0000-4000-8000-0000000d8001', 'vd_camac', '[Essai] relu 1', 'enquete', 'VD', 'Nyon', '[Essai] relu 1',
   (now() at time zone 'Europe/Zurich')::date + 1, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000d8002', 'simap', '[Essai] relu 2', 'appel_offres', 'VD', 'Nyon', '[Essai] relu 2', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '10:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000d8003', 'simap', '[Essai] relu 3', 'appel_offres', 'VD', 'Nyon', '[Essai] relu 3', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '12:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', '271')))))),
  ('00000000-0000-4000-8000-0000000d8004', 'vd_camac', '[Essai] relu 4', 'enquete', 'VD', 'Nyon', '[Essai] relu 4',
   (now() at time zone 'Europe/Zurich')::date + 2, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000d8005', 'vd_camac', '[Essai] relu 5', 'enquete', 'VD', 'Nyon', '[Essai] relu 5',
   (now() at time zone 'Europe/Zurich')::date + 9, null, (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days', null),
  ('00000000-0000-4000-8000-0000000d8006', 'simap', '[Essai] relu 6', 'appel_offres', 'VD', 'Nyon', '[Essai] relu 6', null,
   ((now() at time zone 'Europe/Zurich')::date + 1 + time '14:00') at time zone 'Europe/Zurich', (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days',
   jsonb_build_object('detail', jsonb_build_object('procurement', jsonb_build_object('bkpCodes', jsonb_build_array(jsonb_build_object('code', '211'))))));
insert into public.project_analyses (project_id, summary, size, work_type, is_relevant_work, trades, model) values
  ('00000000-0000-4000-8000-0000000d8001', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000d8002', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000d8003', '[Essai]', 'petit', 'transformation', true, '[{"cfc": "271", "confidence": "haute", "reason": "[Essai]"}]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000d8005', '[Essai]', 'petit', 'transformation', true, '[]', '[Essai]'),
  ('00000000-0000-4000-8000-0000000d8006', '[Essai]', 'petit', 'transformation', true, '[{"cfc": "211", "confidence": "haute", "reason": "[Essai]"}]', '[Essai]');

-- tri_cibles_sous_note est réservée à la base : lue par cette aide (droits de son créateur).
create function pg_temp.cibles_sous_note(e uuid, n integer) returns setof uuid language sql security definer as $f$
  select c.project_id from public.tri_cibles_sous_note(e, n) c
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c10000-0000-4000-8000-00000000d801","role":"authenticated"}', true) \g /dev/null

-- 2. Une lettre peut-être partie (ouverte dans la messagerie, pas notée partie) : le chantier sort de la carte groupée et de
-- l'écart sous une note ; il reste une carte du tour. La même règle que « Est-elle partie ? ».
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000d8a0';
  x1 constant uuid := '00000000-0000-4000-8000-0000000d8001';
  j0 jsonb;
  j1 jsonb;
begin
  j0 := public.tour_du_jour(array[t], 7, 0);
  assert (select e.groupe from public.tour_ensembles(array[t], 7) e where e.project_id = x1) = 'mal_note', 'X1 mal noté';
  assert x1 in (select pg_temp.cibles_sous_note(t, 3)), 'X1 sous 3';
  insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_email, ouverte_messagerie_le) values
    ('00000000-0000-4000-8000-0000000d80d1', x1, t, 'prise_de_contact', 'pret', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'email',
     'client@exemple.local', now());
  assert exists (select 1 from public.lettres_et_offres(array[t]) l where l.draft_id = '00000000-0000-4000-8000-0000000d80d1' and l.famille = 'est_elle_partie'),
    'la lettre : est-elle partie ?';
  assert (select e.groupe from public.tour_ensembles(array[t], 7) e where e.project_id = x1) = 'bon', 'X1 : une carte, pas la carte groupée';
  assert x1 not in (select pg_temp.cibles_sous_note(t, 3)), 'X1 : pas dans l''écart sous une note';
  j1 := public.tour_du_jour(array[t], 7, 0);
  assert (j1 -> 'mal_notes' ->> 'total')::integer = (j0 -> 'mal_notes' ->> 'total')::integer - 1
     and (j1 ->> 'total')::integer = (j0 ->> 'total')::integer + 1 and j1 ->> 'presses' = j0 ->> 'presses', format('nombres : %s / %s', j0, j1);
  assert (public.tri_compter_sous_note(t, 3) ->> 'total')::integer = (select count(*) from pg_temp.cibles_sous_note(t, 3)), 'compte sous une note';
  -- L'écart groupé l'épargne : X1 reste à décider, sa lettre reste « prêt ».
  perform public.tri_ecarter_mal_notes(array[t], 7, (j1 -> 'mal_notes' ->> 'total')::integer, j1 -> 'mal_notes' ->> 'empreinte');
  assert not exists (select 1 from public.project_company_triage l where l.project_id = x1 and l.company_id = t), 'X1 pas écarté';
  assert (select status from public.offer_drafts where id = '00000000-0000-4000-8000-0000000d80d1') = 'pret', 'lettre gardée';
  -- Notée partie (ou ouverte pour un courrier) : ce n'est plus « peut-être partie ».
  assert not public.lettre_peut_etre_partie('prise_de_contact', null, 'pret', 'courrier', now(), null), 'courrier ouvert';
  assert public.lettre_peut_etre_partie('prise_de_contact', null, 'envoye', 'email', null, 'Envoi en cours'), 'envoi pas confirmé';
  assert not public.lettre_peut_etre_partie('prise_de_contact', 'pas_joint', 'pret', 'email', now(), null), 'personne n''a répondu';
  assert not public.lettre_peut_etre_partie('offre', null, 'pret', 'email', now(), null), 'une offre';
end;
$$;
-- Le geste de ce bloc défait (pour la suite) : tous les écarts de T, un geste.
do $$ begin
  perform public.tri_annuler_gestes(array(select j.geste from public.triage_ecarts_en_bloc j where j.company_id = '00000000-0000-4000-8000-00000000d8a0'));
  delete from public.offer_drafts where id = '00000000-0000-4000-8000-0000000d80d1';
end; $$;

-- Imprimée, ou exportée en Word (elle a pu être postée) : jamais écartée en bloc non plus (lettre_a_pu_partir) ; mais pas
-- « Est-elle partie ? » (une lettre imprimée a son propre parcours).
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000d8a0';
  x2 constant uuid := '00000000-0000-4000-8000-0000000d8002';
  x6 constant uuid := '00000000-0000-4000-8000-0000000d8006';
begin
  assert (select e.groupe from public.tour_ensembles(array[t], 7) e where e.project_id = x2) = 'mal_note', 'X2 mal noté';
  assert (select e.groupe from public.tour_ensembles(array[t], 7) e where e.project_id = x6) = 'mal_note', 'X6 mal noté';
  reset role;
  insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, lettre_imprimee_le) values
    ('00000000-0000-4000-8000-0000000d80d4', x2, t, 'prise_de_contact', 'pret', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'courrier', now());
  insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, exportee_le) values
    ('00000000-0000-4000-8000-0000000d80d5', x6, t, 'prise_de_contact', 'brouillon', '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'courrier', now());
  set local role authenticated;
  assert (select e.groupe from public.tour_ensembles(array[t], 7) e where e.project_id = x2) = 'bon', 'X2 imprimée : une carte';
  assert (select e.groupe from public.tour_ensembles(array[t], 7) e where e.project_id = x6) = 'bon', 'X6 exportée : une carte';
  assert x2 not in (select pg_temp.cibles_sous_note(t, 3)) and x6 not in (select pg_temp.cibles_sous_note(t, 3)), 'ni sous une note';
  assert not exists (select 1 from public.lettres_et_offres(array[t]) l where l.draft_id in ('00000000-0000-4000-8000-0000000d80d4', '00000000-0000-4000-8000-0000000d80d5')
                     and l.famille = 'est_elle_partie'), 'pas « Est-elle partie ? »';
  assert public.lettre_a_pu_partir('prise_de_contact', null, 'pret', 'courrier', null, null, now(), null)
     and public.lettre_a_pu_partir('offre', null, 'pret', null, null, null, null, now())
     and public.lettre_a_pu_partir('prise_de_contact', null, 'pret', 'email', now(), null, null, null)
     and not public.lettre_a_pu_partir('prise_de_contact', null, 'pret', 'courrier', null, null, null, null), 'lettre_a_pu_partir';
  reset role;
  delete from public.offer_drafts where id in ('00000000-0000-4000-8000-0000000d80d4', '00000000-0000-4000-8000-0000000d80d5');
  set local role authenticated;
end;
$$;
select set_config('request.jwt.claims', '{"sub":"e5c10000-0000-4000-8000-00000000d801","role":"authenticated"}', true) \g /dev/null

-- 4. La fenêtre du tour : d'ici après-demain (2 jours, le défaut). Un appel d'offres à rendre après-demain à 16 h y est ;
-- après-demain à minuit (24 h, compté pour après-demain : jour_limite) aussi ; dans trois jours à 10 h, non. Une enquête qui
-- finit après-demain y est ; dans trois jours, non.
reset role;
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline, published_on, created_at)
select ('00000000-0000-4000-8000-0000000d801' || x.n)::uuid, x.src, '[Essai] fenêtre ' || x.n, x.kind, 'VD', 'Nyon', '[Essai] fenêtre ' || x.n,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + x.j end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich')::date + x.j + x.h) at time zone 'Europe/Zurich' end,
  (now() at time zone 'Europe/Zurich')::date - 3, now() - interval '3 days'
from (values ('1', 'simap', 'appel_offres', 2, time '16:00'), ('2', 'simap', 'appel_offres', 3, time '00:00'),
             ('3', 'simap', 'appel_offres', 3, time '10:00'), ('4', 'vd_camac', 'enquete', 2, time '00:00'),
             ('5', 'vd_camac', 'enquete', 3, time '00:00')) x(n, src, kind, j, h);
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c10000-0000-4000-8000-00000000d801","role":"authenticated"}', true) \g /dev/null
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000d8a0';
  dans text[] := array(select right(e.project_id::text, 1) from public.tour_ensembles(array[t]) e
                       where e.project_id::text like '00000000-0000-4000-8000-0000000d801_' and e.groupe is not null order by 1);
begin
  assert dans = array['1', '2', '4'], format('fenêtre de 2 jours : %s', dans);
  -- Le défaut est le même partout : la lecture, et ce que le geste compare.
  assert public.tour_du_jour(array[t]) - 'lignes' - 'mal_notes' = public.tour_du_jour(array[t], 2) - 'lignes' - 'mal_notes', 'défaut 2';
  assert (public.tour_du_jour(array[t], 2, 0) -> 'mal_notes') = (public.tour_du_jour(array[t], p_limite => 0) -> 'mal_notes'), 'mal notés, défaut 2';
  -- « Se termine bientôt » (fin_proche, 7 jours) ne change pas : l'appel d'offres de dans trois jours y est.
  assert exists (select 1 from jsonb_array_elements(public.chantiers_page(array[t], 'fin_proche', 500, 0, null, null, false) -> 'lignes') l
                 where l ->> 'project_id' = '00000000-0000-4000-8000-0000000d8013'), 'fin_proche : 7 jours';
end;
$$;

-- 1. « Annuler » partiel : un geste par entreprise (T et U) ; l'un est défait ailleurs avant « Annuler » : l'autre est défait,
-- le premier compte comme déjà défait. Puis tout s'arrête devant une offre déposée depuis.
create temporary table avant_ecart as select
  (select coalesce(jsonb_agg(to_jsonb(l) - 'updated_at' order by l.project_id, l.company_id), '[]') from public.project_company_triage l
   where l.company_id in ('00000000-0000-4000-8000-00000000d8a0', '00000000-0000-4000-8000-00000000d8b0')) as decisions;
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000d8a0';
  u constant uuid := '00000000-0000-4000-8000-00000000d8b0';
  j jsonb := public.tour_du_jour(array[t, u], 7, 0);
  e jsonb;
  r jsonb;
  g_t uuid;
  g_u uuid;
  v_detail text;
begin
  e := public.tri_ecarter_mal_notes(array[t, u], 7, (j -> 'mal_notes' ->> 'total')::integer, j -> 'mal_notes' ->> 'empreinte');
  select j2.geste into g_t from public.triage_ecarts_en_bloc j2 where j2.geste in (select jsonb_array_elements_text(e -> 'gestes')::uuid) and j2.company_id = t;
  select j2.geste into g_u from public.triage_ecarts_en_bloc j2 where j2.geste in (select jsonb_array_elements_text(e -> 'gestes')::uuid) and j2.company_id = u;
  -- L'écart de T annulé ailleurs (Autres listes › Écartés).
  perform public.tri_annuler_geste(g_t);
  r := public.tri_annuler_gestes(array[g_t, g_u]);
  assert (r ->> 'gestes_annules')::integer = 1 and (r ->> 'gestes_deja')::integer = 1, format('partiel : %s', r);
  assert (select coalesce(jsonb_agg(to_jsonb(l) - 'updated_at' order by l.project_id, l.company_id), '[]') from public.project_company_triage l
          where l.company_id in (t, u)) = (select a.decisions from avant_ecart a), 'tout est revenu';
  -- Les deux déjà défaits : rien d'autre, deux « déjà ».
  r := public.tri_annuler_gestes(array[g_t, g_u]);
  assert (r ->> 'gestes_annules')::integer = 0 and (r ->> 'gestes_deja')::integer = 2 and (r ->> 'n')::integer = 0, format('déjà : %s', r);

  -- Un chantier du geste de U repris par un collègue : ce chantier reste comme il l'a laissé (« déjà ») ; les autres reviennent.
  j := public.tour_du_jour(array[t, u], 7, 0);
  e := public.tri_ecarter_mal_notes(array[t, u], 7, (j -> 'mal_notes' ->> 'total')::integer, j -> 'mal_notes' ->> 'empreinte');
  perform public.tri_decider('00000000-0000-4000-8000-0000000d8002', array[u], 'garder');
  r := public.tri_annuler_gestes(array(select jsonb_array_elements_text(e -> 'gestes')::uuid));
  assert (r ->> 'gestes_annules')::integer = 2 and (r ->> 'deja')::integer = 1, format('repris : %s', r);
  assert (select l.decision from public.project_company_triage l where l.project_id = '00000000-0000-4000-8000-0000000d8002' and l.company_id = u) = 'garder',
    'la reprise reste';
  perform public.tri_annuler_geste((select l.geste from public.project_company_triage l where l.project_id = '00000000-0000-4000-8000-0000000d8002' and l.company_id = u));

  -- (X2 : la reprise annulée a remis l'ancienne ligne écartée de U ; X1 sert au dépôt.)
  -- « Offre déposée » sur un chantier du geste de U (offre_deposer) : le dépôt écrit sa propre décision (« Garder ») ; ce
  -- chantier quitte le geste et reste gardé (« déjà »), les autres reviennent.
  j := public.tour_du_jour(array[t, u], 7, 0);
  e := public.tri_ecarter_mal_notes(array[t, u], 7, (j -> 'mal_notes' ->> 'total')::integer, j -> 'mal_notes' ->> 'empreinte');
  insert into public.offer_drafts (id, project_id, company_id, kind, status, content) values
    ('00000000-0000-4000-8000-0000000d80d2', '00000000-0000-4000-8000-0000000d8001', u, 'offre', 'ignore', '{"cover_letter": "[Essai]"}');
  update public.offer_drafts set status = 'brouillon' where id = '00000000-0000-4000-8000-0000000d80d2';
  perform public.offre_deposer('00000000-0000-4000-8000-0000000d80d2', 'simap');
  r := public.tri_annuler_gestes(array(select jsonb_array_elements_text(e -> 'gestes')::uuid));
  assert (r ->> 'gestes_annules')::integer = 2 and (r ->> 'deja')::integer = 1, format('déposée : %s', r);
  assert (select l.decision || '/' || l.origine from public.project_company_triage l
          where l.project_id = '00000000-0000-4000-8000-0000000d8001' and l.company_id = u) = 'garder/depot', 'le dépôt reste';
end;
$$;
-- Un refus qui arrête tout : une ligne du geste que l'annulation ne doit pas défaire (ici, un dépôt écrit sans passer par
-- « Offre déposée », sur la ligne encore au geste) : 55000, rien n'est défait pour aucune entreprise.
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000d8a0';
  u constant uuid := '00000000-0000-4000-8000-00000000d8b0';
  j jsonb := public.tour_du_jour(array[t, u], 7, 0);
  e jsonb;
begin
  e := public.tri_ecarter_mal_notes(array[t, u], 7, (j -> 'mal_notes' ->> 'total')::integer, j -> 'mal_notes' ->> 'empreinte');
  create temporary table gestes_arret on commit drop as select jsonb_array_elements_text(e -> 'gestes')::uuid as geste, (e ->> 'paires')::integer as paires;
end;
$$;
reset role;
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, depose_le, depose_par) values
  ('00000000-0000-4000-8000-0000000d80d3', '00000000-0000-4000-8000-0000000d8002', '00000000-0000-4000-8000-00000000d8a0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai]"}', now(), 'simap');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c10000-0000-4000-8000-00000000d801","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert exists (select 1 from public.project_company_triage l where l.geste in (select g.geste from gestes_arret g)
                 and l.project_id = '00000000-0000-4000-8000-0000000d8002' and l.company_id = '00000000-0000-4000-8000-00000000d8a0'), 'X2 de T dans l''écart';
  begin
    perform public.tri_annuler_gestes(array(select g.geste from gestes_arret g));
    assert false, 'refus attendu';
  exception when sqlstate 'PGRST' then
    assert (sqlerrm::jsonb ->> 'code') = '55000', sqlerrm;
  end;
  assert (select count(*) from public.project_company_triage l where l.geste in (select g.geste from gestes_arret g) and l.decision = 'ecarter')
       = (select max(g.paires) from gestes_arret g), 'rien n''est défait';
end; $$;

-- 3. Qui a déposé : plus dans les listes de chantiers_page ; dans les lignes du tour (bons et carte groupée).
do $$
declare
  t constant uuid := '00000000-0000-4000-8000-00000000d8a0';
begin
  assert not exists (select 1 from jsonb_array_elements(public.chantiers_page(null, 'a_trier', 100, 0, null, null, false) -> 'lignes') l
                     where l ? 'deposant' or l ? 'deposant_qualite'), 'a_trier sans deposant';
  assert not exists (select 1 from jsonb_array_elements(public.chantiers_page(null, null, 100, 0, null, null, false) -> 'lignes') l
                     where l ? 'deposant' or l ? 'deposant_qualite'), 'toutes les listes sans deposant';
  assert (select bool_and(l ? 'deposant' and l ? 'deposant_qualite') from jsonb_array_elements(public.tour_du_jour(array[t], 7, 12, 0, 12) -> 'lignes') l), 'bons';
  assert (select bool_and(l ? 'deposant' and l ? 'deposant_qualite') from jsonb_array_elements(public.tour_du_jour(array[t], 7, 1, 0, 12) -> 'mal_notes' -> 'lignes') l),
    'carte groupée';
  assert public.deposant_du_projet(gen_random_uuid()) = '{"deposant": null, "deposant_qualite": null}'::jsonb, 'projet inconnu';
end;
$$;

-- Droits : anon ne lit pas deposant_du_projet ; un compte hors de l'équipe n'annule rien.
reset role;
set local role anon;
do $$ begin
  begin perform public.deposant_du_projet(gen_random_uuid()); assert false, 'anon'; exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c10000-0000-4000-8000-00000000d8ff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  begin perform public.tri_annuler_gestes(array[gen_random_uuid()]); assert false, 'hors équipe'; exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'tour_relecture : tous les essais passent'
