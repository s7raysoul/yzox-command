-- Essais de la migration 20261117510000 (« Les plans se préparent » dans le rail) sur la base locale, sans rien y laisser :
-- transaction annulée. Entreprise, compte et devis « [Essai] » (code 9972).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/devis_en_preparation.sql

\set ON_ERROR_STOP on
begin;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c20000-0000-4000-8000-00000000d901', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-devis-preparation@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c20000-0000-4000-8000-00000000d901';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000d9a0', '[Essai] Préparation', '[Essai] PR', '{9972}', '{VD}', true);
-- P1 : se prépare (description vide) ; P2 : préparation ratée ; P3 : se lit (description posée) ; P4 : lecture ratée ;
-- P5 : se prépare (des blancs seuls).
insert into public.quotes (id, company_id, title, description, status, positions, total, version, client_name, error) values
  ('00000000-0000-4000-8000-0000000d90a1', '00000000-0000-4000-8000-00000000d9a0', '[Essai] P1', '', 'processing', '[]', 0, 0, '[Essai] Client', null),
  ('00000000-0000-4000-8000-0000000d90a2', '00000000-0000-4000-8000-00000000d9a0', '[Essai] P2', '', 'error', '[]', 0, 0, '[Essai] Client', '[Essai] plan publié introuvable'),
  ('00000000-0000-4000-8000-0000000d90a3', '00000000-0000-4000-8000-00000000d9a0', '[Essai] P3', '[Essai] Faïence', 'processing', '[]', 0, 0, '[Essai] Client', null),
  ('00000000-0000-4000-8000-0000000d90a4', '00000000-0000-4000-8000-00000000d9a0', '[Essai] P4', '[Essai] Faïence', 'error', '[]', 0, 0, '[Essai] Client', '[Essai] plans illisibles'),
  ('00000000-0000-4000-8000-0000000d90a5', '00000000-0000-4000-8000-00000000d9a0', '[Essai] P5', E'  \n ', 'processing', '[]', 0, 0, '[Essai] Client', null);

-- La description posée par le serveur (la clé de service la pose dans le code) : par cette aide, aux droits de son créateur.
create function pg_temp.poser_description(q uuid) returns void language sql security definer as $f$
  update public.quotes set description = '[Essai] Faïence' where id = q
$f$;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c20000-0000-4000-8000-00000000d901","role":"authenticated"}', true) \g /dev/null

create function pg_temp.etat(q uuid) returns text language sql as $f$
  select x.sous_etat || '|' || coalesce(x.blocage, '-') || '|' || coalesce(x.devis_statut, '-') || '|' || x.etape || '|' || array_to_string(x.listes, ',')
  from public.chantiers_rail_partiel(array['00000000-0000-4000-8000-00000000d9a0'::uuid], null, null, false, null) x where x.quote_id = q
$f$;

do $$
declare
  c constant uuid := '00000000-0000-4000-8000-00000000d9a0';
  e1 text := pg_temp.etat('00000000-0000-4000-8000-0000000d90a1');
  e2 text := pg_temp.etat('00000000-0000-4000-8000-0000000d90a2');
  e3 text := pg_temp.etat('00000000-0000-4000-8000-0000000d90a3');
  e4 text := pg_temp.etat('00000000-0000-4000-8000-0000000d90a4');
  e5 text := pg_temp.etat('00000000-0000-4000-8000-0000000d90a5');
  k jsonb;
begin
  -- Les mots : préparation (en cours, ratée) ; lecture (en cours, ratée) dès que la description est posée.
  assert split_part(e1, '|', 1) = 'preparation' and split_part(e1, '|', 2) = 'preparation_en_cours' and split_part(e1, '|', 3) = 'preparation', e1;
  assert split_part(e2, '|', 1) = 'erreur_preparation' and split_part(e2, '|', 2) = 'erreur_preparation' and split_part(e2, '|', 3) = 'erreur_preparation', e2;
  assert split_part(e3, '|', 1) = 'lecture' and split_part(e3, '|', 2) = 'lecture_en_cours' and split_part(e3, '|', 3) = 'lecture', e3;
  assert split_part(e4, '|', 1) = 'erreur_lecture' and split_part(e4, '|', 2) = 'erreur_lecture' and split_part(e4, '|', 3) = 'erreur_lecture', e4;
  assert split_part(e5, '|', 1) = 'preparation', format('blancs seuls : %s', e5);
  -- Rien d'autre ne change : la même étape et les mêmes listes qu'un devis en lecture (les nombres ne bougent pas).
  assert split_part(e1, '|', 4) = split_part(e3, '|', 4) and split_part(e1, '|', 5) = split_part(e3, '|', 5), format('%s / %s', e1, e3);
  assert split_part(e2, '|', 4) = split_part(e4, '|', 4) and split_part(e2, '|', 5) = split_part(e4, '|', 5), format('%s / %s', e2, e4);
  k := public.chantiers_page(array[c], null, 0, 0) -> 'chiffres';
  assert (k -> 'etapes' ->> 'devis')::integer = 5, format('cinq devis à l''étape Devis : %s', k -> 'etapes');
  -- chantiers_page et la recherche relaient les mêmes mots.
  assert (select string_agg(l ->> 'sous_etat' || '/' || coalesce(l ->> 'devis_statut', '-'), ',' order by l ->> 'titre')
          from jsonb_array_elements(public.chantiers_page(array[c], 'devis', 500, 0, null, null, false) -> 'lignes') l
          where l ->> 'quote_id' like '00000000-0000-4000-8000-0000000d90a%')
       = 'preparation/preparation,erreur_preparation/erreur_preparation,lecture/lecture,erreur_lecture/erreur_lecture,preparation/preparation',
    'chantiers_page';
  -- La description posée : la lecture part, le mot redevient « lecture ».
  perform pg_temp.poser_description('00000000-0000-4000-8000-0000000d90a1');
  assert split_part(pg_temp.etat('00000000-0000-4000-8000-0000000d90a1'), '|', 1) = 'lecture', 'description posée';
  assert public.devis_en_preparation('') and public.devis_en_preparation(null) and public.devis_en_preparation(E' \t\n')
     and not public.devis_en_preparation(' x '), 'devis_en_preparation';
end;
$$;
reset role;
set local role anon;
do $$ begin
  begin perform public.devis_en_preparation(''); assert false, 'anon'; exception when insufficient_privilege then null; end;
end; $$;
reset role;

rollback;

\echo 'devis_en_preparation : tous les essais passent'
