-- Lot « ce qui manque côté offre », seconde relecture : « Renvoyer » une relance après un résultat est refusé par la base
-- (17.11.2026, demande du développeur des offres, branche offres-finitions).
--
-- follow_ups_suivi_termine (20261117460000) refusait de préparer ou d'envoyer une relance d'une lettre ou d'une offre gagnée,
-- perdue ou écartée, mais un renvoi (« Renvoyer » une relance dont l'envoi n'a pas été confirmé) reste « envoye » → « envoye »
-- : seule la date de la réservation avance (sendFollowUp, renvoi : sent_at = maintenant, send_error « Envoi en cours »,
-- seulement sur la marque lue). Il n'était arrêté que par le code. Désormais, le déclencheur part aussi quand sent_at change,
-- et une nouvelle réservation d'un renvoi (« Envoi en cours » avant, date qui avance) est refusée par public.refuser, 55000
-- → 409, avec les mêmes phrases :
--   « Ce chantier est signé : il n'y a plus de relance à prévoir. » / « … perdu … » / « … écarté … »
-- Passent toujours : « Oui, elle est partie » (la date ne change pas : une relance partie avant le résultat se confirme
-- encore), l'enregistrement d'un envoi réussi (même date), le retour à l'ancienne date d'un renvoi qui échoue, et une relance
-- déjà réservée au moment du résultat (elle part : le patron l'avait validée).
--
-- Aucune donnée écrite. Défaire : docs/defaire/20261117490000_renvoi_apres_resultat.sql.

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

drop trigger follow_ups_suivi_termine on public.follow_ups;
create trigger follow_ups_suivi_termine
  before insert or update of status, draft_id, sent_at on public.follow_ups
  for each row execute function public.follow_ups_suivi_termine();
