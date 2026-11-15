-- Essais de la migration 20261115140000 (nom court de FS Carrelage) sur la base locale, dans une transaction annulée : on
-- rejoue sa requête sur une fiche « FS Carrelage » au nom court vide, puis sans fiche de ce nom.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/nom_court_fs_carrelage.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

do $$
declare
  n int;
  depuis timestamptz;
begin
  -- Une fiche « FS Carrelage » sans nom court (la vraie si elle existe, sinon une fiche « [Essai] » renommée pour l'essai).
  if not exists (select 1 from public.companies where name = 'FS Carrelage') then
    insert into public.companies (name, cfc_codes, cantons, is_active) values ('FS Carrelage', '{281.6}', '{VD}', false);
  end if;
  alter table public.companies disable trigger companies_updated_at;
  update public.companies set short_name = null where name = 'FS Carrelage';
  alter table public.companies enable trigger companies_updated_at;
  select updated_at into depuis from public.companies where name = 'FS Carrelage';

  -- La requête de la migration, à l'identique.
  alter table public.companies disable trigger companies_updated_at;
  update public.companies set short_name = 'Carrelage' where name = 'FS Carrelage' and short_name is null;
  get diagnostics n = row_count;
  alter table public.companies enable trigger companies_updated_at;
  assert n = 1 and (select short_name from public.companies where name = 'FS Carrelage') = 'Carrelage', 'nom court posé';
  assert (select updated_at from public.companies where name = 'FS Carrelage') = depuis, 'date de modification inchangée';

  -- Repassée : rien ne change (nom court déjà posé).
  update public.companies set short_name = 'Carrelage' where name = 'FS Carrelage' and short_name is null;
  get diagnostics n = row_count;
  assert n = 0, 'repassée : sans effet';

  -- Sans fiche de ce nom : aucune ligne, aucune erreur.
  update public.companies set name = '[Essai] autre nom' where name = 'FS Carrelage';
  update public.companies set short_name = 'Carrelage' where name = 'FS Carrelage' and short_name is null;
  get diagnostics n = row_count;
  assert n = 0, 'sans fiche FS Carrelage : rien';

  -- La migration est appliquée et la vraie fiche porte son nom court (lu hors des changements ci-dessus : annulés).
  assert exists (select 1 from supabase_migrations.schema_migrations where version = '20261115140000'), 'migration appliquée';
end;
$$;

rollback;

-- Après annulation : la fiche « FS Carrelage », si elle existe, a le nom court « Carrelage ».
do $$
begin
  assert not exists (select 1 from public.companies where name = 'FS Carrelage' and short_name is distinct from 'Carrelage'), 'FS Carrelage : Carrelage';
end;
$$;

\echo 'nom_court_fs_carrelage : tous les essais passent'
