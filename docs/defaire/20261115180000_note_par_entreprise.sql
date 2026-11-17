-- Défaire la migration 20261115180000_note_par_entreprise (v4.0), en une seule transaction : retrait de la vue
-- notes_par_entreprise et de ses fonctions de réglage, puis de la migration dans
-- supabase_migrations.schema_migrations. Aucune donnée n'avait été écrite.
--
-- Ordre pour défaire toute la v4.0 : ce script d'abord, puis 20261115170000, 20261115160000, 20261115150000,
-- 20261115140000, 20261115120000, 20261115110000, 20261115100000. Lancé quand une migration plus récente est en place, il
-- s'arrête sur une erreur claire, sans rien changer.
--
-- Quand : seulement APRÈS avoir republié un code qui ne lit pas la vue (docs/deploiement.md, « Défaire »).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115180000_note_par_entreprise.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115180000_note_par_entreprise.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il ne change rien.

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115180000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115180000') then
    raise exception 'une migration plus récente que 20261115180000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115180000') then
    raise exception '20261115180000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115180000') then
    raise exception 'une migration plus récente que 20261115180000 est en place : défaites-la d''abord';
  end if;
end;
$$;

drop view if exists public.notes_par_entreprise;
drop function if exists public.note_lot_exclu_par_texte(jsonb, text, text, jsonb, text, text);
drop function if exists public.note_lot_exclu_par_texte(jsonb, text, jsonb, text, text);
drop function if exists public.note_exclusions();
drop function if exists public.note_lots_larges();
drop function if exists public.note_familles();
drop function if exists public.note_codes_larges();

delete from supabase_migrations.schema_migrations where version = '20261115180000';

commit;
