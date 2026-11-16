-- Lot 4 « la lettre et l'offre » : serie_choisir n'accepte plus trop, et ne passe plus entre la vérification et la
-- réservation d'un chiffrage (16.11.2026, relecture de 20261116250000).
--
--   - M3 : une série choisie doit être lisible (22023, « cette série ne se lit pas : elle ne peut pas être chiffrée ») et
--     l'entreprise doit avoir une offre (offer_drafts.kind = 'offre') sur ce chantier (P0002, « offre introuvable pour
--     cette entreprise sur ce chantier »). Retirer un choix (p_serie nul) reste permis.
--   - M9 : serie_choisir prend le verrou de chiffrage_reserver (pg_advisory_xact_lock(7314, chantier/entreprise)), au
--     même endroit (après les vérifications d'existence, avant de lire l'offre ou le choix) : les deux s'attendent l'une
--     l'autre, sans interblocage (un seul verrou chacune, pris en premier).
--
-- serie_choisir seule (mêmes paramètres, même retour). Aucune donnée écrite. Défaire :
-- docs/defaire/20261116260000_choix_serie_garde.sql.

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
  -- 20261116260000 : le verrou de chiffrage_reserver (même clé, au même endroit : après les vérifications d'existence, avant
  -- toute lecture de l'offre ou du choix) : un choix ne passe plus entre la vérification et la réservation d'un chiffrage.
  perform pg_advisory_xact_lock(7314, hashtext(p_project::text || '/' || p_company::text));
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
  -- 20261116260000 : seulement une série lisible (comme serieRetenuePour), et pour une entreprise qui a une offre sur ce
  -- chantier (le choix ne sert qu'à son offre). Retirer un choix (p_serie nul, plus haut) reste permis.
  if not exists (select 1 from public.dossier_series s where s.id = p_serie and s.lisible) then
    raise exception 'cette série ne se lit pas : elle ne peut pas être chiffrée' using errcode = '22023';
  end if;
  if not exists (select 1 from public.offer_drafts d where d.project_id = p_project and d.company_id = p_company and d.kind = 'offre') then
    raise exception 'offre introuvable pour cette entreprise sur ce chantier' using errcode = 'P0002';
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
