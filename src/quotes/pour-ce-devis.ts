import { parseSwissNumber } from "@/estimates/numbers";
import type { TablesUpdate } from "@/lib/database.types";

// « Pour ce devis » (deuxième vague, maquette écran 16) : rabais, escompte, introduction, conditions propres, validité.
// Lecture et contrôle de ce que l'écran envoie (module pur) ; une clé absente ne change rien, `null` retire.

export type PourCeDevis = {
  rabais?: { sorte: "pourcent" | "montant"; valeur: string | number } | null;
  escompte?: { pourcent: string | number; jours: string | number } | null;
  introduction?: string | null;
  conditions?: string | null;
  validiteJours?: string | number | null;
};

/** Colonnes propres au devis que « Pour ce devis » écrit (deuxième vague). */
export type ColonnesPropres = Pick<
  TablesUpdate<"quotes">,
  "discount_kind" | "discount_value" | "cash_discount_percent" | "cash_discount_days" | "intro_text" | "terms_text" | "validity_days"
>;

function nombre(v: unknown) {
  const n = parseSwissNumber(typeof v === "number" ? v : String(v ?? "").replace(/\s*%$/, ""));
  return n !== null && Number.isFinite(n) ? n : null;
}

function texte(v: unknown, max: number, tropLong: string): { valeur: string | null } | { error: string } {
  const t = typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "";
  if (t.length > max) return { error: tropLong };
  return { valeur: t || null };
}

/** Les colonnes à écrire, ou le refus en clair. */
export function lirePourCeDevis(input: PourCeDevis): { colonnes: ColonnesPropres } | { error: string } {
  const colonnes: ColonnesPropres = {};
  if (input.rabais !== undefined) {
    if (input.rabais === null) Object.assign(colonnes, { discount_kind: null, discount_value: null });
    else {
      const valeur = nombre(input.rabais.valeur);
      const sorte = input.rabais.sorte;
      if (sorte !== "pourcent" && sorte !== "montant") return { error: "Rabais illisible : rechargez la page." };
      if (valeur === null || valeur <= 0) return { error: "Indiquez le rabais, par exemple 5 % ou CHF 200." };
      if (sorte === "pourcent" && valeur > 100) return { error: "Un rabais ne dépasse pas 100 %." };
      if (sorte === "montant" && valeur > 1_000_000_000) return { error: "Rabais trop grand." };
      Object.assign(colonnes, { discount_kind: sorte, discount_value: Math.round(valeur * 100) / 100 });
    }
  }
  if (input.escompte !== undefined) {
    if (input.escompte === null) Object.assign(colonnes, { cash_discount_percent: null, cash_discount_days: null });
    else {
      const pourcent = nombre(input.escompte.pourcent);
      const jours = nombre(input.escompte.jours);
      if (pourcent === null || pourcent <= 0 || pourcent > 10) return { error: "L'escompte va de 0.1 % à 10 %." };
      if (jours === null || !Number.isInteger(jours) || jours < 1 || jours > 90) return { error: "Le délai de l'escompte va de 1 à 90 jours." };
      Object.assign(colonnes, { cash_discount_percent: Math.round(pourcent * 100) / 100, cash_discount_days: jours });
    }
  }
  if (input.introduction !== undefined) {
    const t = texte(input.introduction, 2000, "L'introduction est trop longue (2000 caractères au maximum).");
    if ("error" in t) return t;
    colonnes.intro_text = t.valeur;
  }
  if (input.conditions !== undefined) {
    const t = texte(input.conditions, 2000, "Les conditions sont trop longues (2000 caractères au maximum).");
    if ("error" in t) return t;
    colonnes.terms_text = t.valeur;
  }
  if (input.validiteJours !== undefined) {
    if (input.validiteJours === null || String(input.validiteJours).trim() === "") colonnes.validity_days = null;
    else {
      const jours = nombre(input.validiteJours);
      if (jours === null || !Number.isInteger(jours) || jours < 1 || jours > 365) return { error: "La validité va de 1 à 365 jours." };
      colonnes.validity_days = jours;
    }
  }
  return { colonnes };
}
