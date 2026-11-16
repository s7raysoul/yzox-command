import { NON_COCHEES, PERTINENCES, type LigneChantier } from "@/chantiers/rail";
import { texteEnvoi } from "@/offers/texte-envoi";
import { decisionPour, texteDecision } from "./decision-entreprise";

/**
 * Ce que « Changer » dit d'une entreprise (chantiers_page) : pourquoi elle n'est pas cochée d'office (« Lot d'une autre
 * entreprise », « Déjà contacté par elle »), sinon sa pertinence (« Très pertinent »). bloquee : elle a déjà écrit.
 */
export function raisonDe(
  ligne: (Pick<LigneChantier, "projectId" | "entreprisesChantier"> & Partial<Pick<LigneChantier, "notes" | "decisions">>) | undefined,
  id: string,
  envoisEnSuspens: Readonly<Record<string, "en_cours" | "non_confirme">> = {},
): { texte: string | undefined; bloquee: boolean; decidee?: boolean } {
  const e = ligne?.entreprisesChantier.find((x) => x.id === id);
  // Lot 13 : sa note sur 5 et sa raison, telles que la base les écrit (plus de « Très pertinent »). Toutes les entreprises
  // actives ont une note, même celles que l'ancien tri ne comptait pas pour ce chantier.
  const note = ligne?.notes?.find((n) => n.entreprise === id);
  // Hors de sa zone ou de ses choix (taille, appels d'offres) : dit sobrement, après la note.
  const hors = note ? [note.horsZone ? "hors de sa zone" : null, note.horsChoix ? "hors de ses choix" : null].filter(Boolean).join(", ") : "";
  const texteNote = note
    ? `${note.note === null ? "Pas encore notée" : `Note ${note.note}/5${note.raison ? ` : ${note.raison}` : ""}`}${hors ? ` (${hors})` : ""}`
    : undefined;
  // Elle a déjà décidé (lot 13) : sa décision, et elle ne se coche pas ici (jamais remplacée sans que l'écran le dise).
  const decidee = ligne ? decisionPour(ligne, id) : null;
  const dejaDecide = decidee ? { texte: `${texteDecision(decidee)}${note?.note != null ? ` · note ${note.note}/5` : ""}`, bloquee: true, decidee: true } : null;
  if (!e) return dejaDecide ?? { texte: texteNote, bloquee: false };
  // Son offre est seulement réservée (pas confirmée) : on le dit tel quel ; elle reste non cochable (pas de seconde lettre).
  const suspens = e.nonCochee === "deja_envoye" && ligne?.projectId ? envoisEnSuspens[`${ligne.projectId}:${id}`] : undefined;
  if (suspens) return { texte: texteEnvoi(suspens) ?? undefined, bloquee: true };
  if (dejaDecide) return dejaDecide;
  if (e.nonCochee && e.nonCochee !== "peu_pertinente" && e.nonCochee !== "hors_metier") return { texte: NON_COCHEES[e.nonCochee], bloquee: e.nonCochee === "deja_envoye" };
  if (texteNote) return { texte: texteNote, bloquee: false };
  if (e.nonCochee === "hors_metier") return { texte: NON_COCHEES[e.nonCochee], bloquee: false };
  return { texte: e.pertinence ? PERTINENCES[e.pertinence] : undefined, bloquee: false };
}

/** « Garder » avec toutes les entreprises (lot 13) : celles notées 4 ou 5, cochées d'avance ; aucune : rien n'est coché. */
export function proposeesPourGarder(
  ligne: Pick<LigneChantier, "notes" | "entreprisesChantier"> & Partial<Pick<LigneChantier, "decisions">>,
  connues: ReadonlySet<string>,
): string[] {
  // Jamais une entreprise qui a déjà décidé (écarté, reporté, gardé) : son geste n'est pas remplacé en silence.
  return ligne.notes.filter((n) => (n.note ?? -1) >= 4 && connues.has(n.entreprise) && !decisionPour(ligne, n.entreprise)).map((n) => n.entreprise);
}

/** Les notes encore à décider : celles que compte la note de la ligne (note_tri) et que montre son résumé. */
export function notesADecider<T extends { entreprise: string }>(ligne: Pick<LigneChantier, "entreprisesChantier"> & Partial<Pick<LigneChantier, "decisions">> & { notes: readonly T[] }): T[] {
  return ligne.notes.filter((n) => !decisionPour(ligne, n.entreprise));
}

/** Les entreprises du panneau « Garder pour », les mieux notées d'abord (puis l'ordre d'avant). */
export function entreprisesParNote<T extends { id: string }>(entreprises: readonly T[], ligne: Pick<LigneChantier, "notes"> | undefined): T[] {
  const note = new Map((ligne?.notes ?? []).map((n) => [n.entreprise, n.note ?? -1]));
  return [...entreprises].map((e, i) => ({ e, i })).sort((a, b) => (note.get(b.e.id) ?? -1) - (note.get(a.e.id) ?? -1) || a.i - b.i).map(({ e }) => e);
}
