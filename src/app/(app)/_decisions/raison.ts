import { NON_COCHEES, PERTINENCES, type LigneChantier } from "@/chantiers/rail";
import { texteEnvoi } from "@/offers/texte-envoi";

/**
 * Ce que « Changer » dit d'une entreprise (chantiers_page) : pourquoi elle n'est pas cochée d'office (« Lot d'une autre
 * entreprise », « Déjà contacté par elle »), sinon sa pertinence (« Très pertinent »). bloquee : elle a déjà écrit.
 */
export function raisonDe(
  ligne: (Pick<LigneChantier, "projectId" | "entreprisesChantier"> & Partial<Pick<LigneChantier, "notes">>) | undefined,
  id: string,
  envoisEnSuspens: Readonly<Record<string, "en_cours" | "non_confirme">> = {},
): { texte: string | undefined; bloquee: boolean } {
  const e = ligne?.entreprisesChantier.find((x) => x.id === id);
  // Lot 13 : sa note sur 5 et sa raison, telles que la base les écrit (plus de « Très pertinent »). Toutes les entreprises
  // actives ont une note, même celles que l'ancien tri ne comptait pas pour ce chantier.
  const note = ligne?.notes?.find((n) => n.entreprise === id);
  const texteNote = note ? (note.note === null ? "Pas encore notée" : `Note ${note.note}/5${note.raison ? ` : ${note.raison}` : ""}`) : undefined;
  if (!e) return { texte: texteNote, bloquee: false };
  // Son offre est seulement réservée (pas confirmée) : on le dit tel quel ; elle reste non cochable (pas de seconde lettre).
  const suspens = e.nonCochee === "deja_envoye" && ligne?.projectId ? envoisEnSuspens[`${ligne.projectId}:${id}`] : undefined;
  if (suspens) return { texte: texteEnvoi(suspens) ?? undefined, bloquee: true };
  if (e.nonCochee && e.nonCochee !== "peu_pertinente" && e.nonCochee !== "hors_metier") return { texte: NON_COCHEES[e.nonCochee], bloquee: e.nonCochee === "deja_envoye" };
  if (texteNote) return { texte: texteNote, bloquee: false };
  if (e.nonCochee === "hors_metier") return { texte: NON_COCHEES[e.nonCochee], bloquee: false };
  return { texte: e.pertinence ? PERTINENCES[e.pertinence] : undefined, bloquee: false };
}

/** « Garder » avec toutes les entreprises (lot 13) : celles notées 4 ou 5, cochées d'avance ; aucune : rien n'est coché. */
export function proposeesPourGarder(ligne: Pick<LigneChantier, "notes">, connues: ReadonlySet<string>): string[] {
  return ligne.notes.filter((n) => (n.note ?? -1) >= 4 && connues.has(n.entreprise)).map((n) => n.entreprise);
}

/** Les entreprises du panneau « Garder pour », les mieux notées d'abord (puis l'ordre d'avant). */
export function entreprisesParNote<T extends { id: string }>(entreprises: readonly T[], ligne: Pick<LigneChantier, "notes"> | undefined): T[] {
  const note = new Map((ligne?.notes ?? []).map((n) => [n.entreprise, n.note ?? -1]));
  return [...entreprises].map((e, i) => ({ e, i })).sort((a, b) => (note.get(b.e.id) ?? -1) - (note.get(a.e.id) ?? -1) || a.i - b.i).map(({ e }) => e);
}
