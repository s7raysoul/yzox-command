-- Essais de la migration 20261117330000 (la relance par la poste) sur la base locale, sans rien y laisser : transaction
-- annulée. Une entreprise, un membre, des chantiers et des lettres « [Essai] ». Dates de Zurich (indépendant de l'heure).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/relance_postale.sql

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
  ('e5ae0000-0000-4000-8000-00000000f601', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-relance-poste@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000f601';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f6a0', '[Essai] Poste A', '[Essai] A', '{9991}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select x.id::uuid, 'vd_camac', '[Essai] relance poste ' || x.n, 'enquete', 'VD', 'Nyon', '[Essai] relance poste ' || x.n, t.jz + 20
from t_ctx t, (values ('00000000-0000-4000-8000-00000000f611', '1'), ('00000000-0000-4000-8000-00000000f612', '2'),
                      ('00000000-0000-4000-8000-00000000f613', '3'), ('00000000-0000-4000-8000-00000000f614', '4')) x(id, n);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-00000000f6a0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.source_ref like '[Essai] relance poste %';
-- L1 : postée il y a 14 jours, relance due aujourd'hui. L2 : partie par e-mail. L3 : jamais partie (au courrier à poster).
-- L4 : postée, suivi gagné.
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_civilite, recipient_name,
  recipient_address, recipient_email, sent_at, sent_via, outcome, next_action_on)
select x.id::uuid, x.p::uuid, '00000000-0000-4000-8000-00000000f6a0', 'prise_de_contact', x.st, x.ch, '{"cover_letter": "[Essai] Lettre."}',
  'madame', '[Essai] Mme Destinataire', '[Essai] Rue du Lac 1, 1260 Nyon', null,
  case when x.st = 'envoye' then ((now() at time zone 'Europe/Zurich') - interval '14 days') at time zone 'Europe/Zurich' end, x.via, x.res, t.jz
from t_ctx t, (values
  ('00000000-0000-4000-8000-00000000f6d1', '00000000-0000-4000-8000-00000000f611', 'envoye', 'courrier', 'courrier', 'en_attente'),
  ('00000000-0000-4000-8000-00000000f6d2', '00000000-0000-4000-8000-00000000f612', 'envoye', 'email', 'app', 'en_attente'),
  ('00000000-0000-4000-8000-00000000f6d3', '00000000-0000-4000-8000-00000000f613', 'pret', 'courrier', null, null),
  ('00000000-0000-4000-8000-00000000f6d4', '00000000-0000-4000-8000-00000000f614', 'envoye', 'courrier', 'courrier', 'gagne')
) x(id, p, st, ch, via, res);

create function pg_temp.erreur(q text) returns text language plpgsql as $f$
begin
  execute q;
  return '';
exception when others then
  return pg_temp.code_de(sqlstate, sqlerrm) || ' ' || pg_temp.message_de(sqlstate, sqlerrm);
end;
$f$;
create function pg_temp.familles() returns text language sql as $f$
  select coalesce(string_agg(x.famille || ':' || coalesce(x.relance_sorte, '-') || ':' || coalesce(x.partie_sorte, '-')
           || ':' || x.trous || ':' || x.sans_destinataire || ':' || coalesce(x.prete::text, '-')
           || ':' || (x.relance_postale_id is not null), ' | ' order by x.famille), 'aucune')
  from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000f6a0'::uuid]) x
  where x.draft_id = '00000000-0000-4000-8000-00000000f6d1'
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f601","role":"authenticated"}', true) \g /dev/null

-- =====================================================================================================================
-- Préparer : seulement une lettre partie par la poste ; le destinataire copié ; une seule en préparation.
do $$
declare
  l1 constant uuid := '00000000-0000-4000-8000-00000000f6d1';
  j jsonb;
  r record;
begin
  assert pg_temp.familles() = 'a_relancer:relance:-:0:false:-:false', format('avant : %s', pg_temp.familles());
  assert pg_temp.erreur($q$select public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d2', '[Essai] Texte.')$q$)
         = '55000 Cette lettre n''est pas partie par la poste : pas de relance par la poste.', 'partie par e-mail';
  assert pg_temp.erreur($q$select public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d3', '[Essai] Texte.')$q$)
         like '55000 Cette lettre n''est pas partie%', 'jamais partie';
  assert pg_temp.erreur($q$select public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d4', '[Essai] Texte.')$q$)
         = '55000 Le suivi de cette lettre est terminé : pas de relance.', 'gagnée';
  assert pg_temp.erreur($q$select public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6ff', '[Essai] Texte.')$q$) like 'P0002%', 'introuvable';
  assert pg_temp.erreur($q$select public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d1', '   ')$q$) like '22023%', 'texte vide';
  -- Le texte du modèle, avec un passage à compléter.
  j := public.relance_postale_preparer(l1, E'[Essai] Madame,\nnous revenons vers vous au sujet de notre lettre du [à compléter : date].\nAvec nos salutations.', '[Essai] Votre projet à Nyon');
  assert j ->> 'statut' = 'preparation' and (j ->> 'rang')::int = 1, format('préparée : %s', j);
  select * into r from public.relances_postales where id = (j ->> 'id')::uuid;
  assert r.recipient_civilite = 'madame' and r.recipient_name = '[Essai] Mme Destinataire' and r.recipient_address = '[Essai] Rue du Lac 1, 1260 Nyon'
    and r.prepare_par = 'e5ae0000-0000-4000-8000-00000000f601', 'destinataire copié';
  assert pg_temp.erreur($q$select public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d1', '[Essai] Encore.')$q$)
         = '55000 Une relance par la poste est déjà en préparation pour cette lettre.', 'une seule en préparation';
  -- Pas prête (un passage) : « à relancer », avec ses passages.
  assert (select count(*) from public.relance_postale_trous(r.id)) = 1, 'un passage';
  assert pg_temp.familles() = 'a_relancer:relance_postale:-:1:false:false:true', format('pas prête : %s', pg_temp.familles());
  assert pg_temp.erreur(format('select public.relance_postale_imprimee(%L)', r.id)) like '55000 Il reste 1 passage à compléter%', 'impression retenue';
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L)', r.id)) like '55000 Il reste 1 passage%', 'postée retenue';
  -- La lettre corrigée ensuite ne change pas la relance (le destinataire a été copié).
  reset role;
  update public.offer_drafts set recipient_name = '[Essai] Autre nom' where id = l1;
  set local role authenticated;
  assert (select recipient_name from public.relances_postales where id = r.id) = '[Essai] Mme Destinataire', 'copie, pas lecture';
  -- Un membre n'écrit jamais la table directement.
  assert pg_temp.erreur(format('update public.relances_postales set texte = %L where id = %L', '[Essai] x', r.id)) like '42501%', 'pas d''écriture directe';
  assert pg_temp.erreur(format('insert into public.relances_postales (draft_id, rang, texte) values (%L, 9, %L)', l1, '[Essai] x')) like '42501%', 'pas d''ajout direct';
  assert pg_temp.erreur(format('delete from public.relances_postales where id = %L', r.id)) like '42501%', 'pas de suppression directe';
end;
$$;

-- =====================================================================================================================
-- Corriger, imprimer, « Oui, postée ».
do $$
declare
  l1 constant uuid := '00000000-0000-4000-8000-00000000f6d1';
  rid uuid := (select id from public.relances_postales where draft_id = '00000000-0000-4000-8000-00000000f6d1');
  j jsonb;
  r record;
  jz date := (select t.jz from t_ctx t);
begin
  assert pg_temp.erreur(format('select public.relance_postale_modifier(%L, %L)', rid, '{"inconnu": "x"}')) like '22023%', 'clé inconnue';
  assert pg_temp.erreur(format('select public.relance_postale_modifier(%L, %L)', rid, '{"texte": ""}')) like '22023%', 'texte vidé';
  assert pg_temp.erreur(format('select public.relance_postale_modifier(%L, %L)', rid, '{"recipient_civilite": "Mademoiselle"}')) like '23514%', 'civilité : un code';
  -- Le destinataire vidé : « à relancer », sans destinataire.
  j := public.relance_postale_modifier(rid, jsonb_build_object('texte', E'[Essai] Madame,\nnous revenons vers vous au sujet de notre lettre du 3 novembre.\nAvec nos salutations.', 'recipient_address', ''));
  assert pg_temp.familles() = 'a_relancer:relance_postale:-:0:true:false:true', format('sans adresse : %s', pg_temp.familles());
  assert pg_temp.erreur(format('select public.relance_postale_imprimee(%L)', rid)) like '55000 Le destinataire est incomplet%', 'destinataire retenu';
  -- Prête : « à imprimer ».
  j := public.relance_postale_modifier(rid, '{"recipient_address": "[Essai] Rue du Lac 1, 1260 Nyon"}');
  assert pg_temp.familles() = 'lettres_a_imprimer:relance_postale:-:0:false:true:true', format('prête : %s', pg_temp.familles());
  -- Imprimée : « est-elle partie ? », la date de la lettre posée.
  j := public.relance_postale_imprimee(rid);
  assert (j ->> 'date_lettre')::date = jz and j ->> 'imprimee_le' is not null, format('imprimée : %s', j);
  assert pg_temp.familles() = 'est_elle_partie:relance_postale:relance_postale:0:false:true:true', format('imprimée : %s', pg_temp.familles());
  -- Une correction après l'impression : retour « à imprimer ».
  j := public.relance_postale_modifier(rid, '{"objet": "[Essai] Votre projet à Nyon, rappel"}');
  assert j -> 'imprimee_le' = 'null'::jsonb and pg_temp.familles() like 'lettres_a_imprimer:%', format('corrigée : %s', pg_temp.familles());
  -- La même valeur réécrite ne change rien.
  j := public.relance_postale_imprimee(rid);
  j := public.relance_postale_modifier(rid, '{"objet": "[Essai] Votre projet à Nyon, rappel"}');
  assert j ->> 'imprimee_le' is not null, 'même valeur : toujours imprimée';
  -- « Oui, postée », date choisie hors bornes : refusée.
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L, %L)', rid, jz)) like '22023%', 'aujourd''hui : refusé';
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L, %L)', rid, jz + 181)) like '22023%', '181 jours : refusé';
  j := public.relance_postale_postee(rid);
  select * into r from public.relances_postales where id = rid;
  assert r.statut = 'postee' and r.postee_le is not null and r.postee_par = 'e5ae0000-0000-4000-8000-00000000f601' and r.date_lettre = jz
    and r.prochaine_relance_le = (jz + 10) + case extract(isodow from jz + 10) when 6 then 2 when 7 then 1 else 0 end, format('postée : %s', j);
  assert extract(isodow from r.prochaine_relance_le) < 6, 'jamais un week-end';
  assert (select next_action_on from public.offer_drafts where id = l1) = r.prochaine_relance_le, 'la lettre : prochaine relance';
  assert pg_temp.familles() = 'aucune', format('postée : plus de famille avant la date (%s)', pg_temp.familles());
  -- Postée : elle ne change plus ; réimprimée telle qu'elle est partie.
  assert pg_temp.erreur(format('select public.relance_postale_postee(%L)', rid)) = '55000 Cette relance est déjà notée postée.', 'déjà postée';
  assert pg_temp.erreur(format('select public.relance_postale_modifier(%L, %L)', rid, '{"texte": "[Essai] autre"}')) like '55000%', 'postée : figée';
  assert pg_temp.erreur(format('select public.relance_postale_retirer(%L)', rid)) like '55000%', 'postée : reste';
  j := public.relance_postale_imprimee(rid);
  assert j ->> 'statut' = 'postee' and (j ->> 'date_lettre')::date = jz and (j ->> 'imprimee_le')::timestamptz = r.imprimee_le, 'réimpression : rien ne change';
  assert not exists (select 1 from public.relance_postale_trous(rid)), 'postée : plus de passages lus';
end;
$$;

-- La date de la relance venue : de nouveau « à relancer » ; une deuxième relance par la poste (rang 2), puis retirée.
reset role;
update public.offer_drafts set next_action_on = (select jz from t_ctx) where id = '00000000-0000-4000-8000-00000000f6d1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000f601","role":"authenticated"}', true) \g /dev/null
do $$
declare
  j jsonb;
begin
  assert pg_temp.familles() = 'a_relancer:relance:-:0:false:-:false', format('due de nouveau : %s', pg_temp.familles());
  j := public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d1', '[Essai] Troisième lettre, sans passage.');
  assert (j ->> 'rang')::int = 2, 'rang 2';
  -- Le destinataire de la nouvelle relance : celui de la lettre aujourd'hui.
  assert (select recipient_name from public.relances_postales where id = (j ->> 'id')::uuid) = '[Essai] Autre nom', 'copie à la préparation';
  assert pg_temp.familles() = 'lettres_a_imprimer:relance_postale:-:0:false:true:true', format('rang 2 prête : %s', pg_temp.familles());
  j := public.relance_postale_retirer((j ->> 'id')::uuid);
  assert (j ->> 'retiree')::boolean and pg_temp.familles() = 'a_relancer:relance:-:0:false:-:false', 'retirée';
  assert (select count(*) from public.relances_postales where draft_id = '00000000-0000-4000-8000-00000000f6d1') = 1, 'la postée reste';
end;
$$;

-- =====================================================================================================================
-- Ne part jamais seule : rien dans follow_ups ; hors équipe et anon : rien ; le serveur écrit par les fonctions.
reset role;
do $$
begin
  assert not exists (select 1 from public.follow_ups where draft_id = '00000000-0000-4000-8000-00000000f6d1'), 'aucune relance e-mail';
  assert not has_table_privilege('anon', 'public.relances_postales', 'select'), 'anon : table';
  assert not has_table_privilege('authenticated', 'public.relances_postales', 'insert')
    and not has_table_privilege('authenticated', 'public.relances_postales', 'update')
    and not has_table_privilege('authenticated', 'public.relances_postales', 'delete'), 'équipe : lecture seule';
  assert not has_function_privilege('anon', 'public.relance_postale_preparer(uuid, text, text)', 'execute')
    and not has_function_privilege('anon', 'public.relance_postale_postee(uuid, date)', 'execute')
    and not has_function_privilege('anon', 'public.relance_postale_trous(uuid)', 'execute'), 'anon : fonctions';
  assert not has_function_privilege('authenticated', 'public.relance_postale_manque(uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.relance_postale_equipe()', 'execute'), 'aides fermées';
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-0000000f60ff","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.relances_postales), 'hors équipe : rien à lire';
  assert pg_temp.erreur($q$select public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d1', '[Essai] x')$q$) like '42501%', 'hors équipe : refusé';
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  j jsonb;
begin
  j := public.relance_postale_preparer('00000000-0000-4000-8000-00000000f6d1', '[Essai] Par le serveur.');
  assert (j ->> 'rang')::int = 2, 'serveur : préparée';
  -- Même le serveur ne change pas une relance postée.
  assert pg_temp.erreur($q$update public.relances_postales set texte = '[Essai] x' where statut = 'postee' and draft_id = '00000000-0000-4000-8000-00000000f6d1'$q$)
         = '55000 Cette relance est postée : elle ne change plus.', 'serveur : postée figée';
end;
$$;
reset role;

select 'relance par la poste : tous les essais passent' as resultat;
rollback;
