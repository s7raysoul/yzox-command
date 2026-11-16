-- Défaire la migration 20261117100000_adresse_des_devis (lot 10), en une seule transaction : companies.quote_domain,
-- companies.quote_domain_verified_at, leurs contraintes, leur index unique, leur déclencheur et sa fonction sont retirés ;
-- puis la migration quitte supabase_migrations.schema_migrations.
--
-- Perdu : les domaines des devis saisis pour chaque entreprise et leurs dates de vérification (le script les compte
-- avant). Les liens déjà envoyés sur le domaine d'une entreprise ne s'ouvrent plus si le code qui les reconnaît part
-- aussi : noter les domaines avant (select id, short_name, quote_domain, quote_domain_verified_at from companies
-- where quote_domain is not null;).
--
-- Quand : après avoir remis le code d'avant (qui ne lit ni n'écrit ces colonnes) ; le code du lot 10 casse sans elles.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117100000_adresse_des_devis.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117100000_adresse_des_devis.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117100000') then
    raise exception 'une migration plus récente que 20261117100000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117100000') then
    raise exception 'la migration 20261117100000 n''est pas en place : rien à défaire';
  end if;
  raise notice 'entreprises avec un domaine des devis (perdu) : % ; dont vérifiés : %',
    (select count(*) from public.companies where quote_domain is not null),
    (select count(*) from public.companies where quote_domain_verified_at is not null);
end;
$$;

drop trigger companies_quote_domain on public.companies;
drop function public.companies_quote_domain();
drop index public.companies_quote_domain_key;
alter table public.companies
  drop constraint companies_quote_domain_verified_at_check,
  drop constraint companies_quote_domain_reserve_check,
  drop constraint companies_quote_domain_format_check,
  drop column quote_domain_verified_at,
  drop column quote_domain;

delete from supabase_migrations.schema_migrations where version = '20261117100000';

commit;

notify pgrst, 'reload schema';
