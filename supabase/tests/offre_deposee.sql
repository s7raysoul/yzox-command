-- Essais de la migration 20261116100000 (offre déposée, ouverte dans la messagerie) sur la base locale, sans rien y
-- laisser : transaction annulée. Entreprise, comptes, chantiers, lettres et offres « [Essai] » (code 9984).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/offre_deposee.sql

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

do $$
begin
  assert has_function_privilege('authenticated', 'public.offre_deposer(uuid, text, timestamptz, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.offre_deposer(uuid, text, timestamptz, jsonb)', 'execute')
    and not has_function_privilege('anon', 'public.offre_retirer_depot(uuid)', 'execute')
    and not has_function_privilege('anon', 'public.lettre_ouverte_messagerie(uuid, boolean)', 'execute'), 'droits : l''équipe seulement';
end;
$$;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5a40000-0000-4000-8000-00000000f001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-depot@exemple.local', '{"full_name":"[Essai] Membre"}'),
  ('e5a40000-0000-4000-8000-00000000f002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-dehors@exemple.local', '{"full_name":"[Essai] Hors de l''équipe"}');
update public.profiles set role = 'membre' where id = 'e5a40000-0000-4000-8000-00000000f001';
delete from public.profiles where id = 'e5a40000-0000-4000-8000-00000000f002';
insert into public.companies (id, name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-0000000093a0', '[Essai] Dépôt A', '{9984}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline, inquiry_end)
select x.id::uuid, 'simap', '[Essai] depot ' || x.n, x.kind, 'VD', 'Montreux', '[Essai] depot ' || x.n,
  case when x.kind = 'appel_offres' then ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich' end,
  case when x.kind = 'enquete' then (now() at time zone 'Europe/Zurich')::date + 20 end
from (values
  ('00000000-0000-4000-8000-000000009301', '1', 'appel_offres'),
  ('00000000-0000-4000-8000-000000009302', '2', 'enquete'),
  ('00000000-0000-4000-8000-000000009303', '3', 'appel_offres')) as x(id, n, kind);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, '00000000-0000-4000-8000-0000000093a0', 'garder', gen_random_uuid(), 'entreprise'
from public.projects p where p.source_ref like '[Essai] depot %';
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, recipient_email) values
  ('00000000-0000-4000-8000-00000009d301', '00000000-0000-4000-8000-000000009301', '00000000-0000-4000-8000-0000000093a0', 'offre', 'brouillon',
   '{"cover_letter": "[Essai] Lettre [à compléter : effectif]", "questions": ["[Essai] Question ?"]}', 'essai@example.invalid'),
  ('00000000-0000-4000-8000-00000009d302', '00000000-0000-4000-8000-000000009302', '00000000-0000-4000-8000-0000000093a0', 'prise_de_contact', 'brouillon',
   '{"email_subject": "[Essai] Objet", "email_body": "[Essai] Texte."}', 'essai@example.invalid'),
  ('00000000-0000-4000-8000-00000009d303', '00000000-0000-4000-8000-000000009303', '00000000-0000-4000-8000-0000000093a0', 'offre', 'ignore',
   '{"cover_letter": "[Essai] Lettre"}', null);
-- L'offre a été créée il y a cinq jours (20261116150000 : un dépôt ne se date pas avant le jour de création de l'offre).
update public.offer_drafts set created_at = ((now() at time zone 'Europe/Zurich') - interval '5 days') at time zone 'Europe/Zurich' where id = '00000000-0000-4000-8000-00000009d301';

-- Une offre ne se dépose que sur une offre (contrainte, même en écrivant directement).
do $$
begin
  begin
    update public.offer_drafts set depose_le = now(), depose_par = 'simap' where id = '00000000-0000-4000-8000-00000009d302';
    assert false, 'dépôt sur une lettre : refusé';
  exception when check_violation then null;
  end;
  begin
    update public.offer_drafts set depose_le = now() where id = '00000000-0000-4000-8000-00000009d301';
    assert false, 'dépôt sans façon : refusé';
  exception when check_violation then null;
  end;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f001","role":"authenticated"}', true) \g /dev/null
create function pg_temp.ligne(p uuid) returns record language sql as $f$
  select x.etape, x.sous_etat, x.hors_rail, x.blocage, x.a_relire, x.relance_a_faire, x.sent_via, x.listes
  from public.chantiers_rail(array['00000000-0000-4000-8000-0000000093a0'::uuid]) x where x.project_id = p
$f$;
create function pg_temp.etape(p uuid) returns text language sql as $f$
  select coalesce(x.etape, x.hors_rail) from public.chantiers_rail(array['00000000-0000-4000-8000-0000000093a0'::uuid]) x where x.project_id = p
$f$;
-- Chaque nombre égale sa liste (pour l'entreprise d'essai).
create function pg_temp.nombres(p_cas text) returns void language plpgsql as $f$
declare
  c jsonb := public.chantiers_page(array['00000000-0000-4000-8000-0000000093a0'::uuid], null, 0, 0) -> 'chiffres';
  k text;
begin
  foreach k in array array['garde', 'contacte', 'devis', 'signe', 'perdu', 'a_relire', 'relances'] loop
    assert coalesce(c -> 'etapes' ->> k, c -> 'hors_rail' ->> k, c ->> k)::int
      = (public.chantiers_page(array['00000000-0000-4000-8000-0000000093a0'::uuid], k, 0, 0, null, null, false) ->> 'total')::int,
      format('%s : %s, nombre = liste', p_cas, k);
  end loop;
end;
$f$;

do $$
declare
  ao constant uuid := '00000000-0000-4000-8000-000000009301';
  o constant uuid := '00000000-0000-4000-8000-00000009d301';
  j jsonb;
  e record;
begin
  -- Avant : Gardé, l'offre à compléter ; draft_readiness et draft_holes la voient.
  assert pg_temp.etape(ao) = 'garde', format('avant : %s', pg_temp.etape(ao));
  assert exists (select 1 from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r where r.draft_id = o)
    and exists (select 1 from public.draft_holes(o)), 'avant : à préparer';
  perform pg_temp.nombres('avant');

  -- Déposée sur simap, il manquait 5 prix : Devis pour l'entreprise, plus rien à faire pour partir.
  j := public.offre_deposer(o, 'simap', null, '{"prix": 5, "pieces": ["registre_commerce"]}');
  assert not (j ->> 'deja')::boolean and j ->> 'depose_par' = 'simap', format('dépôt : %s', j);
  select * into e from pg_temp.ligne(ao) as x(etape text, sous_etat text, hors_rail text, blocage text, a_relire boolean, relance boolean, sent_via text, listes text[]);
  assert e.etape = 'devis' and e.sous_etat = 'offre_deposee' and e.sent_via = 'simap' and not e.a_relire and e.blocage is null,
    format('déposée : %s %s %s %s', e.etape, e.sous_etat, e.sent_via, e.a_relire);
  assert not exists (select 1 from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r where r.draft_id = o)
    and not exists (select 1 from public.draft_holes(o)), 'déposée : plus rien à faire pour partir';
  assert (select depose_manques ->> 'prix' from public.offer_drafts where id = o) = '5'
    and (select depose_by from public.offer_drafts where id = o) = 'e5a40000-0000-4000-8000-00000000f001', 'ce qui manquait, et par qui';
  perform pg_temp.nombres('déposée');

  -- Corrigée (par la poste) : deja vrai ; questions parties en plus : toujours Devis.
  j := public.offre_deposer(o, 'poste', ((now() at time zone 'Europe/Zurich') - interval '1 day') at time zone 'Europe/Zurich');
  assert (j ->> 'deja')::boolean and (select depose_par from public.offer_drafts where id = o) = 'poste', 'dépôt corrigé';
  -- 20261116150000 : sans p_manques, ce qui manquait reste.
  assert (select depose_manques ->> 'prix' from public.offer_drafts where id = o) = '5', 'dépôt corrigé : ce qui manquait reste';
  update public.offer_drafts set status = 'envoye', sent_at = ((now() at time zone 'Europe/Zurich') - interval '2 days') at time zone 'Europe/Zurich', sent_via = 'app' where id = o;
  assert pg_temp.etape(ao) = 'devis', format('questions parties et déposée : %s', pg_temp.etape(ao));
  -- La relance du résultat, aujourd'hui : à relancer.
  update public.offer_drafts set next_action_on = (now() at time zone 'Europe/Zurich')::date where id = o;
  select * into e from pg_temp.ligne(ao) as x(etape text, sous_etat text, hors_rail text, blocage text, a_relire boolean, relance boolean, sent_via text, listes text[]);
  assert e.etape = 'devis' and e.relance and e.listes @> array['relances'], format('relance due : %s %s', e.relance, e.listes);
  perform pg_temp.nombres('relance');
  -- Perdue : plus en Devis (le rail garde alors « Gardé » quand l'entreprise a gardé le chantier, comme pour une lettre
  -- partie puis perdue aujourd'hui) ; gagnée : Signé.
  update public.offer_drafts set outcome = 'perdu', outcome_updated_at = now() where id = o;
  assert pg_temp.etape(ao) <> 'devis', format('perdue : %s', pg_temp.etape(ao));
  update public.offer_drafts set outcome = 'gagne' where id = o;
  assert pg_temp.etape(ao) = 'signe', format('gagnée : %s', pg_temp.etape(ao));
  update public.offer_drafts set outcome = null, outcome_updated_at = null, next_action_on = null, status = 'brouillon', sent_at = null, sent_via = null where id = o;

  -- Retirer le dépôt : de nouveau Gardé, à préparer ; une seconde fois : rien à retirer.
  j := public.offre_retirer_depot(o);
  assert j ->> 'depose_par_avant' = 'poste' and pg_temp.etape(ao) = 'garde'
    and exists (select 1 from public.draft_readiness((now() at time zone 'Europe/Zurich')::date) r where r.draft_id = o), 'retiré : comme avant';
  perform pg_temp.nombres('retiré');
  begin
    perform public.offre_retirer_depot(o);
    assert false, 'retirer deux fois';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;

  -- Refus : une lettre, une façon inconnue, une date à venir, ce qui manquait pas un objet, une offre écartée, introuvable.
  begin perform public.offre_deposer('00000000-0000-4000-8000-00000009d302', 'simap'); assert false, 'lettre';
  exception when invalid_parameter_value then null; end;
  begin perform public.offre_deposer(o, 'fax'); assert false, 'façon';
  exception when invalid_parameter_value then null; end;
  begin perform public.offre_deposer(o, 'simap', ((now() at time zone 'Europe/Zurich') + interval '3 days') at time zone 'Europe/Zurich'); assert false, 'à venir';
  exception when invalid_parameter_value then null; end;
  begin perform public.offre_deposer(o, 'simap', null, '[5]'); assert false, 'manques';
  exception when invalid_parameter_value then null; end;
  begin perform public.offre_deposer('00000000-0000-4000-8000-00000009d303', 'simap'); assert false, 'écartée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
  begin perform public.offre_deposer(gen_random_uuid(), 'simap'); assert false, 'introuvable';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null; end;
end;
$$;

-- D. Ouverte dans la messagerie : posée, gardée à la première date, retirée ; refusée sur une lettre partie ou écartée.
do $$
declare
  l constant uuid := '00000000-0000-4000-8000-00000009d302';
  j jsonb;
  d1 timestamptz;
begin
  j := public.lettre_ouverte_messagerie(l);
  d1 := (j ->> 'ouverte_messagerie_le')::timestamptz;
  assert d1 is not null and not (j ->> 'deja')::boolean, 'ouverte';
  j := public.lettre_ouverte_messagerie(l, true);
  assert (j ->> 'deja')::boolean and (j ->> 'ouverte_messagerie_le')::timestamptz = d1, 'ouverte deux fois : la première date';
  j := public.lettre_ouverte_messagerie(l, false);
  assert j ->> 'ouverte_messagerie_le' is null and (select ouverte_messagerie_le from public.offer_drafts where id = l) is null, 'retirée';
  begin perform public.lettre_ouverte_messagerie('00000000-0000-4000-8000-00000009d303'); assert false, 'écartée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
  update public.offer_drafts set status = 'envoye', sent_at = now() where id = l;
  begin perform public.lettre_ouverte_messagerie(l); assert false, 'partie';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null; end;
  begin perform public.lettre_ouverte_messagerie(l, null); assert false, 'ni vrai ni faux';
  exception when invalid_parameter_value then null; end;
end;
$$;

-- Hors de l'équipe : rien.
select set_config('request.jwt.claims', '{"sub":"e5a40000-0000-4000-8000-00000000f002","role":"authenticated"}', true) \g /dev/null
do $$
begin
  assert not exists (select 1 from public.offer_drafts), 'hors de l''équipe : aucune lettre';
  begin perform public.offre_deposer('00000000-0000-4000-8000-00000009d301', 'simap'); assert false, 'hors de l''équipe : dépôt';
  exception when insufficient_privilege then null; end;
  begin perform public.lettre_ouverte_messagerie('00000000-0000-4000-8000-00000009d301'); assert false, 'hors de l''équipe : messagerie';
  exception when insufficient_privilege then null; end;
end;
$$;

rollback;

\echo 'offre_deposee : tous les essais passent'
