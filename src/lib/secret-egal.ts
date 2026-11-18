import { createHash, timingSafeEqual } from "node:crypto";

// Comparer un secret reçu à celui attendu (le secret des tâches JOB_SECRET, le jeton de l'agenda, la signature d'un domaine) :
// toujours en temps constant. Les deux sont d'abord réduits à leur empreinte SHA-256 : deux tampons de même longueur, donc
// timingSafeEqual ne lève jamais, et la durée ne dit rien, pas même la longueur du secret.

/** Le secret reçu est-il celui attendu ? Faux si l'un des deux est vide ou absent. */
export function secretsEgaux(recu: string | null | undefined, attendu: string | null | undefined): boolean {
  if (typeof recu !== "string" || typeof attendu !== "string" || !recu || !attendu) return false;
  const a = createHash("sha256").update(recu).digest();
  const b = createHash("sha256").update(attendu).digest();
  return timingSafeEqual(a, b);
}
