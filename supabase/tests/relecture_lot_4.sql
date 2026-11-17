-- Essais de la migration 20261117340000 (corrections de la relecture finale du lot 4) sur la base locale, sans rien y
-- laisser : transaction annulée. Deux entreprises, un membre, des chantiers, lettres, offres, séries et chiffrages
-- « [Essai] ». Dates de Zurich (indépendant de l'heure).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/relecture_lot_4.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
-- 20261117400000 : un refus 55000 / P0002 lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent
-- (pour toute autre erreur, elles rendent le SQLSTATE et le message d'origine).
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;

create temp table t_ctx on commit drop as select (now() at time zone 'Europe/Zurich')::date as jz;
grant select on t_ctx to authenticated, service_role;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5ae0000-0000-4000-8000-00000000f801', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relecture-l4@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000f801';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f8a0', '[Essai] Relecture A', '[Essai] A', '{9991}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000f8b0', '[Essai] Relecture B', '[Essai] B', '{9991}', '{VD}', true);
-- E1 : enquête (lettres) ; O1 : appel d'offres (offres de A et de B, séries).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select x.id::uuid, x.src, '[Essai] relecture l4 ' || x.n, x.k, 'VD', 'Nyon', '[Essai] relecture l4 ' || x.n,
  case when x.k = 'enquete' then t.jz + 20 end, case when x.k = 'appel_offres' then now() + interval '20 days' end
from t_ctx t, (values ('00000000-0000-4000-8000-00000000f811', 'vd_camac', 'enquete', 'E1'),
                      ('00000000-0000-4000-8000-00000000f812', 'simap', 'appel_offres', 'O1')) x(id, src, k, n);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, c.id, 'garder', gen_random_uuid(), 'entreprise'
from public.projects p cross join public.companies c
where p.source_ref like '[Essai] relecture l4 %' and c.id in ('00000000-0000-4000-8000-00000000f8a0', '00000000-0000-4000-8000-00000000f8b0');
-- L1 : lettre par la poste, prête ; L2 : par e-mail, prête ; L3 : par la poste, partie, avec une deuxième lettre.
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_civilite, recipient_name,
  recipient_address, recipient_email, created_at, updated_at)
select x.id::uuid, '00000000-0000-4000-8000-00000000f811', x.c::uuid, 'prise_de_contact', 'pret', x.ch, '{"cover_letter": "[Essai] Lettre.", "email_subject": "[Essai]", "email_body": "[Essai]"}',
  'madame', '[Essai] Mme Dupont', '[Essai] Rue du Lac 1, 1260 Nyon', case when x.ch = 'email' then 'essai@exemple.invalid' end,
  now() - interval '3 days', now() - interval '3 days'
from (values ('00000000-0000-4000-8000-00000000f8d1', '00000000-0000-4000-8000-00000000f8a0', 'courrier'),
             ('00000000-0000-4000-8000-00000000f8d2', '00000000-0000-4000-8000-00000000f8b0', 'email')) x(id, c, ch);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select '00000000-0000-4000-8000-00000000f813', 'vd_camac', '[Essai] relecture l4 E3', 'enquete', 'VD', 'Nyon', '[Essai] relecture l4 E3', jz + 20 from t_ctx;
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_name, recipient_address,
  sent_at, sent_via, outcome, next_action_on)
select '00000000-0000-4000-8000-00000000f8d3', '00000000-0000-4000-8000-00000000f813', '00000000-0000-4000-8000-00000000f8a0', 'prise_de_contact',
  'envoye', 'courrier', '{"cover_letter": "[Essai] Lettre."}', '[Essai] M. Martin', '[Essai] Rue 2, 1260 Nyon', now() - interval '14 days', 'courrier',
  'en_attente', jz from t_ctx;

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return pg_temp.code_de(sqlstate, sqlerrm) || ' ' || pg_temp.message_de(sqlstate, sqlerrm);
end;
$f$;
create function pg_temp.lettre(i uuid) returns public.offer_drafts language sql security definer as $f$
  select * from public.offer_drafts where id = i
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- 1, 7. La lettre partie : sa date et sa mise en page.
do $$
declare
  l1 constant uuid := '00000000-0000-4000-8000-00000000f8d1';
  l2 constant uuid := '00000000-0000-4000-8000-00000000f8d2';
  j jsonb;
  d public.offer_drafts;
  avant timestamptz;
begin
  avant := (pg_temp.lettre(l1)).updated_at;
  j := public.lettre_imprimee(l1);
  d := pg_temp.lettre(l1);
  assert d.lettre_imprimee_le = now() and (j ->> 'date_lettre')::date = (select jz from t_ctx), format('imprimée : %s', j);
  assert d.updated_at = avant, 'une impression ne rend pas la lettre touchée';
  assert pg_temp.erreur($q$update public.offer_drafts set lettre_imprimee_le = now() - interval '1 day' where id = '00000000-0000-4000-8000-00000000f8d1'$q$) like '42501%', 'pas d''impression à la main';
  assert pg_temp.erreur($q$select public.lettre_imprimee('00000000-0000-4000-8000-00000000f8d2')$q$) = '55000 Cette lettre ne part pas par la poste.', 'e-mail : pas d''impression';
  assert pg_temp.erreur($q$select public.lettre_imprimee('00000000-0000-4000-8000-00000000f8ff')$q$) like 'P0002%', 'introuvable';
  -- Avant le départ : la date de départ ne s'écrit pas à la main.
  update public.offer_drafts set depart_date_lettre = '2020-01-01' where id = l1;
  assert (pg_temp.lettre(l1)).depart_date_lettre is null, 'pas de date de départ avant le départ';
end;
$$;
-- Imprimée il y a deux jours (le 5), notée postée aujourd'hui (le 7) : la lettre est datée du 5.
reset role;
update public.offer_drafts set lettre_imprimee_le = now() - interval '2 days' where id = '00000000-0000-4000-8000-00000000f8d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null
do $$
declare
  l1 constant uuid := '00000000-0000-4000-8000-00000000f8d1';
  l2 constant uuid := '00000000-0000-4000-8000-00000000f8d2';
  d public.offer_drafts;
  j jsonb;
begin
  -- « Oui, postée » (comme noterPostee) : le départ et les formules dans la même écriture.
  update public.offer_drafts set status = 'envoye', sent_at = now(), sent_via = 'courrier', outcome = 'en_attente',
    depart_appel = 'Madame Dupont,', depart_politesse = 'Veuillez agréer, Madame, nos salutations distinguées.'
  where id = l1;
  d := pg_temp.lettre(l1);
  assert d.depart_date_lettre = ((now() - interval '2 days') at time zone 'Europe/Zurich')::date, format('datée de l''impression : %s', d.depart_date_lettre);
  assert d.depart_appel = 'Madame Dupont,' and d.depart_politesse like 'Veuillez agréer, Madame%', 'formules gardées';
  -- Partie : elles ne changent plus ; la réimpression rend la date figée.
  assert pg_temp.erreur($q$update public.offer_drafts set depart_appel = 'Madame, Monsieur,' where id = '00000000-0000-4000-8000-00000000f8d1'$q$)
         = '55000 Cette lettre est partie : sa mise en page et sa date ne changent plus.', 'formule figée';
  assert pg_temp.erreur($q$update public.offer_drafts set depart_date_lettre = depart_date_lettre + 1 where id = '00000000-0000-4000-8000-00000000f8d1'$q$) like '55000%', 'date figée';
  update public.offer_drafts set outcome_note = '[Essai] note' where id = l1;
  assert (pg_temp.lettre(l1)).depart_appel = 'Madame Dupont,', 'le reste de la ligne s''écrit toujours';
  j := public.lettre_imprimee(l1);
  assert (j ->> 'date_lettre')::date = d.depart_date_lettre and (pg_temp.lettre(l1)).lettre_imprimee_le = d.lettre_imprimee_le, 'réimpression : rien ne change';
  -- Par e-mail : la date du départ.
  update public.offer_drafts set status = 'envoye', sent_at = now(), sent_via = 'app', outcome = 'en_attente' where id = l2;
  assert (pg_temp.lettre(l2)).depart_date_lettre = (select jz from t_ctx) and (pg_temp.lettre(l2)).depart_appel is null, 'e-mail : date du départ, formules non passées';
end;
$$;
-- Même la clé de service ne change pas une lettre partie.
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$update public.offer_drafts set depart_politesse = 'x' where id = '00000000-0000-4000-8000-00000000f8d1'$q$) like '55000%', 'serveur : figée';
end;
$$;
reset role;

-- =====================================================================================================================
-- 2, 3. La deuxième lettre : imprimée avant « postée », jamais pour un suivi terminé.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null
do $$
declare
  l3 constant uuid := '00000000-0000-4000-8000-00000000f8d3';
  rid uuid;
  j jsonb;
  r record;
begin
  rid := (public.relance_postale_preparer(l3, '[Essai] Nous vous avons écrit, sans réponse.') ->> 'id')::uuid;
  -- La deuxième lettre : numéro 2 ; la dernière lettre partie, la première (partie il y a 14 jours).
  assert (select x.relance_postale_numero = 2 and x.derniere_lettre_le = ((now() - interval '14 days') at time zone 'Europe/Zurich')::date
          from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000f8a0'::uuid]) x where x.relance_postale_id = rid),
    'deuxième lettre : numéro 2, date de la première';
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L)', rid))
         = '55000 Imprimez-la d''abord : le texte a changé depuis l''impression.', 'jamais imprimée : refusé';
  j := public.relance_postale_imprimee(rid, 'Monsieur Martin,', 'Veuillez agréer, Monsieur, nos salutations.');
  assert j ->> 'formule_appel' = 'Monsieur Martin,' and j ->> 'imprimee_le' is not null, format('imprimée : %s', j);
  -- Corrigée après l'impression : « postée » refusé ; réimprimée : accepté.
  perform public.relance_postale_modifier(rid, '{"texte": "[Essai] Nous vous avons écrit le 3, sans réponse."}');
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L)', rid)) like '55000 Imprimez-la d''abord%', 'texte changé : refusé';
  j := public.relance_postale_imprimee(rid);
  assert j ->> 'formule_appel' = 'Monsieur Martin,', 'formules gardées d''une impression à l''autre';
  j := public.relance_postale_postee(rid);
  select * into r from public.relances_postales where id = rid;
  assert r.statut = 'postee' and r.texte like '%le 3%' and r.formule_appel = 'Monsieur Martin,', 'postée telle qu''imprimée';
  assert pg_temp.erreur(format('select public.relance_postale_imprimee(%L, %L)', rid, 'Madame,')) = '', 'réimpression d''une postée : permise';
  assert (select formule_appel from public.relances_postales where id = rid) = 'Monsieur Martin,', 'réimpression : rien ne change';
end;
$$;
-- Suivi terminé : la relance en préparation est annulée d'office ; ni impression, ni « postée », ni correction.
reset role;
update public.offer_drafts set next_action_on = (select jz from t_ctx) where id = '00000000-0000-4000-8000-00000000f8d3';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null
do $$
declare
  l3 constant uuid := '00000000-0000-4000-8000-00000000f8d3';
  rid uuid;
  r record;
begin
  rid := (public.relance_postale_preparer(l3, '[Essai] Troisième lettre.') ->> 'id')::uuid;
  -- La troisième lettre : numéro 3 ; la dernière lettre partie, la deuxième (postée, datée d'aujourd'hui).
  assert (select x.relance_postale_numero = 3 and x.derniere_lettre_le = (select jz from t_ctx)
          from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000f8a0'::uuid]) x where x.relance_postale_id = rid),
    format('troisième lettre : numéro 3, date de la deuxième (%s)', (select row(x.relance_postale_numero, x.derniere_lettre_le)
      from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000f8a0'::uuid]) x where x.relance_postale_id = rid));
  assert not exists (select 1 from public.lettres_et_offres(null) x where x.relance_postale_id is null and (x.relance_postale_numero is not null or x.derniere_lettre_le is not null)),
    'hors relance par la poste : nulles';
  perform public.relance_postale_imprimee(rid);
  -- Un appel de relance « pas intéressé » : suivi perdu.
  update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now() where id = l3;
  select * into r from public.relances_postales where id = rid;
  assert r.statut = 'annulee' and r.annulee_raison = 'suivi_termine' and r.annulee_le = now(), format('annulée d''office : %s', r.statut);
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L)', rid)) = '55000 Cette relance est annulée : le suivi de la lettre est terminé.', 'annulée : pas postée';
  assert pg_temp.erreur(format('select public.relance_postale_imprimee(%L)', rid)) like '55000 Cette relance est annulée%', 'annulée : pas imprimée';
  assert pg_temp.erreur(format('select public.relance_postale_modifier(%L, %L)', rid, '{"texte": "x"}')) like '55000 Cette relance est annulée%', 'annulée : figée';
  assert pg_temp.erreur(format('select public.relance_postale_preparer(%L, %L)', l3, '[Essai] x')) like '55000 Le suivi de cette lettre est terminé%', 'perdu : pas de nouvelle';
  assert not exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000f8a0'::uuid]) x where x.relance_postale_id = rid), 'annulée : sort des familles';
  -- Le suivi rouvert : une nouvelle relance (rang suivant).
  update public.offer_drafts set outcome = 'en_attente' where id = l3;
  assert (public.relance_postale_preparer(l3, '[Essai] Quatrième lettre.') ->> 'rang')::int = 3, 'rouvert : rang 3';
end;
$$;
-- Un suivi terminé sans passer par le déclencheur (écriture des migrations) : les deux fonctions refusent quand même.
reset role;
alter table public.offer_drafts disable trigger offer_drafts_relance_annulee;
update public.offer_drafts set outcome = 'gagne' where id = '00000000-0000-4000-8000-00000000f8d3';
alter table public.offer_drafts enable trigger offer_drafts_relance_annulee;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null
do $$
declare
  rid uuid := (select id from public.relances_postales where draft_id = '00000000-0000-4000-8000-00000000f8d3' and statut = 'preparation');
begin
  assert pg_temp.erreur(format('select public.relance_postale_imprimee(%L)', rid)) = '55000 Le suivi de cette lettre est terminé : pas de relance.', 'gagnée : pas imprimée';
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L)', rid)) = '55000 Le suivi de cette lettre est terminé : pas de relance.', 'gagnée : pas postée';
end;
$$;

-- =====================================================================================================================
-- 4. Une relance postée ne disparaît pas ; la cascade du chantier passe.
do $$
declare
  n integer;
begin
  assert pg_temp.erreur($q$delete from public.offer_drafts where id = '00000000-0000-4000-8000-00000000f8d3'$q$)
         = '55000 Cette lettre porte une deuxième lettre postée : elle ne se supprime pas.', 'membre : lettre gardée';
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
begin
  assert pg_temp.erreur($q$delete from public.relances_postales where statut = 'postee' and draft_id = '00000000-0000-4000-8000-00000000f8d3'$q$)
         = '55000 Cette relance est postée : elle ne se supprime pas.', 'serveur : relance postée gardée';
  assert pg_temp.erreur($q$delete from public.offer_drafts where id = '00000000-0000-4000-8000-00000000f8d3'$q$) like '55000 Cette lettre porte%', 'serveur : lettre gardée';
  -- Une relance en préparation se supprime toujours.
  assert pg_temp.erreur($q$delete from public.relances_postales where statut = 'preparation' and draft_id = '00000000-0000-4000-8000-00000000f8d3'$q$) = '', 'préparation : supprimée';
end;
$$;
reset role;
do $$
begin
  -- Le chantier supprimé emporte la lettre et ses relances, postées comprises.
  delete from public.projects where id = '00000000-0000-4000-8000-00000000f813';
  assert not exists (select 1 from public.offer_drafts where id = '00000000-0000-4000-8000-00000000f8d3'), 'cascade : lettre partie';
  assert not exists (select 1 from public.relances_postales where draft_id = '00000000-0000-4000-8000-00000000f8d3'), 'cascade : relances parties';
end;
$$;

-- =====================================================================================================================
-- 5, 6. Le bordereau périmé ; une série ajoutée depuis l'offre de A ne concerne qu'elle.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content)
select x.id::uuid, '00000000-0000-4000-8000-00000000f812', x.c::uuid, 'offre', 'brouillon', '{"cover_letter": "[Essai]"}'
from (values ('00000000-0000-4000-8000-00000000f8e1', '00000000-0000-4000-8000-00000000f8a0'),
             ('00000000-0000-4000-8000-00000000f8e2', '00000000-0000-4000-8000-00000000f8b0')) x(id, c);
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-00000000f8f1', '00000000-0000-4000-8000-00000000f812', 'dossier-series/00000000-0000-4000-8000-00000000f812/a/[Essai] S1.xlsx',
   '[Essai] S1.xlsx', repeat('1', 64), 1, 'xlsx', true, true, now() - interval '3 days');
insert into public.estimates (id, project_id, company_id, status, file_name, positions, serie_id, source_empreinte, lecture, source)
select x.id::uuid, '00000000-0000-4000-8000-00000000f812', x.c::uuid, 'done', '[Essai] S1.xlsx', '[{"designation": "[Essai] poste", "unit_price": 10}]',
  '00000000-0000-4000-8000-00000000f8f1', repeat('1', 64), '{"version": 1, "lue_le": "2026-11-16T08:00:00Z"}', 'dossier'
from (values ('00000000-0000-4000-8000-00000000f8c1', '00000000-0000-4000-8000-00000000f8a0'),
             ('00000000-0000-4000-8000-00000000f8c2', '00000000-0000-4000-8000-00000000f8b0')) x(id, c);
create function pg_temp.bordereau(c uuid) returns text language sql as $f$
  select x.bordereau || coalesce(' / ' || x.bordereau_raison, '') || coalesce(' / perime=' || x.bordereau_telecharge_perime, '')
  from public.lettres_et_offres(array[c]) x where x.kind = 'offre' and x.project_id = '00000000-0000-4000-8000-00000000f812'
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f8a0';
  b constant uuid := '00000000-0000-4000-8000-00000000f8b0';
  ea constant uuid := '00000000-0000-4000-8000-00000000f8c1';
  v integer;
  j jsonb;
begin
  assert pg_temp.bordereau(a) = 'chiffre' and pg_temp.bordereau(b) = 'chiffre', format('au départ : %s / %s', pg_temp.bordereau(a), pg_temp.bordereau(b));
  -- 5. La version : +1 à un changement de prix, pas à la trace du téléchargement.
  v := (select version from public.estimates where id = ea);
  j := public.bordereau_telecharge(ea, 1);
  assert (j ->> 'version')::int = v and not (j ->> 'perime')::boolean and (select version from public.estimates where id = ea) = v, 'téléchargé : même version';
  assert pg_temp.bordereau(a) = 'chiffre / perime=false', format('à jour : %s', pg_temp.bordereau(a));
  update public.estimates set positions = '[{"designation": "[Essai] poste", "unit_price": 11}]', version = 99 where id = ea;
  assert (select version from public.estimates where id = ea) = v + 1, 'un prix gardé : +1 (pas à la main)';
  assert pg_temp.bordereau(a) = 'chiffre / perime=true', format('périmé : %s', pg_temp.bordereau(a));
  -- La course : le fichier fabriqué depuis la version d'avant, noté après le changement : dit périmé.
  j := public.bordereau_telecharge(ea, 1, v);
  assert (j ->> 'perime')::boolean and (select bordereau_telecharge_version from public.estimates where id = ea) = v, 'version d''avant : périmé';
  j := public.bordereau_telecharge(ea, 1, v + 50);
  assert (j ->> 'version')::int = v + 1 and not (j ->> 'perime')::boolean, 'version à venir : ramenée à la version en place';
  assert pg_temp.erreur(format('select public.bordereau_telecharge(%L, 1, 0)', ea)) like '22023%', 'version 0 : refusée';
  assert pg_temp.erreur(format('update public.estimates set bordereau_telecharge_version = 1 where id = %L', ea)) like '42501%', 'pas de version à la main';
  -- L'ancien appel (deux paramètres) marche toujours.
  assert (public.bordereau_telecharge(p_estimate => ea, p_prix => 2) ->> 'prix')::int = 2, 'appel d''avant';
end;
$$;
-- 6. A ajoute une série depuis son offre : plus récente pour A seulement.
reset role;
insert into public.dossier_series (id, project_id, company_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-00000000f8f2', '00000000-0000-4000-8000-00000000f812', '00000000-0000-4000-8000-00000000f8a0',
   'dossier-series/00000000-0000-4000-8000-00000000f812/b/[Essai] S2 de A.xlsx', '[Essai] S2 de A.xlsx', repeat('2', 64), 1, 'xlsx', true, true, now());
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f8a0';
  b constant uuid := '00000000-0000-4000-8000-00000000f8b0';
begin
  assert pg_temp.bordereau(a) like 'a_choisir / Une série de prix plus récente est arrivée%', format('A : %s', pg_temp.bordereau(a));
  assert pg_temp.bordereau(b) = 'chiffre', format('B ne la voit pas : %s', pg_temp.bordereau(b));
  assert pg_temp.erreur($q$select public.serie_choisir('00000000-0000-4000-8000-00000000f812', '00000000-0000-4000-8000-00000000f8b0', '00000000-0000-4000-8000-00000000f8f2')$q$)
         = 'P0002 série introuvable pour ce chantier', 'B ne la choisit pas';
  assert (public.serie_choisir('00000000-0000-4000-8000-00000000f812', a, '00000000-0000-4000-8000-00000000f8f2') ->> 'serie')::uuid = '00000000-0000-4000-8000-00000000f8f2', 'A la choisit';
end;
$$;
-- Une série du dossier du chantier (sans entreprise) reste pour toutes.
reset role;
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-00000000f8f3', '00000000-0000-4000-8000-00000000f812', 'dossier-series/00000000-0000-4000-8000-00000000f812/c/[Essai] S3.xlsx',
   '[Essai] S3.xlsx', repeat('3', 64), 1, 'xlsx', true, true, now() + interval '1 minute');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f801","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert pg_temp.bordereau('00000000-0000-4000-8000-00000000f8b0') like 'a_choisir / Une série de prix plus récente%', 'série du dossier : B la voit';
end;
$$;
reset role;

-- Droits.
do $$
begin
  assert not has_function_privilege('anon', 'public.lettre_imprimee(uuid)', 'execute'), 'anon : lettre_imprimee';
  assert not has_function_privilege('anon', 'public.bordereau_telecharge(uuid, integer, integer)', 'execute'), 'anon : bordereau';
  assert not has_function_privilege('anon', 'public.relance_postale_imprimee(uuid, text, text)', 'execute'), 'anon : impression';
  assert to_regprocedure('public.relance_postale_imprimee(uuid)') is null and to_regprocedure('public.bordereau_telecharge(uuid, integer)') is null,
    'anciennes signatures retirées';
  assert not has_function_privilege('authenticated', 'public.offer_drafts_depart_garde()', 'execute')
    and not has_function_privilege('authenticated', 'public.offer_drafts_relance_annulee()', 'execute'), 'déclencheurs fermés';
end;
$$;

select 'relecture du lot 4 : tous les essais passent' as resultat;
rollback;
