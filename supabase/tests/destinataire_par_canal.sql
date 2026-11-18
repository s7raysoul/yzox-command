-- Essais de la migration 20261115250000 (le destinataire d'une lettre selon son canal) sur la base locale, sans rien y
-- laisser : transaction annulée. Une entreprise « [Essai] » (code 9993) qui a gardé huit chantiers, une lettre sur chacun :
-- les trois canaux, complets et incomplets, et deux lettres sans canal (la règle d'avant).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/destinataire_par_canal.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000098a0', '[Essai] Canal A', '{9993}', '{VD}', true);

-- 20261116220000 : une lettre ne part qu'avec la carte de l'entreprise complète pour son canal (signataire, fonction,
-- téléphone, e-mail ; adresse pour la poste) : les entreprises d'essai l'ont (champs vides seulement).
update public.companies set signatory_name = coalesce(signatory_name, '[Essai] Signataire'), signatory_role = coalesce(signatory_role, '[Essai] Fonction'),
  phone = coalesce(phone, '000 000 00 00'), email = coalesce(email, 'essai@example.invalid'), address = coalesce(address, '[Essai] Rue 1, 1000 Lausanne')
where created_at = now() and name like '[Essai]%';
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end)
select ('00000000-0000-4000-8000-0000000099' || x.n)::uuid, 'vd_camac', '[Essai] canal ' || x.n, 'enquete', 'VD', 'Vevey',
  '[Essai] canal ' || x.n, (now() at time zone 'Europe/Zurich')::date + 20
from (values ('01'), ('02'), ('03'), ('04'), ('05'), ('06'), ('07'), ('08')) as x(n);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-0000000098a0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.id::text like '00000000-0000-4000-8000-0000000099%';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, channel, recipient_email, recipient_name,
  recipient_address, recipient_phone)
select ('00000000-0000-4000-8000-00000009d1' || x.n)::uuid, ('00000000-0000-4000-8000-0000000099' || x.n)::uuid,
  '00000000-0000-4000-8000-0000000098a0', 'prise_de_contact', 'brouillon',
  '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte complet.", "cover_letter": "[Essai] Lettre complète."}',
  x.canal, x.email, x.nom, x.adresse, x.tel
from (values
  ('01', 'email', 'essai@example.invalid', null, null, null),
  ('02', 'email', null, '[Essai] Bureau', E'[Essai] Rue 1\n1800 Vevey', '000 000 00 00'),
  ('03', 'courrier', null, '[Essai] Bureau', E'[Essai] Rue 1\n1800 Vevey', null),
  ('04', 'courrier', 'essai@example.invalid', '[Essai] Bureau', '[Essai] Rue sans numéro postal', null),
  ('05', 'telephone', null, null, null, '000 000 00 00'),
  ('06', 'telephone', 'essai@example.invalid', '[Essai] Bureau', null, '  '),
  ('07', null, null, '[Essai] Bureau', E'[Essai] Rue 1\n1800 Vevey', '000 000 00 00'),
  ('08', null, 'essai@example.invalid', null, null, null)
) as x(n, canal, email, nom, adresse, tel);

do $$
declare
  a constant uuid := '00000000-0000-4000-8000-0000000098a0';
  v record;
  attendu jsonb := '{"01": false, "02": true, "03": false, "04": true, "05": false, "06": true, "07": true, "08": false}';
begin
  -- draft_readiness : manque le destinataire seulement quand le canal n'a pas de quoi partir (sans canal : l'e-mail).
  for v in select right(r.project_id::text, 2) as n, r.missing_recipient, r.letter_ready
           from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r
           where r.project_id::text like '00000000-0000-4000-8000-0000000099%' loop
    assert v.missing_recipient = (attendu ->> v.n)::boolean, format('lettre %s : sans destinataire %s', v.n, v.missing_recipient);
  end loop;
  assert (select count(*) from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r
          where r.project_id::text like '00000000-0000-4000-8000-0000000099%') = 8, 'huit lettres lues';
  -- Une seule lettre (p_draft) : la même règle.
  assert (select missing_recipient from public.draft_readiness((now() at time zone 'Europe/Zurich')::date, '00000000-0000-4000-8000-00000009d103'))
    = false, 'courrier complet, lu seul';
  -- Le rail suit : « sans destinataire » et manque_destinataire seulement pour les lettres incomplètes.
  for v in select right(x.project_id::text, 2) as n, x.blocage, x.manque_destinataire
           from public.chantiers_rail(array[a]) x where x.project_id::text like '00000000-0000-4000-8000-0000000099%' loop
    assert v.manque_destinataire = (attendu ->> v.n)::boolean and ((coalesce(v.blocage, '') = 'sans_destinataire') = (attendu ->> v.n)::boolean),
      format('rail, lettre %s : blocage %s, manque %s', v.n, v.blocage, v.manque_destinataire);
  end loop;
  -- day_counts aussi : les lettres prêtes de A sont exactement celles de draft_readiness (20261117556000 : day_counts ne compte
  -- plus les lettres bloquées, drafts_blocked, que la v4 ne lit plus).
  assert (public.day_counts((now() at time zone 'Europe/Zurich')::date, a) ->> 'drafts_letters_ready')::int
    = (select count(*) from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r where r.company_id = a and r.letter_ready),
    'day_counts : comme draft_readiness';
  assert not (public.day_counts((now() at time zone 'Europe/Zurich')::date, a) ? 'drafts_blocked'), 'day_counts : plus de drafts_blocked';
  assert (select count(*) from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r
          where r.company_id = a and not r.sendable) = 4, 'quatre lettres bloquées (02, 04, 06, 07)';
end;
$$;

rollback;

\echo 'destinataire_par_canal : tous les essais passent'
