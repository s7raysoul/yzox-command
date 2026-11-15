-- Essais de la migration 20261115160000 (nom court de FS Sanitaire et Chauffage) sur la base locale, dans une transaction
-- annulée : on rejoue sa requête sur une fiche « FS Sanitaire et Chauffage » au nom court vide, puis sans fiche de ce nom.
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/nom_court_fs_chauffage.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

do $$
declare
  n int;
  depuis timestamptz;
begin
  -- Une fiche « FS Sanitaire et Chauffage » sans nom court (la vraie si elle existe, sinon une fiche créée pour l'essai,
  -- inactive, annulée avec la transaction).
  if not exists (select 1 from public.companies where name = 'FS Sanitaire et Chauffage') then
    insert into public.companies (name, cfc_codes, cantons, is_active) values ('FS Sanitaire et Chauffage', '{24}', '{VD}', false);
  end if;
  alter table public.companies disable trigger companies_updated_at;
  update public.companies set short_name = null where name = 'FS Sanitaire et Chauffage';
  alter table public.companies enable trigger companies_updated_at;
  select updated_at into depuis from public.companies where name = 'FS Sanitaire et Chauffage';

  -- La requête de la migration, à l'identique.
  alter table public.companies disable trigger companies_updated_at;
  update public.companies set short_name = 'Chauffage' where name = 'FS Sanitaire et Chauffage' and short_name is null;
  get diagnostics n = row_count;
  alter table public.companies enable trigger companies_updated_at;
  assert n = 1 and (select short_name from public.companies where name = 'FS Sanitaire et Chauffage') = 'Chauffage', 'nom court posé';
  assert (select updated_at from public.companies where name = 'FS Sanitaire et Chauffage') = depuis, 'date de modification inchangée';

  -- Repassée : rien ne change (nom court déjà posé).
  update public.companies set short_name = 'Chauffage' where name = 'FS Sanitaire et Chauffage' and short_name is null;
  get diagnostics n = row_count;
  assert n = 0, 'repassée : sans effet';

  -- Sans fiche de ce nom : aucune ligne, aucune erreur.
  update public.companies set name = '[Essai] autre nom' where name = 'FS Sanitaire et Chauffage';
  update public.companies set short_name = 'Chauffage' where name = 'FS Sanitaire et Chauffage' and short_name is null;
  get diagnostics n = row_count;
  assert n = 0, 'sans fiche FS Sanitaire et Chauffage : rien';

  -- Les deux moments du renommage en ligne : fiche encore à l'ancien nom quand la v4.0 passe (20261115100000 la trouve),
  -- ou déjà renommée (20261115160000 la trouve). Les deux requêtes rejouées à l'identique sur une fiche au nom court vide.
  update public.companies set name = 'FS Chauffage et Sanitaire', short_name = null where name = '[Essai] autre nom';
  update public.companies c set short_name = v.court
  from (values ('FS Chauffage et Sanitaire', 'Chauffage'), ('FS Plâtrerie et Peinture', 'Plâtrerie'),
    ('MS Charpente et Couverture', 'Charpente'), ('Uniform', 'Menuiserie'), ('APS Concept Carrelage', 'Carrelage')) as v(nom, court)
  where c.name = v.nom and c.short_name is null;
  update public.companies set short_name = 'Chauffage' where name = 'FS Sanitaire et Chauffage' and short_name is null;
  assert (select short_name from public.companies where name = 'FS Chauffage et Sanitaire') = 'Chauffage', 'ancien nom : Chauffage';
  update public.companies set name = 'FS Sanitaire et Chauffage', short_name = null where name = 'FS Chauffage et Sanitaire';
  update public.companies c set short_name = v.court
  from (values ('FS Chauffage et Sanitaire', 'Chauffage'), ('FS Plâtrerie et Peinture', 'Plâtrerie'),
    ('MS Charpente et Couverture', 'Charpente'), ('Uniform', 'Menuiserie'), ('APS Concept Carrelage', 'Carrelage')) as v(nom, court)
  where c.name = v.nom and c.short_name is null;
  assert (select short_name from public.companies where name = 'FS Sanitaire et Chauffage') is null, 'nouveau nom : 20261115100000 ne la trouve pas';
  update public.companies set short_name = 'Chauffage' where name = 'FS Sanitaire et Chauffage' and short_name is null;
  assert (select short_name from public.companies where name = 'FS Sanitaire et Chauffage') = 'Chauffage', 'nouveau nom : Chauffage';

  -- La migration est appliquée et la vraie fiche porte son nom court (lu hors des changements ci-dessus : annulés).
  assert exists (select 1 from supabase_migrations.schema_migrations where version = '20261115160000'), 'migration appliquée';
end;
$$;

rollback;

-- Après annulation : la fiche « FS Sanitaire et Chauffage », si elle existe, a le nom court « Chauffage ».
do $$
begin
  assert not exists (select 1 from public.companies where name = 'FS Sanitaire et Chauffage' and short_name is distinct from 'Chauffage'), 'FS Sanitaire et Chauffage : Chauffage';
end;
$$;

\echo 'nom_court_fs_chauffage : tous les essais passent'
