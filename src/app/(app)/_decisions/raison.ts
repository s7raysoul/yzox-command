import { NON_COCHEES, PERTINENCES, type LigneChantier } from "@/chantiers/rail";
import { texteEnvoi } from "@/offers/texte-envoi";

/**
 * Ce que « Changer » dit d'une entreprise (chantiers_page) : pourquoi elle n'est pas cochée d'office (« Lot d'une autre
 * entreprise », « Déjà contacté par elle »), sinon sa pertinence (« Très pertinent »). bloquee : elle a déjà écrit.
 */
export function raisonDe(
  ligne: Pick<LigneChantier, "projectId" | "entreprisesChantier"> | undefined,
  id: string,
  envoisEnSuspens: Readonly<Record<string, "en_cours" | "non_confirme">> = {},
): { texte: string | undefined; bloquee: boolean } {
  const e = ligne?.entreprisesChantier.find((x) => x.id === id);
  if (!e) return { texte: undefined, bloquee: false };
  // Son offre est seulement réservée (pas confirmée) : on le dit tel quel ; elle reste non cochable (pas de seconde lettre).
  const suspens = e.nonCochee === "deja_envoye" && ligne?.projectId ? envoisEnSuspens[`${ligne.projectId}:${id}`] : undefined;
  if (suspens) return { texte: texteEnvoi(suspens) ?? undefined, bloquee: true };
  if (e.nonCochee && e.nonCochee !== "peu_pertinente") return { texte: NON_COCHEES[e.nonCochee], bloquee: e.nonCochee === "deja_envoye" };
  return { texte: e.pertinence ? PERTINENCES[e.pertinence] : undefined, bloquee: false };
}
