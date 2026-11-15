// Une lettre par entreprise, jamais de lettre commune (décision du patron, 15.11.2026) : quand une entreprise garde une mise à
// l'enquête, elle a sa propre lettre (un brouillon « prise de contact » à son nom, offer_drafts), rédigée en arrière-plan. Ce
// module pur dit, pour chaque entreprise gardée, ce qu'il faut faire ; tri/actions.ts (keepProject) l'applique. Les messages
// communs déjà créés restent tels quels, lisibles et envoyables : une entreprise qui en fait partie n'a pas de seconde lettre.

export type BrouillonLu = { company_id: string; kind: string; status: string; sent_at: string | null };
export type MessageLu = { company_ids: string[]; status: string } | null;

/**
 * Pour une entreprise gardée :
 * - a_preparer : aucune lettre à elle, la rédaction part ;
 * - reprise : sa lettre mise de côté (jamais partie) revient en préparation ;
 * - existe : sa lettre (ou son offre) est déjà là ;
 * - message_commun : un message commun encore à envoyer la couvre déjà ;
 * - deja_ecrit : elle a déjà écrit pour ce chantier (sa lettre, ou un message commun, est partie).
 */
export type Suite = "a_preparer" | "reprise" | "existe" | "message_commun" | "deja_ecrit";

export function planLettres(entreprises: readonly string[], brouillons: readonly BrouillonLu[], message: MessageLu): Map<string, Suite> {
  const plan = new Map<string, Suite>();
  for (const id of entreprises) {
    const b = brouillons.find((d) => d.company_id === id);
    const dansMessage = Boolean(message && message.status !== "ignore" && message.company_ids.includes(id));
    if (b?.status === "envoye" || (dansMessage && message!.status === "envoye")) plan.set(id, "deja_ecrit");
    else if (dansMessage) plan.set(id, "message_commun");
    else if (b && (b.status === "brouillon" || b.status === "pret")) plan.set(id, "existe");
    else if (b && b.status === "ignore" && b.kind === "prise_de_contact" && b.sent_at === null) plan.set(id, "reprise");
    // Une offre (appel d'offres) mise de côté, ou une ligne dans un état inconnu : on n'y touche pas.
    else if (b) plan.set(id, "existe");
    else plan.set(id, "a_preparer");
  }
  return plan;
}

/** Ce qui suit un « Garder » d'une mise à l'enquête, pour le message (suite-garde.ts). */
export type SuiteLettres =
  | { sorte: "preparation"; n: number; architecte: boolean }
  | { sorte: "existe" }
  | { sorte: "deja_ecrit" }
  | { sorte: "echec"; n: number };

/**
 * Le résumé du plan : des lettres qui se préparent (n, et si l'architecte a une adresse e-mail), sinon des lettres déjà là,
 * sinon des entreprises qui ont déjà écrit. echec : aucune rédaction n'a pu démarrer.
 */
export function resumeLettres(plan: ReadonlyMap<string, Suite>, lancees: number, echecs: number, architecte: boolean): SuiteLettres {
  const valeurs = [...plan.values()];
  const reprises = valeurs.filter((s) => s === "reprise").length;
  if (lancees + reprises > 0) return { sorte: "preparation", n: lancees + reprises, architecte };
  if (echecs > 0) return { sorte: "echec", n: echecs };
  if (valeurs.some((s) => s === "existe" || s === "message_commun")) return { sorte: "existe" };
  return { sorte: "deja_ecrit" };
}
