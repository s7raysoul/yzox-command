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

/** Une lettre reprise par « Garder », à la date de modification que la reprise lui a donnée. */
export type Reprise = { id: string; updatedAt: string };

/**
 * Ce que l'annulation d'un « Garder » défait parmi les lettres du chantier (module pur) : pour chaque entreprise gardée par ce
 * geste (depuis : l'heure du geste, ou du premier « Garder » de la chaîne après « Changer »), sauf celles qui restent gardées
 * (garderPour : « Changer » qui les garde encore) :
 * - aSupprimer : les lettres écrites par une rédaction lancée par « Garder » (issues : identifiants rendus par ces tâches),
 *   créées depuis, jamais retouchées (dernière modification = création). Une lettre préparée autrement (« Préparer la
 *   lettre ») n'est jamais supprimée ;
 * - aRemettreDeCote : les lettres mises de côté que ce « Garder » a reprises, jamais retouchées depuis : repris (connues de
 *   l'annulation en mémoire) à la date de modification exacte de la reprise ; sans elle (fiche, registre), les lettres que la
 *   décision d'avant avait mises de côté (candidates), remises en préparation juste après le geste et rien depuis.
 * Jamais une lettre partie, réservée pour l'envoi (« Envoi en cours »), d'une autre entreprise, ou d'une offre.
 * restees : les lettres de ce « Garder » (écrites par sa rédaction, ou reprises par lui) qui restent parce qu'elles ont bougé
 * depuis : parties ou réservées pour l'envoi (parties), relues ou corrigées (corrigees) ; l'écran le dit après « Annuler ».
 */
export function lettresDuGarder(
  lettres: readonly LettreLue[],
  gardees: readonly { companyId: string; depuis: string }[],
  {
    issues,
    garderPour = [],
    repris,
    candidates,
  }: { issues: ReadonlySet<string>; garderPour?: readonly string[]; repris?: readonly Reprise[]; candidates?: ReadonlySet<string> },
): { aSupprimer: LettreLue[]; aRemettreDeCote: LettreLue[]; restees: LettresRestees } {
  const aSupprimer: LettreLue[] = [];
  const aRemettreDeCote: LettreLue[] = [];
  const restees: LettresRestees = { corrigees: [], parties: [] };
  const reste = (l: LettreLue) => (l.sent_at !== null || l.send_error !== null || l.status === "envoye" ? restees.parties : restees.corrigees).push(l.id);
  for (const l of lettres) {
    const g = gardees.find((x) => x.companyId === l.company_id);
    if (!g || garderPour.includes(l.company_id) || l.kind !== "prise_de_contact") continue;
    const depuis = Date.parse(g.depuis);
    const cree = Date.parse(l.created_at);
    const modifie = Date.parse(l.updated_at);
    const intacte = l.sent_at === null && l.send_error === null && (l.status === "brouillon" || l.status === "pret");
    if (cree >= depuis) {
      if (!issues.has(l.id)) continue;
      if (intacte && modifie === cree) aSupprimer.push(l);
      // Écrite par ce « Garder », puis relue, corrigée, réservée ou partie : elle reste, et l'écran le dit.
      else if (l.status !== "ignore") reste(l);
      continue;
    }
    if (repris) {
      const r = repris.find((x) => x.id === l.id);
      if (!r) continue;
      if (intacte && l.status === "brouillon" && Date.parse(r.updatedAt) === modifie) aRemettreDeCote.push(l);
      // Reprise par ce « Garder », puis retouchée ou partie : elle reste.
      else if (l.status !== "ignore") reste(l);
    } else if (intacte && l.status === "brouillon" && candidates?.has(l.id) && modifie >= depuis && modifie - depuis <= FENETRE_REPRISE_MS) {
      aRemettreDeCote.push(l);
    }
  }
  return { aSupprimer, aRemettreDeCote, restees };
}

/** Les lettres d'un « Garder » annulé qui restent (identifiants) : parties ou réservées, relues ou corrigées. */
export type LettresRestees = { corrigees: string[]; parties: string[] };

/**
 * Ce que dit l'écran des lettres restées après « Annuler » (module pur) : « ; la lettre que vous avez corrigée reste sur sa
 * page. », « ; la lettre déjà partie reste. » (au pluriel pour plusieurs), à ajouter à la phrase de l'annulation ; « . » sinon.
 */
export function finDesLettresRestees(r: LettresRestees | null | undefined): string {
  const corrigees = new Set(r?.corrigees ?? []).size;
  const parties = new Set(r?.parties ?? []).size;
  const mots = [
    corrigees === 1 ? "la lettre que vous avez corrigée reste sur sa page" : corrigees > 1 ? "les lettres que vous avez corrigées restent sur leur page" : null,
    parties === 1 ? "la lettre déjà partie reste" : parties > 1 ? "les lettres déjà parties restent" : null,
  ].filter(Boolean);
  return mots.length > 0 ? ` ; ${mots.join(" ; ")}.` : ".";
}

/** Le premier « Garder » d'une chaîne (« Changer ») recule au plus de ce délai avant le geste annulé. */
export const CHAINE_MAX_MS = 2 * 60 * 60_000;

/**
 * L'heure depuis laquelle les lettres d'un geste annulé se défont : celle du geste lue en base (gesteDepuis), ou celle du premier
 * « Garder » de la chaîne venue du navigateur (chaine), seulement si elle est avant le geste et à moins de CHAINE_MAX_MS. Une
 * heure forgée ne recule donc jamais au-delà de deux heures avant le geste réel.
 */
export function depuisDeLaChaine(gesteDepuis: string, chaine: string | null | undefined): string {
  const g = Date.parse(gesteDepuis);
  const c = chaine ? Date.parse(chaine) : NaN;
  return !Number.isNaN(c) && c <= g && g - c <= CHAINE_MAX_MS ? new Date(c).toISOString() : gesteDepuis;
}

/** Une rédaction restée « en cours » plus longtemps (tâche coupée) ne compte plus. */
export const REDACTION_RECENTE_MS = 20 * 60_000;

/**
 * Les entreprises dont la lettre de ce chantier se rédige vraiment encore (tâche « draft » en attente ou en cours, récente) :
 * une tâche restée « en cours » après une coupure ne bloque jamais la lettre.
 */
export function redactionsEnCours(
  taches: readonly { payload: unknown; created_at: string; started_at: string | null }[],
  maintenant: number,
): Set<string> {
  const ids = new Set<string>();
  for (const t of taches) {
    if (maintenant - Date.parse(t.started_at ?? t.created_at) >= REDACTION_RECENTE_MS) continue;
    const p = t.payload as { companyId?: unknown } | null;
    if (p && typeof p.companyId === "string") ids.add(p.companyId);
  }
  return ids;
}

/**
 * Après un « Garder » sur l'accueil : parmi les chantiers dont on attend la lettre, ceux dont la rédaction vient de finir (ils
 * ne sont plus en rédaction) et pour lesquels la page n'a pas encore été relue. La page se relit une fois pour eux, jamais
 * pour un chantier dont la lettre se rédige encore ni deux fois pour le même.
 */
export function redactionsFinies(attendus: readonly string[], enRedaction: readonly string[], dejaRelus: ReadonlySet<string>): string[] {
  return attendus.filter((id) => !enRedaction.includes(id) && !dejaRelus.has(id));
}

/** Parmi ces chantiers, ceux dont une tâche de rédaction récente attend ou tourne encore. */
export function chantiersEncoreEnRedaction(
  chantiers: readonly string[],
  taches: readonly { payload: unknown; created_at: string; started_at: string | null }[],
  maintenant: number,
): string[] {
  const enCours = new Set<string>();
  for (const t of taches) {
    if (maintenant - Date.parse(t.started_at ?? t.created_at) >= REDACTION_RECENTE_MS) continue;
    const p = t.payload as { projectId?: unknown } | null;
    if (p && typeof p.projectId === "string") enCours.add(p.projectId);
  }
  return chantiers.filter((id) => enCours.has(id));
}
