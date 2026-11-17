-- Essais de la migration 20261117210000 (ce que chaque devis a en propre, le carnet de clients, le verrou étendu, le rail
-- et l'accueil : « à renvoyer », « envoi en suspens ») sur la base locale, sans rien y laisser : transaction annulée.
-- Entreprise, compte, architecte, clients et devis « [Essai] » (code 9997).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_carnet.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5b20000-0000-4000-8000-00000000fe01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-carnet@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b20000-0000-4000-8000-00000000fe01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fea0', '[Essai] Devis carnet', '[Essai] C', '{9997}', '{VD}', true);
insert into public.architects (id, name, name_key) values ('00000000-0000-4000-8000-00000000fe0a', '[Essai] Architecte', '[essai] architecte 9997');
-- S : signé ; R : envoyé (v1) puis modifié (v2) ; M : pareil, un prix manquant ; P : prêt, son envoi réservé ; E : envoyé
-- dans sa version, relance due.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name,
  sent_at, sent_version, sent_channel, accept_token_hash, accept_until, accepted_at, accepted_name, accepted_version, outcome, next_action_on) values
  ('00000000-0000-4000-8000-0000000fe0a1', '00000000-0000-4000-8000-00000000fea0', '[Essai] signé', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', 1, 'lien', repeat('a', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich', '[Essai] Client', 1, 'gagne', null),
  ('00000000-0000-4000-8000-0000000fe0b1', '00000000-0000-4000-8000-00000000fea0', '[Essai] à renvoyer', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 2, '[Essai] Client', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 1, 'lien', repeat('b', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, null, null, null, 'devis', (now() at time zone 'Europe/Zurich')::date - 1),
  ('00000000-0000-4000-8000-0000000fe0c1', '00000000-0000-4000-8000-00000000fea0', '[Essai] à renvoyer, prix manquant', '[Essai]', 'done',
   '[{"unit_price": null, "quantity": 1}]', 0, 3, '[Essai] Client', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 2, 'email', repeat('c', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, null, null, null, 'devis', (now() at time zone 'Europe/Zurich')::date - 1),
  ('00000000-0000-4000-8000-0000000fe0d1', '00000000-0000-4000-8000-00000000fea0', '[Essai] envoi en suspens', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', null, null, null, null, null, null, null, null, null, null),
  ('00000000-0000-4000-8000-0000000fe0e1', '00000000-0000-4000-8000-00000000fea0', '[Essai] relance due', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich', 1, 'lien', repeat('e', 64),
   (now() at time zone 'Europe/Zurich')::date + 20, null, null, null, 'devis', (now() at time zone 'Europe/Zurich')::date - 1);
insert into public.quote_send_reservations (quote_id, version, recipient, subject, text_body, html_body, accept_token_hash,
  token_encrypted, accept_until, pdf, file_name)
values ('00000000-0000-4000-8000-0000000fe0d1', 1, 'client@exemple.local', '[Essai]', '[Essai]', '<p>[Essai]</p>', repeat('d', 64),
  '[Essai]', (now() at time zone 'Europe/Zurich')::date + 30, '\x25504446', '[Essai].pdf');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b20000-0000-4000-8000-00000000fe01","role":"authenticated"}', true) \g /dev/null

-- 1. Ce que le devis a en propre : les contraintes une par une.
do $$
declare r constant uuid := '00000000-0000-4000-8000-0000000fe0b1';
begin
  update public.quotes set discount_kind = 'pourcent', discount_value = 5, cash_discount_percent = 2, cash_discount_days = 10,
    intro_text = '[Essai] Introduction', terms_text = '[Essai] Conditions', validity_days = 45 where id = r;
  update public.quotes set discount_kind = 'montant', discount_value = 110.45 where id = r;
  begin update public.quotes set discount_kind = null where id = r; assert false, 'rabais incomplet';
  exception when check_violation then null; end;
  begin update public.quotes set discount_kind = 'pourcent', discount_value = 101 where id = r; assert false, 'pour cent > 100';
  exception when check_violation then null; end;
  begin update public.quotes set discount_value = 0 where id = r; assert false, 'rabais nul';
  exception when check_violation then null; end;
  begin update public.quotes set discount_kind = 'autre', discount_value = 1 where id = r; assert false, 'sorte de rabais';
  exception when check_violation then null; end;
  begin update public.quotes set cash_discount_days = null where id = r; assert false, 'escompte sans délai';
  exception when check_violation then null; end;
  begin update public.quotes set cash_discount_percent = 11 where id = r; assert false, 'escompte > 10 %';
  exception when check_violation then null; end;
  begin update public.quotes set cash_discount_days = 91 where id = r; assert false, 'délai > 90 jours';
  exception when check_violation then null; end;
  begin update public.quotes set validity_days = 0 where id = r; assert false, 'validité 0';
  exception when check_violation then null; end;
  begin update public.quotes set intro_text = '' where id = r; assert false, 'introduction vide';
  exception when check_violation then null; end;
  update public.quotes set discount_kind = null, discount_value = null, cash_discount_percent = null, cash_discount_days = null,
    intro_text = null, terms_text = null, validity_days = null where id = r;
end;
$$;

-- 2. Le carnet : l'équipe lit et écrit ; un architecte repris une seule fois ; un client cité ne se supprime pas.
do $$
declare
  c uuid;
  d uuid;
  s constant uuid := '00000000-0000-4000-8000-0000000fe0a1';
begin
  insert into public.clients (name, email, kind, architect_id, created_by)
  values ('[Essai] Régie du Lac', 'regie@exemple.local', 'regie', '00000000-0000-4000-8000-00000000fe0a', 'e5b20000-0000-4000-8000-00000000fe01')
  returning id into c;
  begin insert into public.clients (name, architect_id) values ('[Essai] Doublon', '00000000-0000-4000-8000-00000000fe0a'); assert false, 'architecte repris deux fois';
  exception when unique_violation then null; end;
  begin insert into public.clients (name) values ('  '); assert false, 'nom vide';
  exception when check_violation then null; end;
  insert into public.clients (name, phone) values ('[Essai] Autre', '079 000 00 00') returning id into d;
  update public.clients set notes = '[Essai] note interne' where id = c;
  assert (select updated_at = now() from public.clients where id = c), 'date de modification';
  -- Un devis signé : rattaché au carnet (de nul vers une fiche) permis ; changer de fiche, ou son rabais : refusé.
  update public.quotes set client_id = c where id = s;
  begin update public.quotes set client_id = d where id = s; assert false, 'signé : autre fiche';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set client_id = null where id = s; assert false, 'signé : fiche retirée';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set discount_kind = 'pourcent', discount_value = 5 where id = s; assert false, 'signé : rabais';
  exception when sqlstate 'YZ010' then null; end;
  begin update public.quotes set validity_days = 60 where id = s; assert false, 'signé : validité';
  exception when sqlstate 'YZ010' then null; end;
  -- Un devis pas signé change de fiche librement.
  update public.quotes set client_id = d where id = '00000000-0000-4000-8000-0000000fe0b1';
  update public.quotes set client_id = c where id = '00000000-0000-4000-8000-0000000fe0b1';
  begin delete from public.clients where id = c; assert false, 'client cité supprimé';
  exception when foreign_key_violation then null; end;
  delete from public.clients where id = d;
end;
$$;
reset role;
set local role anon;
do $$ begin
  begin perform (select count(*) from public.clients); assert false, 'anon lit le carnet';
  exception when insufficient_privilege then null; end;
  begin insert into public.clients (name) values ('[Essai] anon'); assert false, 'anon écrit le carnet';
  exception when insufficient_privilege then null; end;
end; $$;
reset role;

-- 3. Le rail et l'accueil : à renvoyer, envoi en suspens, relance seulement pour la version partie.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b20000-0000-4000-8000-00000000fe01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  r record;
  e constant uuid := '00000000-0000-4000-8000-00000000fea0';
  g jsonb;
begin
  select * into r from public.chantiers_rail_partiel(array[e], null, null, false, null) x where x.quote_id = '00000000-0000-4000-8000-0000000fe0b1';
  assert r.etape = 'devis' and r.sous_etat = 'a_renvoyer' and r.blocage = 'devis_non_envoye' and r.devis_a_envoyer
    and not r.relance_a_faire and r.relance_on is null and r.devis_statut = 'a_renvoyer', format('à renvoyer : %s', row_to_json(r));
  select * into r from public.chantiers_rail_partiel(array[e], null, null, false, null) x where x.quote_id = '00000000-0000-4000-8000-0000000fe0c1';
  assert r.sous_etat = 'a_renvoyer' and r.blocage = 'prix_manquant' and r.devis_a_completer and not r.devis_a_envoyer
    and not r.relance_a_faire, format('à renvoyer, prix manquant : %s', row_to_json(r));
  select * into r from public.chantiers_rail_partiel(array[e], null, null, false, null) x where x.quote_id = '00000000-0000-4000-8000-0000000fe0d1';
  assert r.sous_etat = 'envoi_en_suspens' and r.blocage is null and not r.devis_a_envoyer and not r.devis_a_completer
    and not r.relance_a_faire and r.devis_statut = 'envoi_en_suspens', format('envoi en suspens : %s', row_to_json(r));
  select * into r from public.chantiers_rail_partiel(array[e], null, null, false, null) x where x.quote_id = '00000000-0000-4000-8000-0000000fe0e1';
  assert r.sous_etat = 'envoye' and r.blocage = 'relance_due' and r.relance_a_faire, format('relance due : %s', row_to_json(r));
  -- Les nombres du rail viennent des mêmes lignes.
  g := public.chantiers_page(array[e], null, 0, 0) -> 'chiffres';
  assert (g ->> 'devis_a_envoyer')::int = 1 and (g ->> 'devis_a_completer')::int = 1 and (g ->> 'relances')::int = 1,
    format('chiffres : %s', g);
  -- L'accueil : la même règle.
  select coalesce(jsonb_object_agg(x.id, x.kind), '{}') into g from public.day_gestures((now() at time zone 'Europe/Zurich')::date, e) x
  where x.id in ('00000000-0000-4000-8000-0000000fe0b1', '00000000-0000-4000-8000-0000000fe0c1', '00000000-0000-4000-8000-0000000fe0d1',
                 '00000000-0000-4000-8000-0000000fe0e1');
  assert g = '{"00000000-0000-4000-8000-0000000fe0b1": "devis_pret", "00000000-0000-4000-8000-0000000fe0c1": "devis_pret",
               "00000000-0000-4000-8000-0000000fe0e1": "suivi"}'::jsonb, format('accueil : %s', g);
end;
$$;
reset role;

rollback;

\echo 'devis_carnet : tous les essais passent'
