import { zurichDate } from "@/agenda/time";
import { daysBetween } from "@/documents/status";

// Échelle unique du temps (v3.4) : la même lecture d'une échéance pour Deadline, Bande, les lignes de liasse et « Suivante ».

/** Où en est une échéance par rapport à aujourd'hui (jours suisses). */
export type Echeance = "aucune" | "loin" | "semaine" | "jour" | "passe";

/** Jour suisse AAAA-MM-JJ d'un jour ou d'un instant ISO (un instant de 23 h 30 à Zurich reste ce jour-là). */
function jourDe(date: string) {
  return date.length > 10 ? zurichDate(date) : date.slice(0, 10);
}

/**
 * date : jour AAAA-MM-JJ ou instant ISO (converti en jour de Zurich par zurichDate) ; today : AAAA-MM-JJ.
 * aucune : date absente ; passe : avant aujourd'hui ; jour : aujourd'hui ; semaine : de 1 à 7 jours ; loin : plus de 7 jours.
 */
export function echeance(date: string | null | undefined, today: string): Echeance {
  if (!date) return "aucune";
  const days = daysBetween(today, jourDe(date));
  if (days < 0) return "passe";
  if (days === 0) return "jour";
  return days <= 7 ? "semaine" : "loin";
}
