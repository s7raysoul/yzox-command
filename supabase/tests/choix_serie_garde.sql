-- Essais de la migration 20261116260000 (serie_choisir : une série lisible, une entreprise qui a une offre sur le
-- chantier ; le verrou de chiffrage_reserver) sur la base locale, sans rien y laisser : transaction annulée. Entreprises,
-- compte, chantier, offre, lettre et séries « [Essai] » (code 9994). Le croisement des deux sessions :
-- supabase/tests/choix_serie_verrous.sh.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/choix_serie_garde.sql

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
  ('e5b00000-0000-4000-8000-00000000fa01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-choix-serie-garde@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5b00000-0000-4000-8000-00000000fa01';
-- A : une offre ; B : une lettre de prise de contact seulement ; C : rien sur ce chantier.
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000fba0', '[Essai] Garde A', '[Essai] A', '{9994}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fbb0', '[Essai] Garde B', '[Essai] B', '{9994}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000fbc0', '[Essai] Garde C', '[Essai] C', '{9994}', '{VD}', true);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline) values
  ('00000000-0000-4000-8000-00000000fb01', 'simap', '[Essai] choix gardé', 'appel_offres', 'VD', 'Nyon', '[Essai] choix gardé', ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich');
insert into public.offer_drafts (project_id, company_id, kind, status, content) values
  ('00000000-0000-4000-8000-00000000fb01', '00000000-0000-4000-8000-00000000fba0', 'offre', 'brouillon', '{"cover_letter": "[Essai]"}'),
  ('00000000-0000-4000-8000-00000000fb01', '00000000-0000-4000-8000-00000000fbb0', 'prise_de_contact', 'brouillon', '{"email_subject": "[Essai]", "email_body": "[Essai]"}');
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, raison) values
  ('00000000-0000-4000-8000-0000000fb0a1', '00000000-0000-4000-8000-00000000fb01', 'dossier-series/00000000-0000-4000-8000-00000000fb01/a/[Essai] lisible.xlsx',
   '[Essai] lisible.xlsx', repeat('a', 64), 1, 'xlsx', true, true, null),
  ('00000000-0000-4000-8000-0000000fb0b1', '00000000-0000-4000-8000-00000000fb01', 'dossier-series/00000000-0000-4000-8000-00000000fb01/b/[Essai] illisible.pdf',
   '[Essai] illisible.pdf', repeat('b', 64), 1, 'pdf', false, false, '[Essai] Un PDF ne se lit pas.'),
  ('00000000-0000-4000-8000-0000000fb0c1', '00000000-0000-4000-8000-00000000fb01', 'dossier-series/00000000-0000-4000-8000-00000000fb01/c/[Essai] lisible.pdf',
   '[Essai] lisible.pdf', repeat('c', 64), 1, 'pdf', true, false, '[Essai] Un PDF ne se remplit pas.');

-- 1. En membre (le rejeu du relecteur), puis 2. avec la clé de service : les mêmes refus.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b00000-0000-4000-8000-00000000fa01","role":"authenticated"}', true) \g /dev/null
create function pg_temp.essais(qui text) returns void language plpgsql as $f$
declare
  p constant uuid := '00000000-0000-4000-8000-00000000fb01';
  a constant uuid := '00000000-0000-4000-8000-00000000fba0';
  j jsonb;
begin
  -- Une série illisible : refusée (22023), même pour l'entreprise qui a une offre.
  begin perform public.serie_choisir(p, a, '00000000-0000-4000-8000-0000000fb0b1'); assert false, qui || ' : illisible';
  exception when invalid_parameter_value then
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'cette série ne se lit pas : elle ne peut pas être chiffrée', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  -- Une entreprise sans offre sur ce chantier (une lettre de prise de contact seule, ou rien) : refusée (P0002).
  begin perform public.serie_choisir(p, '00000000-0000-4000-8000-00000000fbb0', '00000000-0000-4000-8000-0000000fb0a1'); assert false, qui || ' : lettre seule';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if;
    assert pg_temp.message_de(sqlstate, sqlerrm) = 'offre introuvable pour cette entreprise sur ce chantier', pg_temp.message_de(sqlstate, sqlerrm);
  end;
  begin perform public.serie_choisir(p, '00000000-0000-4000-8000-00000000fbc0', '00000000-0000-4000-8000-0000000fb0a1'); assert false, qui || ' : sans offre';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null;
  end;
  assert not exists (select 1 from public.dossier_series_choix c where c.project_id = p), qui || ' : rien retenu';
  -- Retirer un choix reste permis, même sans offre.
  j := public.serie_choisir(p, '00000000-0000-4000-8000-00000000fbc0', null);
  assert j ->> 'retire' = 'false', qui || ' : retrait sans offre';
  -- Une série lisible pour l'entreprise qui a une offre : acceptée ; lisible mais pas remplissable aussi (elle se chiffre,
  -- l'état dira « non_remplissable »).
  j := public.serie_choisir(p, a, '00000000-0000-4000-8000-0000000fb0a1');
  assert j ->> 'serie' = '00000000-0000-4000-8000-0000000fb0a1', qui || ' : lisible';
  j := public.serie_choisir(p, a, '00000000-0000-4000-8000-0000000fb0c1');
  assert j ->> 'serie' = '00000000-0000-4000-8000-0000000fb0c1', qui || ' : lisible, pas remplissable';
  j := public.serie_choisir(p, a, null);
  assert (j ->> 'retire')::boolean, qui || ' : retrait';
end;
$f$;
select pg_temp.essais('membre') \g /dev/null
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
select pg_temp.essais('serveur') \g /dev/null
reset role;

-- 3. Une offre ignorée reste une offre : le choix est permis (le relecteur demande kind = 'offre').
update public.offer_drafts set status = 'ignore' where project_id = '00000000-0000-4000-8000-00000000fb01' and company_id = '00000000-0000-4000-8000-00000000fba0';
do $$ begin
  perform public.serie_choisir('00000000-0000-4000-8000-00000000fb01', '00000000-0000-4000-8000-00000000fba0', '00000000-0000-4000-8000-0000000fb0a1');
end; $$;

-- 4. « Remettre à trier » supprime la lettre d'offre et laisse le choix : il reste retirable, même si sa série ne se lit
-- plus. Les deux exigences ne valent que pour poser un choix.
delete from public.offer_drafts where project_id = '00000000-0000-4000-8000-00000000fb01' and company_id = '00000000-0000-4000-8000-00000000fba0';
update public.dossier_series set lisible = false, remplissable = false, raison = '[Essai] ne se lit plus'
where id = '00000000-0000-4000-8000-0000000fb0a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5b00000-0000-4000-8000-00000000fa01","role":"authenticated"}', true) \g /dev/null
do $$
declare j jsonb;
begin
  assert exists (select 1 from public.dossier_series_choix c where c.project_id = '00000000-0000-4000-8000-00000000fb01'
                 and c.company_id = '00000000-0000-4000-8000-00000000fba0' and c.serie_id = '00000000-0000-4000-8000-0000000fb0a1'), 'le choix reste';
  -- Le reposer : refusé (plus d'offre, série illisible) ; le retirer : permis.
  begin
    perform public.serie_choisir('00000000-0000-4000-8000-00000000fb01', '00000000-0000-4000-8000-00000000fba0', '00000000-0000-4000-8000-0000000fb0a1');
    assert false, 'reposé sans offre';
  -- La série illisible est refusée la première (22023) : l'offre absente ne peut pas être le refus attendu ici.
  exception when invalid_parameter_value then null;
  end;
  j := public.serie_choisir('00000000-0000-4000-8000-00000000fb01', '00000000-0000-4000-8000-00000000fba0', null);
  assert (j ->> 'retire')::boolean, format('retrait après « Remettre à trier » : %s', j);
  assert not exists (select 1 from public.dossier_series_choix c where c.project_id = '00000000-0000-4000-8000-00000000fb01'), 'choix retiré';
end;
$$;
reset role;

-- 5. Le verrou : serie_choisir prend celui de chiffrage_reserver (7314, chantier/entreprise) dans sa transaction.
do $$ begin
  assert exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.classid = 7314 and l.pid = pg_backend_pid()
                 and l.objid = hashtext('00000000-0000-4000-8000-00000000fb01/00000000-0000-4000-8000-00000000fba0')::oid), 'verrou 7314';
end; $$;

rollback;

\echo 'choix_serie_garde : tous les essais passent'
