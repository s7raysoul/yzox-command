import { createHash } from "node:crypto";
import { todayZurich } from "@/lib/format";
import { TacheDejaCreee, startJob } from "./run";

// Une seule tâche du matin par jour (lot « collecte-qui-deborde », après le 23.11.2026 : la fonction planifiée a été déclenchée
// deux fois par l'hébergeur, à 9 secondes d'écart, d'où deux lots, deux contrôles des notes et deux alertes).
//
// Le lot du matin reçoit un identifiant tiré du jour à Zurich (le même pour toute la journée) : la base refuse un second lot
// avec le même identifiant (clé primaire de jobs), même si les deux déclenchements arrivent ensemble. Rien à migrer, et rien
// d'autre ne change : « Lancer la collecte » (collecte à la demande, sans payload.matin) garde un identifiant au hasard et part à
// toute heure, autant de fois que voulu.

/** L'identifiant du lot du matin d'un jour (AAAA-MM-JJ, à Zurich) : un UUID de version 8 tiré de la date. */
export function idDuLotDuMatin(jour: string): string {
  const h = createHash("sha256").update(`collecte-du-matin/${jour}`).digest("hex").slice(0, 32).split("");
  h[12] = "8"; // version 8 (UUID « à la demande »)
  h[16] = ((parseInt(h[16], 16) & 0x3) | 0x8).toString(16); // variante RFC 4122
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

/**
 * Lance le lot du matin (fonction planifiée de 5 h UTC), une fois par jour : un second déclenchement le même jour ne crée rien
 * et le dit dans le journal. Rend l'identifiant du lot créé, ou null s'il existait déjà.
 */
export async function lancerLeLotDuMatin(maintenant = new Date(), lancer: typeof startJob = startJob): Promise<string | null> {
  const id = idDuLotDuMatin(todayZurich(maintenant));
  try {
    return await lancer("daily", { matin: true }, null, { id });
  } catch (e) {
    if (e instanceof TacheDejaCreee) {
      console.warn("Collecte du matin déjà lancée aujourd'hui : second déclenchement ignoré", { lot: id });
      return null;
    }
    throw e;
  }
}
