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
  | { sorte: "echec"; n: number }
  | { sorte: "en_partie"; prepare: number; echecs: number };

/**
 * Le résumé du plan : des lettres qui se préparent (n, et si l'architecte a une adresse e-mail), sinon des lettres déjà là,
 * sinon des entreprises qui ont déjà écrit. echec : aucune rédaction n'a pu démarrer ; en_partie : certaines seulement (jamais
 * « la lettre se prépare » pour une rédaction qui n'est pas partie).
 */
export function resumeLettres(plan: ReadonlyMap<string, Suite>, lancees: number, echecs: number, architecte: boolean): SuiteLettres {
  const valeurs = [...plan.values()];
  const reprises = valeurs.filter((s) => s === "reprise").length;
  if (echecs > 0) return lancees + reprises > 0 ? { sorte: "en_partie", prepare: lancees + reprises, echecs } : { sorte: "echec", n: echecs };
  if (lancees + reprises > 0) return { sorte: "preparation", n: lancees + reprises, architecte };
  if (valeurs.some((s) => s === "existe" || s === "message_commun")) return { sorte: "existe" };
  return { sorte: "deja_ecrit" };
}

/** Une lettre telle que l'annulation d'un « Garder » la lit. */
export type LettreLue = {
  id: string;
  company_id: string;
  kind: string;
  status: string;
  sent_at: string | null;
  send_error: string | null;
  created_at: string;
  updated_at: string;
};

/** Une lettre reprise par « Garder » (remise en préparation) l'est juste après le geste : au-delà, c'est une retouche. */
export const FENETRE_REPRISE_MS = 60_000;

/**
 * Ce que l'annulation d'un « Garder » défait parmi les lettres du chantier (module pur) : pour chaque entreprise gardée par ce
 * geste (depuis : l'heure du geste), sauf celles qui restent gardées (garderPour : « Changer » qui les garde encore) :
 * - aSupprimer : les lettres créées par le geste (créées depuis), jamais retouchées (dernière modification = création) ;
 * - aRemettreDeCote : les lettres mises de côté que le geste a reprises (créées avant, remises en préparation juste après le
 *   geste, rien depuis) ; repris, s'il est connu, limite à celles que le geste a désignées.
 * Jamais une lettre partie, réservée pour l'envoi (« Envoi en cours »), d'une autre entreprise, ou d'une offre.
 */
export function lettresDuGarder(
  lettres: readonly LettreLue[],
  gardees: readonly { companyId: string; depuis: string }[],
  { garderPour = [], repris }: { garderPour?: readonly string[]; repris?: readonly string[] } = {},
): { aSupprimer: LettreLue[]; aRemettreDeCote: LettreLue[] } {
  const aSupprimer: LettreLue[] = [];
  const aRemettreDeCote: LettreLue[] = [];
  for (const l of lettres) {
    const g = gardees.find((x) => x.companyId === l.company_id);
    if (!g || garderPour.includes(l.company_id)) continue;
    if (l.kind !== "prise_de_contact" || l.sent_at !== null || l.send_error !== null || (l.status !== "brouillon" && l.status !== "pret")) continue;
    const depuis = Date.parse(g.depuis);
    const cree = Date.parse(l.created_at);
    const modifie = Date.parse(l.updated_at);
    if (cree >= depuis) {
      if (modifie === cree) aSupprimer.push(l);
    } else if (l.status === "brouillon" && modifie >= depuis && modifie - depuis <= FENETRE_REPRISE_MS && (!repris || repris.includes(l.id))) {
      aRemettreDeCote.push(l);
    }
  }
  return { aSupprimer, aRemettreDeCote };
}
