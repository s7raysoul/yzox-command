-- Défaire la migration 20261117220000_devis_troisieme_vague (lot 5), en une seule transaction : le refus de supprimer une
-- entreprise qui a un devis signé, la table des réponses aux clients, la relance « à la demande » et la raison d'un devis
-- abandonné sont retirés ; puis la migration quitte supabase_migrations.schema_migrations.
--
-- Perdu : les réponses préparées aux questions des clients, les raisons d'abandon. S'arrête s'il reste des relances « à la
-- demande » (follow_ups.reason = 'a_la_demande') : supprimez-les ou classez-les d'abord. Une entreprise qui a un devis
-- signé reste non supprimable (le verrou du devis de 20261117200000 refuse la cascade, avec son propre message).
--
-- Ordre : d'abord (la plus récente du lot 5), puis 20261117210000. Quand : après avoir remis le code d'avant (celui qui
-- n'écrit ni lost_reason, ni quote_message_replies, ni de relance « a_la_demande »).
--
--   en ligne : psql "<chaîne de connexion de la base>" -v ON_ERROR_STOP=1 -f docs/defaire/20261117220000_devis_troisieme_vague.sql
--   en local : docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < docs/defaire/20261117220000_devis_troisieme_vague.sql
--
-- Aucune méta-commande psql. Une erreur annule tout ; passé une seconde fois, il s'arrête sans rien changer.

begin;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version > '20261117220000') then
    raise exception 'une migration plus récente que 20261117220000 est en place : défaites-la d''abord';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261117220000') then
    raise exception 'la migration 20261117220000 n''est pas en place : rien à défaire';
  end if;
  if exists (select 1 from public.follow_ups where reason = 'a_la_demande') then
    raise exception 'des relances « à la demande » existent (%) : supprimez-les ou classez-les avant de défaire',
      (select count(*) from public.follow_ups where reason = 'a_la_demande');
  end if;
  raise notice 'réponses aux clients (perdues) : % ; raisons d''abandon (perdues) : %',
    (select count(*) from public.quote_message_replies), (select count(*) from public.quotes where lost_reason is not null);
end;
$$;

drop trigger companies_a_devis_signe_garde on public.companies;
drop function public.companies_devis_signe_garde();
drop table public.quote_message_replies;
drop function public.quote_message_replies_partie_garde();
alter table public.quote_messages drop constraint quote_messages_id_quote_key;
alter table public.follow_ups drop constraint follow_ups_reason_check;
alter table public.follow_ups add constraint follow_ups_reason_check
  check (reason = any (array['sans_reponse'::text, 'permis_delivre'::text]));
alter table public.quotes drop column lost_reason;

delete from supabase_migrations.schema_migrations where version = '20261117220000';

commit;
