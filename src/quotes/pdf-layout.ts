import { ADDRESS_WINDOW, mm } from "@/lib/envelope";

// Mise en page du PDF du devis (A4, en points) : module pur, pour que la place de l'adresse du client soit vérifiée par un test.

/** Largeur d'une page A4 en points. */
export const PAGE_WIDTH = 595.28;
export const PAGE_PADDING_TOP = 40;
export const PAGE_PADDING_X = 44;

// Marge gardée dans la fenêtre de chaque côté : la feuille bouge un peu dans l'enveloppe (comme les lettres).
const WINDOW_INSET = 4;

const textRight = PAGE_WIDTH - PAGE_PADDING_X;
const blockLeft = mm(ADDRESS_WINDOW.left + WINDOW_INSET);

/**
 * Bloc de l'adresse du client, à droite de l'en-tête : son haut tombe 4 mm sous le haut de la fenêtre C5/6 et il reste
 * entre ses bords réduits de 4 mm ; sa hauteur minimale fait repartir le texte qui suit sous la fenêtre.
 */
export const CLIENT_BLOCK = {
  marginTop: mm(ADDRESS_WINDOW.top + WINDOW_INSET) - PAGE_PADDING_TOP,
  // Aligné à droite de la zone de texte, qui finit avant le bord droit réduit de la fenêtre (194,5 mm contre 199 mm).
  width: Math.min(textRight, mm(ADDRESS_WINDOW.left + ADDRESS_WINDOW.width - WINDOW_INSET)) - blockLeft,
  minHeight: mm(ADDRESS_WINDOW.height - 2 * WINDOW_INSET),
} as const;
