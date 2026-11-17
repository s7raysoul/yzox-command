-- Essais de la migration 20261116110000 (attestations et références) sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprises, comptes, attestations (sans fichier réel : chemins « [Essai] ») et références
-- « [Essai] » (code 9985).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/attestations_et_references.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

do $$
begin
  assert has_function_privilege('authenticated', 'public.attestations_de(uuid, date)', 'execute')
    and not has_function_privilege('anon', 'public.attestations_de(uuid, date)', 'execute')
    and not has_function_privilege('anon', 'public.attestations_a_renouveler(uuid[], date)', 'execute'), 'lectures : l''équipe';
  assert not has_table_privilege('anon', 'public.company_references', 'select'), 'références : pas pour anon';
  assert (select relrowsecurity from pg_class where oid = 'public.company_references'::regclass), 'références : règles d''accès';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000f101', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-attestations@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a40000-0000-4000-8000-00000000f102', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-attestations-dehors@exemple.local', '{"full_name":"[Essai] Dehors"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000f101';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000f102';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active, reference_projects) values
  ('00000000-0000-4000-8000-0000000092a0', '[Essai] Attestations A', '[Essai] A', '{9985}', '{VD}', true, '[Essai] texte libre des références'),
  ('00000000-0000-4000-8000-0000000092b0', '[Essai] Attestations B', null, '{9985}', '{VD}', true, null);
-- A : AVS valable 200 jours ; impôts : une ancienne expirée (remplacée) et une qui expire dans 10 jours ; RC sans date ;
-- pas de registre du commerce ; un « autre » expiré. B : rien.
insert into public.company_documents (company_id, doc_type, label, storage_path, file_name, expires_on, created_at) values
  ('00000000-0000-4000-8000-0000000092a0', 'avs', null, '[Essai]/avs.pdf', 'avs.pdf', (now() at time zone 'Europe/Zurich')::date + 200, ((now() at time zone 'Europe/Zurich') - interval '30 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000092a0', 'impots', null, '[Essai]/impots-ancien.pdf', 'impots-ancien.pdf', (now() at time zone 'Europe/Zurich')::date - 300, ((now() at time zone 'Europe/Zurich') - interval '400 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000092a0', 'impots', null, '[Essai]/impots.pdf', 'impots.pdf', (now() at time zone 'Europe/Zurich')::date + 10, ((now() at time zone 'Europe/Zurich') - interval '20 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000092a0', 'rc', null, '[Essai]/rc.pdf', 'rc.pdf', null, ((now() at time zone 'Europe/Zurich') - interval '10 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000092a0', 'autre', 'Certificat ISO', '[Essai]/iso.pdf', 'iso.pdf', (now() at time zone 'Europe/Zurich')::date - 5, ((now() at time zone 'Europe/Zurich') - interval '100 days') at time zone 'Europe/Zurich');
-- Une offre que A prépare, remise dans 250 jours (après la fin de son AVS) : chantier gardé, pas déposée.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline) values
  ('00000000-0000-4000-8000-000000009201', 'simap', '[Essai] attestations 1', 'appel_offres', 'VD', 'Montreux', '[Essai] attestations 1', ((now() at time zone 'Europe/Zurich') + interval '250 days') at time zone 'Europe/Zurich');
insert into public.project_company_triage (project_id, company_id, decision, geste, origine) values
  ('00000000-0000-4000-8000-000000009201', '00000000-0000-4000-8000-0000000092a0', 'garder', gen_random_uuid(), 'entreprise');
insert into public.offer_drafts (project_id, company_id, kind, status, content) values
  ('00000000-0000-4000-8000-000000009201', '00000000-0000-4000-8000-0000000092a0', 'offre', 'brouillon', '{}');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f101","role":"authenticated"}', true) \g /dev/null

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000092a0';
  b constant uuid := '00000000-0000-4000-8000-0000000092b0';
  aujourdhui constant date := (now() at time zone 'Europe/Zurich')::date;
  v jsonb;
begin
  -- Aujourd'hui : AVS, impôts (la plus récente) prêtes, RC prête sans date (date à vérifier, 20261116150000) ; registre du commerce manque ; l'« autre » à renouveler.
  select jsonb_object_agg(coalesce(x.libelle, x.sorte), jsonb_build_array(x.etat, x.jours)) into v from public.attestations_de(a) x;
  assert v = jsonb_build_object('Attestation AVS', jsonb_build_array('prete', 200), 'Attestation des impôts', jsonb_build_array('prete', 10),
    'Assurance RC', jsonb_build_array('prete_sans_date', null), 'Extrait du registre du commerce', jsonb_build_array('manque', null),
    'Certificat ISO', jsonb_build_array('a_renouveler', -5)), format('aujourd''hui : %s', v);
  assert (select string_agg(x.sorte, ',' order by x.ordre) from public.attestations_de(a) x where x.ordre <= 4) = 'avs,impots,rc,registre_commerce',
    'les quatre sortes demandées, dans l''ordre';
  assert (select x.fichier from public.attestations_de(a) x where x.sorte = 'impots') = 'impots.pdf', 'la meilleure attestation d''impôts';
  -- À la remise d'une offre dans 30 jours : les impôts sont à renouveler.
  assert (select x.etat from public.attestations_de(a, aujourdhui + 30) x where x.sorte = 'impots') = 'a_renouveler', 'à la remise : à renouveler';
  -- B : rien de déposé, les quatre manquent.
  assert (select count(*) from public.attestations_de(b) x where x.etat = 'manque') = 4
    and (select count(*) from public.attestations_de(b)) = 4, 'B : quatre manquent';

  -- Sur l'accueil : impôts (30 jours), l'« autre » (expiré), l'AVS (avant la remise d'une offre) ; jamais l'ancienne
  -- attestation d'impôts remplacée, jamais la RC sans date.
  select jsonb_object_agg(x.sorte, x.raison) into v from public.attestations_a_renouveler(array[a, b]) x;
  assert v = '{"impots": "dans_30_jours", "autre": "expiree", "avs": "avant_une_offre"}'::jsonb, format('accueil : %s', v);
  assert (select x.nom_court from public.attestations_a_renouveler(array[a]) x limit 1) = '[Essai] A', 'nom court';
  assert (select count(*) from public.attestations_a_renouveler(array[b])) = 0, 'B : rien à renouveler (rien de déposé)';
  -- L'offre déposée, l'AVS n'est plus signalée.
  perform public.offre_deposer((select id from public.offer_drafts where company_id = a), 'simap');
  assert not exists (select 1 from public.attestations_a_renouveler(array[a]) x where x.sorte = 'avs'), 'offre déposée : l''AVS ne l''est plus';

  -- B. Références : ajout, ordre, modification (updated_at), contraintes ; le texte libre de la fiche ne change pas.
  insert into public.company_references (company_id, objet, maitre_ouvrage, lieu, annee, volume, contact, ordre) values
    (a, '[Essai] École de l''Exemple', '[Essai] Commune', 'Lausanne', 2025, 'Carrelage 900 m²', '[Essai] M. Exemple', 2),
    (a, '[Essai] Immeuble', null, null, 2024, null, null, 1);
  assert (select string_agg(objet, ' | ' order by ordre) from public.company_references where company_id = a) = '[Essai] Immeuble | [Essai] École de l''Exemple',
    'références dans l''ordre';
  update public.company_references set volume = 'Carrelage 950 m²', updated_at = ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich' where objet = '[Essai] École de l''Exemple';
  assert (select updated_at > now() - interval '1 minute' from public.company_references where objet = '[Essai] École de l''Exemple'), 'updated_at tenu à jour';
  begin
    insert into public.company_references (company_id, objet) values (a, '   ');
    assert false, 'objet vide';
  exception when check_violation then null;
  end;
  begin
    insert into public.company_references (company_id, objet, annee) values (a, '[Essai] x', 1800);
    assert false, 'année';
  exception when check_violation then null;
  end;
  assert (select reference_projects from public.companies where id = a) = '[Essai] texte libre des références', 'texte libre intact';
  delete from public.company_references where objet = '[Essai] Immeuble';
  assert (select count(*) from public.company_references where company_id = a) = 1, 'suppression';
end;
$$;

-- Hors de l'équipe : ni attestations, ni références, ni écriture.
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f102","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.attestations_de('00000000-0000-4000-8000-0000000092a0')), 'hors de l''équipe : attestations';
  assert not exists (select 1 from public.attestations_a_renouveler()), 'hors de l''équipe : accueil';
  assert not exists (select 1 from public.company_references), 'hors de l''équipe : références';
  begin
    insert into public.company_references (company_id, objet) values ('00000000-0000-4000-8000-0000000092a0', '[Essai] intrus');
    assert false, 'hors de l''équipe : écriture';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;

\echo 'attestations_et_references : tous les essais passent'
