-- Essais du suivi d'une lettre en un seul endroit (lettres_a_suivre, migration 20261117520000 ; le comptage du jour,
-- 20261117530000) sur la base locale, sans rien y laisser : transaction annulée. Entreprises, compte, chantiers, lettres,
-- offres, relances et relances par la poste « [Essai] » (code 9962), plus les lignes réelles de la base locale (comparées,
-- jamais à une valeur fixe).
--
-- La preuve que rien ne change à l'écran : la définition de lettres_et_offres d'avant ce changement (celle qui portait
-- elle-même la règle « à relancer » et celle d'une relance par la poste) est recopiée telle quelle ci-dessous dans une fonction
-- temporaire ; ses lignes entières (colonnes et ordre) sont comparées à celles de lettres_et_offres, pour l'équipe et pour la
-- clé de service, pour toutes les entreprises, chacune, une liste, une entreprise désactivée et un identifiant inconnu. Une
-- évolution voulue de la liste, plus tard, mettra à jour cette copie (ou ce test).
--
--   docker exec -i supabase_db_yzox-command psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/lettres_a_suivre.sql

\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local client_min_messages = warning;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data) values
  ('e5c60000-0000-4000-8000-00000000dd01', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'essai-lettres-a-suivre@exemple.local', '{"full_name":"[Essai] Membre"}');
update public.profiles set role = 'membre' where id = 'e5c60000-0000-4000-8000-00000000dd01';
insert into public.companies (id, name, short_name, cfc_codes, cantons, is_active) values
  ('00000000-0000-4000-8000-00000000dda0', '[Essai] Suivre A', '[Essai] SA', '{9962}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000ddb0', '[Essai] Suivre B', '[Essai] SB', '{9962}', '{VD}', true),
  ('00000000-0000-4000-8000-00000000ddc0', '[Essai] Suivre C', '[Essai] SC', '{9962}', '{VD}', true);
-- Un chantier par lettre (01 à 21 : enquêtes ; 03 et 07 : appels d'offres).
insert into public.projects (id, source, source_ref, kind, canton, commune, title, inquiry_end, offer_deadline)
select ('00000000-0000-4000-8000-00000000dd' || lpad(n::text, 2, '0'))::uuid, case when n in (3, 7) then 'simap' else 'vd_camac' end,
  '[Essai] suivre ' || n, case when n in (3, 7) then 'appel_offres' else 'enquete' end, 'VD', 'Nyon', '[Essai] suivre ' || n,
  case when n not in (3, 7) then (now() at time zone 'Europe/Zurich')::date + 10 end, case when n in (3, 7) then now() + interval '20 days' end
from generate_series(1, 22) n;
-- Gardés au Tri : les lettres à relire, à imprimer, l'offre, la lettre ouverte, les rappels P1 à P3 (pas P4) ; écarté : X1.
insert into public.project_company_triage (project_id, company_id, decision, reason, geste, origine)
select ('00000000-0000-4000-8000-00000000dd' || lpad(n::text, 2, '0'))::uuid,
  case when n in (20, 21) then '00000000-0000-4000-8000-00000000ddb0'::uuid else '00000000-0000-4000-8000-00000000dda0' end,
  case when n = 8 then 'ecarter' else 'garder' end, case when n = 8 then 'autre' end, gen_random_uuid(), 'entreprise'
from unnest(array[1, 2, 3, 4, 8, 12, 13, 14, 21]) n;

-- Entreprise A.
--  01 à relire · 02 à imprimer · 03 offre à préparer · 04 ouverte dans la messagerie (est-elle partie ?)
--  À relancer, branche 1 : 05 partie, date arrivée · 06 partie, date à venir mais une relance proposée · 07 offre déposée,
--    date arrivée. Pas à relancer : 08 chantier écarté · 09 gagnée · 10 relance réservée (« Envoi en cours » : est-elle
--    partie ?) · 11 date à venir, rien de proposé.
--  Branche 2 (« Personne n'a répondu ») : 12 sans date · 13 date passée. Pas à relancer : 14 date à venir · 15 pas gardé.
--  Branche 3 (relance par la poste en préparation) : 16 un passage à compléter · 17 sans destinataire (à relancer) ;
--    18 prête (à imprimer) · 19 imprimée (est-elle partie ?).
-- Entreprise B : 20 partie, date arrivée · 21 « Personne n'a répondu ». Entreprise C (désactivée plus bas) : 22 partie, date
-- arrivée.
insert into public.offer_drafts (id, project_id, company_id, kind, status, channel, content, recipient_civilite, recipient_name,
  recipient_address, recipient_email, sent_at, sent_via, next_action_on)
select ('00000000-0000-4000-8000-0000000dd0' || lpad(n::text, 2, '0'))::uuid,
  ('00000000-0000-4000-8000-00000000dd' || lpad(n::text, 2, '0'))::uuid,
  case when n in (20, 21) then '00000000-0000-4000-8000-00000000ddb0'::uuid when n = 22 then '00000000-0000-4000-8000-00000000ddc0'
    else '00000000-0000-4000-8000-00000000dda0' end,
  case when n in (3, 7) then 'offre' else 'prise_de_contact' end,
  case when n in (1, 3, 4, 7, 12, 13, 14, 15, 21) then 'brouillon' when n = 2 then 'pret' else 'envoye' end,
  case when n in (3, 7) then null when n in (2, 16, 17, 18, 19) then 'courrier' when n in (12, 13, 14, 15, 21) then 'telephone' else 'email' end,
  case when n in (3, 7) then '{"cover_letter": "[Essai] Offre.", "questions": ["[Essai] ?"]}'::jsonb
    when n in (2, 16, 17, 18, 19) then '{"cover_letter": "[Essai] Lettre."}'
    else '{"email_subject": "[Essai] Votre projet", "email_body": "[Essai] Bonjour."}' end,
  case when n in (2, 16, 17, 18, 19) then 'madame' end,
  case when n in (2, 16, 17, 18, 19) then '[Essai] Mme Destinataire' end,
  case when n in (2, 16, 17, 18, 19) then '[Essai] Rue du Lac 1, 1260 Nyon' end,
  case when n in (3, 7) then 'adjudicateur@exemple.local' when n not in (2, 16, 17, 18, 19) then 'client@exemple.local' end,
  case when n in (5, 6, 8, 9, 10, 11, 16, 17, 18, 19, 20, 22) then now() - interval '12 days' - (n || ' minutes')::interval end,
  case when n in (5, 6, 8, 9, 10, 11, 20, 22) then 'app' when n in (16, 17, 18, 19) then 'courrier' end,
  case when n in (5, 7, 8, 9, 10, 16, 17, 20, 22) then (now() at time zone 'Europe/Zurich')::date - 1 when n in (6, 11) then (now() at time zone 'Europe/Zurich')::date + 5 end
from generate_series(1, 22) n;
update public.offer_drafts set outcome = 'gagne', outcome_updated_at = now() where id = '00000000-0000-4000-8000-0000000dd009';
update public.offer_drafts set ouverte_messagerie_le = now() - interval '1 hour' where id = '00000000-0000-4000-8000-0000000dd004';
update public.offer_drafts set depose_le = now() - interval '6 days', depose_par = 'simap' where id = '00000000-0000-4000-8000-0000000dd007';
update public.offer_drafts set outcome = 'pas_joint', outcome_updated_at = now() - (substr(id::text, 35)::integer || ' minutes')::interval,
  next_action_on = case id when '00000000-0000-4000-8000-0000000dd013' then (now() at time zone 'Europe/Zurich')::date - 2
    when '00000000-0000-4000-8000-0000000dd014' then (now() at time zone 'Europe/Zurich')::date + 5 end
where id in ('00000000-0000-4000-8000-0000000dd012', '00000000-0000-4000-8000-0000000dd013', '00000000-0000-4000-8000-0000000dd014',
             '00000000-0000-4000-8000-0000000dd015', '00000000-0000-4000-8000-0000000dd021');
insert into public.follow_ups (draft_id, reason, status, subject, body, recipient_email, sent_at, send_error) values
  ('00000000-0000-4000-8000-0000000dd006', 'sans_reponse', 'a_valider', '[Essai]', '[Essai]', 'client@exemple.local', null, null),
  ('00000000-0000-4000-8000-0000000dd010', 'sans_reponse', 'envoye', '[Essai]', '[Essai]', 'client@exemple.local', now(), 'Envoi en cours');
insert into public.relances_postales (draft_id, rang, texte, recipient_civilite, recipient_name, recipient_address, imprimee_le) values
  ('00000000-0000-4000-8000-0000000dd016', 1, '[Essai] Madame, [à compléter]', 'madame', '[Essai] Mme Destinataire', '[Essai] Rue du Lac 1, 1260 Nyon', null),
  ('00000000-0000-4000-8000-0000000dd017', 1, '[Essai] Madame, nous revenons vers vous.', null, null, null, null),
  ('00000000-0000-4000-8000-0000000dd018', 1, '[Essai] Madame, nous revenons vers vous.', 'madame', '[Essai] Mme Destinataire', '[Essai] Rue du Lac 1, 1260 Nyon', null),
  ('00000000-0000-4000-8000-0000000dd019', 1, '[Essai] Madame, nous revenons vers vous.', 'madame', '[Essai] Mme Destinataire', '[Essai] Rue du Lac 1, 1260 Nyon', now() - interval '1 day');

-- La définition d'avant, recopiée telle quelle (20261117520000 avant le suivi en un seul endroit), dans une fonction
-- temporaire.
create function pg_temp.lettres_et_offres_avant(p_companies uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(famille text, famille_ordre integer, rang integer, draft_id uuid, project_id uuid, company_id uuid, nom_court text, commune text, titre_court text, kind text, canal text, urgence timestamp with time zone, prete boolean, trous integer, sans_destinataire boolean, fiche_manques integer, texte_vide boolean, manque text[], ouverte_le timestamp with time zone, envoi_non_confirme boolean, remise timestamp with time zone, dossier text, bordereau text, prix_postes integer, prix_sans_valeur integer, pieces_manquantes integer, pieces text[], questions_parties boolean, relance_le date, relance_proposee boolean, envoye_le timestamp with time zone, envoye_par text, depose_le timestamp with time zone, resultat text, relance_sorte text, passages_lettre integer, bordereau_raison text, relire_sorte text, partie_sorte text, quote_id uuid, carte_manques text[], devis_numero text, bordereau_telecharge_le timestamp with time zone, bordereau_telecharge_prix integer, relance_postale_id uuid, bordereau_telecharge_perime boolean, relance_postale_numero integer, derniere_lettre_le date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with jour as (select (now() at time zone 'Europe/Zurich')::date as j),
  entreprises as (
    select c.id, coalesce(c.short_name, c.name) as nom_court from public.companies c
    -- 20261117520000 : l'équipe, ou la clé de service (l'e-mail et l'alerte du matin) : equipe_ou_service.
    where c.is_active and (p_companies is null or c.id = any (p_companies)) and (select public.equipe_ou_service())
  ),
  d as materialized (
    select o.*, e.nom_court, p.commune, p.kind as p_kind, p.inquiry_end, p.offer_deadline,
      public.titre_court(an.summary, p.commune) as titre_court,
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'garder') as garde,
      -- 20261117460000 : écarté pour l'entreprise : plus de relance (follow_ups_suivi_termine).
      exists (select 1 from public.tri_decision_de(o.project_id, o.company_id) t where t.decision = 'ecarter') as ecarte,
      -- La fin du délai : la remise de l'offre, ou la fin du jour de fin d'enquête (minuit à Zurich, le lendemain).
      case when p.kind = 'appel_offres' then p.offer_deadline
        else (p.inquiry_end + 1)::timestamp at time zone 'Europe/Zurich' end as fin
    from public.offer_drafts o
    join entreprises e on e.id = o.company_id
    join public.projects p on p.id = o.project_id
    left join public.project_analyses an on an.project_id = o.project_id
  ),
  rd as materialized (
    select r.* from public.draft_readiness((select j from jour)) r where r.company_id in (select id from entreprises)
  ),
  -- 20261117330000 : la relance par la poste en préparation de chaque lettre (une au plus), ses passages à compléter (même
  -- règle que la lettre : relance_postale_trous) et son destinataire (un nom et une adresse avec un NPA). Prête : aucun des
  -- deux ne manque. Une lettre au suivi terminé (gagné, perdu) n'en montre aucune.
  rp as materialized (
    select x.*, x.trous = 0 and not x.sans_dest as prete
    from (
      select r.id, r.draft_id, r.prepare_le, r.imprimee_le,
        -- 20261117340000 : le numéro de la lettre (la première relance est la deuxième lettre) et la date de la dernière
        -- lettre partie (la lettre elle-même, ou la dernière relance postée), pour « Nous vous avons écrit le … ».
        r.rang + 1 as numero,
        greatest(coalesce(d.depart_date_lettre, (d.sent_at at time zone 'Europe/Zurich')::date),
          (select max(r2.date_lettre) from public.relances_postales r2 where r2.draft_id = r.draft_id and r2.statut = 'postee')) as derniere,
        -- Sans crochet, aucun passage : content_holes n'est lu que pour les textes qui en ont.
        case when strpos(coalesce(r.objet, '') || r.texte, '[') = 0 then 0
          else (select count(*) from public.relance_postale_trous(r.id))::integer end as trous,
        (nullif(btrim(coalesce(r.recipient_name, '')), '') is null or coalesce(r.recipient_address, '') !~ '[1-9][0-9]{3}') as sans_dest
      from public.relances_postales r
      join d on d.id = r.draft_id
      where r.statut = 'preparation' and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
    ) x
  ),
  lignes as (
    -- Est-elle partie ?
    select 'est_elle_partie'::text as famille, 2 as famille_ordre, d.id as draft_id,
      coalesce(case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end, d.sent_at) as urgence,
      case when coalesce(d.channel, 'email') = 'email' then d.ouverte_messagerie_le end as ouverte_le,
      d.status = 'envoye' as envoi_non_confirme, null::uuid as rp_id
    from d
    -- 20261117500000 : la règle en un seul endroit (lettre_peut_etre_partie), que lisent aussi les écarts en bloc.
    where public.lettre_peut_etre_partie(d.kind, d.outcome, d.status, d.channel, d.ouverte_messagerie_le, d.send_error)
    union all
    -- 20261116190000 : une relance réservée pour l'envoi (« Envoi en cours ») n'est pas partie : « Relance : est-elle partie ? ».
    select 'est_elle_partie', 2, d.id,
      (select min(f.sent_at) from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours'),
      null, true, null::uuid
    from d
    where exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
    union all
    -- Lettres à imprimer.
    select 'lettres_a_imprimer', 4, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.channel = 'courrier' and d.status = 'pret'
      and d.outcome is distinct from 'pas_joint'
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Lettres à relire.
    select 'lettres_a_relire', 1, d.id, d.fin, null, false, null::uuid
    from d join rd on rd.draft_id = d.id
    where d.kind = 'prise_de_contact' and d.outcome is distinct from 'pas_joint'
      and (d.ouverte_messagerie_le is null or coalesce(d.channel, 'email') <> 'email')
      and not (d.channel = 'courrier' and d.status = 'pret')
      and rd.window_closed_on is null and not rd.common_message and d.garde
    union all
    -- Offres à préparer.
    select 'offres_a_preparer', 3, d.id, d.offer_deadline, null, false, null::uuid
    from d
    where d.kind = 'offre' and d.status <> 'ignore' and d.depose_le is null and d.offer_deadline > now() and d.garde
    union all
    -- À relancer aujourd'hui.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.sent_at, d.depose_le), null, false, null::uuid
    from d
    where ((d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') or d.depose_le is not null)
      and not d.group_member
      and (d.outcome is null or d.outcome not in ('gagne', 'perdu'))
      and (d.next_action_on <= (select j from jour)
        or exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider'))
      -- 20261117460000 : une offre encore à préparer dont les questions sont parties et dont la relance est due ou proposée
      -- est aussi à relancer (elle reste dans « offres à préparer », où sa page lit son bordereau) ; un chantier écarté pour
      -- l'entreprise n'a plus de relance.
      and not d.ecarte
      and not exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'envoye' and f.send_error = 'Envoi en cours')
      -- 20261117330000 : une lettre dont la relance par la poste est en préparation suit sa relance (lignes ci-dessous).
      and not exists (select 1 from rp where rp.draft_id = d.id)
    union all
    -- 20261116140000 : à rappeler (« Personne n'a répondu », outcome pas_joint) : la lettre n'est pas partie, le chantier
    -- reste gardé ; la date de rappel (next_action_on) est aujourd'hui ou passée, ou pas encore choisie.
    select 'a_relancer', 5, d.id, coalesce(d.next_action_on::timestamp at time zone 'Europe/Zurich', d.outcome_updated_at, d.updated_at), null, false, null::uuid
    from d
    where d.kind = 'prise_de_contact' and d.status in ('brouillon', 'pret') and d.outcome = 'pas_joint' and d.garde
      and (d.next_action_on is null or d.next_action_on <= (select j from jour))
    union all
    -- 20261117330000 : la relance par la poste suit trois familles : à relancer (pas prête : passages ou destinataire), à
    -- imprimer (prête, pas imprimée), est-elle partie ? (imprimée, pas encore notée postée). Jamais deux à la fois.
    select case when not rp.prete then 'a_relancer' when rp.imprimee_le is null then 'lettres_a_imprimer' else 'est_elle_partie' end,
      case when not rp.prete then 5 when rp.imprimee_le is null then 4 else 2 end,
      d.id, coalesce(rp.imprimee_le, rp.prepare_le), rp.imprimee_le, rp.imprimee_le is not null, rp.id
    from rp
    join d on d.id = rp.draft_id
    where not d.group_member
  ),
  sortie as (
  select l.famille, l.famille_ordre,
    (row_number() over (partition by l.famille order by l.urgence nulls last, d.created_at, d.id))::integer,
    d.id, d.project_id, d.company_id, d.nom_court, d.commune, d.titre_court, d.kind, d.channel,
    l.urgence,
    -- 20261117330000 : pour une relance par la poste, prête, passages et destinataire sont ceux de la relance.
    case when l.rp_id is not null then rp.prete else rd.letter_ready end,
    case when l.rp_id is not null then rp.trous else coalesce(rd.holes_depart, 0) end,
    case when l.rp_id is not null then rp.sans_dest else coalesce(rd.missing_recipient, false) end,
    case when l.rp_id is not null then 0 else coalesce(rd.fiche_manques, 0) end,
    case when l.rp_id is not null then false else coalesce(rd.empty_text, false) end,
    case when l.rp_id is not null then array_remove(array[
      case when rp.sans_dest then 'destinataire' end,
      case when rp.trous > 0 then 'trous' end], null)
    when rd.draft_id is not null then array_remove(array[
      case when rd.missing_recipient then 'destinataire' end,
      case when rd.empty_text and d.channel is distinct from 'telephone' then 'texte' end,
      case when rd.holes_depart > 0 then 'trous' end,
      case when rd.fiche_manques > 0 then 'fiche' end,
      -- 20261116220000 : « carte de l'entreprise à compléter ».
      case when cardinality(rd.carte_manques) > 0 then 'carte' end], null) end,
    l.ouverte_le, l.envoi_non_confirme,
    case when d.kind = 'offre' then d.offer_deadline end,
    case when d.kind = 'offre' then case td.status when 'done' then 'lu' when 'processing' then 'en_lecture' when 'error' then 'erreur'
      else 'a_deposer' end end,
    bo.etat,
    -- 20261117520000 : seulement un tableau (rien n'empêche dans la table un positions d'une autre forme : la liste ne casse pas,
    -- le nombre manque).
    case when es.status = 'done' and jsonb_typeof(es.positions) = 'array' then jsonb_array_length(es.positions) end,
    case when es.status = 'done' and jsonb_typeof(es.positions) = 'array' then (select count(*)::integer from jsonb_array_elements(es.positions) x
                                       where coalesce(x ->> 'unit_price', '') = '') end,
    pc.n, pc.sortes,
    case when d.kind = 'offre' then d.status = 'envoye' end,
    case when l.famille = 'a_relancer' then d.next_action_on end,
    case when l.famille = 'a_relancer' then exists (select 1 from public.follow_ups f where f.draft_id = d.id and f.status = 'a_valider') end,
    case when d.status = 'envoye' then d.sent_at end,
    case when d.status = 'envoye' then d.sent_via end,
    d.depose_le, d.outcome,
    case when l.rp_id is not null then 'relance_postale'
      when l.famille = 'a_relancer' then case when d.outcome = 'pas_joint' and d.status in ('brouillon', 'pret') then 'rappel' else 'relance' end end,
    case when l.rp_id is not null then rp.trous else rd.holes_lettre end,
    bo.raison,
    -- 20261116180000 : « Appel à préparer » (une lettre par téléphone) ou une lettre à relire.
    case when l.famille = 'lettres_a_relire' then case when d.channel = 'telephone' then 'appel' else 'lettre' end end,
    -- 20261116190000 : « Est-elle partie ? » d'une lettre ou d'une relance.
    case when l.famille = 'est_elle_partie' then
      case when l.rp_id is not null then 'relance_postale'
        when d.kind = 'offre' or (d.status = 'envoye' and d.send_error is distinct from 'Envoi en cours') then 'relance' else 'lettre' end end,
    null::uuid,
    rd.carte_manques,
    null::text,
    -- 20261117310000 : le dernier téléchargement du bordereau rempli (« Bordereau téléchargé le … · N prix »).
    case when d.kind = 'offre' then es.bordereau_telecharge_le end,
    case when d.kind = 'offre' then es.bordereau_telecharge_prix end,
    l.rp_id,
    -- 20261117340000 : le dernier fichier téléchargé est d'une version d'avant du chiffrage (un prix changé depuis).
    case when d.kind = 'offre' and es.bordereau_telecharge_le is not null
      then coalesce(es.bordereau_telecharge_version < es.version, false) end,
    rp.numero,
    rp.derniere
  from lignes l
  join d on d.id = l.draft_id
  left join rd on rd.draft_id = d.id
  left join rp on rp.id = l.rp_id
  left join public.tender_dossiers td on td.project_id = d.project_id and d.kind = 'offre'
  left join public.estimates es on es.project_id = d.project_id and es.company_id = d.company_id and d.kind = 'offre'
  -- 20261116170000 : les séries de prix gardées du projet ; la retenue (la choisie, ou la seule) ; celle du chiffrage.
  -- 20261116210000 : n compte les séries lisibles seulement (t : toutes) ; la retenue : la choisie, sinon la seule lisible,
  -- sinon (aucune lisible) la plus récente, qui dit pourquoi elle ne se remplit pas.
  left join lateral (
    select (count(*) filter (where s.lisible))::integer as n, count(*)::integer as t
    from public.dossier_series s where s.project_id = d.project_id and d.kind = 'offre'
      -- 20261117340000 : une série ajoutée depuis l'offre d'une autre entreprise ne compte pas pour celle-ci.
      and (s.company_id is null or s.company_id = d.company_id)
  ) sn on true
  -- 20261116250000 : le choix de l'entreprise de la ligne (dossier_series_choix), pas celui d'une autre entreprise du groupe.
  left join public.dossier_series_choix ch on ch.project_id = d.project_id and ch.company_id = d.company_id and d.kind = 'offre'
  left join lateral (
    select s.* from public.dossier_series s
    where s.project_id = d.project_id and d.kind = 'offre'
      and (s.company_id is null or s.company_id = d.company_id)
      and (s.id = ch.serie_id or (ch.serie_id is null and ((sn.n = 1 and s.lisible) or (sn.n = 0 and sn.t >= 1))))
    order by (s.id = ch.serie_id) desc nulls last, s.lisible desc, s.deposee_le desc, s.id limit 1
  ) sc on true
  left join public.dossier_series se on se.id = es.serie_id
  -- 20261116210000 : une série lisible arrivée après celle du chiffrage (le patron n'a pas choisi celle-ci).
  left join lateral (
    select exists (select 1 from public.dossier_series s2
                   where s2.project_id = d.project_id and s2.lisible and s2.id <> se.id
                     -- 20261117340000 : « plus récente » pour l'entreprise de la ligne seulement.
                     and (s2.company_id is null or s2.company_id = d.company_id)
                     -- 20261116220000 : après le choix de la série chiffrée (choisie_le), sinon après son dépôt.
                     -- 20261116250000 : après le choix de l'entreprise, quand elle a choisi la série chiffrée.
                     and s2.deposee_le > case when ch.serie_id = se.id then ch.choisie_le else se.deposee_le end) as plus_recente
  ) nv on se.id is not null
  -- L'état du bordereau, et pourquoi en clair.
  left join lateral (
    select x.etat, x.raison from (
      select case
        when d.kind <> 'offre' then null
        -- 20261116220000 : un chiffrage en cours depuis plus que le délai de la réservation s'est arrêté en route.
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai() then 'a_relancer'
        when es.status = 'processing' then 'en_lecture'
        when es.status = 'error' then 'erreur'
        -- 20261116240000 : une série lisible plus récente que celle du chiffrage attend (et aucune autre n'a été choisie) :
        -- à choisir, avant l'échec du dernier chiffrage (qui ne cache plus la série plus récente).
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id) then 'a_choisir'
        -- 20261116230000 : le dernier chiffrage a échoué (son message dans error), l'ancien reste affiché : un état à part.
        when es.status = 'done' and nullif(btrim(es.error), '') is not null then 'dernier_echec'
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null) then 'a_relancer'
        when es.status = 'done' and se.id is null then 'a_relancer'
        when es.status = 'done' and se.empreinte <> es.source_empreinte then 'a_relancer'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id then 'a_relancer'
        when es.status = 'done' and not se.remplissable then 'non_remplissable'
        when es.status = 'done' then 'chiffre'
        when sn.n >= 2 and sc.id is null then 'a_choisir'
        when sc.id is not null and not sc.remplissable then 'non_remplissable'
        when sn.t = 0 and td.status = 'done' then 'aucun_fichier'
        else 'aucun'
      end as etat,
      case
        when d.kind <> 'offre' then null
        when es.status = 'processing' and coalesce(es.reserve_le, es.updated_at) <= now() - public.chiffrage_delai()
          then 'Le chiffrage s''est arrêté en route : relancez-le.'
        when es.status = 'processing' then 'Le chiffrage est en cours.'
        when es.status = 'error' then coalesce(nullif(btrim(es.error), ''), 'Le chiffrage a échoué : relancez-le.')
        when es.status = 'done' and nv.plus_recente and (sc.id is null or sc.id = se.id)
          then 'Une série de prix plus récente est arrivée : choisissez laquelle chiffrer.'
            || case when nullif(btrim(es.error), '') is not null then ' Le dernier chiffrage a échoué : ' || rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .') || '.' else '' end
        when es.status = 'done' and nullif(btrim(es.error), '') is not null
          -- La raison seule (le préfixe d'une ancienne ligne n'est pas répété), le nom de la série entre guillemets.
          then format('Le dernier chiffrage a échoué : %s. Le chiffrage affiché est celui de %s.',
            rtrim(regexp_replace(btrim(es.error), '^le dernier chiffrage a échoué\s*:\s*', '', 'i'), ' .'),
            coalesce('« ' || coalesce(se.name, nullif(btrim(es.file_name), '')) || ' »', 'la série d''avant'))
        when es.status = 'done' and (es.lecture is null or es.source_empreinte is null)
          then 'Chiffrage d''avant la lecture fidèle : relancez-le pour pouvoir remplir le bordereau.'
        when es.status = 'done' and se.id is null
          then case when es.source is null then 'Relancez le chiffrage de ce bordereau.'
            else 'La série de prix chiffrée n''est plus gardée : déposez-la de nouveau et relancez le chiffrage.' end
        when es.status = 'done' and se.empreinte <> es.source_empreinte
          then 'Le fichier gardé n''est pas celui qui a été chiffré : relancez le chiffrage.'
        when es.status = 'done' and sc.id is not null and sc.id <> se.id
          then 'Une autre série de prix a été choisie : relancez le chiffrage sur celle-ci.'
        when es.status = 'done' and not se.remplissable then se.raison
        when es.status = 'done' then null
        when sn.n >= 2 and sc.id is null then format('%s séries de prix dans le dossier : choisissez celle à chiffrer.', sn.n)
        when sc.id is not null and not sc.remplissable then sc.raison
        when sn.t = 0 and td.status = 'done' then 'Le dossier ne contient pas de série de prix : déposez-la à part.'
      end as raison
    ) x
  ) bo on true
  left join lateral (
    select count(*)::integer as n, array_agg(a.sorte order by a.ordre) as sortes
    from public.attestations_de(d.company_id, (d.offer_deadline at time zone 'Europe/Zurich')::date) a
    where l.famille = 'offres_a_preparer' and a.etat in ('manque', 'a_renouveler') and a.sorte in (select s.sorte from public.attestations_demandees() s)
  ) pc on l.famille = 'offres_a_preparer'
  )
  select * from sortie
  union all
  -- 20261116200000 : une relance de devis réservée (« Envoi en cours ») n'est pas partie : « Relance du devis : est-elle
  -- partie ? », dans la même famille, après les lettres (partie_sorte = 'relance_devis', quote_id rempli, draft_id vide).
  select 'est_elle_partie', 2,
    ((select count(*) from sortie s where s.famille = 'est_elle_partie') + row_number() over (order by f.sent_at, q.id))::integer,
    null, q.project_id, q.company_id, e.nom_court, p.commune, coalesce(nullif(btrim(q.title), ''), q.number), 'devis', 'email',
    f.sent_at, null, null, null, null, null, null, null, true,
    null, null, null, null, null, null, null, null, null, null, q.sent_at, 'email', null, q.outcome, null, null, null, null,
    -- 20261116220000 : le numéro du devis (« Relance du devis n° 2026-001 : est-elle partie ? »).
    'relance_devis', q.id, null::text[], nullif(btrim(q.number), ''), null::timestamptz, null::integer, null::uuid, null::boolean, null::integer, null::date
  from public.follow_ups f
  join public.quotes q on q.id = f.quote_id
  join entreprises e on e.id = q.company_id
  left join public.projects p on p.id = q.project_id
  where f.status = 'envoye' and f.send_error = 'Envoi en cours'
  order by 2, 3;
$function$;

-- Les lignes entières, dans l'ordre rendu, de l'une et l'autre définition, pour chaque portée.
create function pg_temp.lignes(p_avant boolean, p_choix uuid[]) returns jsonb language sql stable as $f$
  select coalesce(jsonb_agg(to_jsonb(x) - 'n' order by x.n), '[]')
  from (select l.*, row_number() over () as n from public.lettres_et_offres(p_choix) l where not p_avant
        union all
        select l.*, row_number() over () from pg_temp.lettres_et_offres_avant(p_choix) l where p_avant) x
$f$;
create function pg_temp.verifier(qui text) returns void language plpgsql as $f$
declare
  a constant uuid := '00000000-0000-4000-8000-00000000dda0';
  b constant uuid := '00000000-0000-4000-8000-00000000ddb0';
  c constant uuid := '00000000-0000-4000-8000-00000000ddc0';
  choix uuid[];
  n integer := 0;
begin
  foreach choix slice 1 in array array[array[null::uuid], array[a], array[b], array[c], array['00000000-0000-4000-8000-0000000ddfff'::uuid]] loop
    assert pg_temp.lignes(false, case when choix[1] is null then null else choix end) = pg_temp.lignes(true, case when choix[1] is null then null else choix end),
      format('%s, %s : les lignes ont changé', qui, choix);
    n := n + 1;
  end loop;
  assert pg_temp.lignes(false, array[a, b]) = pg_temp.lignes(true, array[a, b]), qui || ', une liste : les lignes ont changé';
  for choix in select array[x.id] from public.companies x where x.is_active loop
    assert pg_temp.lignes(false, choix) = pg_temp.lignes(true, choix), format('%s, %s : les lignes ont changé', qui, choix);
  end loop;
  -- Le comptage du jour lit la même règle : le même nombre que les lignes « à relancer ».
  assert (public.lettres_a_relancer_du_jour(a) ->> 'entreprise')::integer
       = (select count(*) from public.lettres_et_offres(array[a]) l where l.famille = 'a_relancer'), qui || ' : compte de A';
  assert (public.lettres_a_relancer_du_jour(null) ->> 'toutes')::integer
       = (select count(*) from public.lettres_et_offres(null) l where l.famille = 'a_relancer'), qui || ' : compte de toutes';
end;
$f$;

-- Chaque branche donne bien sa ligne (sinon la comparaison ne prouverait rien) : famille et sorte de chaque lettre d'essai.
create function pg_temp.familles() returns text language sql stable as $f$
  select string_agg(substr(l.draft_id::text, 34) || ':' || l.famille || ':' || coalesce(l.relance_sorte, l.partie_sorte, l.relire_sorte, '-'),
                    ' ' order by l.draft_id, l.famille)
  from public.lettres_et_offres(array['00000000-0000-4000-8000-00000000dda0'::uuid, '00000000-0000-4000-8000-00000000ddb0']) l
$f$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c60000-0000-4000-8000-00000000dd01","role":"authenticated"}', true) \g /dev/null
do $$
declare
  attendu constant text := '001:lettres_a_relire:lettre 002:lettres_a_imprimer:- 003:offres_a_preparer:- 004:est_elle_partie:lettre'
    || ' 005:a_relancer:relance 006:a_relancer:relance 007:a_relancer:relance 010:est_elle_partie:relance'
    || ' 012:a_relancer:rappel 013:a_relancer:rappel 016:a_relancer:relance_postale 017:a_relancer:relance_postale'
    || ' 018:lettres_a_imprimer:relance_postale 019:est_elle_partie:relance_postale 020:a_relancer:relance 021:a_relancer:rappel';
begin
  assert pg_temp.familles() = attendu, pg_temp.familles();
  assert (public.lettres_a_relancer_du_jour('00000000-0000-4000-8000-00000000dda0') ->> 'entreprise')::integer = 7, 'A : 7 à relancer';
  assert (select x.rp_trous from public.lettres_a_suivre(array['00000000-0000-4000-8000-00000000dda0'::uuid]) x
          where x.draft_id = '00000000-0000-4000-8000-0000000dd016') >= 1, '016 : un passage';
end;
$$;
select pg_temp.verifier('équipe') \g /dev/null
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', true) \g /dev/null
select pg_temp.verifier('clé de service') \g /dev/null
do $$ begin
  assert (public.lettres_a_relancer_du_jour('00000000-0000-4000-8000-00000000dda0') ->> 'entreprise')::integer = 7, 'clé de service, A : 7';
end; $$;
reset role;

-- Une entreprise désactivée : ni ses lignes, ni son compte (les deux définitions d'accord).
update public.companies set is_active = false where id = '00000000-0000-4000-8000-00000000ddc0';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"e5c60000-0000-4000-8000-00000000dd01","role":"authenticated"}', true) \g /dev/null
select pg_temp.verifier('équipe, C désactivée') \g /dev/null
do $$ begin
  assert not exists (select 1 from public.lettres_a_suivre(null) x where x.company_id = '00000000-0000-4000-8000-00000000ddc0'), 'C désactivée';
  assert (public.lettres_a_relancer_du_jour('00000000-0000-4000-8000-00000000ddc0') ->> 'entreprise')::integer = 0, 'C : 0';
end; $$;

-- Hors de l'équipe : rien. anon : pas le droit d'appeler.
select set_config('request.jwt.claims', '{"sub":"e5c60000-0000-4000-8000-00000000ddff","role":"authenticated"}', true) \g /dev/null
do $$ begin
  assert not exists (select 1 from public.lettres_a_suivre(null)), 'hors équipe : rien';
end; $$;
reset role;
set local role anon;
do $$ begin
  begin perform * from public.lettres_a_suivre(null); assert false, 'anon'; exception when insufficient_privilege then null; end;
end; $$;
reset role;

-- Les gardes : droits (ni anon ni public), search_path vide, droits de l'appelant ; et celles de lettres_et_offres et du
-- comptage n'ont pas bougé.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure::text as nom, p.prosecdef, p.proconfig, p.proacl from pg_proc p
           where p.pronamespace = 'public'::regnamespace
             and p.proname in ('lettres_a_suivre', 'lettres_et_offres', 'lettres_a_relancer_du_jour', 'equipe_ou_service') loop
    assert not f.prosecdef, f.nom || ' : droits de l''appelant';
    assert f.proconfig = array['search_path=""'], f.nom || ' : search_path';
    assert not has_function_privilege('anon', f.nom, 'execute'), f.nom || ' : anon';
    assert has_function_privilege('authenticated', f.nom, 'execute') and has_function_privilege('service_role', f.nom, 'execute'), f.nom || ' : équipe et service';
    assert not exists (select 1 from aclexplode(f.proacl) x where x.grantee = 0), f.nom || ' : public retiré';
  end loop;
end;
$$;

rollback;

\echo 'lettres_a_suivre : tous les essais passent'
