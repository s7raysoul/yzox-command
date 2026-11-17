-- Essais de la migration 20261117450000 (rouvrir_question : « Annuler » après « Question traitée » en une seule écriture)
-- sur la base locale, sans rien y laisser : transaction annulée. Entreprise, compte, devis, questions et réponses « [Essai] »
-- (code 9977). Le croisement de deux sessions (une réponse qui part pendant qu'on rouvre) :
-- supabase/tests/rouvrir_question_verrous.sh.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rouvrir_question.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;
-- Un refus de public.refuser lève SQLSTATE PGRST, son code et son message dans un JSON ; ces aides les lisent.
create function pg_temp.code_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'code' else p_etat end
$aide$;
create function pg_temp.message_de(p_etat text, p_message text) returns text language sql immutable as $aide$
  select case when p_etat = 'PGRST' then p_message::jsonb ->> 'message' else p_message end
$aide$;
create function pg_temp.statut_de(p_etat text, p_detail text) returns integer language sql immutable as $aide$
  select case when p_etat = 'PGRST' then (p_detail::jsonb ->> 'status')::integer end
$aide$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5bc0000-0000-4000-8000-00000000ad01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-rouvrir-question@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5bc0000-0000-4000-8000-00000000ad01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000ada0', '[Essai] Rouvrir', '[Essai] R', '{9977}', '{VD}', true);
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, sent_at, sent_version, sent_channel) values
  ('00000000-0000-4000-8000-0000000ad0a1', '00000000-0000-4000-8000-00000000ada0', '[Essai] rouvrir', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '3 days', 1, 'main_propre');
-- Traitées à 10 h : B1 sans réponse, B2 avec une réponse préparée, B3 avec une réponse partie, B4 avec une réponse réservée
-- (« Envoi en cours ») ; B5 en attente.
insert into public.quote_messages (id, quote_id, kind, body, quote_version, handled_at, handled_by) values
  ('00000000-0000-4000-8000-0000000ad0b1', '00000000-0000-4000-8000-0000000ad0a1', 'question', '[Essai] Question 1', 1, '2026-11-17 10:00:00+01', 'e5bc0000-0000-4000-8000-00000000ad01'),
  ('00000000-0000-4000-8000-0000000ad0b2', '00000000-0000-4000-8000-0000000ad0a1', 'question', '[Essai] Question 2', 1, '2026-11-17 10:00:00+01', 'e5bc0000-0000-4000-8000-00000000ad01'),
  ('00000000-0000-4000-8000-0000000ad0b3', '00000000-0000-4000-8000-0000000ad0a1', 'question', '[Essai] Question 3', 1, '2026-11-17 10:00:00+01', 'e5bc0000-0000-4000-8000-00000000ad01'),
  ('00000000-0000-4000-8000-0000000ad0b4', '00000000-0000-4000-8000-0000000ad0a1', 'question', '[Essai] Question 4', 1, '2026-11-17 10:00:00+01', 'e5bc0000-0000-4000-8000-00000000ad01'),
  ('00000000-0000-4000-8000-0000000ad0b5', '00000000-0000-4000-8000-0000000ad0a1', 'question', '[Essai] Question 5', 1, null, null);
insert into public.quote_message_replies (message_id, quote_id, body, recipient_email, status, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000ad0b2', '00000000-0000-4000-8000-0000000ad0a1', '[Essai] Réponse préparée', 'client@exemple.local', 'a_valider', null, null),
  ('00000000-0000-4000-8000-0000000ad0b3', '00000000-0000-4000-8000-0000000ad0a1', '[Essai] Réponse partie', 'client@exemple.local', 'envoye', now() - interval '1 hour', null),
  ('00000000-0000-4000-8000-0000000ad0b4', '00000000-0000-4000-8000-0000000ad0a1', '[Essai] Réponse en cours', 'client@exemple.local', 'envoye', now(), 'Envoi en cours');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5bc0000-0000-4000-8000-00000000ad01","role":"authenticated"}', true) \g /dev/null

do $$
declare
  marque constant timestamptz := '2026-11-17 10:00:00+01';
  devis constant uuid := '00000000-0000-4000-8000-0000000ad0a1';
  m uuid;
  v_detail text;
begin
  -- Sans réponse, ou avec une réponse seulement préparée : rouverte, le devis rendu, la marque et son auteur effacés.
  assert public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b1', marque) = devis, 'B1 rendu';
  assert public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b2', marque) = devis, 'B2 rendu';
  assert (select count(*) from public.quote_messages where id in ('00000000-0000-4000-8000-0000000ad0b1', '00000000-0000-4000-8000-0000000ad0b2')
          and handled_at is null and handled_by is null) = 2, 'B1, B2 en attente';
  assert public.devis_question_en_attente(devis), 'une question attend';

  -- Une réponse partie, ou réservée (« Envoi en cours ») : refus 409, la question reste traitée.
  foreach m in array array['00000000-0000-4000-8000-0000000ad0b3'::uuid, '00000000-0000-4000-8000-0000000ad0b4'] loop
    begin
      perform public.rouvrir_question(m, marque);
      assert false, format('%s rouverte', m);
    exception when sqlstate 'PGRST' then
      get stacked diagnostics v_detail = pg_exception_detail;
      assert pg_temp.code_de(sqlstate, sqlerrm) = '55000' and pg_temp.statut_de(sqlstate, v_detail) = 409
         and pg_temp.message_de(sqlstate, sqlerrm) = 'Une réponse à cette question est déjà partie : elle reste traitée.',
        format('%s : %s %s', m, sqlerrm, v_detail);
    end;
    assert (select handled_at from public.quote_messages where id = m) = marque, format('%s reste traitée', m);
  end loop;

  -- Déjà en attente ; marque changée (traitée de nouveau ailleurs) ; marque absente ; question inconnue.
  begin perform public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b5', marque); assert false, 'B5';
  exception when sqlstate 'PGRST' then
    assert pg_temp.code_de(sqlstate, sqlerrm) = '55000' and pg_temp.message_de(sqlstate, sqlerrm) = 'La question attend déjà sa réponse : rechargez la page.', sqlerrm;
  end;
  update public.quote_messages set handled_at = marque + interval '1 minute' where id = '00000000-0000-4000-8000-0000000ad0b1';
  begin perform public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b1', marque); assert false, 'marque changée';
  exception when sqlstate 'PGRST' then
    assert pg_temp.code_de(sqlstate, sqlerrm) = '55000' and pg_temp.message_de(sqlstate, sqlerrm) = 'La question a changé depuis : rechargez la page.', sqlerrm;
  end;
  begin perform public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b1', null); assert false, 'sans marque';
  exception when sqlstate 'PGRST' then assert pg_temp.code_de(sqlstate, sqlerrm) = '55000', sqlerrm;
  end;
  assert (select handled_at from public.quote_messages where id = '00000000-0000-4000-8000-0000000ad0b1') = marque + interval '1 minute', 'B1 inchangée';
  begin perform public.rouvrir_question('00000000-0000-4000-8000-0000000adfff', marque); assert false, 'inconnue';
  exception when sqlstate 'PGRST' then
    get stacked diagnostics v_detail = pg_exception_detail;
    assert pg_temp.code_de(sqlstate, sqlerrm) = 'P0002' and pg_temp.statut_de(sqlstate, v_detail) = 404
       and pg_temp.message_de(sqlstate, sqlerrm) = 'Question introuvable.', sqlerrm;
  end;
end;
$$;

-- Hors de l'équipe (un compte sans profil) : 42501. anon et la clé de service : pas le droit d'appeler.
select set_config('request.jwt.claims', '{"sub":"e5bc0000-0000-4000-8000-00000000adff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  begin perform public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b3', now()); assert false, 'hors équipe';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b3', now()); assert false, 'anon';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role service_role;
do $$ begin
  begin perform public.rouvrir_question('00000000-0000-4000-8000-0000000ad0b3', now()); assert false, 'clé de service';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'rouvrir_question : tous les essais passent'
