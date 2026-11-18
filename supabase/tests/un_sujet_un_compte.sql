-- Essais de la migration 20261117550000, partie 5 (un sujet, un seul compte) sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprises, compte, chantiers, lettres, offres et relances « [Essai] » (code 9957), plus les lignes
-- réelles de la base locale (comparées, jamais à une valeur fixe).
--
-- Une lettre à date de relance arrivée n'est plus un « suivi » de day_gestures : la famille « à relancer » la dit, une fois
-- (pastille : day_counts.lettres_a_relancer ; g_suivi ne compte que les devis). Les lettres « suivies » hors de cette famille
-- ont leur ligne ailleurs (est-elle partie ?, à imprimer, la liste des chantiers). Une offre gardée (offre_gardee) ne sort
-- plus pour un chantier dont l'offre est déposée ; une offre seulement commencée la garde (voir 12).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/un_sujet_un_compte.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ca0000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-un-compte@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ca0000-0000-4000-8000-00000000f001';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f0a0', '[Essai] Un compte', '[Essai] UC', '{9957}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000f0b0', '[Essai] Un compte, désactivée', '[Essai] UD', '{9957}', '{VD}', true);

-- Lettres envoyées, date de relance arrivée (hier) : 1 la règle commune · 2 chantier écarté pour l'entreprise · 3 envoi pas
-- encore confirmé · 4 relance « Envoi en cours » · 5 relance par la poste en préparation, pas prête · 6 prête · 7 entreprise
-- désactivée · 8 chantier gardé.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-00000000f0' || lpad(n::text, 2, '0'))::uuid, 'vd_camac', '[Essai] un compte ' || n, 'enquete', 'VD', 'Nyon',
  '[Essai] un compte ' || n, (now() at time zone 'Europe/Zurich')::date + 10
from generate_series(1, 8) n;
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_email, recipient_name, recipient_address,
  sent_at, sent_via, next_action_on, send_error)
select ('00000000-0000-4000-8000-0000000f00' || lpad(n::text, 2, '0'))::uuid, ('00000000-0000-4000-8000-00000000f0' || lpad(n::text, 2, '0'))::uuid,
  case when n = 7 then '00000000-0000-4000-8000-00000000f0b0'::uuid else '00000000-0000-4000-8000-00000000f0a0' end,
  'prise_de_contact', 'envoye', case when n in (5, 6) then 'courrier' else 'email' end,
  '{"email_subject": "[Essai]", "email_body": "[Essai]", "cover_letter": "[Essai]"}', 'client@exemple.local', '[Essai] Client', '[Essai] Rue 1, 1260 Nyon',
  now() - interval '12 days', case when n in (5, 6) then 'courrier' else 'app' end, (now() at time zone 'Europe/Zurich')::date - 1,
  case when n = 3 then 'Envoi en cours' end
from generate_series(1, 8) n;
insert into public.project_company_triage (project_id, company_id, decision, reason, geste, origine) values
  ('00000000-0000-4000-8000-00000000f002', '00000000-0000-4000-8000-00000000f0a0', 'ecarter', 'autre', gen_random_uuid(), 'entreprise'),
  ('00000000-0000-4000-8000-00000000f008', '00000000-0000-4000-8000-00000000f0a0', 'garder', null, gen_random_uuid(), 'entreprise');
insert into public.follow_ups (draft_id, reason, status, subject, body, recipient_email, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000f0004', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', 'client@exemple.local', now(), 'Envoi en cours');
insert into public.relances_postales (draft_id, rang, texte, recipient_name, recipient_address) values
  ('00000000-0000-4000-8000-0000000f0005', 1, '[Essai] Madame, [à compléter]', '[Essai] Client', '[Essai] Rue 1, 1260 Nyon'),
  ('00000000-0000-4000-8000-0000000f0006', 1, '[Essai] Madame, nous revenons vers vous.', '[Essai] Client', '[Essai] Rue 1, 1260 Nyon');
update public.companies set is_active = false where id = '00000000-0000-4000-8000-00000000f0b0';

-- Où chaque lettre d'essai se dit : ses gestes, ses familles, sa ligne de la liste des chantiers.
create function pg_temp.ou(p_draft uuid) returns text language sql stable as $f$
  select coalesce((select string_agg(g.kind, ',') from public.day_gestures((now() at time zone 'Europe/Zurich')::date) g where g.id = p_draft), '-')
    || ' / ' || coalesce((select string_agg(x.famille || coalesce(':' || coalesce(x.relance_sorte, x.partie_sorte), ''), ',')
                          from public.lettres_et_offres(null) x where x.draft_id = p_draft), '-')
    || ' / ' || coalesce((select string_agg(coalesce(r.blocage, '-') || ':' || coalesce(array_to_string(r.listes, ','), ''), ';')
                          from public.offer_drafts d join public.chantiers_rail(array[d.company_id]) r on r.project_id = d.project_id
                          where d.id = p_draft), '-')
$f$;
create function pg_temp.verifier(qui text) returns void language plpgsql as $f$
declare
  t constant date := (now() at time zone 'Europe/Zurich')::date;
  a constant uuid := '00000000-0000-4000-8000-00000000f0a0';
  c jsonb;
  x record;
begin
  -- Plus aucun « suivi » de lettre ou d'offre, dans toute la base ; g_suivi = les suivis de devis.
  assert not exists (select 1 from public.day_gestures(t) g where g.kind = 'suivi' and g.ref <> 'devis'), qui || ' : un suivi de lettre';
  c := public.day_counts(t, a);
  assert (public.day_counts(t) ->> 'g_suivi')::int = (select count(*) from public.day_gestures(t) g where g.kind = 'suivi' and g.ref = 'devis')
     and (c ->> 'g_suivi')::int = (select count(*) from public.day_gestures(t, a) g where g.kind = 'suivi' and g.ref = 'devis')
     and (c -> 'toutes' ->> 'g_suivi')::int = (public.day_counts(t) ->> 'g_suivi')::int, qui || ' : g_suivi, les devis seuls';
  -- La lettre à date arrivée (1, 8) : une fois, dans « à relancer » ; day_counts.lettres_a_relancer = la famille, pour
  -- l'entreprise et pour toutes.
  assert (c ->> 'lettres_a_relancer')::int = (select count(*) from public.lettres_et_offres(array[a]) l where l.famille = 'a_relancer')
     and (public.day_counts(t) ->> 'lettres_a_relancer')::int = (select count(*) from public.lettres_et_offres(null) l where l.famille = 'a_relancer'),
    qui || ' : lettres_a_relancer = la famille';
  -- Chaque lettre d'essai, à un seul endroit du compte du jour (aucune n'est à la fois un geste et dans une famille).
  for x in select d.id from public.offer_drafts d where d.id::text like '00000000-0000-4000-8000-0000000f00%' loop
    assert not (exists (select 1 from public.day_gestures(t) g where g.id = x.id)
                and exists (select 1 from public.lettres_et_offres(null) l where l.draft_id = x.id)), format('%s : %s compté deux fois', qui, x.id);
  end loop;
  -- Aucun chantier, dans toute la base, à la fois « offre gardée » et une offre déposée (« Signé », « à relancer »).
  assert not exists (select 1 from public.day_gestures(t) g where g.kind = 'offre_gardee'
                     and exists (select 1 from public.offer_drafts d where d.project_id = g.project_id and d.kind = 'offre' and d.depose_le is not null)),
    qui || ' : une offre gardée et une offre déposée';
  assert not exists (select 1 from public.day_gestures(t) g where g.kind = 'offre_gardee'
                     and exists (select 1 from public.day_gestures(t) s where s.kind = 'signe' and s.project_id = g.project_id)),
    qui || ' : une offre gardée et un « Signé »';
  assert not exists (select 1 from public.day_gestures(t) g where g.kind = 'offre_gardee'
                     and exists (select 1 from public.lettres_et_offres(null) l where l.project_id = g.project_id and l.famille = 'a_relancer')),
    qui || ' : une offre gardée et « à relancer »';
end;
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ca0000-0000-4000-8000-00000000f001","role":"authenticated"}', true) \g /dev/null
do $$
begin
  -- Où chacune se dit (geste / familles / liste des chantiers) : 1 et 8 dans « à relancer » et « Relances » ; 2 (écarté) dans
  -- rien (la liste des chantiers ne le relance plus) ; 3 et 4 dans « Est-elle partie ? » ; 5 dans « à relancer » (relance par la poste) ; 6 dans
  -- « à imprimer » ; 7 (désactivée) : seulement sa ligne de la liste, sans rien à faire.
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0001') = '- / a_relancer:relance / relance_due:relances,contacte', pg_temp.ou('00000000-0000-4000-8000-0000000f0001');
  -- 20261117550000 : la lettre d'un chantier écarté ne se dit plus « Relance due » dans la liste des chantiers (la base refuse
  -- sa relance) : plus rien à faire nulle part.
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0002') = '- / - / -:contacte', pg_temp.ou('00000000-0000-4000-8000-0000000f0002');
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0003') = '- / est_elle_partie:lettre / -:garde', pg_temp.ou('00000000-0000-4000-8000-0000000f0003');
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0004') = '- / est_elle_partie:relance / -:contacte', pg_temp.ou('00000000-0000-4000-8000-0000000f0004');
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0005') = '- / a_relancer:relance_postale / relance_due:relances,contacte', pg_temp.ou('00000000-0000-4000-8000-0000000f0005');
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0006') = '- / lettres_a_imprimer:relance_postale / relance_due:relances,contacte', pg_temp.ou('00000000-0000-4000-8000-0000000f0006');
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0007') = '- / - / -:contacte', pg_temp.ou('00000000-0000-4000-8000-0000000f0007');
  assert pg_temp.ou('00000000-0000-4000-8000-0000000f0008') = '- / a_relancer:relance / relance_due:relances,contacte', pg_temp.ou('00000000-0000-4000-8000-0000000f0008');
  -- lettres_et_offres_comptes (lue par l'équipe) = la famille ; pour l'entreprise : 1, 5 et 8.
  assert (select k.nombre from public.lettres_et_offres_comptes(array['00000000-0000-4000-8000-00000000f0a0'::uuid]) k where k.famille = 'a_relancer') = 3,
    'comptes : 3 à relancer';
  assert (public.day_counts((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000000f0a0') ->> 'lettres_a_relancer')::int = 3,
    'day_counts : 3 à relancer';
end;
$$;
select pg_temp.verifier('équipe') \g /dev/null
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
select pg_temp.verifier('clé de service') \g /dev/null
do $$ begin
  assert (select k.nombre from public.lettres_et_offres_comptes(array['00000000-0000-4000-8000-00000000f0a0'::uuid]) k where k.famille = 'a_relancer') = 3
     and (public.day_counts((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000000f0a0') ->> 'lettres_a_relancer')::int = 3,
    'clé de service : 3 à relancer';
end; $$;
reset role;

-- 9. Un message commun pour A et C, signé par A, date de relance arrivée : la relance est celle de la lettre signataire, elle
-- se dit chez A et une fois dans « toutes », partout pareil (« Vos lettres et offres », les comptes, day_counts, la liste des
-- chantiers) ; chez C (membre, choisie seule), nulle part : la liste des chantiers garde le chantier à son étape, sans
-- « Relance due ». Puis C écarte le chantier : rien ne change pour A.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f0c0', '[Essai] Un compte C', '[Essai] UCC', '{9957}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000f009', 'vd_camac', '[Essai] un compte 9', 'enquete', 'VD', 'Nyon', '[Essai] un compte 9', (now() at time zone 'Europe/Zurich')::date + 10);
insert into public.project_contacts (id, project_id, lead_company_id, company_ids, channel, content, status, sent_at) values
  ('00000000-0000-4000-8000-0000000f0e09', '00000000-0000-4000-8000-00000000f009', '00000000-0000-4000-8000-00000000f0a0',
   '{00000000-0000-4000-8000-00000000f0a0,00000000-0000-4000-8000-00000000f0c0}', 'email', '{}', 'envoye', now() - interval '12 days');
insert into public.offer_drafts (id, project_id, company_id, kind, status, contact_id, group_member, sent_at, next_action_on, content, recipient_email) values
  ('00000000-0000-4000-8000-0000000f0009', '00000000-0000-4000-8000-00000000f009', '00000000-0000-4000-8000-00000000f0a0', 'prise_de_contact', 'envoye',
   '00000000-0000-4000-8000-0000000f0e09', false, now() - interval '12 days', (now() at time zone 'Europe/Zurich')::date - 1, '{}', 'client@exemple.local'),
  ('00000000-0000-4000-8000-0000000f0019', '00000000-0000-4000-8000-00000000f009', '00000000-0000-4000-8000-00000000f0c0', 'prise_de_contact', 'envoye',
   '00000000-0000-4000-8000-0000000f0e09', true, now() - interval '12 days', null, '{}', 'client@exemple.local');
create function pg_temp.message(p_ent uuid) returns text language sql stable as $f$
  select coalesce((select string_agg(l.famille, ',') from public.lettres_et_offres(array[p_ent]) l where l.draft_id = '00000000-0000-4000-8000-0000000f0009'), '-')
    || ' / ' || (public.lettres_a_relancer_du_jour(p_ent) ->> 'entreprise')
    || ' / ' || (select k.nombre from public.lettres_et_offres_comptes(array[p_ent]) k where k.famille = 'a_relancer')
    || ' / ' || coalesce((select string_agg(coalesce(r.blocage, '-'), ',') from public.chantiers_rail(array[p_ent]) r
                          where r.project_id = '00000000-0000-4000-8000-00000000f009'), '-')
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ca0000-0000-4000-8000-00000000f001","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f0a0';
  c constant uuid := '00000000-0000-4000-8000-00000000f0c0';
  t constant date := (now() at time zone 'Europe/Zurich')::date;
begin
  -- A (signataire) : « à relancer », ses 4 lettres (1, 5, 8 et le message), « Relance due » ; C (membre) : rien, ni dans la
  -- liste des chantiers.
  assert pg_temp.message(a) = 'a_relancer / 4 / 4 / relance_due', 'A : ' || pg_temp.message(a);
  assert pg_temp.message(c) = '- / 0 / 0 / -', 'C : ' || pg_temp.message(c);
  assert (select r.etape = 'contacte' and not r.relance_a_faire and r.relance_on is null and not ('relances' = any (r.listes))
          from public.chantiers_rail(array[c]) r where r.project_id = '00000000-0000-4000-8000-00000000f009'), 'C : à son étape, sans relance';
  -- « toutes » : une fois, partout.
  assert (select count(*) from public.lettres_et_offres(null) l where l.draft_id = '00000000-0000-4000-8000-0000000f0009') = 1, 'une fois dans toutes';
  assert (select r.blocage = 'relance_due' and r.relance_a_faire from public.chantiers_rail(null) r
          where r.project_id = '00000000-0000-4000-8000-00000000f009'), 'toutes : « Relance due » dans la liste';
  assert (public.day_counts(t, c) ->> 'lettres_a_relancer')::int = 0 and (public.day_counts(t, a) ->> 'lettres_a_relancer')::int = 4,
    'day_counts de A et de C';
  -- Le compteur « Relances » de la liste et la liste elle-même : la même réponse pour C (rien) et pour A.
  assert ((public.chantiers_page(array[c], null, 0, 0) -> 'chiffres') ->> 'relances')::int
       = (public.chantiers_page(array[c], 'relances', 500, 0, null, null, false) ->> 'total')::int
     and not exists (select 1 from jsonb_array_elements(public.chantiers_page(array[c], 'relances', 500, 0, null, null, false) -> 'lignes') x
                     where x ->> 'project_id' = '00000000-0000-4000-8000-00000000f009'), 'C : pas dans « Relances »';
  assert not exists (select 1 from public.day_gestures(t, c) g where g.id in ('00000000-0000-4000-8000-0000000f0009', '00000000-0000-4000-8000-0000000f0019')),
    'aucun geste en plus';
end;
$$;
reset role;
insert into public.project_company_triage (project_id, company_id, decision, reason, geste, origine) values
  ('00000000-0000-4000-8000-00000000f009', '00000000-0000-4000-8000-00000000f0c0', 'ecarter', 'autre', gen_random_uuid(), 'entreprise');
set local role authenticated;
do $$
begin
  assert pg_temp.message('00000000-0000-4000-8000-00000000f0a0') = 'a_relancer / 4 / 4 / relance_due', 'C écarté, A : ' || pg_temp.message('00000000-0000-4000-8000-00000000f0a0');
  assert pg_temp.message('00000000-0000-4000-8000-00000000f0c0') = '- / 0 / 0 / -', 'C écarté, C : ' || pg_temp.message('00000000-0000-4000-8000-00000000f0c0');
  -- Et l'inverse : A (la signataire) écarte le chantier : plus rien, ni pour A, ni pour C, ni dans « toutes ».
end;
$$;
reset role;
insert into public.project_company_triage (project_id, company_id, decision, reason, geste, origine) values
  ('00000000-0000-4000-8000-00000000f009', '00000000-0000-4000-8000-00000000f0a0', 'ecarter', 'autre', gen_random_uuid(), 'entreprise');
set local role authenticated;
do $$
begin
  assert pg_temp.message('00000000-0000-4000-8000-00000000f0a0') = '- / 3 / 3 / -', 'A écarté : ' || pg_temp.message('00000000-0000-4000-8000-00000000f0a0');
  assert not exists (select 1 from public.lettres_et_offres(null) l where l.draft_id = '00000000-0000-4000-8000-0000000f0009'), 'A écarté : toutes';
  assert (select r.blocage is distinct from 'relance_due' from public.chantiers_rail(null) r where r.project_id = '00000000-0000-4000-8000-00000000f009'),
    'A écarté : la liste, toutes';
end;
$$;
select pg_temp.verifier('équipe, message commun') \g /dev/null
reset role;
delete from public.project_company_triage where project_id = '00000000-0000-4000-8000-00000000f009';
delete from public.offer_drafts where project_id = '00000000-0000-4000-8000-00000000f009';
delete from public.project_contacts where project_id = '00000000-0000-4000-8000-00000000f009';

-- Les offres gardées : 11 sans offre (« offre gardée ») · 12 une offre commencée (« offre gardée », et « Offres à préparer » :
-- gardé tel quel, à décider) · 13 déposée puis gagnée (« Signé » seul) · 14 déposée, date de relance arrivée (« à relancer »
-- seul). Les autres entreprises actives
-- sont désactivées le temps de l'essai : le résumé du chantier (project_triage) ne dit « gardé » que si toutes ont décidé.
update public.companies set is_active = false where id <> '00000000-0000-4000-8000-00000000f0a0' and is_active;
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline)
select ('00000000-0000-4000-8000-00000000f0' || n)::uuid, 'simap', '[Essai] un compte ' || n, 'appel_offres', 'VD', 'Nyon', '[Essai] un compte ' || n,
  now() + interval '20 days'
from unnest(array[11, 12, 13, 14]) n;
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email)
select ('00000000-0000-4000-8000-0000000f00' || n)::uuid, ('00000000-0000-4000-8000-00000000f0' || n)::uuid, '00000000-0000-4000-8000-00000000f0a0',
  'offre', 'brouillon', '{"cover_letter": "[Essai] [à compléter]"}', null
from unnest(array[12, 13, 14]) n;
update public.offer_drafts set depose_le = now() - interval '2 days', depose_par = 'simap'
where id in ('00000000-0000-4000-8000-0000000f0013', '00000000-0000-4000-8000-0000000f0014');
update public.offer_drafts set next_action_on = (now() at time zone 'Europe/Zurich')::date - 1 where id = '00000000-0000-4000-8000-0000000f0014';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ca0000-0000-4000-8000-00000000f001","role":"authenticated"}', true) \g /dev/null
select public.tri_decider(('00000000-0000-4000-8000-00000000f0' || n)::uuid, array['00000000-0000-4000-8000-00000000f0a0'::uuid], 'garder')
from unnest(array[11, 12, 13, 14]) n \g /dev/null
reset role;
update public.offer_drafts set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000f0013';
set local role authenticated;
do $$
declare
  t constant date := (now() at time zone 'Europe/Zurich')::date;
  attendu constant text := '11:offre_gardee:- 12:offre_gardee:offres_a_preparer 13:signe:- 14:-:a_relancer';
  vu text;
begin
  select string_agg(right(p.id::text, 2) || ':'
    || coalesce((select string_agg(g.kind, ',') from public.day_gestures(t) g where g.project_id = p.id), '-') || ':'
    || coalesce((select string_agg(l.famille, ',') from public.lettres_et_offres(null) l where l.project_id = p.id), '-'), ' ' order by p.id)
  into vu from public.projects p where p.id::text like '00000000-0000-4000-8000-00000000f01%';
  assert vu = attendu, vu;
end;
$$;
select pg_temp.verifier('équipe, offres gardées') \g /dev/null
reset role;

rollback;

\echo 'un_sujet_un_compte : tous les essais passent'
