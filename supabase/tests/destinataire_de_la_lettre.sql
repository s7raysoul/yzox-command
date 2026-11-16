-- Essais de la migration 20261115230000 (le destinataire de chaque lettre) sur la base locale, sans rien y laisser :
-- transaction annulée. Une entreprise, un chantier, un compte et une lettre « [Essai] » (code 9991).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/destinataire_de_la_lettre.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

-- Les colonnes : mêmes noms, types et valeurs permises que project_contacts ; facultatives, sans valeur par défaut.
do $$
begin
  assert (select string_agg(column_name || ':' || data_type || ':' || is_nullable || ':' || coalesce(column_default, '-'), ' ' order by column_name)
          from information_schema.columns
          where table_schema = 'public' and table_name = 'offer_drafts'
            and column_name in ('channel', 'recipient_kind', 'recipient_name', 'recipient_address', 'recipient_phone'))
    = 'channel:text:YES:- recipient_address:text:YES:- recipient_kind:text:YES:- recipient_name:text:YES:- recipient_phone:text:YES:-',
    'colonnes facultatives, sans défaut';
  assert (select string_agg(c.column_name || ':' || c.data_type, ',' order by c.column_name) from information_schema.columns c
          where c.table_schema = 'public' and c.table_name = 'offer_drafts'
            and c.column_name in ('channel', 'recipient_kind', 'recipient_name', 'recipient_address', 'recipient_phone', 'recipient_email'))
    = (select string_agg(c.column_name || ':' || c.data_type, ',' order by c.column_name) from information_schema.columns c
       where c.table_schema = 'public' and c.table_name = 'project_contacts'
         and c.column_name in ('channel', 'recipient_kind', 'recipient_name', 'recipient_address', 'recipient_phone', 'recipient_email')),
    'mêmes noms et types que project_contacts';
  assert (select pg_get_constraintdef(oid) from pg_constraint where conname = 'offer_drafts_channel_check')
    = (select pg_get_constraintdef(oid) from pg_constraint where conname = 'project_contacts_channel_check'), 'canal : mêmes valeurs';
  assert (select pg_get_constraintdef(oid) from pg_constraint where conname = 'offer_drafts_recipient_kind_check')
    = (select pg_get_constraintdef(oid) from pg_constraint where conname = 'project_contacts_recipient_kind_check'), 'destinataire : mêmes valeurs';
  -- Contrôle retiré le 16.11.2026 : « rien de rempli pour les lignes existantes ». Il vérifiait l'état des données juste
  -- après la migration 20261115230000, pas une règle : depuis, l'application écrit le canal et le destinataire de chaque lettre
  -- (les lettres réelles de la base en ont, et les essais en créent), donc il échouait sur toute base en service. Ce qu'il
  -- protégeait (la migration n'écrit rien dans les lettres existantes) se vérifie au moment de la mise en ligne, par le
  -- relevé avant/après de la note de déploiement, pas par un test qu'on rejoue plus tard.
  -- Aucune vue ne les montre ; pas de droit par colonne ; pas de diffusion en temps réel.
  assert not exists (select 1 from information_schema.view_column_usage
                     where table_schema = 'public' and table_name = 'offer_drafts'
                       and column_name in ('channel', 'recipient_kind', 'recipient_name', 'recipient_address', 'recipient_phone')),
    'aucune vue ne les lit';
  assert not exists (select 1 from pg_attribute where attrelid = 'public.offer_drafts'::regclass and attacl is not null), 'pas de droit par colonne';
  assert not exists (select 1 from pg_publication_tables where tablename = 'offer_drafts'), 'pas de diffusion';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000e001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-lettre@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a40000-0000-4000-8000-00000000e003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-lettre-3@exemple.local', '{"full_name":"[Essai] Non membre"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000e001';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000e003';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000091a0', '[Essai] Lettre A', '{9991}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
values ('00000000-0000-4000-8000-000000009201', 'fr_fo', '[Essai] lettre', 'enquete', 'FR', 'Bulle', '[Essai] lettre par la poste',
  (now() at time zone 'Europe/Zurich')::date + 20);

-- Un membre écrit et lit une lettre par la poste au requérant ; une valeur hors liste est refusée.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000e001","role":"authenticated"}', true) \g /dev/null
do $$
begin
  insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_kind, recipient_name, recipient_address)
  values ('00000000-0000-4000-8000-0000000093a1', '00000000-0000-4000-8000-000000009201', '00000000-0000-4000-8000-0000000091a0',
    'prise_de_contact', 'brouillon', '{"cover_letter": "[Essai] Lettre."}', 'courrier', 'requerant', '[Essai] Requérant',
    E'[Essai] Route d''Essai 1\n1630 Bulle');
  assert (select channel = 'courrier' and recipient_kind = 'requerant' and recipient_address like '%1630 Bulle'
          from public.offer_drafts where id = '00000000-0000-4000-8000-0000000093a1'), 'lettre par la poste : écrite et lue';
  begin
    update public.offer_drafts set channel = 'pigeon' where id = '00000000-0000-4000-8000-0000000093a1';
    assert false, 'canal hors liste';
  exception when check_violation then null;
  end;
  begin
    update public.offer_drafts set recipient_kind = 'voisin' where id = '00000000-0000-4000-8000-0000000093a1';
    assert false, 'destinataire hors liste';
  exception when check_violation then null;
  end;
  update public.offer_drafts set channel = 'telephone', recipient_kind = 'architecte', recipient_phone = '000 000 00 00'
  where id = '00000000-0000-4000-8000-0000000093a1';
  assert (select recipient_phone = '000 000 00 00' from public.offer_drafts where id = '00000000-0000-4000-8000-0000000093a1'), 'téléphone';
end;
$$;

-- Hors de l'équipe, et les visiteurs : rien à lire, rien à écrire (les règles de offer_drafts).
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000e003","role":"authenticated"}', true) \g /dev/null
do $$
declare
  n integer;
begin
  assert not exists (select 1 from public.offer_drafts where id = '00000000-0000-4000-8000-0000000093a1'), 'non membre : ne lit rien';
  update public.offer_drafts set recipient_name = 'x' where id = '00000000-0000-4000-8000-0000000093a1';
  get diagnostics n = row_count;
  assert n = 0, 'non membre : ne change rien';
end;
$$;
reset role;
set local role anon;
do $$
begin
  assert not exists (select 1 from public.offer_drafts where id = '00000000-0000-4000-8000-0000000093a1'), 'visiteur : ne lit rien';
end;
$$;
reset role;

rollback;

\echo 'destinataire_de_la_lettre : tous les essais passent'
