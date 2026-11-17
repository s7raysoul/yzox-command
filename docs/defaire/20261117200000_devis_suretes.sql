-- Défaire la migration 20261117200000_devis_suretes (lot 5), en une seule transaction : le verrou du devis signé, la garde
-- de la preuve et du PDF signé, la réservation de l'envoi, le refus du prix manquant et le journal des envois sont retirés ;
-- quotes.copied_from part ; la description redevient obligatoire ; les droits d'avant reviennent ; puis la migration
-- quitte supabase_migrations.schema_migrations.
--
-- Perdu : le journal des envois (quote_envois) et les envois réservés en attente (quote_send_reservations : un e-mail
-- peut-être parti sans être noté) ; le lien d'une copie vers son original. Le script dit les trois comptes. S'arrête si un
-- devis a une description vide (devis sans plans) : remplissez-la ou supprimez ces devis d'abord.
--
-- Ordre : d'abord (la plus récente du lot 5 : après avoir défait 20261117210000 si elle est en place). Quand : après avoir
-- remis le code d'avant (celui qui n'appelle pas reserver_envoi_devis et n'écrit pas copied_from).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117200000_devis_suretes.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117200000_devis_suretes.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117200000') then
    raise exception 'une migration plus récente que 20261117200000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117200000') then
    raise exception 'la migration 20261117200000 n''est pas en place : rien à défaire';
  end if;
  if exists (select 1 from public.quotes where char_length(description) = 0) then
    raise exception 'des devis sans plans ont une description vide (%) : remplissez-la ou supprimez-les avant de défaire',
      (select count(*) from public.quotes where char_length(description) = 0);
  end if;
  raise notice 'envois gardés dans le journal (perdus) : % ; envois réservés en attente (perdus : un e-mail est peut-être parti) : % ; copies reliées à leur original : %',
    (select count(*) from public.quote_envois), (select count(*) from public.quote_send_reservations),
    (select count(*) from public.quotes where copied_from is not null);
end;
$$;

drop trigger quotes_journal_envoi on public.quotes;
drop function public.quotes_journal_envoi();
drop table public.quote_envois;

drop trigger quote_sent_pdfs_signe_garde on public.quote_sent_pdfs;
drop function public.quote_sent_pdfs_signe_garde();
drop trigger quote_acceptances_garde on public.quote_acceptances;
drop function public.quote_acceptances_garde();
drop trigger quotes_envoi_chiffre on public.quotes;
drop function public.quotes_envoi_chiffre();
drop trigger quotes_signe_verrouille on public.quotes;
drop trigger quotes_signe_garde on public.quotes;
drop function public.quotes_signe_verrouille();

drop function public.reserver_envoi_devis(uuid, integer, text, text, text, text, text, text, date, bytea, text, bytea, text, text, timestamptz);
drop table public.quote_send_reservations;

-- Les droits d'avant (relevé local du 17.11.2026).
revoke update (confirmation_sent_at) on public.quote_acceptances from service_role;
grant update, delete on public.quote_acceptances to service_role;
grant update, delete on public.quote_sent_tokens to service_role;
grant truncate on public.quotes to anon, authenticated;
grant truncate on public.quote_acceptances to authenticated;
revoke insert (id, company_id, title, client_name, client_address, client_email, client_phone, description, plans_folder,
  files, status, error, positions, remarks, total, model, input_tokens, output_tokens, version, created_by, created_at,
  updated_at, outcome, outcome_amount, outcome_note, next_action_on, outcome_updated_at, replied_at, quoted_at, number,
  group_id, project_id, works_start_on, site_lat, site_lon, site_label, site_located_at, show_site, copied_from)
  on public.quotes from authenticated;

alter table public.quotes drop column copied_from;
grant insert on public.quotes to authenticated;
alter table public.quotes drop constraint quotes_description_check;
alter table public.quotes add constraint quotes_description_check check (char_length(description) >= 1 and char_length(description) <= 10000);

drop function public.devis_prix_manquants(jsonb);

delete from supabase_migrations.schema_migrations where version = '20261117200000';

commit;
