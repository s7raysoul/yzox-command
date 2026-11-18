import { todayZurich } from "@/lib/format";
import { FOLLOWUP_DAYS, FOLLOWUP_VIEWED_DAYS } from "./config";

// Quand la tâche du matin prépare la relance « sans réponse » d'une lettre ou d'un devis (module pur, décision du 18.11.2026) :
// une seule date commande la relance, celle que l'écran montre (« Relance prévue le … »). Posée par l'application à l'envoi
// ou par le patron, elle est respectée : rien avant elle. Sans date (lignes anciennes), l'ancienne règle des jours écoulés
// depuis l'envoi continue de jouer.

const JOUR_MS = 86_400_000;

/**
 * La relance « sans réponse » est-elle due ce matin ? Avec une date de relance : quand elle est arrivée (aujourd'hui à Zurich ou
 * passée). Sans date : FOLLOWUP_DAYS jours après l'envoi ; pour un devis consulté en ligne depuis son envoi (consulteLe),
 * FOLLOWUP_VIEWED_DAYS jours.
 */
export function relanceDue(
  l: { next_action_on: string | null; sent_at: string | null },
  maintenant: number,
  { consulteLe = null }: { consulteLe?: string | null } = {},
): boolean {
  if (l.next_action_on) return l.next_action_on <= todayZurich(new Date(maintenant));
  const envoi = l.sent_at ? Date.parse(l.sent_at) : Number.NaN;
  if (!Number.isFinite(envoi)) return false;
  if (envoi < maintenant - FOLLOWUP_DAYS * JOUR_MS) return true;
  const consulte = consulteLe ? Date.parse(consulteLe) : Number.NaN;
  return Number.isFinite(consulte) && consulte >= envoi && envoi < maintenant - FOLLOWUP_VIEWED_DAYS * JOUR_MS;
}
