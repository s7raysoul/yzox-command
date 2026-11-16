import { round2 } from "@/estimates/numbers";
import { quoteLineTotal, quoteTotals, readPositions, remiseDuDevis, type QuotePosition } from "./positions";

// Montants d'un devis à l'écran (module pur) : un devis accepté montre partout ses montants acceptés, jamais un recalcul
// qui diffère d'un centime (fiche, listes, Suivi, PDF interne, page du client).

type AmountsQuote = {
  version: number;
  accepted_at: string | null;
  accepted_version: number | null;
  accepted_net: number | null;
  accepted_gross: number | null;
  outcome_amount: number | null;
  total: number | null;
  positions: unknown;
  /** Rabais et escompte (COLONNES_REMISE) ; absents : aucun. */
  discount_kind?: string | null;
  discount_value?: number | string | null;
  cash_discount_percent?: number | string | null;
  cash_discount_days?: number | null;
};

/** La version affichée est-elle celle que le client a signée ? */
export function isAcceptedVersion(q: Pick<AmountsQuote, "accepted_at" | "accepted_version" | "version">): boolean {
  return q.accepted_at != null && q.accepted_version != null && q.accepted_version === q.version;
}

/** Postes tels qu'enregistrés : le total de ligne gardé, recalculé seulement s'il manque. */
function storedPositions(value: unknown): QuotePosition[] {
  const positions = (Array.isArray(value) ? value : []) as QuotePosition[];
  return positions.map((p) => ({ ...p, total: typeof p.total === "number" ? p.total : quoteLineTotal(p.quantity, p.unit_price) }));
}

function sameAmount(a: number, b: number) {
  return Math.abs(round2(a) - round2(b)) < 0.005;
}

/**
 * Postes à afficher. Version acceptée : les lignes dont la somme (options choisies comprises) vaut accepted_net, dans cet
 * ordre : les totaux enregistrés (devis accepté avant la règle d'arrondi unique de v3.1, MS 2026-002), sinon les totaux
 * recalculés (devis accepté depuis : acceptQuote calcule p_net avec readPositions), sinon les recalculés quand même, les
 * totaux restant accepted_net et accepted_gross (quoteAmounts). Autre version : readPositions (recalcul par quoteLineTotal).
 */
export function displayPositions(q: AmountsQuote, chosen: ReadonlySet<number> = new Set()): QuotePosition[] {
  const recomputed = readPositions(q.positions);
  if (!isAcceptedVersion(q) || q.accepted_net == null) return recomputed;
  const stored = storedPositions(q.positions);
  if (sameAmount(quoteTotals(stored, chosen, remiseDuDevis(q)).net, q.accepted_net)) return stored;
  return recomputed;
}

/** HT et TTC à afficher : acceptés (figés) pour la version acceptée, sinon quoteTotals(displayPositions). */
export function quoteAmounts(q: AmountsQuote, chosen: ReadonlySet<number> = new Set()): { net: number; gross: number; source: "accepte" | "devis" } {
  if (isAcceptedVersion(q) && q.accepted_net != null && q.accepted_gross != null) {
    return { net: q.accepted_net, gross: q.accepted_gross, source: "accepte" };
  }
  const { net, gross } = quoteTotals(displayPositions(q, chosen), chosen, remiseDuDevis(q));
  return { net, gross, source: "devis" };
}

/**
 * Signé en ligne : la signature porte sur la dernière version envoyée (miroir de day_gestures, day_stakes et won_wall). Un
 * devis signé, rouvert dans le Suivi puis renvoyé dans une nouvelle version attend une nouvelle signature.
 */
export function isSignedOnline(q: Pick<AmountsQuote, "accepted_at" | "accepted_version"> & { sent_version: number | null }): boolean {
  return q.accepted_at != null && q.accepted_version === q.sent_version;
}

/** HT d'une affaire pour le Suivi, les listes et les classements : accepted_net si signé en ligne, sinon outcome_amount, sinon total. */
export function wonNet(
  q: Pick<AmountsQuote, "accepted_at" | "accepted_version" | "accepted_net" | "outcome_amount" | "total"> & { sent_version: number | null },
): number | null {
  return (isSignedOnline(q) ? q.accepted_net : null) ?? q.outcome_amount ?? q.total ?? null;
}
