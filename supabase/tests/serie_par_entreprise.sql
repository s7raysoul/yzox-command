-- Essais des migrations 20261116240000 (une série plus récente n'est pas cachée par l'échec du dernier chiffrage) et
-- 20261116250000 (le choix d'une série, par chantier et par entreprise) sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprises, compte, chantiers, offres, séries et chiffrages « [Essai] » (code 9991).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/serie_par_entreprise.sql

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
  ('e5ae0000-0000-4000-8000-00000000fe01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-serie-entreprise@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5ae0000-0000-4000-8000-00000000fe01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000f1a0', '[Essai] Lot A', '[Essai] A', '{9991}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000f1b0', '[Essai] Lot B', '[Essai] B', '{9991}', '{VD}', true);
-- P1 : le scénario du relecteur (A seule) ; P2 : un appel d'offres à deux lots (A et B) ; P3 : un autre chantier.
insert into public.projects (id, source, source_ref, kind, canton, commune, title, offer_deadline)
select x.id::uuid, 'simap', '[Essai] série par entreprise ' || x.n, 'appel_offres', 'VD', 'Nyon', '[Essai] série par entreprise ' || x.n, ((now() at time zone 'Europe/Zurich') + interval '20 days') at time zone 'Europe/Zurich'
from (values ('00000000-0000-4000-8000-00000000f101', '1'), ('00000000-0000-4000-8000-00000000f102', '2'), ('00000000-0000-4000-8000-00000000f103', '3')) x(id, n);
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end) values
  ('00000000-0000-4000-8000-00000000f104', 'vd_camac', '[Essai] destinataire corrigé', 'enquete', 'VD', 'Nyon', '[Essai] destinataire corrigé',
   (now() at time zone 'Europe/Zurich')::date + 20);
insert into public.project_company_triage (project_id, company_id, decision, geste, origine)
select p.id, c.id, 'garder', gen_random_uuid(), 'entreprise'
from public.projects p cross join public.companies c
where p.source_ref like '[Essai] série par entreprise %' and c.id in ('00000000-0000-4000-8000-00000000f1a0', '00000000-0000-4000-8000-00000000f1b0');
insert into public.offer_drafts (id, project_id, company_id, kind, status, content, created_at)
select gen_random_uuid(), p.id, c.id, 'offre', 'brouillon', '{"cover_letter": "[Essai]"}', ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'
from public.projects p cross join public.companies c
where p.source_ref like '[Essai] série par entreprise %' and c.id in ('00000000-0000-4000-8000-00000000f1a0', '00000000-0000-4000-8000-00000000f1b0');
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000fd1a1', '00000000-0000-4000-8000-00000000f101', 'dossier-series/00000000-0000-4000-8000-00000000f101/a/[Essai] A.xlsx',
   '[Essai] A.xlsx', repeat('a', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '3 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000fd2a1', '00000000-0000-4000-8000-00000000f102', 'dossier-series/00000000-0000-4000-8000-00000000f102/a/[Essai] lot A.xlsx',
   '[Essai] lot A.xlsx', repeat('b', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '200 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000fd2b1', '00000000-0000-4000-8000-00000000f102', 'dossier-series/00000000-0000-4000-8000-00000000f102/b/[Essai] lot B.xlsx',
   '[Essai] lot B.xlsx', repeat('c', 64), 1, 'xlsx', true, true, ((now() at time zone 'Europe/Zurich') - interval '200 days') at time zone 'Europe/Zurich'),
  ('00000000-0000-4000-8000-0000000fd3a1', '00000000-0000-4000-8000-00000000f103', 'dossier-series/00000000-0000-4000-8000-00000000f103/a/[Essai] autre.xlsx',
   '[Essai] autre.xlsx', repeat('d', 64), 1, 'xlsx', true, true, now());
insert into public.estimates (id, project_id, company_id, status, file_name, positions, serie_id, source_empreinte, lecture, source) values
  ('00000000-0000-4000-8000-0000000fe1a1', '00000000-0000-4000-8000-00000000f101', '00000000-0000-4000-8000-00000000f1a0', 'done', '[Essai] A.xlsx',
   '[{"unit_price": 10}]', '00000000-0000-4000-8000-0000000fd1a1', repeat('a', 64), '{"version": 1, "lue_le": "2026-11-14T10:00:00Z"}', 'dossier'),
  ('00000000-0000-4000-8000-0000000fe2a1', '00000000-0000-4000-8000-00000000f102', '00000000-0000-4000-8000-00000000f1a0', 'done', '[Essai] lot A.xlsx',
   '[{"unit_price": 10}]', '00000000-0000-4000-8000-0000000fd2a1', repeat('b', 64), '{"version": 1}', 'depot');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fe01","role":"authenticated"}', true) \g /dev/null
create function pg_temp.bordereau(p uuid, c uuid) returns text language sql as $f$
  select x.bordereau || coalesce(' / ' || x.bordereau_raison, '') from public.lettres_et_offres(array[c]) x where x.project_id = p and x.kind = 'offre'
$f$;

-- =====================================================================================================================
-- 20261116240000 : A choisie et chiffrée ; le rectificatif D arrive ; un essai échoue : D n'est pas caché.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f1a0';
  p1 constant uuid := '00000000-0000-4000-8000-00000000f101';
begin
  perform public.serie_choisir(p1, a, '00000000-0000-4000-8000-0000000fd1a1');
  assert pg_temp.bordereau(p1, a) = 'chiffre', format('A chiffrée : %s', pg_temp.bordereau(p1, a));
end;
$$;
reset role;
insert into public.dossier_series (id, project_id, path, name, empreinte, taille, format, lisible, remplissable, deposee_le) values
  ('00000000-0000-4000-8000-0000000fd1d1', '00000000-0000-4000-8000-00000000f101', 'dossier-series/00000000-0000-4000-8000-00000000f101/d/[Essai] D.xlsx',
   '[Essai] D.xlsx', repeat('e', 64), 1, 'xlsx', true, true, now() + interval '1 minute');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fe01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f1a0';
  p1 constant uuid := '00000000-0000-4000-8000-00000000f101';
begin
  assert pg_temp.bordereau(p1, a) = 'a_choisir / Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.', 'D arrive';
end;
$$;
reset role;
update public.estimates set error = 'La série ne se lit pas.' where id = '00000000-0000-4000-8000-0000000fe1a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fe01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f1a0';
  p1 constant uuid := '00000000-0000-4000-8000-00000000f101';
begin
  assert pg_temp.bordereau(p1, a)
    = 'a_choisir / Une série de prix plus récente est arrivée : choisissez laquelle chiffrer. Le dernier chiffrage a échoué : La série ne se lit pas.',
    format('D et l''échec : %s', pg_temp.bordereau(p1, a));
  -- A choisie de nouveau (après D) : plus de série plus récente qui attend : l'échec se dit seul.
  perform public.serie_choisir(p1, a, '00000000-0000-4000-8000-0000000fd1a1');
end;
$$;
reset role;
update public.dossier_series_choix set choisie_le = now() + interval '2 minutes' where serie_id = '00000000-0000-4000-8000-0000000fd1a1';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fe01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f1a0';
  p1 constant uuid := '00000000-0000-4000-8000-00000000f101';
begin
  assert pg_temp.bordereau(p1, a) like 'dernier_echec / Le dernier chiffrage a échoué : La série ne se lit pas. Le chiffrage affiché est celui de « [Essai] A.xlsx ».',
    format('échec seul : %s', pg_temp.bordereau(p1, a));
end;
$$;

-- =====================================================================================================================
-- 20261116250000 : deux lots, deux entreprises, deux séries.
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f1a0';
  b constant uuid := '00000000-0000-4000-8000-00000000f1b0';
  p2 constant uuid := '00000000-0000-4000-8000-00000000f102';
  j jsonb;
begin
  -- A a chiffré son dépôt (lot A) ; deux séries : A n'a rien choisi mais son chiffrage tient ; B doit choisir.
  assert pg_temp.bordereau(p2, a) = 'chiffre', format('A : %s', pg_temp.bordereau(p2, a));
  assert pg_temp.bordereau(p2, b) like 'a_choisir / 2 séries%', format('B : %s', pg_temp.bordereau(p2, b));
  -- B choisit le lot B : A n'est pas touchée ; B a sa série retenue.
  j := public.serie_choisir(p2, b, '00000000-0000-4000-8000-0000000fd2b1');
  assert j ->> 'serie' = '00000000-0000-4000-8000-0000000fd2b1', format('choix : %s', j);
  assert pg_temp.bordereau(p2, a) = 'chiffre', 'A : toujours chiffrée sur son lot';
  assert pg_temp.bordereau(p2, b) = 'aucun', format('B : à chiffrer, %s', pg_temp.bordereau(p2, b));
  -- chiffrage_reserver : A ne se chiffre pas sur la série de B quand elle a choisi la sienne ; B, sur la sienne.
  perform public.serie_choisir(p2, a, '00000000-0000-4000-8000-0000000fd2a1');
  assert not public.chiffrage_reserver(p2, a, repeat('c', 64)), 'A sur la série de B : non';
  assert public.chiffrage_reserver(p2, b, repeat('c', 64)), 'B sur la sienne';
  -- Une série d'un autre chantier : refusée ; retirer son choix ; une entreprise une seule série par chantier.
  begin perform public.serie_choisir(p2, a, '00000000-0000-4000-8000-0000000fd3a1'); assert false, 'série d''un autre chantier';
  exception when no_data_found or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> 'P0002' then raise; end if; null; end;
  j := public.serie_choisir(p2, a, null);
  assert (j ->> 'retire')::boolean and not exists (select 1 from public.dossier_series_choix where project_id = p2 and company_id = a), 'choix retiré';
  -- Un membre n'écrit pas le choix directement.
  begin
    insert into public.dossier_series_choix (project_id, company_id, serie_id) values (p2, a, '00000000-0000-4000-8000-0000000fd2a1');
    assert false, 'écriture directe';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000f1a0';
  p2 constant uuid := '00000000-0000-4000-8000-00000000f102';
begin
  -- Une seule série par chantier et par entreprise.
  begin
    insert into public.dossier_series_choix (project_id, company_id, serie_id) values
      (p2, a, '00000000-0000-4000-8000-0000000fd2a1'), (p2, a, '00000000-0000-4000-8000-0000000fd2b1');
    assert false, 'deux séries pour A';
  exception when unique_violation then null;
  end;
  -- Une série d'un autre chantier refusée par la base elle-même.
  begin
    insert into public.dossier_series_choix (project_id, company_id, serie_id) values (p2, a, '00000000-0000-4000-8000-0000000fd3a1');
    assert false, 'série d''un autre chantier (clé)';
  exception when foreign_key_violation then null;
  end;
  -- Le nettoyage du matin épargne le lot A (chiffré par A) et le lot B (choisi par B, offre en préparation) ;
  -- sans le choix de B, le lot B part.
  set local role service_role;
  assert not exists (select 1 from public.dossier_series_a_nettoyer() n where n.project_id = p2), 'nettoyage : les deux lots épargnés';
  reset role;
  begin
    delete from public.dossier_series_choix where project_id = p2 and company_id = '00000000-0000-4000-8000-00000000f1b0';
    assert (select array_agg(n.id) from public.dossier_series_a_nettoyer() n where n.project_id = p2)
      = array['00000000-0000-4000-8000-0000000fd2b1'::uuid], 'nettoyage : sans choix, le lot B part';
    raise exception using errcode = 'P0001', message = 'défaire';
  exception when raise_exception then null;
  end;
  assert exists (select 1 from public.dossier_series_choix where project_id = p2 and company_id = '00000000-0000-4000-8000-00000000f1b0'), 'choix de B remis';
  -- Une offre déposée : plus de choix.
  update public.offer_drafts set depose_le = now(), depose_par = 'simap' where project_id = p2 and company_id = '00000000-0000-4000-8000-00000000f1b0';
end;
$$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5ae0000-0000-4000-8000-00000000fe01","role":"authenticated"}', true) \g /dev/null
do $$
begin
  begin
    perform public.serie_choisir('00000000-0000-4000-8000-00000000f102', '00000000-0000-4000-8000-00000000f1b0', '00000000-0000-4000-8000-0000000fd2a1');
    assert false, 'offre déposée';
  exception when object_not_in_prerequisite_state or sqlstate 'PGRST' then if pg_temp.code_de(sqlstate, sqlerrm) <> '55000' then raise; end if; null;
  end;
end;
$$;

-- Le destinataire corrigé à la main : un membre pose la date (l'heure de la base), ne l'efface jamais ; le serveur, si.
do $$
declare
  l uuid := (select d.id from public.offer_drafts d where d.project_id = '00000000-0000-4000-8000-00000000f101'
             and d.company_id = '00000000-0000-4000-8000-00000000f1a0');
  r record;
begin
  update public.offer_drafts set recipient_email = null, destinataire_corrige_le = '2000-01-01' where id = l;
  select destinataire_corrige_le, updated_at into r from public.offer_drafts where id = l;
  assert r.destinataire_corrige_le = now() and r.updated_at = now(), format('date posée : %s', r);
  -- Une autre écriture la laisse ; une nouvelle correction la repose.
  update public.offer_drafts set content = content where id = l;
  assert (select destinataire_corrige_le = now() from public.offer_drafts where id = l), 'gardée';
  begin
    update public.offer_drafts set destinataire_corrige_le = null where id = l;
    assert false, 'effacée par un membre';
  exception when insufficient_privilege then null;
  end;
  -- Une lettre créée par un membre avec une date : l'heure de la base.
  insert into public.offer_drafts (project_id, company_id, kind, status, content, destinataire_corrige_le)
  values ('00000000-0000-4000-8000-00000000f104', '00000000-0000-4000-8000-00000000f1b0', 'prise_de_contact', 'brouillon',
          '{"email_subject": "[Essai]", "email_body": "[Essai]"}', ((now() at time zone 'Europe/Zurich') + interval '3 days') at time zone 'Europe/Zurich')
  returning id into l;
  assert (select destinataire_corrige_le = now() from public.offer_drafts where id = l), 'à la création';
end;
$$;
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
do $$
declare
  l uuid := (select d.id from public.offer_drafts d where d.project_id = '00000000-0000-4000-8000-00000000f101'
             and d.company_id = '00000000-0000-4000-8000-00000000f1a0');
begin
  update public.offer_drafts set destinataire_corrige_le = '2026-11-01T10:00:00Z' where id = l;
  assert (select destinataire_corrige_le = '2026-11-01T10:00:00Z' from public.offer_drafts where id = l), 'serveur : telle quelle';
  update public.offer_drafts set destinataire_corrige_le = null where id = l;
  assert (select destinataire_corrige_le is null from public.offer_drafts where id = l), 'serveur : effacée';
end;
$$;
reset role;
-- La reprise des choix : aucune ancienne série choisie en local, aucun choix repris hors de cet essai.
do $$ begin
  assert not exists (select 1 from public.dossier_series_choix c where c.project_id not in
    ('00000000-0000-4000-8000-00000000f101', '00000000-0000-4000-8000-00000000f102', '00000000-0000-4000-8000-00000000f103',
     '00000000-0000-4000-8000-00000000f104')), 'reprise : 0';
end; $$;

rollback;

\echo 'serie_par_entreprise : tous les essais passent'
