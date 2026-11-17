import { formatChf, lireMontantChf } from "@/offers/outcomes";

// Le résultat d'une offre d'appel d'offres (lot 8, point 1), module pur : ce que dit le formulaire « Gagnée » / « Perdue » de la
// page de l'offre, et la phrase qui le redit. Mêmes colonnes et mêmes règles de montant que le suivi d'un envoi (outcome,
// outcome_amount, outcome_note : readOutcomeForm de suivi/actions.ts), sans « prochaine action » : une offre déposée n'a que
// trois issues, en attente, gagnée ou perdue.

export type IssueOffre = "gagne" | "perdu" | "en_attente";
export type ResultatLu = { outcome: IssueOffre; outcome_amount: number | null; outcome_note: string | null };

const ISSUES: readonly IssueOffre[] = ["gagne", "perdu", "en_attente"];

/** Le formulaire du résultat : l'issue, le montant (CHF HT, facultatif) et la raison (facultative). Une erreur en mots sinon. */
export function lireResultat(formData: FormData): { error: string } | { fields: ResultatLu } {
  const outcome = String(formData.get("outcome") ?? "") as IssueOffre;
  if (!ISSUES.includes(outcome)) return { error: "Choisissez : gagnée ou perdue." };
  // La borne du devis (10 000 000), entier ou deux décimales : chaque refus dit en clair.
  const lu = lireMontantChf(String(formData.get("outcome_amount") ?? ""), "85'000");
  if ("error" in lu) return { error: lu.error };
  const montant = lu.montant;
  const note = String(formData.get("outcome_note") ?? "").trim();
  if (note.length > 2000) return { error: "La raison est trop longue (2000 caractères au plus)." };
  // « En attente » efface le résultat : ni montant ni raison ne restent.
  if (outcome === "en_attente") return { fields: { outcome, outcome_amount: null, outcome_note: null } };
  return { fields: { outcome, outcome_amount: montant, outcome_note: note || null } };
}

/** « Gagnée, CHF 85'000.00 HT », « Perdue : prix trop haut », « Gagnée » ; null sans résultat. */
export function phraseResultat(r: { outcome: string | null; outcome_amount: number | null; outcome_note: string | null }): string | null {
  if (r.outcome === "gagne") return r.outcome_amount != null ? `Gagnée, ${formatChf(Number(r.outcome_amount))} HT` : "Gagnée";
  if (r.outcome === "perdu") return r.outcome_note ? `Perdue : ${r.outcome_note}` : "Perdue";
  return null;
}

/** Le message après l'enregistrement, avec les mots du geste. */
export function messageResultat(outcome: IssueOffre, entreprise: string, relancesRetirees = 0): string {
  // La relance proposée, retirée avec le résultat (20261117460000) : dit au moment où elle part, car « Effacer le résultat » ou
  // « Finalement… » ne la remettent pas (la tâche du matin la repropose si elle est encore due).
  const retiree = relancesRetirees > 1 ? ` ${RELANCES_RETIREES_OFFRE}` : relancesRetirees === 1 ? ` ${RELANCE_RETIREE_OFFRE}` : "";
  if (outcome === "gagne") return `Offre gagnée : le chantier passe à « Signé » pour ${entreprise}.${retiree}`;
  if (outcome === "perdu") return `Offre perdue : le chantier sort des étapes pour ${entreprise}.${retiree}`;
  return "Résultat effacé : l'offre attend de nouveau la décision.";
}

export const RELANCE_RETIREE_OFFRE = "La relance qui était proposée est retirée : elle ne revient pas si vous effacez le résultat, elle sera reproposée si elle est encore due.";
export const RELANCES_RETIREES_OFFRE = "Les relances qui étaient proposées sont retirées : elles ne reviennent pas si vous effacez le résultat, elles seront reproposées si elles sont encore dues.";

/**
 * « Effacer le résultat » se propose pour tout résultat noté, pas seulement gagnée ou perdue : une offre déposée avec
 * « réponse », « visite » ou « devis » (noté dans l'ancien suivi) ne peut pas annuler son dépôt sans l'effacer d'abord.
 */
export const resultatAEffacer = (outcome: string | null | undefined) => Boolean(outcome) && outcome !== "en_attente";
