-- Lot 5, finitions du devis : « Annuler » après « Question traitée » en une seule écriture (17.11.2026, point (w) de
-- formes-base.md, demande du développeur de devis-finitions-serveur, rouvrirLaQuestion).
--
-- rouvrir_question(p_message uuid, p_marque timestamptz) → uuid (le devis) : la question redevient en attente
-- (quote_messages.handled_at et handled_by à nul) seulement si aucune réponse à cette question n'est partie ni réservée
-- (quote_message_replies.status = 'envoye' : réservée « Envoi en cours » ou partie), et seulement si sa marque est encore
-- celle que l'écran a lue (p_marque = handled_at).
--   - Verrou : la question, puis sa réponse (for update). Une réservation en cours (envoyerReponse / renvoyerReponse, une
--     écriture sur la réponse) fait attendre ; finie, elle est vue : refus. À l'inverse, une réservation qui arrive pendant
--     la réouverture attend sa fin, puis part (la question rouverte redevient traitée par marquerRepondue).
--   - Refus, tous par public.refuser (corps lisible, statut 4xx) :
--       55000 → 409  Une réponse à cette question est déjà partie : elle reste traitée.
--       55000 → 409  La question attend déjà sa réponse : rechargez la page.
--       55000 → 409  La question a changé depuis : rechargez la page.
--       P0002 → 404  Question introuvable.
--     et 42501 (hors de l'équipe : « réservé à l'équipe »).
--   - Droits : l'équipe (authenticated, is_team_member) ; ni anon ni la clé de service. security invoker : les règles d'accès
--     et les droits de colonnes de l'équipe s'appliquent (handled_at, handled_by).
--
-- Aucune donnée écrite. Défaire : docs/defaire/20261117450000_rouvrir_question.sql.

create function public.rouvrir_question(p_message uuid, p_marque timestamptz)
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_quote uuid;
  v_marque timestamptz;
begin
  if not public.is_team_member() then
    raise exception 'rouvrir_question : réservé à l''équipe' using errcode = '42501';
  end if;

  -- La question d'abord, puis sa réponse : une réservation en cours (une écriture sur la réponse) fait attendre.
  select m.quote_id, m.handled_at into v_quote, v_marque
  from public.quote_messages m
  where m.id = p_message
  for update;
  if not found then
    perform public.refuser('P0002', 'Question introuvable.', 404);
  end if;
  perform 1 from public.quote_message_replies r where r.message_id = p_message for update;

  -- Relu après le verrou (nouvelle lecture) : une réponse réservée ou partie, même à l'instant, garde la question traitée.
  if exists (select 1 from public.quote_message_replies r where r.message_id = p_message and r.status = 'envoye') then
    perform public.refuser('55000', 'Une réponse à cette question est déjà partie : elle reste traitée.', 409);
  end if;
  if v_marque is null then
    perform public.refuser('55000', 'La question attend déjà sa réponse : rechargez la page.', 409);
  end if;
  if p_marque is null or v_marque <> p_marque then
    perform public.refuser('55000', 'La question a changé depuis : rechargez la page.', 409);
  end if;

  update public.quote_messages set handled_at = null, handled_by = null where id = p_message;
  return v_quote;
end;
$$;
revoke execute on function public.rouvrir_question(uuid, timestamptz) from public, anon, service_role;
grant execute on function public.rouvrir_question(uuid, timestamptz) to authenticated;
