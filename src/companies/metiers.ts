import { CFC_LABELS } from "@/lib/referentiels";

// Métiers d'une fiche d'entreprise (companies.cfc_codes) à l'enregistrement : la liste de l'écran (CFC_GROUPS) ne contient
// pas tous les codes possibles. Un code déjà présent dans la fiche mais absent de la liste (écrit avant, ou par une
// requête) est montré et conservé ; il ne disparaît que si l'on décoche sa case. Module pur, lu par le formulaire et
// l'action de la fiche.

/** Le code est-il dans la liste de l'écran ? (clé propre de CFC_LABELS : « toString » n'en est pas une). */
export function metierDeLaListe(code: string): boolean {
  return Object.hasOwn(CFC_LABELS, code);
}

/** Codes de la fiche absents de la liste de l'écran, dans leur ordre : le formulaire les montre cochés (« Autre métier »). */
export function autresMetiers(codes: readonly string[] | null | undefined): string[] {
  return [...new Set((codes ?? []).map((c) => c.trim()).filter(Boolean))].filter((c) => !metierDeLaListe(c));
}

/**
 * Métiers à enregistrer : les cases cochées qui sont dans la liste, plus les codes déjà présents dans la fiche dont la case
 * est restée cochée. Un code inconnu de la liste et absent de la fiche est refusé (jamais ajouté depuis le navigateur).
 * Sans doublon, dans l'ordre des cases.
 */
export function metiersAEnregistrer(coches: readonly string[], dejaDansLaFiche: readonly string[] | null | undefined): string[] {
  const deja = new Set((dejaDansLaFiche ?? []).map((c) => c.trim()));
  return [...new Set(coches.map((c) => c.trim()).filter(Boolean))].filter((c) => metierDeLaListe(c) || deja.has(c));
}
