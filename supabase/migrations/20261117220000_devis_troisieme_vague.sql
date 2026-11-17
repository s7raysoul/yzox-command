-- Lot 5 « le devis », troisième vague (17.11.2026) : la raison d'un devis abandonné, une relance préparée à la demande du
-- patron, la réponse gardée à une question du client, et le refus clair de supprimer une entreprise qui a un devis signé.
--
--   1. quotes.lost_reason : pourquoi le devis est abandonné (interne, jamais chez le client) ; l'équipe l'écrit.
--   2. follow_ups.reason accepte « a_la_demande » (une au plus par devis : la contrainte unique (quote_id, reason) reste).
--   3. quote_message_replies : la réponse préparée à une question du client, une par question. L'équipe la crée, la lit et
--      la corrige tant qu'elle n'est pas partie ; **l'envoi est éteint** (accord du patron attendu) : seul le serveur
--      (clé de service) peut la noter partie (status, sent_at, send_error) ; rien ne la supprime, sauf la cascade.
--   4. Une entreprise qui a un devis signé ne se supprime pas, même par un administrateur : refus net, avant toute
--      cascade (YZ016, « Cette entreprise a un devis signé : elle ne peut pas être supprimée. »). Sans lui, la cascade
--      butait sur le verrou du devis (YZ010, « Ce devis est signé : il ne peut pas être supprimé. »).
--
-- Aucune donnée écrite. Défaire : docs/defaire/20261117220000_devis_troisieme_vague.sql.

-- 1. La raison d'un devis abandonné.
alter table public.quotes add column lost_reason text check (char_length(lost_reason) between 1 and 500);
grant insert (lost_reason), update (lost_reason) on public.quotes to authenticated;

-- 2. La relance à la demande du patron.
alter table public.follow_ups drop constraint follow_ups_reason_check;
alter table public.follow_ups add constraint follow_ups_reason_check
  check (reason = any (array['sans_reponse'::text, 'permis_delivre'::text, 'a_la_demande'::text]));

-- 3. La réponse à une question du client, gardée ; l'envoi éteint.
alter table public.quote_messages add constraint quote_messages_id_quote_key unique (id, quote_id);
create table public.quote_message_replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null,
  quote_id uuid not null references public.quotes (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 5000),
  recipient_email text check (char_length(recipient_email) <= 320),
  status text not null default 'a_valider' check (status in ('a_valider', 'envoye')),
  sent_at timestamptz,
  send_error text check (char_length(send_error) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quote_message_replies_message_id_key unique (message_id),
  -- La question est bien une question de ce devis ; supprimée, la réponse part avec elle.
  constraint quote_message_replies_message_fkey foreign key (message_id, quote_id)
    references public.quote_messages (id, quote_id) on delete cascade,
  constraint quote_message_replies_partie check (status <> 'envoye' or sent_at is not null)
);
create index quote_message_replies_quote_id_idx on public.quote_message_replies (quote_id);
create trigger quote_message_replies_updated_at before update on public.quote_message_replies
  for each row execute function public.set_updated_at();
alter table public.quote_message_replies enable row level security;
create policy "Équipe : lecture des réponses aux clients" on public.quote_message_replies
  for select to authenticated using ((select public.is_team_member()));
create policy "Équipe : préparation des réponses aux clients" on public.quote_message_replies
  for insert to authenticated with check ((select public.is_team_member()));
create policy "Équipe : correction des réponses aux clients" on public.quote_message_replies
  for update to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()));
revoke all on public.quote_message_replies from anon, authenticated;
grant select on public.quote_message_replies to authenticated;
grant insert (message_id, quote_id, body, recipient_email, created_by) on public.quote_message_replies to authenticated;
grant update (body, recipient_email) on public.quote_message_replies to authenticated;
revoke delete, truncate on public.quote_message_replies from service_role;

-- Une réponse partie ne se corrige plus (le client l'a reçue).
create function public.quote_message_replies_partie_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'envoye' and (new.body, new.recipient_email, new.message_id, new.quote_id)
       is distinct from (old.body, old.recipient_email, old.message_id, old.quote_id) then
    raise exception 'Cette réponse est partie chez le client : elle ne se modifie plus.' using errcode = 'YZ017';
  end if;
  return new;
end;
$$;
revoke execute on function public.quote_message_replies_partie_garde() from public, anon, authenticated, service_role;
create trigger quote_message_replies_partie_garde before update on public.quote_message_replies
  for each row execute function public.quote_message_replies_partie_garde();

-- 4. Une entreprise qui a un devis signé ne se supprime pas : le refus le dit, avant la cascade.
create function public.companies_devis_signe_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.quotes q where q.company_id = old.id and q.accepted_at is not null) then
    raise exception 'Cette entreprise a un devis signé : elle ne peut pas être supprimée.' using errcode = 'YZ016';
  end if;
  return old;
end;
$$;
revoke execute on function public.companies_devis_signe_garde() from public, anon, authenticated, service_role;
-- « a_ » : avant companies_tri_avant_suppression (ordre alphabétique des déclencheurs « avant ») : rien ne s'écrit avant
-- le refus.
create trigger companies_a_devis_signe_garde before delete on public.companies
  for each row execute function public.companies_devis_signe_garde();
