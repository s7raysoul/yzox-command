-- Le devis après « Ne pas relancer » : un rappel, une fois, un mois plus tard (décision du patron, 18.11.2026 : « Me le
-- rappeler une fois »), et ce qui va avec.
--
-- 1. L'écart d'une relance, daté et attribué. follow_ups.updated_at ne suffit pas : il bouge à chaque écriture de la ligne
--    (reprise par la tâche du matin, renvoi, n'importe quelle colonne) et ne dit pas qui a écarté. Deux colonnes :
--    ecartee_le (le moment de l'écart) et ecartee_par ('patron' ou 'office'), tenues par le déclencheur
--    follow_ups_trace_ecart, sur toute insertion et toute modification : une relance qui passe à « ignore » prend l'heure, et
--    'patron' seulement si l'écart vient de relance_ecarter (point 4) ; toute autre écriture est un écart d'office ; sans
--    changement de statut, la trace reste celle d'avant (personne ne l'écrit à la main) ; une relance qui quitte « ignore »
--    la perd. follow_ups_suivi_termine (l'écart d'office après un envoi raté, suivi terminé ou chantier écarté) dit
--    'office'. Les lignes déjà écartées : ecartee_le = updated_at (la meilleure date connue), 'office' pour une lettre au
--    message d'échec (le seul écart d'office reconnaissable), 'patron' sinon (aucune relance, ni en production ni en local,
--    le 18.11.2026). « Pas de date de relance » se tait pour un écart du patron seulement (ecartee_par, à la place du message
--    d'échec de 20261117540000).
-- 2. Le rappel : day_gestures, une sorte nouvelle, rappel_devis (ref 'devis'). Un devis envoyé, à l'étape « devis », ni
--    signé ni à renvoyer, sans date de relance ni relance à valider, pas laissé, dont la dernière relance écartée par le
--    patron l'a été il y a 30 jours ou plus (jour de Zurich de l'écart + 30 ≤ p_today). Une seule sorte par devis : il n'est
--    jamais en plus d'un autre geste. event_at : le moment de l'écart ; due_on : nul ; amount_ht : comme « sans suite ».
--    day_counts : une clé de plus, g_rappel_devis (44 clés sans entreprise, 45 avec). Il reste jusqu'à une réponse : gagné ou
--    perdu (les chemins existants), une date de relance (le devis redevient daté), ou « Le laisser ». Un nouvel écart (après
--    une reprise ou un renvoi) date un nouveau mois.
-- 3. « Le laisser » : quotes.laisse_le (le moment) et quotes.laisse_par (qui). Un devis laissé ne réclame plus rien de
--    lui-même, même écarté de nouveau : ni rappel, ni « sans suite », ni « Pas de date de relance ». Une date posée ou une
--    relance proposée le refont suivre comme les autres. Un renvoi lève « laissé » (quotes_renvoi_leve_laisse : une nouvelle
--    date d'envoi, sent_at ; une correction du devis ne le lève pas) : il repart comme un devis qui vient d'être envoyé.
--    devis_laisser(p_devis, p_entreprise) et son « Annuler », devis_annuler_laisser(p_devis, p_entreprise, p_laisse_le) :
--    l'équipe seule, refus lisibles (public.refuser), avec les droits du propriétaire (l'équipe n'écrit pas ces colonnes).
-- 4. « Ne pas relancer » en une seule fois (décision du patron, 18.11.2026) : relance_ecarter(p_relance, p_entreprise) écarte
--    la relance (seulement si elle est encore à valider), efface toujours la date de relance de sa lettre, de son offre ou de
--    son devis (arrivée ou à venir ; un devis signé, gagné ou perdu, une lettre gagnée ou perdue : la date n'est pas touchée),
--    date et signe l'écart « par le patron », dans une seule transaction : la tâche du matin ne lit jamais un état à moitié
--    fait. Toute date présente ensuite a été posée après l'écart. Le déclencheur follow_ups_reprise_garde refuse que la tâche
--    du matin (la clé de service) fasse revenir une relance écartée par le patron tant que sa lettre, son offre ou son devis
--    n'a pas de date de relance : elle lit le devis puis ses relances en deux fois et ne reprend jamais un non du patron sur
--    une date d'avant. Une demande explicite de l'équipe (« Relancer » un devis, qui réutilise la même ligne) passe toujours,
--    et l'écart d'avant ne compte plus. Pas d'« Annuler » : l'écran n'en a pas.
-- 5. Un sujet, un seul compte (demande du développeur, 18.11.2026 : une lettre à date arrivée comptait deux fois, en « suivi »
--    de day_gestures et dans « Relancez N lettres et offres ») : day_gestures ne rend plus de « suivi » pour une lettre ou une
--    offre (ref 'envoi') ; g_suivi ne compte que les devis, les clés ne changent pas. La famille « à relancer » dit ces lettres.
--    Une « offre gardée » (offre_gardee) ne sort plus pour un chantier dont l'offre est déposée (« Signé », ou « à relancer »
--    le jour venu). La relance d'un message commun se dit chez l'entreprise signataire (sa lettre porte la relance) et dans
--    « toutes » : la liste des chantiers s'y aligne (pour une entreprise membre choisie seule, le chantier reste à son étape,
--    sans « Relance due », « Pas de date de relance » ni date de relance). Et la liste des chantiers ne dit plus « Relance
--    due » ni « Pas de date de relance » pour la lettre d'un chantier écarté (la base refuse sa relance depuis 20261117460000).
--
-- Défaire : docs/defaire/20261117550000_devis_rappel_un_mois.sql (les colonnes partent : les « laisser » posés sont perdus).

-- 1. L'écart d'une relance.
alter table public.follow_ups
  add column ecartee_le timestamp with time zone,
  add column ecartee_par text;
alter table public.follow_ups
  add constraint follow_ups_ecartee_par_check check (ecartee_par is null or ecartee_par in ('patron', 'office')),
  add constraint follow_ups_ecart_complet check ((ecartee_le is null) = (ecartee_par is null) and (status = 'ignore' or ecartee_le is null));
comment on column public.follow_ups.ecartee_le is 'Le moment où la relance a été écartée (« ignore ») ; nul sinon.';
comment on column public.follow_ups.ecartee_par is 'Qui l''a écartée : patron (« Ne pas relancer ») ou office (la base, l''application) ; nul sinon.';

update public.follow_ups f
set ecartee_le = f.updated_at,
  ecartee_par = case when f.draft_id is not null and nullif(btrim(coalesce(f.send_error, '')), '') is not null then 'office' else 'patron' end
where f.status = 'ignore';

create function public.follow_ups_trace_ecart()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Après follow_ups_suivi_termine (ordre des noms) : il a pu écarter la relance d'office. « Par le patron » seulement pour
  -- l'écart fait par relance_ecarter (« Ne pas relancer », qui le dit pour sa transaction) ; toute autre écriture qui écarte
  -- une relance (le code, un déclencheur) est un écart d'office. Sur toute écriture : la trace ne s'écrit jamais d'elle-même
  -- (sans changement de statut, elle reste celle d'avant).
  if new.status = 'ignore' and (tg_op = 'INSERT' or old.status is distinct from 'ignore') then
    new.ecartee_le := now();
    new.ecartee_par := case when coalesce(current_setting('erigo.ecart_patron', true), '') = 'on' then 'patron' else 'office' end;
  elsif new.status = 'ignore' then
    new.ecartee_le := old.ecartee_le;
    new.ecartee_par := old.ecartee_par;
  else
    new.ecartee_le := null;
    new.ecartee_par := null;
  end if;
  return new;
end;
$$;
revoke all on function public.follow_ups_trace_ecart() from public, anon, authenticated, service_role;
create trigger follow_ups_trace_ecart before insert or update on public.follow_ups
  for each row execute function public.follow_ups_trace_ecart();

-- 4. « Ne pas relancer » en une seule fois.
create function public.relance_ecarter(p_relance uuid, p_entreprise uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  f record;
  v_entreprise uuid;
  v_date date;
  v_garde boolean := false;
  v_le timestamptz;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'relance_ecarter : réservé à l''équipe' using errcode = '42501';
  end if;
  -- La relance d'abord (une réservation d'envoi en cours fait attendre), puis sa lettre ou son devis.
  select r.id, r.status, r.draft_id, r.quote_id into f from public.follow_ups r where r.id = p_relance for update;
  if not found then
    perform public.refuser('P0002', 'Relance introuvable.', 404);
  end if;
  v_entreprise := coalesce((select d.company_id from public.offer_drafts d where d.id = f.draft_id),
                           (select q.company_id from public.quotes q where q.id = f.quote_id));
  if v_entreprise is distinct from p_entreprise then
    perform public.refuser('P0002', 'Relance introuvable.', 404);
  end if;
  if f.status = 'envoye' then
    perform public.refuser('55000', 'Cette relance vient de partir : elle ne s''écarte plus.', 409);
  end if;
  if f.status = 'ignore' then
    perform public.refuser('55000', 'Cette relance a été écartée : rechargez la page.', 409);
  end if;
  if f.status is distinct from 'a_valider' then
    perform public.refuser('55000', 'La relance a changé entre-temps : rechargez la page.', 409);
  end if;

  -- L'écart, signé « par le patron » (follow_ups_trace_ecart), pour cette seule écriture.
  perform set_config('erigo.ecart_patron', 'on', true);
  update public.follow_ups r set status = 'ignore' where r.id = p_relance returning r.ecartee_le into v_le;
  perform set_config('erigo.ecart_patron', 'off', true);

  -- La date de relance, toujours effacée : le patron vient de dire non. Jamais sur un suivi terminé (gagné, perdu, signé).
  if f.draft_id is not null then
    select d.next_action_on, d.outcome is null or d.outcome not in ('gagne', 'perdu') into v_date, v_garde
    from public.offer_drafts d where d.id = f.draft_id for update;
    if v_garde and v_date is not null then
      update public.offer_drafts d set next_action_on = null where d.id = f.draft_id;
    end if;
  else
    select q.next_action_on,
      (q.outcome is null or q.outcome not in ('gagne', 'perdu')) and q.signed_on_paper_on is null
        and not (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version)
    into v_date, v_garde
    from public.quotes q where q.id = f.quote_id for update;
    if v_garde and v_date is not null then
      update public.quotes q set next_action_on = null where q.id = f.quote_id;
    end if;
  end if;
  return jsonb_build_object('relance', p_relance, 'ecartee_le', v_le,
    'date_effacee', case when v_garde then v_date end);
end;
$$;
revoke all on function public.relance_ecarter(uuid, uuid) from public, anon, service_role;
grant execute on function public.relance_ecarter(uuid, uuid) to authenticated;

-- Une relance écartée par le patron ne revient d'elle-même (la tâche du matin, avec la clé de service) que si une date de
-- relance a été posée depuis : l'écart efface la date, une date présente est donc d'après l'écart. Une demande explicite de
-- l'équipe (« Relancer ») passe toujours.
create function public.follow_ups_reprise_garde()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_date date;
begin
  -- Seulement la reprise automatique : la tâche du matin écrit avec la clé de service (src/followups/run.ts, la seule écriture
  -- de la clé de service qui fasse revenir une relance écartée). Une demande explicite (« Relancer » un devis, avec la session
  -- d'un membre de l'équipe) passe toujours : la relance revient, sa trace d'écart s'efface.
  if old.status = 'ignore' and new.status is distinct from 'ignore' and old.ecartee_par = 'patron' and current_user = 'service_role' then
    if new.draft_id is not null then
      select d.next_action_on into v_date from public.offer_drafts d where d.id = new.draft_id for share;
    else
      select q.next_action_on into v_date from public.quotes q where q.id = new.quote_id for share;
    end if;
    if v_date is null then
      perform public.refuser('55000', 'Cette relance a été écartée : rechargez la page.', 409);
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.follow_ups_reprise_garde() from public, anon, authenticated, service_role;
create trigger follow_ups_reprise_garde before update of status on public.follow_ups
  for each row execute function public.follow_ups_reprise_garde();

-- 3. « Le laisser ».
alter table public.quotes
  add column laisse_le timestamp with time zone,
  add column laisse_par uuid references auth.users (id) on delete set null;
comment on column public.quotes.laisse_le is '« Le laisser » (après le rappel d''un mois) : le devis ne réclame plus rien de lui-même ; nul sinon.';
comment on column public.quotes.laisse_par is 'Qui l''a laissé.';

create function public.devis_laisser(p_devis uuid, p_entreprise uuid)
returns jsonb
language plpgsql
-- Les droits du propriétaire : l'équipe n'écrit pas elle-même quotes.laisse_le (colonnes ouvertes une à une) ; seule cette
-- fonction le pose, pour l'équipe connectée.
security definer
set search_path = ''
as $$
declare
  q record;
  v_le timestamptz := now();
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'devis_laisser : réservé à l''équipe' using errcode = '42501';
  end if;
  select d.id, d.company_id, d.sent_at, d.outcome, d.laisse_le, d.accepted_at, d.accepted_version, d.sent_version, d.signed_on_paper_on
  into q from public.quotes d where d.id = p_devis for update;
  if not found or q.company_id is distinct from p_entreprise then
    perform public.refuser('P0002', 'Devis introuvable.', 404);
  end if;
  if q.sent_at is null then
    perform public.refuser('55000', 'Ce devis n''est pas encore parti : il n''y a rien à laisser.', 409);
  end if;
  if (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) or q.signed_on_paper_on is not null
     or q.outcome = 'gagne' then
    perform public.refuser('55000', 'Ce devis est signé : il ne réclame déjà plus rien.', 409);
  end if;
  if q.outcome = 'perdu' then
    perform public.refuser('55000', 'Ce devis est perdu : il ne réclame déjà plus rien.', 409);
  end if;
  if q.laisse_le is not null then
    perform public.refuser('55000', 'Ce devis est déjà laissé : rechargez la page.', 409);
  end if;
  update public.quotes set laisse_le = v_le, laisse_par = (select auth.uid()) where id = p_devis;
  return jsonb_build_object('devis', p_devis, 'laisse_le', v_le);
end;
$$;
revoke all on function public.devis_laisser(uuid, uuid) from public, anon, service_role;
-- (Le déclencheur quotes_renvoi_leve_laisse, plus bas : un renvoi lève « laissé ».)
grant execute on function public.devis_laisser(uuid, uuid) to authenticated;

-- Un renvoi lève « laissé » : le patron s'est remis à ce devis, il repart comme un devis qui vient d'être envoyé. Le seul
-- changement retenu : une nouvelle date d'envoi (sent_at, écrite par l'enregistrement d'un envoi, src/quotes/send.ts) ; une
-- correction du devis (sa version, ses postes) ne le lève pas.
create function public.quotes_renvoi_leve_laisse()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.sent_at is not null and new.sent_at is distinct from old.sent_at and new.laisse_le is not distinct from old.laisse_le then
    new.laisse_le := null;
    new.laisse_par := null;
  end if;
  return new;
end;
$$;
revoke all on function public.quotes_renvoi_leve_laisse() from public, anon, authenticated, service_role;
create trigger quotes_renvoi_leve_laisse before update of sent_at on public.quotes
  for each row execute function public.quotes_renvoi_leve_laisse();

create function public.devis_annuler_laisser(p_devis uuid, p_entreprise uuid, p_laisse_le timestamptz)
returns jsonb
language plpgsql
-- Les droits du propriétaire : l'équipe n'écrit pas elle-même quotes.laisse_le (colonnes ouvertes une à une) ; seule cette
-- fonction le pose, pour l'équipe connectée.
security definer
set search_path = ''
as $$
declare
  q record;
begin
  if not coalesce((select public.is_team_member()), false) then
    raise exception 'devis_annuler_laisser : réservé à l''équipe' using errcode = '42501';
  end if;
  select d.id, d.company_id, d.laisse_le into q from public.quotes d where d.id = p_devis for update;
  if not found or q.company_id is distinct from p_entreprise then
    perform public.refuser('P0002', 'Devis introuvable.', 404);
  end if;
  if q.laisse_le is null then
    perform public.refuser('55000', 'Ce devis n''est pas laissé : rechargez la page.', 409);
  end if;
  if p_laisse_le is null or q.laisse_le <> p_laisse_le then
    perform public.refuser('55000', 'Ce devis a changé depuis : rechargez la page.', 409);
  end if;
  update public.quotes set laisse_le = null, laisse_par = null where id = p_devis;
  return jsonb_build_object('devis', p_devis);
end;
$$;
revoke all on function public.devis_annuler_laisser(uuid, uuid, timestamptz) from public, anon, service_role;
grant execute on function public.devis_annuler_laisser(uuid, uuid, timestamptz) to authenticated;

-- 2. Le rappel, et les lectures qui suivent l'écart du patron et « Le laisser » : day_gestures, day_counts,
-- chantiers_rail_partiel ; follow_ups_suivi_termine dit son écart d'office.
CREATE OR REPLACE FUNCTION public.day_gestures(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, ref text, id uuid, company_id uuid, project_id uuid, amount_ht numeric, amount_ttc numeric, due_on date, event_at timestamp with time zone, company_ids uuid[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with quote_rows as (
    select
      q.id, q.company_id, q.project_id, q.total, q.outcome_amount, q.accepted_at, q.accepted_net, q.accepted_gross,
      q.outcome_updated_at, q.next_action_on, q.last_viewed_at, q.sent_at, q.updated_at, s.signed_online, s.ecart_le,
      -- HT d'un devis : celui accepté en ligne, sinon celui noté dans le suivi, sinon le total du devis.
      case when s.signed_online then coalesce(q.accepted_net, q.outcome_amount, q.total) else coalesce(q.outcome_amount, q.total) end as amount,
      m.last_open,
      g.group_sent_at,
      case
        when m.last_open is not null then 'client'
        when q.outcome = 'gagne' and q.works_start_on is null
          and coalesce(q.accepted_at, q.outcome_updated_at) >= now() - interval '60 days' then 'signe'
        -- 20261117210000 : un envoi réservé pas encore confirmé n'est ni à relancer ni à envoyer (la page du devis le dit).
        when s.suspens then null
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.replied_at is null and not s.a_renvoyer
          and q.last_viewed_at >= now() - interval '48 hours'
          and (q.outcome_updated_at is null or q.outcome_updated_at < q.last_viewed_at) then 'relu'
        when q.sent_at is not null and (q.outcome is null or q.outcome not in ('gagne', 'perdu')) and not s.a_renvoyer
          -- 20261117540000 : la date de relance est arrivée, ou une relance à valider l'attend (même si sa date est plus loin),
          -- comme la liste des chantiers (relance_due) ; un seul geste par devis.
          and (q.next_action_on <= p_today or (s.relance_a_valider and not s.signed_online)) then 'suivi'
        -- 20261117540000 : sans date et sans relance écartée. Une relance écartée sans nouvelle date : le patron a dit non, le
        -- devis attend la réponse du client sans rien réclamer ; une date posée de nouveau en refait un devis daté.
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.next_action_on is null and not s.a_renvoyer
          and not s.relance_ecartee and q.laisse_le is null then 'sans_suite'
        -- 20261117550000 (décision du patron, 18.11.2026 : « me le rappeler une fois ») : 30 jours après le dernier écart par le
        -- patron (jour de Zurich de l'écart + 30 ≤ p_today), toujours envoyé, à l'étape « devis », sans date ni relance à
        -- valider, pas laissé : un rappel, qui reste jusqu'à une réponse (gagné, perdu, une date, « Le laisser »).
        when q.sent_at is not null and q.outcome = 'devis' and not s.signed_online and q.next_action_on is null and not s.a_renvoyer
          and not s.relance_a_valider and q.laisse_le is null
          and (s.ecart_le at time zone 'Europe/Zurich')::date + 30 <= p_today then 'rappel_devis'
        -- 20261117210000 : envoyé puis modifié, ni signé ni perdu : à renvoyer, comme un devis prêt (rail : « a_renvoyer »).
        when s.a_renvoyer and q.updated_at >= now() - interval '60 days' then 'devis_pret'
        when q.sent_at is null and g.group_sent_at is not null and (q.outcome is null or q.outcome <> 'perdu') then 'part_non_envoyee'
        -- Devis prêt (lu par l'IA ou saisi), jamais envoyé, ni gagné ni perdu, préparé ou modifié depuis 60 jours au plus, dont
        -- aucune autre part du groupe n'est jamais partie (même perdue : la part restante d'un groupe refusé n'est pas signalée).
        -- « Ne pas l'envoyer » le classe « perdu » : il sort de la règle.
        when q.sent_at is null and (q.outcome is null or q.outcome not in ('gagne', 'perdu'))
          and q.updated_at >= now() - interval '60 days'
          and not exists (
            select 1 from public.quotes o where o.group_id = q.group_id and o.id <> q.id and o.sent_at is not null
          ) then 'devis_pret'
      end as kind
    from public.quotes q
    -- Signé en ligne : la signature porte sur la dernière version envoyée. Un devis signé, rouvert puis renvoyé dans une
    -- nouvelle version attend une nouvelle signature : son HT est celui du suivi, plus l'ancien HT accepté.
    cross join lateral (
      select q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signed_online,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens,
        -- 20261117540000 : une relance à valider attend ce devis (préparée par la tâche du matin ou par « Relancer ») ; une
        -- relance proposée a été écartée (« Ne pas relancer »). Un renvoi du devis efface ses relances (src/quotes/send.ts).
        exists (select 1 from public.follow_ups f where f.quote_id = q.id and f.status = 'a_valider') as relance_a_valider,
        -- 20261117550000 : écartée par le patron (follow_ups.ecartee_par), et le moment du dernier écart (ecartee_le).
        exists (select 1 from public.follow_ups f where f.quote_id = q.id and f.status = 'ignore' and f.ecartee_par = 'patron') as relance_ecartee,
        (select max(f.ecartee_le) from public.follow_ups f where f.quote_id = q.id and f.status = 'ignore' and f.ecartee_par = 'patron') as ecart_le,
        q.sent_version is not null and q.version > q.sent_version
          and not (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version)
          and (q.outcome is null or q.outcome not in ('gagne', 'perdu')) as a_renvoyer
    ) s
    left join lateral (
      select max(qm.created_at) as last_open
      from public.quote_messages qm
      where qm.quote_id = q.id and qm.handled_at is null
    ) m on true
    -- Devis groupé : les autres parts envoyées et pas perdues. Une part jamais envoyée ne reçoit pas de résultat : elle
    -- n'est plus signalée quand le client a refusé tout ce qu'il a reçu du groupe.
    left join lateral (
      select max(o.sent_at) as group_sent_at
      from public.quotes o
      where o.group_id = q.group_id and o.id <> q.id and o.sent_at is not null and o.outcome is distinct from 'perdu'
    ) g on true
    where q.status = 'done'
  ),
  draft_rows as (
    select
      d.id, d.company_id, d.project_id, d.outcome_amount, d.outcome_updated_at, d.next_action_on,
      -- Envoi d'un message commun : les entreprises du message (comme le Suivi filtré) ; sinon la sienne.
      coalesce(pc.company_ids, array[d.company_id]) as company_ids,
      case
        when d.outcome = 'gagne' and d.works_start_on is null and d.outcome_updated_at >= now() - interval '60 days' then 'signe'
        -- 20261117550000 : plus de « suivi » pour une lettre ou une offre : la famille « à relancer » de lettres_et_offres
        -- (lettres_a_suivre, comptée par day_counts.lettres_a_relancer) la dit ; g_suivi ne compte que les devis.
      end as kind
    from public.offer_drafts d
    left join public.project_contacts pc on pc.id = d.contact_id
    -- 20261117440000 : une offre déposée gagnée a aussi son « Signé » (sa relance reste lue ailleurs : lettres_et_offres).
    where (d.status = 'envoye' or d.depose_le is not null) and not d.group_member
  ),
  -- Brouillons qui peuvent partir : leur projet est déjà dans « Relisez N brouillons prêts à partir ».
  ready as materialized (
    select distinct r.project_id from public.draft_readiness(p_today) r where r.sendable
  ),
  -- Appels d'offres gardés au Tri dont l'offre n'est pas partie, délai à venir (même règle que « Appels d'offres retenus »
  -- du Tri, src/app/(app)/tri/load.ts), sans devis sur plans envoyé pour ce projet ni brouillon qui peut partir.
  kept as (
    select t.project_id, t.company_ids, t.decided_at, p.offer_deadline, od.company_id as draft_company
    from public.project_triage t
    join public.projects p on p.id = t.project_id
    -- Brouillon commencé (le plus récent) : la chose à faire l'ouvre au lieu d'en préparer un autre.
    left join lateral (
      select d.company_id
      from public.offer_drafts d
      where d.project_id = t.project_id and d.status in ('brouillon', 'pret')
      order by d.updated_at desc
      limit 1
    ) od on true
    where t.decision = 'garder'
      and p.kind = 'appel_offres'
      and (p.offer_deadline is null or p.offer_deadline > now())
      and not exists (select 1 from public.offer_drafts d where d.project_id = t.project_id and d.status = 'envoye')
      and not exists (select 1 from public.quotes q where q.project_id = t.project_id and q.sent_at is not null)
      and not exists (select 1 from ready r where r.project_id = t.project_id)
      -- 20261117550000 : un sujet, un seul compte. Une offre déposée dit déjà ce chantier (« Signé » si gagnée ; sinon « à
      -- relancer » le jour venu, et la liste des chantiers à l'étape « devis ») : plus d'« offre gardée » en plus. (Une offre
      -- seulement commencée garde son « offre gardée » : « Offres à préparer » ne la montre pas toujours, par exemple quand le
      -- brouillon est celui d'une entreprise qui n'a pas gardé le chantier.)
      and not exists (select 1 from public.offer_drafts d where d.project_id = t.project_id and d.kind = 'offre' and d.depose_le is not null)
  ),
  lignes as (
    select
      r.kind,
      'devis'::text as ref,
      r.id,
      r.company_id,
      r.project_id,
      case r.kind
        when 'signe' then case when r.signed_online then coalesce(r.accepted_net, r.outcome_amount) else r.outcome_amount end
        when 'part_non_envoyee' then r.total
        when 'devis_pret' then r.total
        else r.amount
      end as amount_ht,
      case when r.kind = 'signe' and r.signed_online then r.accepted_gross end as amount_ttc,
      case when r.kind in ('relu', 'suivi') then r.next_action_on end as due_on,
      case r.kind
        when 'client' then r.last_open
        when 'signe' then coalesce(r.accepted_at, r.outcome_updated_at)
        when 'relu' then r.last_viewed_at
        -- 20261117540000 : suivi pour une relance à valider, sans date : depuis l'envoi.
        when 'suivi' then coalesce(r.next_action_on::timestamp at time zone 'Europe/Zurich', r.sent_at)
        when 'sans_suite' then r.sent_at
        -- 20261117550000 : le rappel d'un mois : depuis l'écart.
        when 'rappel_devis' then r.ecart_le
        when 'devis_pret' then r.updated_at
        else r.group_sent_at
      end as event_at,
      array[r.company_id] as company_ids
    from quote_rows r
    where r.kind is not null
    union all
    select
      d.kind, 'envoi'::text, d.id, d.company_id, d.project_id, d.outcome_amount, null::numeric,
      case when d.kind = 'suivi' then d.next_action_on end,
      case d.kind when 'signe' then d.outcome_updated_at else d.next_action_on::timestamp at time zone 'Europe/Zurich' end,
      d.company_ids
    from draft_rows d
    where d.kind is not null
      and not exists (select 1 from quote_rows r where r.kind = d.kind and d.kind <> 'signe' and r.project_id = d.project_id)
      -- 20261117440000 : « Signé » : un par chantier et par entreprise ; un devis gagné de la même entreprise le porte.
      and not (d.kind = 'signe' and exists (select 1 from public.quotes gq where gq.outcome = 'gagne' and gq.project_id = d.project_id and gq.company_id = d.company_id))
    union all
    select
      'offre_gardee', 'projet'::text, k.project_id, coalesce(k.draft_company, k.company_ids[1]), k.project_id, null::numeric, null::numeric,
      (k.offer_deadline at time zone 'Europe/Zurich')::date,
      coalesce(k.offer_deadline, k.decided_at),
      -- Gardée pour ces entreprises, plus celle du brouillon commencé (que le bouton ouvre).
      array_remove(k.company_ids || k.draft_company, null)
    from kept k
  )
  select l.kind, l.ref, l.id, l.company_id, l.project_id, l.amount_ht, l.amount_ttc, l.due_on, l.event_at, l.company_ids
  from lignes l
  where p_company is null or p_company = any (l.company_ids);
$function$;

CREATE OR REPLACE FUNCTION public.day_counts(p_today date, p_company uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with midnight as (
    select p_today::timestamp at time zone 'Europe/Zurich' as at
  ),
  -- Portées : toutes les entreprises (x nul), puis l'entreprise choisie s'il y en a une.
  portees as (
    select null::uuid as x
    union all
    select p_company where p_company is not null
  ),
  -- Décisions du jour, lues une fois pour les deux portées.
  decidees as materialized (
    select t.project_id, t.liasse
    from public.project_triage t, midnight mi
    where t.decided_at >= mi.at
  ),
  -- Celles dont le chantier concerne l'entreprise (score de 2 ou plus) : la correspondance n'est calculée que pour ces
  -- chantiers (project_id = any descend dans project_matches jusqu'aux clés primaires). Vide sans entreprise.
  siens as materialized (
    select distinct m.project_id
    from public.project_matches m
    where p_company is not null and m.company_id = p_company and m.score >= 2
      and m.project_id = any (array(select d.project_id from decidees d))
  ),
  -- La liasse de chaque chantier est classée une fois, et non dans chacun des décomptes qui la lisent.
  file as materialized (
    select c.due_today, c.window_end, c.has_email, c.has_phone, c.has_architect_address, c.has_applicant_address,
      c.liasse_regle, c.company_ids
    from public.triage_classee c
  ),
  triage as (
    select
      po.x,
      count(c.due_today) filter (where c.due_today) as due,
      count(c.due_today) filter (where not c.due_today) as reserve,
      count(c.due_today) filter (where c.due_today and c.window_end between p_today and p_today + 2) as closing_2d,
      count(c.due_today) filter (where c.due_today and c.window_end = p_today) as closing_today,
      count(c.due_today) filter (
        where c.due_today and (c.has_email or c.has_phone or c.has_architect_address or c.has_applicant_address)
      ) as reachable,
      -- Liasses à viser (une réponse proposée) ; les installateurs restent dans la pile, signalés sur leur carte.
      count(c.due_today) filter (where c.liasse_regle in ('autre_metier', 'sans_contact')) as en_liasse,
      count(c.due_today) filter (where c.liasse_regle = 'autre_metier') as autre_metier,
      count(c.due_today) filter (where c.liasse_regle = 'installateur') as installateur,
      count(c.due_today) filter (where c.liasse_regle = 'sans_contact') as sans_contact
    from portees po
    left join file c on po.x is null or po.x = any (c.company_ids)
    group by po.x
  ),
  gestes as materialized (
    select g.kind, g.company_ids from public.day_gestures(p_today) g
  ),
  gestures as (
    select
      po.x,
      count(*) filter (where g.kind = 'client') as client,
      count(*) filter (where g.kind = 'signe') as signe,
      count(*) filter (where g.kind = 'relu') as relu,
      count(*) filter (where g.kind = 'suivi') as suivi,
      count(*) filter (where g.kind = 'sans_suite') as sans_suite,
      count(*) filter (where g.kind = 'rappel_devis') as rappel_devis,
      count(*) filter (where g.kind = 'part_non_envoyee') as part_non_envoyee,
      count(*) filter (where g.kind = 'devis_pret') as devis_pret,
      count(*) filter (where g.kind = 'offre_gardee') as offre_gardee
    from portees po
    left join gestes g on po.x is null or po.x = any (g.company_ids)
    group by po.x
  ),
  readiness as materialized (
    select * from public.draft_readiness(p_today)
  ),
  drafts as (
    select
      po.x,
      count(r.draft_id) filter (where r.sendable) as sendable,
      count(r.draft_id) filter (where not r.sendable) as blocked,
      count(r.draft_id) filter (where r.letter_ready) as letters_ready,
      count(r.draft_id) filter (where r.questions_ready and not r.letter_ready) as questions_ready,
      -- Trous des lettres qui peuvent encore partir : une fenêtre fermée ou un message commun ne se débloquent pas en
      -- remplissant des trous.
      -- 20261116190000 : les passages qui empêchent le départ (holes_depart), comme « prêtes » : une lettre n'est jamais
      -- comptée à la fois prête et avec trous.
      coalesce(sum(r.holes_depart) filter (where r.window_closed_on is null and not r.common_message), 0) as holes,
      count(r.draft_id) filter (where r.holes_depart > 0 and r.window_closed_on is null and not r.common_message) as with_holes
    from portees po
    left join readiness r on po.x is null or r.company_id = po.x
    group by po.x
  ),
  -- Trous de fiche que la feuille des entreprises remplira (même définition que v3.4), un par trou, avec l'entreprise de sa
  -- lettre : lettres qui peuvent encore partir, champ encore vide sur la fiche, seulement pour une entreprise à qui il
  -- manque l'un des quatre champs (une feuille remplie ne coûte plus rien).
  trous_fiche as materialized (
    select r.draft_id, r.company_id
    from readiness r
    join public.offer_drafts d on d.id = r.draft_id
    join public.companies co on co.id = r.company_id
    cross join lateral public.content_holes(d.content, d.kind, d.channel, array[co.name, co.short_name, co.legal_name], concat_ws(' ', co.name, co.legal_name, co.short_name)) h
    where r.window_closed_on is null
      and not r.common_message
      and (nullif(btrim(coalesce(co.phone, '')), '') is null or nullif(btrim(coalesce(co.email, '')), '') is null
        or nullif(btrim(coalesce(co.base_locality, '')), '') is null or nullif(btrim(coalesce(co.signatory_name, '')), '') is null)
      and case h.champ_fiche
        when 'telephone' then nullif(btrim(coalesce(co.phone, '')), '') is null
        when 'email' then nullif(btrim(coalesce(co.email, '')), '') is null
        when 'localite' then nullif(btrim(coalesce(co.base_locality, '')), '') is null
        when 'signataire' then nullif(btrim(coalesce(co.signatory_name, '')), '') is null
        when 'signature' then nullif(btrim(coalesce(co.signatory_name, '')), '') is null
          and nullif(btrim(coalesce(co.signature, '')), '') is null
        else false
      end
  ),
  fiche as (
    select po.x, count(t.draft_id) as holes, count(distinct t.draft_id) as drafts
    from portees po
    left join trous_fiche t on po.x is null or t.company_id = po.x
    group by po.x
  ),
  -- Messages communs et trous des textes que leur canal envoie (sentTexts de src/contacts/content.ts) : la lettre pour le
  -- courrier, le script pour le téléphone, sinon l'objet et l'e-mail.
  messages as materialized (
    select c.status, c.sent_at, c.company_ids, ch.trous
    from public.project_contacts c
    cross join lateral (
      select coalesce(sum((select least(count(*), 200) from regexp_matches(x.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as y(m) where not ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*$' or (right(y.m[1], 1) = ']' and ((case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) ~* '^\s*essai\s*$' or (y.m[2] = '(' and (case when right(y.m[1], 1) = ']' then substr(y.m[1], 2, length(y.m[1]) - 2) else substr(y.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter')))))), 0)::int as trous
      from (
        select c.content ->> 'cover_letter' as texte where c.channel = 'courrier'
        union all select c.content ->> 'call_script' where c.channel = 'telephone'
        union all select c.content ->> 'email_subject' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
        union all select c.content ->> 'email_body' where c.channel is distinct from 'courrier' and c.channel is distinct from 'telephone'
      ) x
      where x.texte is not null
    ) ch
  ),
  contacts as (
    select
      po.x,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer')) as ready,
      count(c.status) filter (where c.status = 'a_imprimer') as letters,
      count(c.status) filter (where c.status = 'envoye' and c.sent_at >= m.at) as sent_today,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer') and c.trous = 0) as ready_clean,
      coalesce(sum(c.trous) filter (where c.status in ('pret', 'a_imprimer')), 0) as holes,
      count(c.status) filter (where c.status in ('pret', 'a_imprimer') and c.trous > 0) as with_holes
    from portees po
    cross join midnight m
    left join messages c on po.x is null or po.x = any (c.company_ids)
    group by po.x
  ),
  companies as (
    select
      po.x,
      count(c.id) as active,
      -- Sens de v3.3 : 3 champs.
      count(c.id) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
      ) as incomplete,
      -- Feuille des entreprises : 4 champs.
      count(c.id) filter (
        where coalesce(trim(c.signatory_name), '') = '' or coalesce(trim(c.phone), '') = '' or coalesce(trim(c.email), '') = ''
          or coalesce(trim(c.base_locality), '') = ''
      ) as sheet_incomplete
    from portees po
    left join public.companies c on c.is_active and (po.x is null or c.id = po.x)
    group by po.x
  ),
  -- Même règle que src/documents/expiring.ts : un document remplacé par un plus récent du même type n'est plus signalé.
  documents as (
    select po.x, count(d.id) as expiring
    from portees po
    left join public.company_documents d
      on (po.x is null or d.company_id = po.x)
      and d.expires_on <= p_today + 30
      and (
        d.doc_type = 'autre'
        or not exists (
          select 1
          from public.company_documents n
          where n.company_id = d.company_id and n.doc_type = d.doc_type and n.expires_on > d.expires_on
        )
      )
    group by po.x
  ),
  -- Relances à valider ou parties aujourd'hui, avec les entreprises de leur envoi (message commun compris) ou de leur devis.
  relances as materialized (
    select f.status, f.sent_at,
      case when f.quote_id is not null then array[q.company_id] else coalesce(pc.company_ids, array[d.company_id]) end as company_ids
    from public.follow_ups f
    cross join midnight m
    left join public.quotes q on q.id = f.quote_id
    left join public.offer_drafts d on d.id = f.draft_id
    left join public.project_contacts pc on pc.id = d.contact_id
    -- 20261116190000 : une relance réservée (« Envoi en cours ») n'est pas partie.
    where f.status = 'a_valider' or (f.sent_at >= m.at and f.send_error is distinct from 'Envoi en cours')
  ),
  suivis as (
    select
      po.x,
      count(f.status) filter (where f.status = 'a_valider') as to_validate,
      count(f.status) filter (where f.sent_at >= m.at) as sent_today
    from portees po
    cross join midnight m
    left join relances f on po.x is null or po.x = any (f.company_ids)
    group by po.x
  ),
  decisions as (
    select
      po.x,
      count(d.project_id) as decided_today,
      -- Décisions prises carte par carte (sans visa) : le Mètre et le lot de 20.
      count(d.project_id) filter (where d.liasse is null) as decided_cards_today
    from portees po
    left join decidees d on po.x is null or d.project_id in (select s.project_id from siens s)
    group by po.x
  ),
  envoyes as (
    select po.x, count(q.id) as quotes_sent
    from portees po
    cross join midnight m
    left join public.quotes q on q.sent_at >= m.at and (po.x is null or q.company_id = po.x)
    group by po.x
  ),
  -- 20261117530000 : la famille « à relancer » de « Vos lettres et offres » : une seule lecture (lettres_a_relancer_du_jour),
  -- null si elle a échoué.
  lar as materialized (
    select public.lettres_a_relancer_du_jour(p_company) as j
  ),
  a_relancer as (
    select po.x, case when po.x is null then (lar.j ->> 'toutes')::integer else (lar.j ->> 'entreprise')::integer end as n
    from portees po cross join lar
  ),
  objets as (
    select po.x, jsonb_build_object(
      'triage_due', t.due,
      'triage_reserve', t.reserve,
      'triage_closing_2d', t.closing_2d,
      'triage_reachable', t.reachable,
      'triage_decided_today', de.decided_today,
      'triage_missed_yesterday', public.triage_missed(p_today - 1, p_today - 1, po.x),
      'ready_contacts', c.ready,
      'letters_to_post', c.letters,
      'drafts_sendable', dr.sendable,
      'drafts_blocked', dr.blocked,
      'followups_to_validate', su.to_validate,
      'companies_active', co.active,
      'companies_incomplete', co.incomplete,
      'documents_expiring', doc.expiring,
      'g_client', g.client,
      'g_signe', g.signe,
      'g_relu', g.relu,
      'g_suivi', g.suivi,
      'g_sans_suite', g.sans_suite,
      -- 20261117550000 : le rappel d'un mois d'un devis après « Ne pas relancer ».
      'g_rappel_devis', g.rappel_devis,
      'g_part_non_envoyee', g.part_non_envoyee,
      'g_devis_pret', g.devis_pret,
      'g_offre_gardee', g.offre_gardee,
      'done_contacts_sent', c.sent_today,
      'done_quotes_sent', en.quotes_sent,
      'done_followups_sent', su.sent_today,
      'triage_en_liasse', t.en_liasse,
      'triage_liasses', (t.autre_metier > 0)::int + (t.sans_contact > 0)::int,
      'triage_liasse_autre_metier', t.autre_metier,
      'triage_liasse_installateur', t.installateur,
      'triage_liasse_sans_contact', t.sans_contact,
      'triage_decided_cards_today', de.decided_cards_today,
      'triage_closing_today', t.closing_today,
      'drafts_letters_ready', dr.letters_ready,
      'drafts_questions_ready', dr.questions_ready,
      'drafts_holes', dr.holes,
      'drafts_with_holes', dr.with_holes,
      'profile_holes', fi.holes,
      'profile_holes_drafts', fi.drafts,
      'companies_sheet_incomplete', co.sheet_incomplete,
      'contacts_ready_clean', c.ready_clean,
      'contacts_holes', c.holes,
      'contacts_with_holes', c.with_holes,
      'lettres_a_relancer', ar.n
    ) as o
    from portees po
    join triage t on t.x is not distinct from po.x
    join gestures g on g.x is not distinct from po.x
    join drafts dr on dr.x is not distinct from po.x
    join fiche fi on fi.x is not distinct from po.x
    join contacts c on c.x is not distinct from po.x
    join companies co on co.x is not distinct from po.x
    join documents doc on doc.x is not distinct from po.x
    join suivis su on su.x is not distinct from po.x
    join decisions de on de.x is not distinct from po.x
    join envoyes en on en.x is not distinct from po.x
    join a_relancer ar on ar.x is not distinct from po.x
  )
  select case
    when p_company is null then (select o.o from objets o where o.x is null)
    else (select o.o from objets o where o.x = p_company) || jsonb_build_object('toutes', (select o.o from objets o where o.x is null))
  end;
$function$;

CREATE OR REPLACE FUNCTION public.chantiers_rail_partiel(p_companies uuid[], p_projets uuid[], p_groupe uuid, p_avances boolean, p_depuis timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(cle text, project_id uuid, quote_id uuid, etape text, hors_rail text, rang integer, sous_etat text, blocage text, company_ids uuid[], sorte text, canton text, commune text, titre text, architecte text, client text, echeance_type text, echeance_on date, echeance_at timestamp with time zone, inquiry_end date, offer_deadline timestamp with time zone, questions_on date, relance_on date, sent_via text, entre_le timestamp with time zone, trous integer, prix_manquants integer, liasse_regle text, tri text, a_rendre boolean, a_relire boolean, questions_a_envoyer boolean, en_attente_infos boolean, devis_a_envoyer boolean, devis_a_completer boolean, relance_a_faire boolean, listes text[], offre_gardee boolean, delai_offre_jour date, delai_offre_heure text, prochain_delai text, taille text, devis_numero text, devis_statut text, devis_ht numeric, devis_ttc numeric, devis_prix_manquants integer, lettre_id uuid, lettre_sorte text, manque_destinataire boolean, manque_fiche integer, manque_texte integer, message_client boolean, messages_clients integer, message_client_depuis timestamp with time zone, message_client_devis uuid, encore_a_trier boolean, encore_a_trier_pour uuid[], note_tri integer, fin_proche boolean, nouveau_du_matin boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
#variable_conflict use_column
declare
  v_jour date := (now() at time zone 'Europe/Zurich')::date;
  v_delai integer := public.rail_jours_delai_passe();
  -- 20261115240000 : « du matin » ne vaut que pour la collecte complète de ce matin, faite ; p_depuis le remplace (avis
  -- entrés depuis cet instant, quel que soit l'état de la collecte). Nul : aucun avis n'est « du matin ».
  v_collecte timestamptz := coalesce(p_depuis, (select c.debut from public.collecte_du_matin() c where c.etat = 'faite'));
  -- Chantiers lus (nul : tous) ; chantiers dont la file est lue (nul : tous).
  v_projets uuid[];
  v_file uuid[];
begin
  if p_groupe is not null then
    v_projets := '{}';
    v_file := '{}';
  elsif p_projets is not null then
    v_projets := p_projets;
    v_file := p_projets;
  elsif coalesce(p_avances, false) then
    v_file := array(
      select l.project_id from public.project_company_triage l
      union select d.project_id from public.offer_drafts d
      union select pc.project_id from public.project_contacts pc
      union select q.project_id from public.quotes q where q.project_id is not null
      union select p.id from public.projects p
        where public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) >= v_jour - 7
          and case when p.kind = 'appel_offres' then p.offer_deadline <= now()
            else public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) < v_jour end);
  end if;

  return query
  with
  actives as materialized (
    select c.id from public.companies c where c.is_active
  ),
  -- Décisions du Tri (une ligne par chantier et par entreprise, ou pour tout le chantier), lues une fois.
  lignes as materialized (
    select l.project_id, l.company_id, l.decision, l.cochees, l.liasse, l.decided_at from public.project_company_triage l
    where v_projets is null or l.project_id = any (v_projets)
  ),
  -- Nouveau, sans seuil : chaque avis ouvert et chaque entreprise active qui n'en a encore rien décidé (nouveaux_par_entreprise),
  -- lu une fois.
  file as materialized (
    select n.project_id, n.company_id, n.revenu, n.entre_le from public.nouveaux_par_entreprise n
    where v_file is null or n.project_id = any (v_file)
  ),
  -- Note sur 5 de chaque paire de la file (notes_par_entreprise, sans les raisons) : project_id = any descend dans la vue
  -- jusqu'aux seuls avis de la file.
  notes as materialized (
    select n.project_id, n.company_id, n.note
    from public.notes_par_entreprise n
    where n.project_id = any (array(select distinct f.project_id from file f))
  ),
  -- Délai fermé ces 7 derniers jours : un appel d'offres dès son heure limite passée (ce matin compris), une enquête le
  -- lendemain de sa fin suivie (rail_fin_suivie).
  fermes as materialized (
    select p.id, x.fin
    from public.projects p
    cross join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) x
    where x.fin >= v_jour - 7
      and case when p.kind = 'appel_offres' then p.offer_deadline <= now() else x.fin < v_jour end
      and (v_projets is null or p.id = any (v_projets))
  ),
  -- Décisions hors de la file, entreprise par entreprise : la ligne de l'entreprise ; sinon la ligne pour tout le chantier
  -- (ancien Tri, reprise), qui vaut pour chaque entreprise active sans ligne à elle (écarter, plus tard ; un « garder »
  -- seulement pour celles qu'il retenait : tri_decision_de). Une entreprise de la file (Nouveau : rien de décidé pour elle,
  -- ou « plus tard » revenu) n'a pas de paire de décision.
  decisions as materialized (
    select l.project_id, l.company_id, l.decision, l.liasse, l.decided_at
    from lignes l
    where l.company_id is not null
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = l.company_id)
    union all
    select l.project_id, a.id, l.decision, l.liasse, l.decided_at
    from lignes l
    cross join actives a
    where l.company_id is null
      and not exists (select 1 from lignes o where o.project_id = l.project_id and o.company_id = a.id)
      and not exists (select 1 from file f where f.project_id = l.project_id and f.company_id = a.id)
      and case
        when l.decision <> 'garder' then true
        when cardinality(l.cochees) > 0 then a.id = any (l.cochees)
        else public.tri_ancien_garde_pour(l.project_id, a.id)
      end
  ),
  a_valider as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'a_valider'
  ),
  -- 20261116200000 : les relances réservées (« Envoi en cours ») : pas parties, jamais « à relancer » tant que la marque
  -- est là (lettres_et_offres les met dans « Est-elle partie ? »).
  reservees as materialized (
    select f.draft_id, f.quote_id from public.follow_ups f where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  ),
  readiness as materialized (
    select * from public.draft_readiness(v_jour) r where v_projets is null or r.project_id = any (v_projets)
  ),
  -- Tours de questions des appels d'offres suivis : simap (raw.detail.dates.qnas[].date) et fiche du dossier lu par l'IA
  -- (key_dates dont le libellé parle de questions). prochain : le premier à partir d'aujourd'hui ; passees : des dates sont
  -- connues et toutes sont passées.
  questions as materialized (
    select p.id as project_id,
      min(x.jour) filter (where x.jour >= v_jour) as prochain,
      count(x.jour) > 0 and count(x.jour) filter (where x.jour >= v_jour) = 0 as passees
    from public.projects p
    cross join lateral (
      select public.jour_ou_nul(e.value ->> 'date') as jour
      from jsonb_array_elements(case when jsonb_typeof(p.raw -> 'detail' -> 'dates' -> 'qnas') = 'array'
        then p.raw -> 'detail' -> 'dates' -> 'qnas' else '[]'::jsonb end) e
      union all
      select public.jour_ou_nul(k.value ->> 'date')
      from public.tender_dossiers td
      cross join lateral jsonb_array_elements(case when jsonb_typeof(td.extraction -> 'key_dates') = 'array'
        then td.extraction -> 'key_dates' else '[]'::jsonb end) k
      where td.project_id = p.id and td.status = 'done' and k.value ->> 'label' ~* 'question'
    ) x
    where p.kind = 'appel_offres'
      and p.id in (select f.project_id from file f union select r.project_id from readiness r union select d.project_id from decisions d)
    group by p.id
  ),
  -- Toutes les paires (chantier, entreprise). rang : 1 à 5 sur le rail, 0 hors du rail. hors_ordre : priorité d'un état
  -- hors du rail (le plus petit l'emporte). poids : à rang égal sur le rail, la ligne qui décrit le mieux le chantier.
  paires as (
    -- Nouveau : chaque paire de la file, quelle que soit sa note (0 compris) et quel que soit son délai. Plus de réserve, de
    -- groupe à mettre de côté en bloc ni de lot d'une autre entreprise : la note le dit, le patron décide.
    select
      f.project_id, null::uuid as quote_id, f.company_id,
      1 as rang, null::text as hors, 8 as hors_ordre, 1 as poids,
      case when f.revenu then 'revenu' else 'propose' end as sous_etat,
      null::text as blocage,
      f.entre_le,
      null::date as relance_on, null::text as sent_via, 0 as trous, 0 as prix_manquants,
      false as relire, false as questions, false as attente, false as a_envoyer, false as a_completer, false as relance,
      -- Lettre ou offre ouvrable (brouillon ou message commun pas parti) et ce qui lui manque.
      null::uuid as objet_id, null::text as objet_sorte, false as m_dest, 0 as m_fiche
    from file f

    union all
    -- Décisions du Tri hors de la file, une paire par entreprise (decisions) : gardé, écarté, reporté, mis de côté.
    select
      d.project_id, null, x.cid,
      case when d.decision = 'garder' then 2 else 0 end,
      case
        when d.decision = 'garder' then null
        when d.liasse is not null then 'mis_de_cote'
        when d.decision = 'ecarter' then 'ecarte'
        else 'plus_tard'
      end,
      case when d.liasse is not null then 2 when d.decision = 'ecarter' then 3 else 4 end,
      1,
      case when d.decision = 'garder' then 'a_preparer' else d.decision end,
      -- « Lettre à préparer » seulement sans lettre de l'entreprise (brouillon ou message commun pas parti, ou envoi pas
      -- encore confirmé) : sinon c'est la lettre qui dit ce qui manque (une lettre prête n'a pas de blocage, celui-ci ne doit
      -- pas la recouvrir).
      case when d.decision = 'garder'
        and not exists (select 1 from readiness rd where rd.project_id = d.project_id and rd.company_id = d.company_id)
        and not exists (select 1 from public.offer_drafts od where od.project_id = d.project_id and od.company_id = d.company_id
                          and (od.status = 'envoye' or od.depose_le is not null))
        and not exists (select 1 from public.project_contacts pc where pc.project_id = d.project_id
                          and pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') and d.company_id = any (pc.company_ids))
        then 'lettre_a_preparer' end,
      d.decided_at,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from decisions d
    cross join lateral (select d.company_id) as x(cid)
    -- 20261116140000 : la décision « garder » ne compte plus dès que l'entreprise a un envoi confirmé ou une offre déposée
    -- sur ce chantier : c'est son suivi qui dit l'étape (perdu : hors du rail pour elle seule, liste « perdu »).
    where not (d.decision = 'garder' and exists (
      select 1 from public.offer_drafts od
      where od.project_id = d.project_id and od.company_id = d.company_id
        and ((od.status = 'envoye' and od.send_error is distinct from 'Envoi en cours') or od.depose_le is not null)))

    union all
    -- Brouillons ouverts, hors message commun (le message commun décrit alors le chantier), seulement pour une entreprise
    -- qui a gardé le chantier (decisions : sa ligne, ou la ligne pour tout le chantier qui vaut pour elle). Un brouillon
    -- préparé d'office sans décision ne change plus l'étape : il reste (chantiers_page le montre dans brouillons).
    select
      r.project_id, null, r.company_id, 2, null, 0, 2,
      -- 20261116190000 : « Personne n'a répondu » (pas_joint) : un rappel à faire, à sa date (liste relances), pas à relire.
      case when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then 'a_rappeler'
        when r.letter_ready then 'pret' when r.questions_ready and not coalesce(q.passees, false) then 'questions_pretes' else 'a_completer' end,
      case
        when r.window_closed_on is not null then 'delai_passe'
        when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then null
        when r.kind = 'prise_de_contact' and r.missing_recipient then 'sans_destinataire'
        when r.holes_depart > 0 then 'infos_manquantes'
        -- 20261116220000 : la carte de l'entreprise (offre : sa fiche ; lettre : l'en-tête et la signature).
        when r.fiche_manques > 0 or cardinality(r.carte_manques) > 0 then 'fiche_incomplete'
        when not r.letter_ready then 'texte_vide'
      end,
      od.created_at,
      case when od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' then od.next_action_on end, null, r.holes_depart, 0,
      r.letter_ready and od.outcome is distinct from 'pas_joint',
      r.kind = 'offre' and r.questions_ready and not coalesce(q.passees, false),
      not r.letter_ready and r.window_closed_on is null and od.outcome is distinct from 'pas_joint',
      false, false,
      od.kind = 'prise_de_contact' and od.outcome = 'pas_joint' and (od.next_action_on is null or od.next_action_on <= v_jour),
      r.draft_id, r.kind, r.kind = 'prise_de_contact' and r.missing_recipient, r.fiche_manques
    from readiness r
    join public.offer_drafts od on od.id = r.draft_id
    left join questions q on q.project_id = r.project_id
    where not r.common_message
      and exists (select 1 from decisions dg where dg.project_id = r.project_id and dg.company_id = r.company_id and dg.decision = 'garder')

    union all
    -- Messages communs : pas encore partis (Gardé), partis (Contacté, seulement pour une entreprise qui n'a aucune ligne
    -- d'envoi sur ce chantier, rattachée au message ou envoyée seule avant lui, que l'envoi du message n'écrase pas : sinon
    -- c'est cette ligne et son suivi qui disent l'étape, perdu compris), écartés.
    select
      pc.project_id, null, x.cid,
      case when pc.status = 'envoye' then 3 when pc.status = 'ignore' then 0 else 2 end,
      case when pc.status = 'ignore' then 'ecarte' end,
      9, 2,
      case pc.status
        when 'preparation' then 'en_redaction'
        when 'pret' then 'pret'
        when 'a_imprimer' then 'a_poster'
        when 'erreur' then 'erreur'
        when 'envoye' then 'parti'
        else 'ecarte'
      end,
      case
        when pc.status = 'preparation' then 'en_redaction'
        when pc.status = 'erreur' then 'erreur_redaction'
        when pc.status in ('pret', 'a_imprimer') and not m.joignable then 'sans_destinataire'
        when pc.status in ('pret', 'a_imprimer') and m.trous > 0 then 'infos_manquantes'
      end,
      case when pc.status = 'envoye' then coalesce(pc.sent_at, pc.updated_at) else pc.created_at end,
      null, case when pc.status = 'envoye' then pc.sent_via end,
      case when pc.status in ('pret', 'a_imprimer') then m.trous else 0 end, 0,
      pc.status in ('pret', 'a_imprimer') and m.joignable and m.trous = 0,
      false,
      pc.status in ('pret', 'a_imprimer') and not (m.joignable and m.trous = 0),
      false, false, false,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then pc.id end,
      case when pc.status in ('preparation', 'pret', 'a_imprimer', 'erreur') then 'message_commun' end,
      pc.status in ('pret', 'a_imprimer') and not m.joignable, 0
    from public.project_contacts pc
    cross join lateral unnest(pc.company_ids) as x(cid)
    cross join lateral (
      select
        -- Destinataire joignable par le canal choisi (sans canal : contact à trouver) ; adresse postale avec un NPA.
        coalesce(case pc.channel
          when 'email' then nullif(btrim(pc.recipient_email), '') is not null
          when 'courrier' then nullif(btrim(pc.recipient_name), '') is not null and pc.recipient_address ~ '[1-9][0-9]{3}'
          when 'telephone' then nullif(btrim(pc.recipient_phone), '') is not null
        end, false) as joignable,
        -- Trous des textes que le canal envoie (sentTexts de src/contacts/content.ts), comme day_counts.
        (select coalesce(sum((select least(count(*), 200) from regexp_matches(t.texte, '(\[[^\[\]\n]{0,200}\]?)(\(?)', 'g') as x(m) where not ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*$' or (right(x.m[1], 1) = ']' and ((case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*(…|\.\.\.)\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*sic\s*!?\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~ '^\s*[0-9]+(\s*[,;–-]\s*[0-9]+)*\s*$' or (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) ~* '^\s*essai\s*$' or (x.m[2] = '(' and (case when right(x.m[1], 1) = ']' then substr(x.m[1], 2, length(x.m[1]) - 2) else substr(x.m[1], 2) end) !~* '^\s*[àaÀA]\s+compl[éeÉE]ter')))))), 0)::int
         from (
           select pc.content ->> 'cover_letter' as texte where pc.channel = 'courrier'
           union all select pc.content ->> 'call_script' where pc.channel = 'telephone'
           union all select pc.content ->> 'email_subject' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
           union all select pc.content ->> 'email_body' where pc.channel is distinct from 'courrier' and pc.channel is distinct from 'telephone'
         ) t
         where t.texte is not null) as trous
    ) m
    where not (pc.status = 'envoye'
      and exists (select 1 from public.offer_drafts od
                  where od.project_id = pc.project_id and od.company_id = x.cid and od.status = 'envoye'
                    and od.send_error is distinct from 'Envoi en cours'))
      and (v_projets is null or pc.project_id = any (v_projets))

    union all
    -- Envois (brouillon seul ou ligne d'un message commun) : le suivi dit l'étape. La relance d'un message commun est sur
    -- sa ligne signataire ; elle vaut pour toutes ses entreprises. Un envoi pas encore confirmé (status « envoye » marqué
    -- « Envoi en cours » par src/offers/send.ts) ne compte pas : l'entreprise reste à l'étape d'avant.
    select
      d.project_id, null, d.company_id,
      case d.outcome when 'gagne' then 5 when 'devis' then 4 when 'perdu' then 0 else 3 end,
      case when d.outcome = 'perdu' then 'perdu' end,
      1, 3,
      case d.outcome
        when 'reponse' then 'reponse'
        when 'visite' then 'visite'
        when 'devis' then 'devis_note'
        when 'gagne' then 'gagne'
        when 'perdu' then 'perdu'
        else 'en_attente'
      end,
      case
        when d.outcome in ('gagne', 'perdu') then null
        when s.relance then 'relance_due'
        -- 20261117540000 : une relance proposée écartée par le patron (« Ne pas relancer ») et pas de nouvelle date : rien à
        -- dater. Une relance écartée d'office après un envoi raté (follow_ups_suivi_termine : le suivi était terminé ou le
        -- chantier écarté) garde le message de l'échec (send_error) : elle ne compte pas, la lettre rouverte se redemande.
        when s.relance_on is null and not s.ecarte and not d.group_member
          -- 20261117550000 : écartée par le patron (ecartee_par), plus seulement « sans message d'échec ».
          and not exists (select 1 from public.follow_ups f where f.status = 'ignore' and f.ecartee_par = 'patron'
                          and (f.draft_id = d.id or f.draft_id = lead.id))
          then 'relance_a_dater'
      end,
      case
        when d.outcome = 'gagne' then coalesce(d.outcome_updated_at, d.sent_at)
        when d.outcome = 'devis' then coalesce(d.quoted_at, d.outcome_updated_at, d.sent_at)
        when d.outcome = 'perdu' then coalesce(d.outcome_updated_at, d.sent_at)
        else coalesce(d.sent_at, d.updated_at)
      end,
      s.relance_on, coalesce(pc.sent_via, d.sent_via), 0, 0,
      false, false, false, false, false, s.relance, null, null, false, 0
    from public.offer_drafts d
    left join public.project_contacts pc on pc.id = d.contact_id
    left join lateral (
      select l.id, l.next_action_on
      from public.offer_drafts l
      where d.group_member and l.contact_id = d.contact_id and not l.group_member and l.status = 'envoye'
      limit 1
    ) lead on true
    cross join lateral (
      select
        -- 20261117550000 : la relance d'un message commun est celle de la lettre signataire : la ligne d'une entreprise membre
        -- n'a ni date de relance, ni « Relance due », ni « Pas de date de relance » (lettres_a_suivre la compte chez la
        -- signataire seule).
        case when d.group_member then null
          when d.outcome is null or d.outcome not in ('gagne', 'perdu') then coalesce(d.next_action_on, lead.next_action_on) end as relance_on,
        -- 20261117550000 : un chantier écarté pour l'entreprise n'a plus de relance (20261117460000) : ni « Relance due », ni
        -- « Pas de date de relance ».
        exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'ecarter') as ecarte
    ) r0
    cross join lateral (
      select
        r0.relance_on,
        r0.ecarte,
        (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and not r0.ecarte and not d.group_member
          and (r0.relance_on <= v_jour
            or exists (select 1 from a_valider v where v.draft_id = d.id or v.draft_id = lead.id))
          and not exists (select 1 from reservees rv where rv.draft_id = d.id or rv.draft_id = lead.id) as relance
    ) s
    where d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- 20261116100000 : offre déposée (offer_drafts.depose_le, offre_deposer) : Devis pour l'entreprise qui l'a déposée, en
    -- attendant la réponse, que son e-mail (les questions à l'adjudicateur) soit parti ou non ; gagnée : Signé ; perdue :
    -- hors du rail. Le suivi (next_action_on) dit la relance. Retirer le dépôt (offre_retirer_depot) la remet où elle
    -- était : cette ligne disparaît, les autres n'ont pas changé.
    select
      d.project_id, null, d.company_id,
      case d.outcome when 'gagne' then 5 when 'perdu' then 0 else 4 end,
      case when d.outcome = 'perdu' then 'perdu' end,
      1, 3,
      case d.outcome when 'gagne' then 'gagne' when 'perdu' then 'perdu' else 'offre_deposee' end,
      case when (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= v_jour then 'relance_due' end,
      case when d.outcome in ('gagne', 'perdu') then coalesce(d.outcome_updated_at, d.depose_le) else d.depose_le end,
      case when d.outcome is null or d.outcome not in ('gagne', 'perdu') then d.next_action_on end,
      d.depose_par, 0, 0,
      false, false, false, false, false,
      (d.outcome is null or d.outcome not in ('gagne', 'perdu')) and d.next_action_on <= v_jour,
      null, null, false, 0
    from public.offer_drafts d
    where d.depose_le is not null
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Envoi pas encore confirmé (« Envoi en cours ») : pas Contacté ; l'envoi est un geste validé par une personne, le
    -- chantier reste donc Gardé (sous-état envoi_en_cours, la lettre à ouvrir), même sans décision du Tri. Il n'est plus
    -- dans la file : ni Nouveau, ni visé par le geste en bloc.
    select d.project_id, null, d.company_id, 2, null, 0, 2, 'envoi_en_cours', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, d.id, d.kind, false, 0
    from public.offer_drafts d
    where d.status = 'envoye' and d.send_error is not distinct from 'Envoi en cours'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Brouillons écartés : hors du rail, seulement s'il n'y a rien d'autre.
    select d.project_id, null, d.company_id, 0, 'ecarte', 10, 0, 'ecarte', null, d.updated_at, null, null, 0, 0,
      false, false, false, false, false, false, null, null, false, 0
    from public.offer_drafts d
    where d.status = 'ignore'
      and (v_projets is null or d.project_id = any (v_projets))

    union all
    -- Devis sur plans : signé, perdu, ou Devis (lecture, à compléter, prêt, envoyé, lu).
    select
      q.project_id, q.id, q.company_id,
      case when g.signe then 5 when q.outcome = 'perdu' then 0 else 4 end,
      case when not g.signe and q.outcome = 'perdu' then 'perdu' end,
      1, 4,
      case
        when g.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        -- 20261117510000 : description vide, aucune lecture n'a eu lieu : les plans se préparent (ou leur préparation a échoué).
        when q.status = 'processing' then case when public.devis_en_preparation(q.description) then 'preparation' else 'lecture' end
        when q.status = 'error' then case when public.devis_en_preparation(q.description) then 'erreur_preparation' else 'erreur_lecture' end
        -- 20261117210000 : un envoi par e-mail réservé, pas encore confirmé ; un devis envoyé puis modifié (à renvoyer).
        when g.suspens then 'envoi_en_suspens'
        when q.sent_at is null then case when g.prix_manquants > 0 then 'a_completer' else 'pret' end
        when g.a_renvoyer then 'a_renvoyer'
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end,
      case
        when g.signe or q.outcome = 'perdu' then null
        when q.status = 'processing' then case when public.devis_en_preparation(q.description) then 'preparation_en_cours' else 'lecture_en_cours' end
        when q.status = 'error' then case when public.devis_en_preparation(q.description) then 'erreur_preparation' else 'erreur_lecture' end
        when g.suspens then null
        when (q.sent_at is null or g.a_renvoyer) and g.prix_manquants > 0 then 'prix_manquant'
        when q.sent_at is null or g.a_renvoyer then 'devis_non_envoye'
        -- 20261117410000 : une question attend : ni « relance due » ni « relance à dater » (répondre d'abord).
        when g.question and q.sent_at is not null then null
        when g.relance then 'relance_due'
        -- 20261117540000 : une relance proposée écartée (« Ne pas relancer ») et pas de nouvelle date : rien à dater.
        -- 20261117550000 : écartée par le patron ; un devis « laissé » ne réclame plus rien.
        when q.next_action_on is null and q.laisse_le is null
          and not exists (select 1 from public.follow_ups f where f.quote_id = q.id and f.status = 'ignore' and f.ecartee_par = 'patron') then 'relance_a_dater'
      end,
      case
        when g.signe then coalesce(q.accepted_at, q.outcome_updated_at, q.sent_at, q.created_at)
        when q.outcome = 'perdu' then coalesce(q.outcome_updated_at, q.created_at)
        else q.created_at
      end,
      case when not g.signe and q.outcome is distinct from 'perdu' and q.sent_at is not null and not g.a_renvoyer and not g.suspens then q.next_action_on end,
      q.sent_channel,
      0,
      case when g.signe or q.outcome = 'perdu' then 0 else g.prix_manquants end,
      false, false, false,
      g.ouvert_non_envoye and g.prix_manquants = 0,
      g.ouvert_non_envoye and g.prix_manquants > 0,
      g.relance, null, null, false, 0
    from public.quotes q
    cross join lateral (
      select
        coalesce(q.outcome = 'gagne', false)
          or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        -- Prix manquants : postes du devis de base sans prix (les options sont toujours chiffrées), comme quoteTotals.
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens,
        -- 20261117410000 : une question du client attend sa réponse (devis_question_en_attente, la règle en un seul endroit).
        public.devis_question_en_attente(q.id) as question
    ) g0
    cross join lateral (
      select
        g0.signe,
        g0.prix_manquants,
        g0.suspens,
        g0.question,
        -- 20261117210000 : envoyé puis modifié (pas signé, pas perdu, pas en suspens) : à renvoyer, « à finir ».
        q.status = 'done' and not g0.signe and q.outcome is distinct from 'perdu' and not g0.suspens
          and q.sent_version is not null and q.version > q.sent_version as a_renvoyer,
        q.status = 'done' and not g0.signe and q.outcome is distinct from 'perdu' and not g0.suspens
          and (q.sent_at is null or (q.sent_version is not null and q.version > q.sent_version)) as ouvert_non_envoye,
        not g0.signe and q.sent_at is not null and q.outcome is distinct from 'perdu' and not g0.suspens
          and not (q.sent_version is not null and q.version > q.sent_version)
          and (q.next_action_on <= v_jour or exists (select 1 from a_valider v where v.quote_id = q.id))
          and not exists (select 1 from reservees rv where rv.quote_id = q.id)
          -- 20261117410000 : une question attend : on répond d'abord, on ne relance pas.
          and not g0.question as relance
    ) g
    where (p_groupe is null and (v_projets is null or q.project_id = any (v_projets)))
      or (p_groupe is not null and q.project_id is null and coalesce(q.group_id, q.id) = p_groupe)

    union all
    -- Fermés ces 7 derniers jours sans décision pour l'entreprise, pour chaque entreprise active (tout avis était Nouveau
    -- pour toutes, quelle que soit sa note) dont rien d'autre ne décrit le chantier : ni décision (la sienne ou l'ancienne
    -- pour tout le chantier qui vaut pour elle : decisions), ni message commun, ni envoi, ni devis à elle. Une lettre
    -- préparée d'office sans décision ne l'empêche pas : le chantier est clos pour elle, la lettre est sur la page du
    -- chantier.
    select f.id, null, x.cid, 0, 'clos', 7, 0, 'clos', null,
      case when p.kind = 'appel_offres' then p.offer_deadline else f.fin::timestamp at time zone 'Europe/Zurich' end,
      null, null, 0, 0, false, false, false, false, false, false, null, null, false, 0
    from fermes f
    join public.projects p on p.id = f.id
    cross join actives x(cid)
    where not exists (select 1 from decisions d where d.project_id = f.id and d.company_id = x.cid)
      and not exists (select 1 from file fi where fi.project_id = f.id and fi.company_id = x.cid)
      and not exists (select 1 from public.project_contacts pc where pc.project_id = f.id and pc.status <> 'ignore'
                        and x.cid = any (pc.company_ids))
      and not exists (select 1 from public.offer_drafts d where d.project_id = f.id and d.company_id = x.cid and d.status = 'envoye')
      and not exists (select 1 from public.quotes q where q.project_id = f.id and q.company_id = x.cid)
  ),
  -- Clé du chantier (le projet, sinon le devis ou son groupe), choix d'entreprises, et entreprises inactives : rien à faire
  -- pour elles (leurs paires Gardé sont ignorées, leurs drapeaux et blocages éteints).
  cles as (
    select
      case when pa.project_id is not null then 'p:' || pa.project_id
        else 'q:' || coalesce((select q.group_id from public.quotes q where q.id = pa.quote_id), pa.quote_id) end as cle,
      pa.*,
      pa.company_id is null or exists (select 1 from actives a where a.id = pa.company_id) as actif,
      nt.note
    from paires pa
    left join notes nt on pa.rang = 1 and nt.project_id = pa.project_id and nt.company_id = pa.company_id
    -- Une paire sans entreprise (décision d'un chantier qui n'est plus pertinent) n'est vue qu'avec toutes les entreprises.
    where p_companies is null or pa.company_id = any (p_companies)
  ),
  utiles as (
    select c.* from cles c where c.actif or c.rang not in (1, 2)
  ),
  -- Ordre du rail : l'étape la plus avancée ; hors du rail, l'état le plus fort ; puis la ligne qui décrit le mieux.
  classees as (
    select
      c.*,
      max(c.rang) over w as rang_max,
      -- Étape de chaque entreprise sur ce chantier (la plus avancée de ses paires).
      max(c.rang) over (partition by c.cle, c.company_id) as rang_ent,
      min(case when c.rang = 0 then c.hors_ordre end) over w as hors_min,
      row_number() over o as n,
      first_value(c.company_id) over o as rep
    from utiles c
    window
      w as (partition by c.cle),
      o as (partition by c.cle
            order by c.rang desc, c.actif desc, case when c.rang = 0 then c.hors_ordre end, c.poids desc, c.hors_ordre,
              c.relire desc, c.entre_le, c.company_id)
  ),
  marquees as (
    select
      c.*,
      (c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min) as gagnante,
      ((c.rang_max > 0 and c.rang = c.rang_max) or (c.rang_max = 0 and c.hors_ordre = c.hors_min))
        and c.company_id is not distinct from c.rep as du_rep
    from classees c
  ),
  chantiers as (
    select
      c.cle,
      (array_agg(c.project_id) filter (where c.project_id is not null))[1] as project_id,
      coalesce(
        (array_agg(c.quote_id order by c.n) filter (where c.quote_id is not null and c.du_rep))[1],
        (array_agg(c.quote_id order by c.entre_le desc) filter (where c.quote_id is not null))[1]
      ) as quote_id,
      max(c.rang_max) as rang,
      (array_agg(c.hors) filter (where c.n = 1))[1] as hors,
      (array_agg(c.sous_etat) filter (where c.n = 1))[1] as sous_etat,
      (array_agg(c.blocage order by c.n) filter (where c.du_rep and c.actif and c.blocage is not null))[1] as blocage,
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.gagnante), '{}'::uuid[]) as company_ids,
      min(c.entre_le) filter (where c.gagnante) as entre_le,
      min(c.relance_on) filter (where c.du_rep) as relance_on,
      (array_agg(c.sent_via order by c.n) filter (where c.du_rep and c.sent_via is not null))[1] as sent_via,
      coalesce(sum(c.trous) filter (where c.du_rep), 0)::int as trous,
      coalesce(sum(c.prix_manquants) filter (where c.du_rep), 0)::int as prix_manquants,
      coalesce(bool_or(c.relire and c.actif), false) as a_relire,
      coalesce(bool_or(c.questions and c.actif), false) as questions_a_envoyer,
      coalesce(bool_or(c.attente and c.actif), false) as en_attente_infos,
      coalesce(bool_or(c.a_envoyer and c.actif), false) as devis_a_envoyer,
      coalesce(bool_or(c.a_completer and c.actif), false) as devis_a_completer,
      coalesce(bool_or(c.relance and c.actif), false) as relance_a_faire,
      -- Une lettre ou une offre ouverte (brouillon ou message commun pas parti) d'une entreprise active choisie.
      coalesce(bool_or(c.rang = 2 and c.poids = 2 and c.actif), false) as lettre_ouverte,
      -- Un envoi pas encore confirmé d'une entreprise active choisie : la ligne ne passe jamais en « Délai passé ».
      coalesce(bool_or(c.sous_etat = 'envoi_en_cours' and c.actif), false) as envoi_en_cours,
      -- La lettre ou l'offre à ouvrir : celle de l'entreprise qui décrit la ligne, à son étape (même règle que le blocage) ;
      -- ce qui lui manque vient de la même lettre.
      (array_agg(c.objet_id order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_id,
      (array_agg(c.objet_sorte order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as lettre_sorte,
      (array_agg(c.m_dest order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_dest,
      (array_agg(c.m_fiche order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_fiche,
      (array_agg(c.trous order by c.n) filter (where c.objet_id is not null and c.actif and c.du_rep))[1] as m_texte,
      -- Entreprises actives choisies pour qui le chantier est encore Nouveau alors qu'il est plus loin pour une autre.
      coalesce(array_agg(distinct c.company_id) filter (where c.company_id is not null and c.actif and c.rang_ent = 1 and c.rang_max > 1),
        '{}'::uuid[]) as encore,
      -- Note du tri : la meilleure note parmi les entreprises actives choisies qui n'ont encore rien décidé (Nouveau pour
      -- elles) ; nulle quand toutes ont décidé.
      max(c.note) filter (where c.company_id is not null and c.actif and c.rang = 1 and c.rang_ent = 1) as note_tri
    from marquees c
    group by c.cle
  ),
  details as (
    select
      ch.*,
      p.kind as p_kind, p.canton as p_canton, p.commune as p_commune, p.inquiry_end as p_inquiry_end,
      p.offer_deadline as p_offer_deadline,
      coalesce(p.title, a.summary, p.description, p.nature, q.title) as p_titre,
      coalesce(ar.name, nullif(btrim(p.architect), '')) as p_architecte,
      q.client_name as q_client, q.accept_until as q_accept_until, q.works_start_on as q_works_start_on,
      a.size as p_taille,
      q.number as q_numero,
      -- Devis : statut (mêmes mots que le sous-état d'une ligne Devis), montants enregistrés, prix manquants.
      case
        when q.id is null then null
        when qd.signe then 'signe'
        when q.outcome = 'perdu' then 'perdu'
        when q.status = 'processing' then case when public.devis_en_preparation(q.description) then 'preparation' else 'lecture' end
        when q.status = 'error' then case when public.devis_en_preparation(q.description) then 'erreur_preparation' else 'erreur_lecture' end
        when qd.suspens then 'envoi_en_suspens'
        when q.sent_at is null then case when qd.prix_manquants > 0 then 'a_completer' else 'pret' end
        when q.sent_version is not null and q.version > q.sent_version then 'a_renvoyer'
        when q.first_viewed_at is not null then 'lu'
        else 'envoye'
      end as q_statut,
      coalesce(case when qd.signe_en_ligne then q.accepted_net end, q.outcome_amount, q.total) as q_ht,
      case when qd.signe_en_ligne then q.accepted_gross end as q_ttc,
      qd.prix_manquants as q_prix_manquants,
      mc.nb as mc_nb, mc.depuis as mc_depuis, mc.devis as mc_devis,
      null::text as f_liasse_regle,
      p.created_at as p_created_at,
      qu.prochain as p_questions_on,
      case when p.kind = 'appel_offres' then public.jour_limite(p.offer_deadline) else p.inquiry_end end as fenetre,
      -- Fin suivie (fermeture et « délai passé ») : rail_fin_suivie, jamais affichée comme une fin d'enquête.
      fs.fin as fin_suivie,
      -- Délai fermé : heure limite d'offre passée, fin suivie d'enquête avant aujourd'hui.
      coalesce(case
        when p.kind = 'appel_offres' then p.offer_deadline <= now()
        when p.kind = 'enquete' then fs.fin < v_jour
      end, false) as ferme
    from chantiers ch
    left join public.projects p on p.id = ch.project_id
    left join public.project_analyses a on a.project_id = p.id
    left join public.architects ar on ar.id = p.architect_id
    left join public.quotes q on q.id = ch.quote_id
    left join lateral (
      select
        coalesce(q.outcome = 'gagne', false) or (q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version) as signe,
        q.accepted_at is not null and q.accepted_version is not distinct from q.sent_version as signe_en_ligne,
        (select count(*)::int
         from jsonb_array_elements(case when jsonb_typeof(q.positions) = 'array' then q.positions else '[]'::jsonb end) e
         where coalesce(e.value ->> 'option', 'false') <> 'true'
           and jsonb_typeof(e.value -> 'unit_price') is distinct from 'number') as prix_manquants,
        exists (select 1 from public.quote_send_reservations r where r.quote_id = q.id) as suspens
      where q.id is not null
    ) qd on true
    left join questions qu on qu.project_id = ch.project_id
    -- Messages de clients sans réponse (handled_at nul) sur les devis lus du chantier, entreprises actives choisies.
    left join lateral (
      select count(*)::int as nb, min(qm.created_at) as depuis, (array_agg(q2.id order by qm.created_at, q2.id))[1] as devis
      from public.quotes q2
      join public.quote_messages qm on qm.quote_id = q2.id and qm.handled_at is null
      where q2.status = 'done'
        and (p_companies is null or q2.company_id = any (p_companies))
        and exists (select 1 from actives a where a.id = q2.company_id)
        and case when ch.project_id is not null then q2.project_id = ch.project_id
          else coalesce(q2.group_id, q2.id) = substring(ch.cle from 3)::uuid end
    ) mc on true
    left join lateral (select public.rail_fin_suivie(p.kind, p.offer_deadline, p.inquiry_end, p.published_on, p.created_at) as fin) fs on true
  ),
  -- Gardé dont le délai est passé depuis plus de rail_jours_delai_passe() jours : hors du rail (« délai passé »), plus rien
  -- à y faire. Sauf une enquête sans vraie fin (fin seulement calculée, toutes les enquêtes genevoises) qui a une lettre ou
  -- un message ouvert : draft_readiness et l'envoi d'un message commun la laissent partir, elle reste Gardé (comme dans
  -- « À valider »).
  finales as (
    select
      d.*,
      d.rang = 2 and d.ferme and v_jour - d.fin_suivie > v_delai and (d.fenetre is not null or not d.lettre_ouverte)
        and not d.envoi_en_cours as expire
    from details d
  ),
  sorties as (
    select
      f.cle, f.project_id, f.quote_id,
      case when f.expire then 0 else f.rang end as r_rang,
      case when f.expire then 'delai_passe' when f.rang = 0 then f.hors end as r_hors,
      f.sous_etat,
      case
        when f.expire then null
        -- Gardé sans lettre, délai fermé : délai passé. Un brouillon dont le délai est fermé le dit déjà (draft_readiness
        -- le refuse) ; un message commun, que l'application laisse partir après le délai, garde le sien.
        when f.rang = 2 and f.ferme and not f.a_relire and not f.envoi_en_cours
          and (f.blocage is null or f.blocage = 'lettre_a_preparer') then 'delai_passe'
        else f.blocage
      end as r_blocage,
      f.company_ids, coalesce(f.p_kind, 'devis_plans') as r_sorte, f.p_canton, f.p_commune, f.p_titre, f.p_architecte, f.q_client,
      f.p_inquiry_end, f.p_offer_deadline, f.p_questions_on, f.relance_on, f.sent_via, f.entre_le, f.trous, f.prix_manquants,
      f.f_liasse_regle,
      f.fenetre, f.q_accept_until, f.q_works_start_on,
      case when f.rang = 1 and not f.expire then
        case
          when f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre between v_jour and v_jour + 2 then 'offre_urgente'
          else 'un_par_un'
        end
      end as r_tri,
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now() and f.fenetre <= v_jour + 2 as r_rendre,
      f.a_relire and not f.expire as r_relire,
      f.questions_a_envoyer and not f.expire as r_questions,
      f.en_attente_infos and not f.expire as r_attente,
      f.devis_a_envoyer as r_envoyer,
      f.devis_a_completer as r_completer,
      f.relance_a_faire as r_relance,
      f.p_taille, f.q_numero, f.q_statut, f.q_ht, f.q_ttc, f.q_prix_manquants,
      f.lettre_id, f.lettre_sorte, f.m_dest, f.m_fiche, f.m_texte, f.mc_nb, f.mc_depuis, f.mc_devis,
      case when f.rang > 1 and not f.expire then f.encore else '{}'::uuid[] end as r_encore,
      -- Note du tri : pour une ligne Nouveau, ou plus loin avec des entreprises encore à trier ; nulle sinon.
      case when not f.expire and (f.rang = 1 or (f.rang > 1 and cardinality(f.encore) > 0)) then f.note_tri end as r_note,
      -- Appel d'offres Nouveau ou Gardé dont le délai d'offre tombe d'ici 7 jours (offre pas partie, délai pas passé).
      not f.expire and f.rang in (1, 2) and f.p_kind = 'appel_offres' and f.p_offer_deadline > now()
        and f.fenetre <= v_jour + 7 as r_fin_proche,
      -- Nouveau arrivé depuis la collecte de ce matin, faite (collecte_du_matin), ou depuis p_depuis : avis créé par elle
      -- ou après.
      not f.expire and f.rang = 1 and v_collecte is not null and f.p_created_at >= v_collecte as r_du_matin
    from finales f
  )
  select
    s.cle,
    s.project_id,
    s.quote_id,
    case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
    s.r_hors,
    s.r_rang,
    s.sous_etat,
    s.r_blocage,
    s.company_ids,
    s.r_sorte,
    s.p_canton,
    s.p_commune,
    s.p_titre,
    s.p_architecte,
    s.q_client,
    e.typ,
    e.jour,
    e.instant,
    s.p_inquiry_end,
    s.p_offer_deadline,
    s.p_questions_on,
    s.relance_on,
    s.sent_via,
    s.entre_le,
    s.trous,
    s.prix_manquants,
    s.f_liasse_regle,
    s.r_tri,
    s.r_rendre,
    s.r_relire,
    s.r_questions,
    s.r_attente,
    s.r_envoyer,
    s.r_completer,
    s.r_relance,
    array_remove(array[
      case when s.r_rendre then 'offres_a_rendre' end,
      case when s.r_tri = 'offre_urgente' then 'offres_a_decider' end,
      case when s.r_tri = 'un_par_un' then 'a_trier' end,
      case when s.r_relire then 'a_relire' end,
      case when s.r_questions then 'questions_a_envoyer' end,
      case when s.r_attente then 'en_attente_infos' end,
      case when s.r_envoyer then 'devis_a_envoyer' end,
      case when s.r_completer then 'devis_a_completer' end,
      case when s.r_relance then 'relances' end,
      case when s.r_rendre and s.r_rang = 2 then 'offres_gardees_a_rendre' end,
      case when coalesce(s.mc_nb, 0) > 0 then 'messages_clients' end,
      case s.r_rang when 1 then 'nouveau' when 2 then 'garde' when 3 then 'contacte' when 4 then 'devis' when 5 then 'signe' end,
      s.r_hors
    ], null),
    -- Offre à rendre déjà gardée (le travail est lancé) ; à rendre et Nouveau : pas encore décidée (offres_a_decider).
    s.r_rendre and s.r_rang = 2,
    -- Appel d'offres : jour et heure (Zurich) du délai d'offre, et la prochaine des deux échéances (questions, puis offre).
    case when s.r_sorte = 'appel_offres' then s.fenetre end,
    case when s.r_sorte = 'appel_offres' then
      case when (s.p_offer_deadline at time zone 'Europe/Zurich')::time = time '00:00' then '24:00'
        else to_char(s.p_offer_deadline at time zone 'Europe/Zurich', 'HH24:MI') end
    end,
    case when s.r_sorte = 'appel_offres' and s.r_rang in (1, 2) then
      case
        when s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre) then 'questions'
        when s.p_offer_deadline > now() then 'offre'
      end
    end,
    s.p_taille,
    s.q_numero,
    s.q_statut,
    s.q_ht,
    s.q_ttc,
    s.q_prix_manquants,
    s.lettre_id,
    s.lettre_sorte,
    coalesce(s.m_dest, false),
    coalesce(s.m_fiche, 0),
    coalesce(s.m_texte, 0),
    coalesce(s.mc_nb, 0) > 0,
    coalesce(s.mc_nb, 0),
    s.mc_depuis,
    s.mc_devis,
    -- Encore à trier pour une autre entreprise choisie (jamais avec une seule entreprise choisie) : hors de listes, que
    -- l'écran actuel ne connaît pas ; chantiers_page en fait la liste et le nombre « encore_a_trier ».
    cardinality(s.r_encore) > 0,
    s.r_encore,
    -- Lot 13 : note du tri (0 à 5), appel d'offres qui se termine d'ici 7 jours, arrivé depuis la dernière collecte.
    s.r_note,
    coalesce(s.r_fin_proche, false),
    coalesce(s.r_du_matin, false)
  from sorties s
  -- Prochaine échéance selon l'étape : délai de questions puis d'offre, ou fin d'enquête, avant l'envoi (et hors du rail) ;
  -- relance, puis fin de validité du devis, après ; début des travaux une fois signé.
  left join lateral (
    select x.typ, x.jour, x.instant from (
      select 'questions'::text as typ, s.p_questions_on as jour, null::timestamptz as instant, 1 as o
        where s.r_rang in (1, 2) and s.p_questions_on is not null and (s.fenetre is null or s.p_questions_on <= s.fenetre)
      union all select 'offre', s.fenetre, s.p_offer_deadline, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'appel_offres' and s.fenetre is not null
      union all select 'fin_enquete', s.fenetre, null, 2 where s.r_rang in (0, 1, 2) and s.r_sorte = 'enquete' and s.fenetre is not null
      union all select 'relance', s.relance_on, null, 3 where s.r_rang in (3, 4) and s.relance_on is not null
      union all select 'validite', s.q_accept_until, null, 4 where s.r_rang = 4 and s.q_accept_until >= v_jour
      union all select 'fin_enquete', s.fenetre, null, 5 where s.r_rang = 3 and s.r_sorte = 'enquete' and s.fenetre >= v_jour
      union all select 'debut_travaux', s.q_works_start_on, null, 6 where s.r_rang = 5 and s.q_works_start_on is not null
    ) x
    order by x.o
    limit 1
  ) e on true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.follow_ups_suivi_termine()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_outcome text;
  v_ecarte boolean;
  -- 20261117490000 : une nouvelle réservation d'un renvoi (sendFollowUp, renvoi) : la relance reste « envoye », « Envoi en
  -- cours », et sa date avance. Le retour en arrière d'un renvoi qui échoue (l'ancienne date) et « Oui, elle est partie »
  -- (la date ne change pas) n'en sont pas.
  v_renvoi boolean := tg_op = 'UPDATE' and old.status = 'envoye' and new.status = 'envoye'
    and old.send_error is not distinct from 'Envoi en cours'
    and new.sent_at is distinct from old.sent_at and (old.sent_at is null or new.sent_at > old.sent_at);
begin
  if new.draft_id is null or new.status not in ('a_valider', 'envoye') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.draft_id is not distinct from old.draft_id and not v_renvoi then
    return new;
  end if;
  -- La ligne de l'envoi, verrouillée : un résultat noté en même temps attend la fin de cette écriture, ou est attendu.
  select d.outcome, exists (select 1 from public.tri_decision_de(d.project_id, d.company_id) t where t.decision = 'ecarter')
  into v_outcome, v_ecarte
  from public.offer_drafts d
  where d.id = new.draft_id
  for share;
  if v_outcome in ('gagne', 'perdu') or v_ecarte then
    -- Une réservation qui échoue (rien n'est parti) sur un envoi au suivi terminé : écartée, pas remise à valider.
    if tg_op = 'UPDATE' and old.status = 'envoye' and new.status = 'a_valider' then
      new.status := 'ignore';
      -- 20261117550000 : écartée d'office, pas par le patron.
      new.ecartee_par := 'office';
      return new;
    end if;
    -- La tâche du matin ne prépare pas de relance pour un chantier écarté : rien n'est écrit, sans erreur.
    if tg_op = 'INSERT' and v_outcome is distinct from 'gagne' and v_outcome is distinct from 'perdu' then
      return null;
    end if;
    perform public.refuser('55000', case v_outcome
      when 'gagne' then 'Ce chantier est signé : il n''y a plus de relance à prévoir.'
      when 'perdu' then 'Ce chantier est perdu : il n''y a plus de relance à prévoir.'
      else 'Ce chantier est écarté : il n''y a plus de relance à prévoir.' end, 409);
  end if;
  return new;
end;
$function$;
