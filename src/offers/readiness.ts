import { joinFr } from "@/lib/libelles";

// États d'un brouillon (module pur) : la définition reste en SQL (draft_readiness) ; ce module lit ses lignes. Il ne recalcule
// rien. Ce qui empêche l'envoi (draftBlockers, lu sur sendable : les questions d'une offre, la lettre d'une prise de contact),
// la carte de l'entreprise qui manque et la phrase de la carte. Les phrases de l'ancien « À valider » (état de la lettre,
// ligne « Il manque », feuille « Feu vert ») sont parties avec lui (lot 8, ménage).

/** Ligne de la fonction SQL draft_readiness. */
export type ReadinessRow = {
  draft_id: string;
  company_id: string;
  project_id: string;
  kind: "offre" | "prise_de_contact";
  missing_recipient: boolean;
  placeholders: number;
  empty_text: boolean;
  window_closed_on: string | null;
  common_message: boolean;
  holes: number;
  /**
   * Les passages qui empêchent le départ par le canal choisi (draft_readiness.holes_depart, base du lot 4) : une lettre par
   * e-mail dont seule la lettre Word a un trou part quand même. Absente (base d'avant) : holes (trousQuiRetiennent).
   */
  holes_depart?: number | null;
  fiche_manques: number;
  questions_ready: boolean;
  letter_ready: boolean;
  sendable: boolean;
  /**
   * Canal de la lettre (offer_drafts.channel), ajouté par l'appelant (draft_readiness ne le rend pas) : depuis la migration
   * 20261115270000, la base juge le texte selon lui (courrier : la lettre seule ; téléphone : le texte de l'e-mail, qui tient
   * lieu de ce qui se dit ; e-mail ou nul : comme avant), et les mots le suivent.
   */
  canal?: string | null;
  /**
   * Ce qui manque à la carte de l'entreprise pour l'en-tête et la signature de cette lettre par son canal (draft_readiness,
   * 20261116220000), dans les mots de manquesPourLeDepart (« le signataire », « la fonction du signataire », « l'adresse »…) ;
   * c'est la base qui décide : une lettre ne part ni n'est prête tant qu'il en manque. Absente (base d'avant) : rien.
   */
  carte_manques?: string[] | null;
};

export type DraftBlocker =
  | { cause: "fenetre"; closedOn: string }
  | { cause: "message_commun" }
  | { cause: "destinataire" }
  | { cause: "texte"; placeholders: number; empty: boolean }
  | { cause: "carte"; manques: string[] };

/** Ce qui manque à la carte, selon la base ([] : rien). */
export function manquesDeLaCarte(row: Pick<ReadinessRow, "carte_manques">): string[] {
  return Array.isArray(row.carte_manques) ? row.carte_manques.filter((m) => typeof m === "string" && m.trim() !== "") : [];
}

/** « il manque le signataire et le téléphone sur la carte de l'entreprise. » */
export function phraseCarte(manques: readonly string[]): string {
  return `il manque ${joinFr([...manques])} sur la carte de l'entreprise.`;
}


function plural(count: number, one: string, many: string) {
  return count > 1 ? many : one;
}

/**
 * Causes qui empêchent l'envoi, dans cet ordre ; [] s'il peut partir. Une fenêtre fermée ou un message commun passent devant :
 * compléter le brouillon ne le ferait pas partir.
 */
export function draftBlockers(row: ReadinessRow): DraftBlocker[] {
  if (row.sendable) return [];
  const causes: DraftBlocker[] = [];
  if (row.window_closed_on) causes.push({ cause: "fenetre", closedOn: row.window_closed_on });
  if (row.common_message) causes.push({ cause: "message_commun" });
  if (row.missing_recipient) causes.push({ cause: "destinataire" });
  if (row.placeholders > 0 || row.empty_text) causes.push({ cause: "texte", placeholders: row.placeholders, empty: row.empty_text });
  const carte = manquesDeLaCarte(row);
  if (carte.length > 0) causes.push({ cause: "carte", manques: carte });
  return causes;
}

/**
 * Ce qui empêche « Lettre prête », dans cet ordre : fenêtre fermée, message commun, destinataire (prise de contact
 * seulement : le Word d'une offre n'en a pas besoin), texte (trous ou texte vide), fiche (renseignements vides du Word d'une
 * offre) ; [] si la lettre est prête. La ligne ne dit pas si la lettre d'une offre est vide : c'est la seule cause qui reste
 * quand aucune autre n'explique letter_ready faux.
 */
/** Les passages qui retiennent le départ : holes_depart, avec un repli sur holes tant que la base ne la rend pas. */
export function trousQuiRetiennent(row: Pick<ReadinessRow, "holes" | "holes_depart">): number {
  return typeof row.holes_depart === "number" ? row.holes_depart : row.holes;
}

/** « Vos réponses rempliront 11 trous dans 4 lettres. » ; 0 : « Ces renseignements servent à chaque nouvelle lettre. » (la
 *  phrase se lit seule, en description de la feuille comme sous « Signataire, téléphone, e-mail, localité. »). */
export function phraseFeuille(trous: number, lettres: number): string {
  if (trous <= 0) return "Ces renseignements servent à chaque nouvelle lettre.";
  return `Vos réponses compléteront ${trous} ${plural(trous, "passage", "passages")} dans ${lettres} ${plural(lettres, "lettre", "lettres")}.`;
}


/**
 * « Compléter la fiche » d'une entreprise : /entreprises/<id>/completer regarde, au moment du clic, ce qui manque et mène à
 * la carte de l'entreprise (raison sociale, adresse, téléphone, e-mail, qui signe), sinon au bloc « Renseignements
 * administratifs » de sa page (les autres renseignements que le Word reprend).
 */
export function ficheHref(companyId: string) {
  return `/entreprises/${companyId}/completer`;
}
