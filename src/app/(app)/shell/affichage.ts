import type { Viewport } from "next";

// Réglage d'Affichage de cet appareil (cookies, jamais en base) : thème de la coque et Soleil. Module pur, lu par la mise en
// page (rendu et generateViewport), les actions et le conteneur client.

export const COOKIE_AFFICHAGE = "yzox-affichage";
export const COOKIE_SOLEIL = "yzox-soleil";

/** appareil : suit prefers-color-scheme (cookie absent) ; clair et sombre : choisis dans Affichage. */
export type Affichage = "appareil" | "clair" | "sombre";
export const AFFICHAGES: readonly Affichage[] = ["appareil", "clair", "sombre"];

/** Valeur du cookie yzox-affichage ; inconnue, abîmée ou absente : « Comme l'appareil ». */
export function lireAffichage(value: string | undefined): Affichage {
  return AFFICHAGES.find((a) => a === value) ?? "appareil";
}

/** Valeur du cookie yzox-soleil : allumé seulement pour « 1 ». */
export function lireSoleil(value: string | undefined): boolean {
  return value === "1";
}

const PAPIER_CLAIR = "#edf1f0";
const PAPIER_NUIT = "#0a1013";
const PAPIER_SOLEIL = "#f7f9f8";

/**
 * Couleur de la barre d'état (meta theme-color) : celle du fond de la coque, écrite en clair (une balise meta ne lit pas les
 * variables CSS). Le contraste accru de l'appareil ne vise que le clair, dont le fond blanc ne se distingue pas du papier
 * (1,04:1) : rien à ajouter pour lui.
 */
export function themeColorDe(a: Affichage, soleil: boolean): NonNullable<Viewport["themeColor"]> {
  if (soleil) return PAPIER_SOLEIL;
  if (a === "clair") return PAPIER_CLAIR;
  if (a === "sombre") return PAPIER_NUIT;
  return [
    { media: "(prefers-color-scheme: light)", color: PAPIER_CLAIR },
    { media: "(prefers-color-scheme: dark)", color: PAPIER_NUIT },
  ];
}
