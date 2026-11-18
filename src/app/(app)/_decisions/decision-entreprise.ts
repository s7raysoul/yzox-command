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

type LigneDecidee = Pick<LigneChantier, "entreprisesChantier"> & Partial<Pick<LigneChantier, "decisions">>;

/**
 * Une décision qui vaut encore : un « plus tard » revenu n'en est plus une (l'entreprise a de nouveau l'avis à trier). Le seul
 * endroit qui le dit, d'après le drapeau revenu de la base (migration 270000 : report dont la date est passée ou aujourd'hui,
 * ou au permis désormais délivré ; la base remet aussi l'entreprise dans entreprises_chantier avec decision nulle).
 */
export function decisionEnPlace(d: { revenu?: boolean }): boolean {
  return d.revenu !== true;
}

export function decisionPour(ligne: LigneDecidee, id: string): DecisionEntreprise | null {
  // Un « plus tard » revenu ne compte pas : l'entreprise a l'avis à trier (la base la remet aussi dans entreprises_chantier
  // avec decision = null).
  const decisions = (ligne.decisions ?? []).filter(decisionEnPlace);
  const depuis = (d: (typeof decisions)[number]): DecisionEntreprise => ({ decision: d.decision, decideLe: d.decideLe, jusquAu: d.jusquAu, auPermis: d.auPermis });
  const propre = decisions.find((d) => d.entreprise === id);
  if (propre) return depuis(propre);
  const base = ligne.entreprisesChantier.find((e) => e.id === id)?.decision ?? null;
  const tout = decisions.find((d) => d.entreprise === null);
  if (tout && (tout.decision !== "garder" || tout.cochees.includes(id) || (tout.cochees.length === 0 && base === "garder"))) return depuis(tout);
  if (base === "garder" || base === "ecarter" || base === "plus_tard") return { decision: base, decideLe: null, jusquAu: null, auPermis: false };
  return null;
}

/** Les entreprises (parmi ids) qui n'ont encore rien décidé pour ce chantier. */
export function sansDecision(ligne: LigneDecidee, ids: readonly string[]): string[] {
  return ids.filter((id) => !decisionPour(ligne, id));
}

/**
 * « Gardée », « Écartée le 12 novembre », « Plus tard, jusqu'au 3 décembre », « Plus tard, jusqu'au permis » : le mot du geste
 * (« Plus tard »), le même partout (contrôle d'ensemble, G4).
 */
export function texteDecision(d: DecisionEntreprise): string {
  const le = jourMois(jourZurich(d.decideLe));
  switch (d.decision) {
    case "garder":
      return le ? `Gardée le ${le}` : "Gardée";
    case "ecarter":
      return le ? `Écartée le ${le}` : "Écartée";
    case "plus_tard":
      if (d.auPermis) return "Plus tard, jusqu'au permis";
      return d.jusquAu && jourMois(d.jusquAu) ? `Plus tard, jusqu'au ${jourMois(d.jusquAu)}` : "Plus tard";
  }
}

/** La décision du chantier telle que la page d'un chantier la lit (même forme que l'ancienne ligne de project_triage). */
export type DecisionDuChantier = {
  decision: "garder" | "ecarter" | "plus_tard";
  reason: string | null;
  note: string | null;
  snooze_until: string | null;
  snooze_until_permit: boolean;
  decided_at: string;
  company_ids: string[];
};

/**
 * « Toutes » : la décision du chantier d'après decisions[] de la ligne (revenu compris), au lieu de l'ancien résumé
 * project_triage (qui ne dit « écarté » ou « plus tard » que si toutes les entreprises l'ont décidé). Gardé dès qu'une
 * entreprise garde (pour celles qui gardent) ; sinon la décision la plus récente. null : rien n'est décidé (en vigueur).
 */
export function decisionDuChantier(ligne: Pick<LigneChantier, "decisions"> | null): DecisionDuChantier | null {
  const enPlace = (ligne?.decisions ?? []).filter(decisionEnPlace);
  if (enPlace.length === 0) return null;
  const recente = (ds: typeof enPlace) => [...ds].sort((a, b) => Date.parse(b.decideLe ?? "") - Date.parse(a.decideLe ?? ""))[0];
  const gardes = enPlace.filter((d) => d.decision === "garder");
  if (gardes.length > 0) {
    const ids = [...new Set(gardes.flatMap((d) => (d.entreprise ? [d.entreprise] : d.cochees)))];
    return { decision: "garder", reason: null, note: null, snooze_until: null, snooze_until_permit: false, decided_at: recente(gardes).decideLe ?? "", company_ids: ids };
  }
  const d = recente(enPlace);
  return {
    decision: d.decision,
    reason: d.motif,
    note: d.precision,
    snooze_until: d.jusquAu,
    snooze_until_permit: d.auPermis,
    decided_at: d.decideLe ?? "",
    company_ids: d.entreprise ? [d.entreprise] : [],
  };
}

/**
 * « Toutes » : chaque décision en vigueur, pour qui, dite en clair (« Écartée le 14 novembre »). entreprise nulle : la ligne
 * pour tout le chantier ; cochees : les seules entreprises pour qui elle vaut (un ancien « garder » qui ne retenait qu'elles),
 * à nommer au lieu de « tout le groupe ».
 */
export function decisionsParEntreprise(ligne: Pick<LigneChantier, "decisions"> | null): { entreprise: string | null; cochees: string[]; texte: string }[] {
  return (ligne?.decisions ?? [])
    .filter(decisionEnPlace)
    .map((d) => ({
      entreprise: d.entreprise,
      cochees: d.entreprise === null && d.decision === "garder" ? d.cochees : [],
      texte: texteDecision({ decision: d.decision, decideLe: d.decideLe, jusquAu: d.jusquAu, auPermis: d.auPermis }),
    }));
}

/**
 * Les entreprises qui ont déjà décidé, dites sobrement sur une ligne de « Toutes » (« Chauffage : écarté · Carrelage : gardé ») :
 * un avis écarté pour l'entreprise la mieux notée redescend dans la liste (décision du patron, 16.11.2026) ; le patron le
 * reconnaît ainsi. null s'il n'y en a aucune.
 */
export function deciseesEnClair(ligne: Pick<LigneChantier, "entreprisesChantier" | "notes"> & Partial<Pick<LigneChantier, "decisions">>): string | null {
  const mot = { garder: "gardé", ecarter: "écarté", plus_tard: "reporté" } as const;
  const parties = ligne.notes.flatMap((n) => {
    const d = decisionPour(ligne, n.entreprise);
    return d ? [`${n.nomCourt} : ${mot[d.decision]}`] : [];
  });
  return parties.length > 0 ? parties.join(" · ") : null;
}

/**
 * Le chantier est-il gardé pour au moins une entreprise ? Alors la recherche de qui contacter a déjà eu lieu (elle se fait au
 * premier « Garder ») : même vu par une entreprise qui l'a écarté, la page ne promet plus de chercher « quand vous le garderez ».
 */
export function gardePourAuMoinsUne(lignes: readonly { decision: string }[] | null | undefined): boolean {
  return (lignes ?? []).some((l) => l.decision === "garder");
}
