-- Essais de la migration 20261117520000 (l'e-mail et l'alerte du matin comptent « Vos lettres et offres » comme l'écran) sur
-- la base locale, sans rien y laisser : transaction annulée. Entreprise, compte, chantier, lettres, devis et relance
-- « [Essai] » (code 9970), plus les lignes réelles de la base locale (comparées, jamais à une valeur fixe).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/lettres_et_offres_pour_le_matin.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c40000-0000-4000-8000-00000000db01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-lettres-matin@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c40000-0000-4000-8000-00000000db01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000dba0', '[Essai] Matin', '[Essai] M', '{9970}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000db01', 'vd_camac', '[Essai] matin 1', 'enquete', 'VD', 'Nyon', '[Essai] matin 1', (now() at time zone 'Europe/Zurich')::date + 10),
  ('00000000-0000-4000-8000-00000000db02', 'vd_camac', '[Essai] matin 2', 'enquete', 'VD', 'Nyon', '[Essai] matin 2', (now() at time zone 'Europe/Zurich')::date + 10);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine) values
  ('00000000-0000-4000-8000-00000000db02', '00000000-0000-4000-8000-00000000dba0', 'garder', gen_random_uuid(), 'entreprise');
-- « À relancer » : L1, partie, sa date de relance arrivée sans relance préparée ; L2, « Personne n'a répondu », à rappeler.
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, sent_at, recipient_email, next_action_on) values
  ('00000000-0000-4000-8000-0000000db0a1', '00000000-0000-4000-8000-00000000db01', '00000000-0000-4000-8000-00000000dba0', 'prise_de_contact', 'envoye',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', now() - interval '10 days', 'client@exemple.local', (now() at time zone 'Europe/Zurich')::date - 1);
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, outcome, outcome_updated_at) values
  ('00000000-0000-4000-8000-0000000db0a2', '00000000-0000-4000-8000-00000000db02', '00000000-0000-4000-8000-00000000dba0', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai]", "email_body": "[Essai]"}', 'telephone', 'pas_joint', now());
-- « Est-elle partie ? » : la relance d'un devis réservée, jamais confirmée.
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, sent_at, sent_version, sent_channel, sent_to, outcome) values
  ('00000000-0000-4000-8000-0000000db0b1', '00000000-0000-4000-8000-00000000dba0', '[Essai] matin devis', '[Essai]', 'done',
   '[{"unit_price": 100, "quantity": 1}]', 100, 1, '[Essai] Client', now() - interval '10 days', 1, 'main_propre', 'client@exemple.local', 'devis');
insert into public.follow_ups (quote_id, reason, status, subject, body, recipient_email, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000db0b1', 'a_la_demande', 'envoye', '[Essai]', '[Essai]', 'client@exemple.local', now(), 'Envoi en cours');

-- Les autres familles, pour comparer aussi leurs colonnes (relecture) : une offre gardée à remise à venir, sans aucune des
-- attestations demandées (le seul chemin par attestations_de : pieces_manquantes), avec un chiffrage dont positions n'est pas
-- un tableau (rien ne l'empêche dans la table : la liste ne doit pas casser) ; une lettre à relire ; une lettre à imprimer ;
-- une lettre postée avec sa relance par la poste en préparation.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline) values
  ('00000000-0000-4000-8000-00000000db03', 'simap', '[Essai] matin 3', 'appel_offres', 'VD', 'Nyon', '[Essai] matin 3', now() + interval '20 days');
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-00000000db0' || n)::uuid, 'vd_camac', '[Essai] matin ' || n, 'enquete', 'VD', 'Nyon', '[Essai] matin ' || n,
  (now() at time zone 'Europe/Zurich')::date + 10
from generate_series(4, 6) n;
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select ('00000000-0000-4000-8000-00000000db0' || n)::uuid, '00000000-0000-4000-8000-00000000dba0', 'garder', gen_random_uuid(), 'entreprise'
from generate_series(3, 6) n;
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_civilite, recipient_name,
  recipient_address, recipient_email, sent_at, sent_via) values
  ('00000000-0000-4000-8000-0000000db0a3', '00000000-0000-4000-8000-00000000db03', '00000000-0000-4000-8000-00000000dba0', 'offre', 'brouillon', null,
   '{"cover_letter": "[Essai] Offre.", "questions": ["[Essai] ?"]}', null, null, null, 'adjudicateur@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000db0a4', '00000000-0000-4000-8000-00000000db04', '00000000-0000-4000-8000-00000000dba0', 'prise_de_contact', 'brouillon', 'email',
   '{"email_subject": "[Essai] Votre projet", "email_body": "[Essai] Bonjour."}', null, null, null, 'client@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000db0a5', '00000000-0000-4000-8000-00000000db05', '00000000-0000-4000-8000-00000000dba0', 'prise_de_contact', 'pret', 'courrier',
   '{"cover_letter": "[Essai] Lettre."}', 'madame', '[Essai] Mme Destinataire', '[Essai] Rue du Lac 1, 1260 Nyon', null, null, null),
  ('00000000-0000-4000-8000-0000000db0a6', '00000000-0000-4000-8000-00000000db06', '00000000-0000-4000-8000-00000000dba0', 'prise_de_contact', 'envoye', 'courrier',
   '{"cover_letter": "[Essai] Lettre."}', 'madame', '[Essai] Mme Destinataire', '[Essai] Rue du Lac 1, 1260 Nyon', null, now() - interval '14 days', 'courrier');
insert into public.estimates (id, project_id, company_id, status, file_name, positions, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-0000000db0e1', '00000000-0000-4000-8000-00000000db03', '00000000-0000-4000-8000-00000000dba0', 'done', '[Essai].xlsx',
   '{"pas": "un tableau"}', repeat('a', 64), '{"version": 1}', 'depot');
insert into public.relances_postales (draft_id, rang, texte, recipient_civilite, recipient_name, recipient_address) values
  ('00000000-0000-4000-8000-0000000db0a6', 1, '[Essai] Relance.', 'madame', '[Essai] Mme Destinataire', '[Essai] Rue du Lac 1, 1260 Nyon');

-- Ce que voit un membre de l'équipe : les lignes entières, et leur nombre par famille.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c40000-0000-4000-8000-00000000db01","role":"authenticated"}', true) \g /dev/null
create temporary table vu_equipe as
  select c.choix, (select coalesce(jsonb_agg(to_jsonb(x) order by x.famille_ordre, x.rang), '[]') from public.lettres_et_offres(c.choix) x) as lignes
  from (values (null::uuid[]), (array['00000000-0000-4000-8000-00000000dba0'::uuid])) c(choix);
grant select on vu_equipe to service_role;
-- 20261117530000 : l'équipe lit aussi les comptes (les mêmes que la clé de service, vérifiés plus bas).
create temporary table comptes_equipe as select c.choix, (select jsonb_agg(to_jsonb(k) order by k.famille_ordre) from public.lettres_et_offres_comptes(c.choix) k) as comptes
  from (values (null::uuid[]), (array['00000000-0000-4000-8000-00000000dba0'::uuid])) c(choix);
grant select on comptes_equipe to service_role;
reset role;

-- La clé de service : les mêmes lignes, et des comptes égaux aux lignes de chaque famille.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  v record;
  k record;
  n integer;
begin
  for v in select * from vu_equipe loop
    assert (select coalesce(jsonb_agg(to_jsonb(x) order by x.famille_ordre, x.rang), '[]') from public.lettres_et_offres(v.choix) x) = v.lignes,
      format('choix %s : le service voit les mêmes lignes', v.choix);
    assert (select count(*) from public.lettres_et_offres_comptes(v.choix)) = 5, 'cinq familles';
    for k in select * from public.lettres_et_offres_comptes(v.choix) loop
      select count(*) into n from jsonb_array_elements(v.lignes) l where l ->> 'famille' = k.famille;
      assert k.nombre = n, format('choix %s, %s : %s rendu, %s lignes', v.choix, k.famille, k.nombre, n);
      select count(*) into n from jsonb_array_elements(v.lignes) l where l ->> 'famille' = k.famille and l ->> 'partie_sorte' = 'relance_devis';
      assert k.devis = n, format('choix %s, %s : %s devis', v.choix, k.famille, k.devis);
    end loop;
    assert (select jsonb_agg(to_jsonb(kk) order by kk.famille_ordre) from public.lettres_et_offres_comptes(v.choix) kk)
         = (select e.comptes from comptes_equipe e where e.choix is not distinct from v.choix), format('choix %s : équipe = service', v.choix);
  end loop;
  -- L'entreprise d'essai : deux à relancer (la date arrivée sans relance préparée, le rappel), une relance de devis peut-être partie.
  assert (select k2.nombre from public.lettres_et_offres_comptes(array['00000000-0000-4000-8000-00000000dba0'::uuid]) k2 where k2.famille = 'a_relancer') = 2,
    'à relancer : 2';
  assert (select (k2.nombre, k2.devis)::text from public.lettres_et_offres_comptes(array['00000000-0000-4000-8000-00000000dba0'::uuid]) k2 where k2.famille = 'est_elle_partie') = '(1,1)',
    'est-elle partie : 1 relance de devis';
  -- Les autres familles sont bien lues par la clé de service (et comparées plus haut, colonnes comprises).
  assert exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000dba0'::uuid]) l
                 where l.draft_id = '00000000-0000-4000-8000-0000000db0a3' and l.famille = 'offres_a_preparer' and l.pieces_manquantes > 0
                   and l.prix_postes is null), 'offre à préparer : des pièces manquent ; positions illisible : pas de nombre, pas de panne';
  assert exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000dba0'::uuid]) l
                 where l.draft_id = '00000000-0000-4000-8000-0000000db0a4' and l.famille = 'lettres_a_relire'), 'lettre à relire';
  assert exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000dba0'::uuid]) l
                 where l.draft_id = '00000000-0000-4000-8000-0000000db0a5' and l.famille = 'lettres_a_imprimer'), 'lettre à imprimer';
  assert exists (select 1 from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000dba0'::uuid]) l
                 where l.draft_id = '00000000-0000-4000-8000-0000000db0a6' and l.relance_postale_id is not null), 'relance par la poste';
end;
$$;
reset role;

-- anon : ni la lecture ni les comptes ; un compte hors de l'équipe : rien dans la lecture, des zéros dans les comptes.
set local role anon;
do $$ begin
  begin perform * from public.lettres_et_offres_comptes(); assert false, 'anon : comptes'; exception when insufficient_privilege then null; end;
  begin perform * from public.lettres_et_offres(); assert false, 'anon : lecture'; exception when insufficient_privilege then null; end;
end; $$;
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c40000-0000-4000-8000-00000000dbff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert not exists (select 1 from public.lettres_et_offres()), 'hors de l''équipe : rien';
  assert not public.equipe_ou_service(), 'hors de l''équipe : ni équipe ni service';
  -- 20261117530000 : un compte hors de l'équipe lit les comptes, tous à zéro (lettres_et_offres ne lui rend rien).
  assert not exists (select 1 from public.lettres_et_offres_comptes() k where k.nombre <> 0 or k.devis <> 0)
     and (select count(*) from public.lettres_et_offres_comptes()) = 5, 'hors équipe : des zéros';
end; $$;
reset role;

rollback;

\echo 'lettres_et_offres_pour_le_matin : tous les essais passent'
