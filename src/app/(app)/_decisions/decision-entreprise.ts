import { jourMois, jourZurich } from "@/chantiers/aujourdhui";
import type { LigneChantier } from "@/chantiers/rail";

// La décision du Tri qui vaut pour une entreprise sur un chantier (module pur), lue comme la base la lit (tri_decision_de) :
// sa propre ligne ; sinon la ligne pour tout le chantier, qui vaut pour toutes si elle écarte ou reporte, et seulement pour
// les cochées (ou celles de l'ancien Tri, que la base dit dans entreprises_chantier) si elle garde. Lot 13 : un avis reste
// dans Nouveau tant qu'une seule entreprise n'a pas décidé ; celles qui ont décidé ne sont ni cochées d'avance, ni
// remplacées en silence, ni comptées dans le résumé des notes.

export type DecisionEntreprise = {
  decision: "garder" | "ecarter" | "plus_tard";
  decideLe: string | null;
  jusquAu: string | null;
  auPermis: boolean;
};

type LigneDecidee = Pick<LigneChantier, "entreprisesChantier"> & Partial<Pick<LigneChantier, "decisions" | "etape" | "sousEtat">>;

/** Aujourd'hui à Zurich (« 2026-11-16 »). */
const aujourdhuiAZurich = () => jourZurich(new Date().toISOString()) ?? "";

/**
 * Une décision qui vaut encore : un « plus tard » revenu n'en est plus une (l'entreprise a de nouveau l'avis à trier). Le seul
 * endroit qui le dit. Le drapeau revenu de la base fait foi ; en attendant qu'elle le rende (migration 270000), la même règle
 * que nouveaux_par_entreprise : un report dont la date est passée, ou un report au permis sur un chantier revenu dans Nouveau
 * (sous-état « revenu » : le permis est délivré). Sans ce relais, une ligne revenue dont toutes les entreprises avaient
 * reporté n'aurait plus ni ✕ ni ✓.
 */
export function decisionEnPlace(
  d: { decision?: string; revenu?: boolean; jusquAu?: string | null; auPermis?: boolean },
  ligne?: Partial<Pick<LigneChantier, "etape" | "sousEtat">>,
  aujourdhui: string = aujourdhuiAZurich(),
): boolean {
  if (d.revenu === true) return false;
  if (d.decision !== "plus_tard") return true;
  if (d.jusquAu && aujourdhui && d.jusquAu <= aujourdhui) return false;
  if (d.auPermis && ligne?.etape === "nouveau" && ligne.sousEtat === "revenu") return false;
  return true;
}

export function decisionPour(ligne: LigneDecidee, id: string): DecisionEntreprise | null {
  // Un « plus tard » revenu ne compte pas : l'entreprise a l'avis à trier (la base la remet aussi dans entreprises_chantier
  // avec decision = null).
  const decisions = (ligne.decisions ?? []).filter((d) => decisionEnPlace(d, ligne));
  const depuis = (d: (typeof decisions)[number]): DecisionEntreprise => ({ decision: d.decision, decideLe: d.decideLe, jusquAu: d.jusquAu, auPermis: d.auPermis });
  const propre = decisions.find((d) => d.entreprise === id);
  if (propre) return depuis(propre);
  const base = ligne.entreprisesChantier.find((e) => e.id === id)?.decision ?? null;
  const tout = decisions.find((d) => d.entreprise === null);
  if (tout && (tout.decision !== "garder" || tout.cochees.includes(id) || (tout.cochees.length === 0 && base === "garder"))) return depuis(tout);
  if (base === "garder" || base === "ecarter") return { decision: base, decideLe: null, jusquAu: null, auPermis: false };
  // Un report connu seulement par entreprises_chantier (sans sa ligne dans decisions[]) : revenu si le chantier l'est.
  if (base === "plus_tard" && !(ligne.etape === "nouveau" && ligne.sousEtat === "revenu")) return { decision: base, decideLe: null, jusquAu: null, auPermis: false };
  return null;
}

/** Les entreprises (parmi ids) qui n'ont encore rien décidé pour ce chantier. */
export function sansDecision(ligne: LigneDecidee, ids: readonly string[]): string[] {
  return ids.filter((id) => !decisionPour(ligne, id));
}

/** « Gardée », « Écartée le 12 novembre », « Reportée au 3 décembre », « Reportée au permis ». */
export function texteDecision(d: DecisionEntreprise): string {
  const le = jourMois(jourZurich(d.decideLe));
  switch (d.decision) {
    case "garder":
      return le ? `Gardée le ${le}` : "Gardée";
    case "ecarter":
      return le ? `Écartée le ${le}` : "Écartée";
    case "plus_tard":
      if (d.auPermis) return "Reportée au permis";
      return d.jusquAu && jourMois(d.jusquAu) ? `Reportée au ${jourMois(d.jusquAu)}` : "Reportée";
  }
}
