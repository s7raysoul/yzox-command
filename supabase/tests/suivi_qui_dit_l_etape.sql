-- Essais de la migration 20261116140000 (le suivi dit l'étape ; le résultat pas_joint) sur la base locale, sans rien y
-- laisser : transaction annulée. Entreprises, compte, chantiers, lettres et offre « [Essai] » (code 9988).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/suivi_qui_dit_l_etape.sql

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

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000f301', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-suivi@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000f301';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000089a0', '[Essai] Suivi A', '[Essai] A', '{9988}', '{VD}', true),
  ('00000000-0000-4000-8000-0000000089b0', '[Essai] Suivi B', '[Essai] B', '{9988}', '{VD}', true);
-- E : une enquête gardée par A et B ; O : un appel d'offres gardé par A ; N : une enquête gardée par A (envoi non confirmé).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select x.id::uuid, 'vd_camac', '[Essai] suivi ' || x.n, x.kind, 'VD', 'Bex', '[Essai] suivi ' || x.n,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 20 end,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich' end
from (values ('00000000-0000-4000-8000-000000008901', 'E', 'enquete'), ('00000000-0000-4000-8000-000000008902', 'O', 'appel_offres'),
             ('00000000-0000-4000-8000-000000008903', 'N', 'enquete')) as x(id, n, kind);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select x.p::uuid, x.c::uuid, 'garder', gen_random_uuid(), 'entreprise'
from (values ('00000000-0000-4000-8000-000000008901', '00000000-0000-4000-8000-0000000089a0'),
             ('00000000-0000-4000-8000-000000008901', '00000000-0000-4000-8000-0000000089b0'),
             ('00000000-0000-4000-8000-000000008902', '00000000-0000-4000-8000-0000000089a0'),
             ('00000000-0000-4000-8000-000000008903', '00000000-0000-4000-8000-0000000089a0')) as x(p, c);
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_email, sent_at, send_error, outcome) values
  ('00000000-0000-4000-8000-00000009ea01', '00000000-0000-4000-8000-000000008901', '00000000-0000-4000-8000-0000000089a0', 'prise_de_contact', 'envoye',
   '{}', 'email', 'essai@example.invalid', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich', null, 'en_attente'),
  ('00000000-0000-4000-8000-00000009eb01', '00000000-0000-4000-8000-000000008901', '00000000-0000-4000-8000-0000000089b0', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] O", "email_body": "[Essai] T."}', 'telephone', null, null, null, null),
  ('00000000-0000-4000-8000-00000009ea02', '00000000-0000-4000-8000-000000008902', '00000000-0000-4000-8000-0000000089a0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai] L"}', null, null, null, null, null),
  ('00000000-0000-4000-8000-00000009ea03', '00000000-0000-4000-8000-000000008903', '00000000-0000-4000-8000-0000000089a0', 'prise_de_contact', 'envoye',
   '{}', 'email', 'essai@example.invalid', now(), 'Envoi en cours', null);
update public.offer_drafts set recipient_phone = '000 000 00 00' where id = '00000000-0000-4000-8000-00000009eb01';

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f301","role":"authenticated"}', true) \g /dev/null
create function pg_temp.etape(p text, sel uuid[]) returns text language sql as $f$
  select coalesce(x.etape, x.hors_rail) from public.chantiers_rail(sel) x where x.project_id = ('00000000-0000-4000-8000-00000000' || p)::uuid
$f$;
-- Chaque nombre égale sa liste : les étapes, les listes hors des étapes et les autres listes, pour un choix d'entreprises.
create function pg_temp.nombres(sel uuid[], p_cas text) returns void language plpgsql as $f$
declare
  c jsonb := public.chantiers_page(sel, null, 0, 0) -> 'chiffres';
  k text;
begin
  foreach k in array array['nouveau', 'garde', 'contacte', 'devis', 'signe', 'perdu', 'delai_passe', 'ecarte', 'plus_tard', 'clos',
                           'a_relire', 'en_attente_infos', 'relances', 'encore_a_trier'] loop
    assert coalesce(c -> 'etapes' ->> k, c -> 'hors_rail' ->> k, c ->> k)::int
      = (public.chantiers_page(sel, k, 0, 0, null, null, false) ->> 'total')::int, format('%s : %s, nombre = liste', p_cas, k);
  end loop;
end;
$f$;

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000089a0';
  b constant uuid := '00000000-0000-4000-8000-0000000089b0';
  r record;
  j jsonb;
begin
  -- 1. A a écrit (envoi confirmé), B pas encore : A Contacté, B Gardé ; en « Toutes », Contacté.
  assert pg_temp.etape('8901', array[a]) = 'contacte' and pg_temp.etape('8901', array[b]) = 'garde'
    and pg_temp.etape('8901', null) = 'contacte', 'avant : A contacté, B gardé';
  -- « Pas intéressé » pour A : fermé pour A seule (hors du rail, liste « perdu ») ; Gardé pour B, et donc en « Toutes ».
  update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now() where id = '00000000-0000-4000-8000-00000009ea01';
  assert pg_temp.etape('8901', array[a]) = 'perdu', format('perdu pour A : %s', pg_temp.etape('8901', array[a]));
  assert (select x.listes from public.chantiers_rail(array[a]) x where x.project_id = '00000000-0000-4000-8000-000000008901') = array['perdu'],
    'A : dans la liste « perdu » seulement';
  assert pg_temp.etape('8901', array[b]) = 'garde' and pg_temp.etape('8901', null) = 'garde', 'B et « Toutes » : gardé';
  -- L'offre déposée de A, perdue : fermée pour A ; envoi non confirmé : toujours Gardé (la décision compte encore).
  perform public.offre_deposer('00000000-0000-4000-8000-00000009ea02', 'simap');
  assert pg_temp.etape('8902', array[a]) = 'devis', 'offre déposée : Devis';
  update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now() where id = '00000000-0000-4000-8000-00000009ea02';
  assert pg_temp.etape('8902', array[a]) = 'perdu', format('offre perdue : %s', pg_temp.etape('8902', array[a]));
  assert pg_temp.etape('8903', array[a]) = 'garde', 'envoi non confirmé : Gardé';
  perform pg_temp.nombres(array[a], 'A');
  perform pg_temp.nombres(array[b], 'B');
  perform pg_temp.nombres(array[a, b], 'A et B');
  perform pg_temp.nombres(null, 'Toutes');

  -- 2. pas_joint : « Personne n'a répondu » pour la lettre de B (par téléphone) ; elle n'est pas partie, Gardé ; le rappel
  -- d'aujourd'hui est dans « À relancer », sous la sorte rappel, et dans aucune autre famille.
  update public.offer_drafts set outcome = 'pas_joint', outcome_updated_at = now(), next_action_on = (now() at time zone 'Europe/Zurich')::date
  where id = '00000000-0000-4000-8000-00000009eb01';
  assert pg_temp.etape('8901', array[b]) = 'garde', 'pas joint : toujours Gardé';
  select * into r from public.lettres_et_offres(array[b]);
  assert r.famille = 'a_relancer' and r.relance_sorte = 'rappel' and r.relance_le = (now() at time zone 'Europe/Zurich')::date
    and (select count(*) from public.lettres_et_offres(array[b])) = 1, format('rappel : %s %s', r.famille, r.relance_sorte);
  -- Une relance écrite pour A (partie) se dit « relance ».
  update public.offer_drafts set outcome = 'en_attente', next_action_on = (now() at time zone 'Europe/Zurich')::date - 1
  where id = '00000000-0000-4000-8000-00000009ea01';
  assert (select relance_sorte from public.lettres_et_offres(array[a]) where draft_id = '00000000-0000-4000-8000-00000009ea01') = 'relance',
    'relance écrite';
  -- Rappel pas encore dû : nulle part.
  update public.offer_drafts set next_action_on = (now() at time zone 'Europe/Zurich')::date + 3 where id = '00000000-0000-4000-8000-00000009eb01';
  assert not exists (select 1 from public.lettres_et_offres(array[b])), 'rappel à venir : nulle part';
  perform pg_temp.nombres(array[b], 'B, pas joint');

  -- Aucune relance écrite n'en naît : follow_ups refuse une lettre pas_joint, ou pas partie.
  begin
    insert into public.follow_ups (draft_id, reason, status, subject, body) values ('00000000-0000-4000-8000-00000009eb01', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]');
    assert false, 'relance écrite d''un rappel';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
  insert into public.follow_ups (draft_id, reason, status, subject, body) values ('00000000-0000-4000-8000-00000009ea01', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]');
  -- La lettre de B part enfin : elle n'attend plus un rappel, elle attend une réponse.
  update public.offer_drafts set status = 'envoye', sent_at = now(), sent_via = 'telephone' where id = '00000000-0000-4000-8000-00000009eb01';
  assert (select outcome from public.offer_drafts where id = '00000000-0000-4000-8000-00000009eb01') = 'en_attente', 'partie : en attente';
  assert pg_temp.etape('8901', array[b]) = 'contacte', 'partie : Contacté';
end;
$$;

reset role;
do $$
begin
  begin
    update public.offer_drafts set outcome = 'injoignable' where id = '00000000-0000-4000-8000-00000009ea01';
    assert false, 'résultat inconnu';
  exception when check_violation then null;
  end;
end;
$$;

rollback;

\echo 'suivi_qui_dit_l_etape : tous les essais passent'
