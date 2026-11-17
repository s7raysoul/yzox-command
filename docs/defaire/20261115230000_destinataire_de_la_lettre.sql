-- Défaire la migration 20261115230000_destinataire_de_la_lettre (v4.0), en une seule transaction : retrait des colonnes
-- channel, recipient_kind, recipient_name, recipient_address et recipient_phone de offer_drafts, puis de la migration
-- dans supabase_migrations.schema_migrations.
--
-- Attention, données : le canal et le destinataire écrits depuis la mise à jour dans ces colonnes sont perdus (l'e-mail,
-- recipient_email, reste). À passer seulement APRÈS avoir republié un code qui ne les lit ni ne les écrit.
--
-- Ordre pour défaire toute la v4.0 : 20261115260000, 20261115250000, 20261115240000, puis ce script, puis 20261115220000, 20261115210000, 20261115200000,
-- 20261115190000, 20261115180000, 20261115170000, 20261115160000, 20261115150000, 20261115140000, 20261115120000,
-- 20261115110000, 20261115100000. Lancé quand une migration plus récente est en place, il s'arrête sur une erreur claire,
-- sans rien changer.
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261115230000_destinataire_de_la_lettre.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261115230000_destinataire_de_la_lettre.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une deuxième fois, il ne change rien.

begin;

-- Garde (17.11.2026, comme les scripts des migrations suivantes) : seulement si 20261115230000 est en place et la plus récente ;
-- passé une seconde fois, ce script s'arrête sans rien changer.
do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115230000') then
    raise exception 'une migration plus récente que 20261115230000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261115230000') then
    raise exception '20261115230000 n''est pas en place : rien à défaire';
  end if;
end;
$$;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261115230000') then
    raise exception 'une migration plus récente que 20261115230000 est en place : défaites-la d''abord';
  end if;
end;
$$;

alter table public.offer_drafts
  drop column if exists channel,
  drop column if exists recipient_kind,
  drop column if exists recipient_name,
  drop column if exists recipient_address,
  drop column if exists recipient_phone;

delete from supabase_migrations.schema_migrations where version = '20261115230000';

commit;
