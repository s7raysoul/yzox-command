-- Défaire la migration 20261116260000_choix_serie_garde (lot 4), en une seule transaction : serie_choisir reprend sa
-- définition de 20261116250000 (sans le verrou de chiffrage_reserver, sans exiger une série lisible ni une offre) ; puis
-- la migration quitte supabase_migrations.schema_migrations.
--
-- Ordre : d'abord (la plus récente du lot 4), puis 20261116250000… Le code n'en dépend pas : il vérifie déjà lui-même
-- qu'une série se lit (choisirLaSerie).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261116260000_choix_serie_garde.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261116260000_choix_serie_garde.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261116260000') then
    raise exception 'une migration plus récente que 20261116260000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261116260000') then
    raise exception 'la migration 20261116260000 n''est pas en place : rien à défaire';
  end if;
  raise notice 'aucune donnée perdue : une fonction redevient plus permissive';
end;
$$;

create or replace function public.serie_choisir(p_project uuid, p_company uuid, p_serie uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_le timestamptz := now();
begin
  if not (coalesce((select public.is_team_member()), false) or (select auth.role()) = 'service_role') then
    raise exception 'réservé à l''équipe' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project)
     or not exists (select 1 from public.companies c where c.id = p_company and c.is_active) then
    raise exception 'chantier ou entreprise introuvable' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company
             and d.kind = 'offre' and d.depose_le is not null) then
    raise exception 'L''offre est déposée : son chiffrage ne se relance plus.' using errcode = '55000';
  end if;
  if p_serie is null then
    delete from public.dossier_series_choix c where c.project_id = p_project and c.company_id = p_company;
    return jsonb_build_object('project', p_project, 'company', p_company, 'serie', null, 'retire', found);
  end if;
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.project_id = p_project) then
    raise exception 'série introuvable pour ce chantier' using errcode = 'P0002';
  end if;
  insert into public.dossier_series_choix as c (project_id, company_id, serie_id, choisie_le, choisie_par)
  values (p_project, p_company, p_serie, v_le, (select auth.uid()))
  on conflict (project_id, company_id) do update
    set serie_id = excluded.serie_id, choisie_le = excluded.choisie_le, choisie_par = excluded.choisie_par;
  return jsonb_build_object('project', p_project, 'company', p_company, 'serie', p_serie, 'choisie_le', v_le);
end;
$$;
revoke execute on function public.serie_choisir(uuid, uuid, uuid) from public, anon;
grant execute on function public.serie_choisir(uuid, uuid, uuid) to authenticated, service_role;

delete from supabase_migrations.schema_migrations where version = '20261116260000';

commit;
