-- Défaire la migration 20261117120000_adresse_des_devis_admin (lot 10), en une seule transaction : le déclencheur
-- companies_quote_domain reprend sa définition de 20261117100000 (tout membre de l'équipe peut de nouveau saisir,
-- changer ou retirer le domaine des devis par l'API ; la date reste au serveur) ; puis la migration quitte
-- supabase_migrations.schema_migrations.
--
-- Perdu : rien (aucune donnée). Ordre : avant docs/defaire/20261117110000_suppression_entreprise_admin.sql et
-- docs/defaire/20261117100000_adresse_des_devis.sql.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117120000_adresse_des_devis_admin.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117120000_adresse_des_devis_admin.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117120000') then
    raise exception 'une migration plus récente que 20261117120000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117120000') then
    raise exception 'la migration 20261117120000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

create or replace function public.companies_quote_domain()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Vide (ou que des blancs) : pas de domaine.
  if new.quote_domain is not null and new.quote_domain ~ '^\s*$' then
    new.quote_domain := null;
  end if;
  -- Un membre (ou anon) ne pose ni ne change la date de vérification ; il peut l'effacer.
  if current_user in ('authenticated', 'anon') and new.quote_domain_verified_at is not null
     and (tg_op = 'INSERT' or new.quote_domain_verified_at is distinct from old.quote_domain_verified_at) then
    raise exception 'La vérification du domaine des devis se fait par le serveur.' using errcode = '42501';
  end if;
  if tg_op = 'INSERT' then
    -- Par l'API (équipe ou serveur), une entreprise naît sans vérification ; une restauration de la base garde sa date.
    if current_user in ('authenticated', 'anon', 'service_role') then
      new.quote_domain_verified_at := null;
    end if;
    return new;
  end if;
  -- Le domaine change : la vérification d'avant ne vaut plus, même si la même écriture la pose.
  if new.quote_domain is distinct from old.quote_domain then
    new.quote_domain_verified_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function public.companies_quote_domain() from public, anon, authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261117120000';

commit;

notify pgrst, 'reload schema';
