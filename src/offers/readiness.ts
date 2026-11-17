import { joinFr, ofName, shortCompanyName } from "@/lib/libelles";
import { manquesFiche, manquesTexte, type ManqueFiche } from "@/companies/fiche";
import { shortDate } from "@/lib/format";

// États d'un brouillon (module pur) : la définition reste en SQL (draft_readiness) ; ce module lit ses lignes et écrit les
// phrases d'À valider (état de la lettre, causes, ligne « Il manque », feuille « Feu vert »). Il ne recalcule rien.
// Deux questions distinctes : ce qui empêche l'envoi (draftBlockers, lu sur sendable : les questions d'une offre, la lettre
// d'une prise de contact) et ce qui empêche la lettre d'être prête (lettreBlockers, lu sur letter_ready : zéro trou, Word
// compris).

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

/** Ce qui empêche « Lettre prête » ; pour la lettre, placeholders compte les trous (holes). */
export type LettreBlocker = DraftBlocker | { cause: "fiche"; manques: number };

export type EtatLettre = "lettre_prete" | "questions_pretes" | "bloquee";

const NBSP = " ";

function plural(count: number, one: string, many: string) {
  return count > 1 ? many : one;
}

/** letter_ready → lettre_prete ; sinon questions_ready → questions_pretes ; sinon bloquee. */
export function etatLettre(row: ReadinessRow): EtatLettre {
  if (row.letter_ready) return "lettre_prete";
  return row.questions_ready ? "questions_pretes" : "bloquee";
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

/** Première cause de draftBlockers. */
export function primaryBlocker(row: ReadinessRow): DraftBlocker | null {
  return draftBlockers(row)[0] ?? null;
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

export function lettreBlockers(row: ReadinessRow): LettreBlocker[] {
  if (row.letter_ready) return [];
  const holes = trousQuiRetiennent(row);
  const causes: LettreBlocker[] = [];
  if (row.window_closed_on) causes.push({ cause: "fenetre", closedOn: row.window_closed_on });
  if (row.common_message) causes.push({ cause: "message_commun" });
  const contact = row.kind === "prise_de_contact";
  if (contact && row.missing_recipient) causes.push({ cause: "destinataire" });
  const empty = contact ? row.empty_text : causes.length === 0 && holes === 0 && row.fiche_manques === 0 && manquesDeLaCarte(row).length === 0;
  if (holes > 0 || empty) causes.push({ cause: "texte", placeholders: holes, empty });
  if (!contact && row.fiche_manques > 0) causes.push({ cause: "fiche", manques: row.fiche_manques });
  const carte = manquesDeLaCarte(row);
  if (carte.length > 0) causes.push({ cause: "carte", manques: carte });
  return causes;
}

/** « 1 trou », « 8 trous ». */
export function trousLabel(n: number): string {
  return `${n} ${plural(n, "trou", "trous")}`;
}

/** « Le Word laisse 11 renseignements vides : fiche d'Uniform. » (short : nom court de l'entreprise, élidé par ofName). */
export function phraseWord(manques: number, short: string): string {
  return `Le Word laisse ${manques} ${plural(manques, "renseignement vide", "renseignements vides")}${NBSP}: fiche ${ofName(short)}.`;
}

/** « Vos réponses rempliront 11 trous dans 4 lettres. » ; 0 : « Ces renseignements servent à chaque nouvelle lettre. » (la
 *  phrase se lit seule, en description de la feuille comme sous « Signataire, téléphone, e-mail, localité. »). */
export function phraseFeuille(trous: number, lettres: number): string {
  if (trous <= 0) return "Ces renseignements servent à chaque nouvelle lettre.";
  return `Vos réponses compléteront ${trous} ${plural(trous, "passage", "passages")} dans ${lettres} ${plural(lettres, "lettre", "lettres")}.`;
}

function draftHref(row: Pick<ReadinessRow, "project_id" | "company_id">, anchor?: "destinataire" | "texte") {
  return `/projets/${row.project_id}/offre/${row.company_id}?depuis=a-valider${anchor ? `#${anchor}` : ""}`;
}

/** Brouillon ouvert en « trou par trou », sur le premier trou. */
export function trousHref(row: Pick<ReadinessRow, "project_id" | "company_id">) {
  return `/projets/${row.project_id}/offre/${row.company_id}?trous=1&depuis=a-valider`;
}

/**
 * « Compléter la fiche » d'une entreprise : /entreprises/<id>/completer regarde, au moment du clic, ce qui manque et mène à
 * la carte de l'entreprise (raison sociale, adresse, téléphone, e-mail, qui signe), sinon au bloc « Renseignements
 * administratifs » de sa page (les autres renseignements que le Word reprend).
 */
export function ficheHref(companyId: string) {
  return `/entreprises/${companyId}/completer`;
}

export const FEUILLE_HREF = "/entreprises/feuille?depuis=a-valider";

/** Feuille ouverte depuis À valider ; companyId : la feuille de cette seule entreprise, qui compte ses propres trous. */
export function feuilleHref(companyId?: string | null) {
  return companyId ? `/entreprises/feuille?entreprise=${companyId}&depuis=a-valider` : FEUILLE_HREF;
}

/** Le texte vide, dit selon la sorte et le canal : « la lettre d'accompagnement », « le texte de la lettre », « ce qu'il faut dire », « le texte de l'e-mail ». */
export function emptyWords(kind: ReadinessRow["kind"], canal?: string | null) {
  if (kind === "offre") return "la lettre d'accompagnement";
  if (canal === "courrier") return "le texte de la lettre";
  if (canal === "telephone") return "ce qu'il faut dire";
  return "le texte de l'e-mail";
}

/**
 * Ligne « Il manque : … » de la lettre et son lien, lue sur lettreBlockers : « le destinataire » (prise de contact), « le
 * texte de l'e-mail » (« le texte de la lettre » par la poste, « ce qu'il faut dire » par téléphone) ; plusieurs causes en une phrase, le lien de la première. Fenêtre fermée, dans le lexique de l'échelle
 * du temps : « Délai d'offre passé le 30 oct. » (offre) ou « Enquête close le 30 oct. » (prise de contact), sans point ajouté,
 * car la lettre l'écrit en pastille (href mène au brouillon) ; message commun : « Un message commun part déjà pour ce
 * chantier. » et le lien du message. Les trous et la fiche ont leur propre ligne. null si rien de tout cela.
 * ctx.enveloppe : la carte affiche déjà « Destinataire à trouver » et son bouton ; « le destinataire » n'est pas répété.
 */
export function missingLine(
  row: ReadinessRow,
  ctx: { projectId: string; companyId: string; enveloppe?: boolean },
): { text: string; href: string } | null {
  const causes = lettreBlockers(row);
  const target = { project_id: ctx.projectId, company_id: ctx.companyId };
  const first = causes[0];
  if (first?.cause === "fenetre") {
    const day = shortDate(first.closedOn) ?? first.closedOn;
    return { text: `${row.kind === "offre" ? "Délai d'offre passé" : "Enquête close"} le ${day}`, href: draftHref(target) };
  }
  if (first?.cause === "message_commun") {
    return { text: "Un message commun part déjà pour ce chantier.", href: `/projets/${ctx.projectId}/contact?depuis=a-valider` };
  }
  const parts: { text: string; href: string }[] = [];
  for (const cause of causes) {
    if (cause.cause === "destinataire" && !ctx.enveloppe) parts.push({ text: "le destinataire", href: draftHref(target, "destinataire") });
    if (cause.cause === "texte" && cause.empty) parts.push({ text: emptyWords(row.kind, row.canal), href: draftHref(target, "texte") });
    // Ce que la base dit manquer à la carte de l'entreprise pour l'en-tête et la signature.
    if (cause.cause === "carte") parts.push({ text: `${joinFr(cause.manques)} sur la carte de l'entreprise`, href: `/carte-entreprise/${ctx.companyId}` });
  }
  if (parts.length === 0) return null;
  return { text: `Il manque${NBSP}: ${joinFr(parts.map((p) => p.text))}`, href: parts[0].href };
}

/** touched : lettres concernées par ce geste ; unblocked : lettres qui seront prêtes si ce seul geste est fait (les autres
 *  causes de chaque lettre comptées). « Saisir 4 destinataires » : touched 4, unblocked 0 (elles ont aussi des trous). */
export type FeuVertItem = { key: string; title: string; detail: string; touched: number; unblocked: number; links: { label: string; href: string }[] };

type FeuVertRow = ReadinessRow & { title?: string };

type FeuVertCompany = {
  id: string;
  name: string;
  signatory_name: string | null;
  phone: string | null;
  email: string | null;
  base_locality: string | null;
};

/** Ce qui retiendra encore une lettre une fois ce geste fait (première cause restante). */
const STILL: Record<LettreBlocker["cause"], [string, string]> = {
  fenetre: ["aura sa fenêtre fermée", "auront leur fenêtre fermée"],
  message_commun: ["restera couverte par un message commun", "resteront couvertes par un message commun"],
  destinataire: ["attendra encore son destinataire", "attendront encore leur destinataire"],
  texte: ["aura encore des trous", "auront encore des trous"],
  fiche: ["attendra encore sa fiche complète", "attendront encore leur fiche complète"],
  carte: ["attendra encore la carte de l'entreprise", "attendront encore la carte de l'entreprise"],
};

/** « 1 lettre sera prête, 4 auront encore des trous. » */
function outcomeDetail(rows: FeuVertRow[], solved: LettreBlocker["cause"]) {
  const rest = rows.map((r) => lettreBlockers(r).filter((b) => b.cause !== solved));
  const free = rest.filter((causes) => causes.length === 0).length;
  const parts: string[] = [];
  if (free > 0) parts.push(`${free} ${plural(free, "lettre sera prête", "lettres seront prêtes")}`);
  const remaining = new Map<LettreBlocker["cause"], number>();
  for (const causes of rest) if (causes[0]) remaining.set(causes[0].cause, (remaining.get(causes[0].cause) ?? 0) + 1);
  for (const [cause, count] of remaining) parts.push(`${count} ${plural(count, STILL[cause][0], STILL[cause][1])}`);
  const text = parts.join(", ");
  return { detail: `${text.charAt(0).toUpperCase()}${text.slice(1)}.`, unblocked: free };
}

function draftLabel(row: FeuVertRow, companies: Map<string, FeuVertCompany>) {
  if (row.title?.trim()) return row.title.trim();
  const name = shortCompanyName(companies.get(row.company_id)?.name ?? "l'entreprise");
  return `${row.kind === "offre" ? "Offre" : "Prise de contact"} ${ofName(name)}`;
}

/**
 * Gestes qui rendent le plus de lettres prêtes : tri par unblocked, puis par touched, décroissants ; l'information sur
 * l'envoi direct (rien ne bloque : les brouillons partent par la messagerie) toujours en dernier. fiche : trous de fiche et
 * lettres concernées (day_counts.profile_holes et profile_holes_drafts), dits par « Remplir la feuille » ; fiche.entreprise :
 * l'entreprise du choix, dont ces nombres sont les trous, et la ligne mène à sa seule feuille (qui dit les mêmes). Une ligne
 * peut porter le titre court du chantier (title), repris dans les liens.
 */
export function feuVert(
  rows: FeuVertRow[],
  companies: FeuVertCompany[],
  withMail: ReadonlySet<string>,
  fiche?: { trous: number; lettres: number; entreprise?: { id: string; short: string } | null },
): FeuVertItem[] {
  const byId = new Map(companies.map((c) => [c.id, c]));
  const waiting = rows.filter((r) => !r.letter_ready);
  const items: FeuVertItem[] = [];
  const has = (row: FeuVertRow, cause: LettreBlocker["cause"]) => lettreBlockers(row).some((b) => b.cause === cause);
  // Une lettre dont la fenêtre a fermé ou qu'un message commun couvre ne se complète pas : elle s'écarte.
  const fixable = waiting.filter((r) => !has(r, "fenetre") && !has(r, "message_commun"));

  // Feuille des entreprises : ses 4 champs sont les trous de fiche des lettres déjà écrites.
  const sheetGaps = [...new Set(fixable.map((r) => r.company_id))].flatMap((id) => {
    const company = byId.get(id);
    return company ? manquesFiche(company) : [];
  });
  if (sheetGaps.length > 0) {
    const order: ManqueFiche[] = ["signataire", "telephone", "email", "localite"];
    const gaps = order.filter((m) => sheetGaps.includes(m));
    // Avec une entreprise, la feuille entière compterait les trous de toutes : celle de l'entreprise garde le même nombre.
    const seule = fiche?.entreprise ?? null;
    items.push({
      key: "feuille",
      title: seule ? `Remplir la feuille ${ofName(seule.short)}` : "Remplir la feuille des entreprises",
      detail: fiche && fiche.trous > 0 ? phraseFeuille(fiche.trous, fiche.lettres) : `Il manque ${manquesTexte(gaps)}${NBSP}: vos lettres auraient des trous.`,
      touched: fiche?.lettres ?? 0,
      // La feuille préremplit les trous de fiche, elle ne les remplit pas : aucune lettre n'est prête de ce seul geste.
      unblocked: 0,
      links: [{ label: "Remplir la feuille", href: feuilleHref(seule?.id) }],
    });
  }

  const recipients = fixable.filter((r) => has(r, "destinataire"));
  if (recipients.length > 0) {
    const { detail, unblocked } = outcomeDetail(recipients, "destinataire");
    items.push({
      key: "destinataires",
      title: `Saisir ${recipients.length} ${plural(recipients.length, "destinataire", "destinataires")}`,
      detail,
      touched: recipients.length,
      unblocked,
      links: recipients.map((r) => ({ label: draftLabel(r, byId), href: draftHref(r, "destinataire") })),
    });
  }

  const texts = fixable.filter((r) => has(r, "texte"));
  if (texts.length > 0) {
    const { detail, unblocked } = outcomeDetail(texts, "texte");
    const allHoles = texts.every((r) => trousQuiRetiennent(r) > 0);
    const n = texts.length;
    items.push({
      key: "trous",
      title: allHoles
        ? n > 1 ? `Remplir les trous de ${n} lettres` : "Remplir les trous d'une lettre"
        : n > 1 ? `Compléter le texte de ${n} lettres` : "Compléter le texte d'une lettre",
      detail,
      touched: n,
      unblocked,
      links: texts.map((r) => ({ label: draftLabel(r, byId), href: trousQuiRetiennent(r) > 0 ? trousHref(r) : draftHref(r, "texte") })),
    });
  }

  // Renseignements du soumissionnaire du Word : hors de la feuille (7 sur 11), dans la fiche de chaque entreprise.
  const word = fixable.filter((r) => has(r, "fiche"));
  if (word.length > 0) {
    const { detail, unblocked } = outcomeDetail(word, "fiche");
    const ids = [...new Set(word.map((r) => r.company_id))].filter((id) => byId.has(id));
    const only = ids.length === 1 ? byId.get(ids[0]) : undefined;
    items.push({
      key: "word",
      title: only ? `Compléter la fiche ${ofName(shortCompanyName(only.name))} pour le Word` : `Compléter ${ids.length} fiches pour le Word`,
      detail,
      touched: word.length,
      unblocked,
      links: ids.map((id) => ({ label: `Compléter la fiche ${ofName(shortCompanyName(byId.get(id)!.name))}`, href: ficheHref(id) })),
    });
  }

  const common = waiting.filter((r) => has(r, "message_commun") && !has(r, "fenetre"));
  if (common.length > 0) {
    items.push({
      key: "messages-communs",
      title: `Écarter ${common.length} ${plural(common.length, "brouillon déjà couvert", "brouillons déjà couverts")} par un message commun`,
      detail: "Le message commun part pour toutes les entreprises du chantier.",
      touched: common.length,
      unblocked: 0,
      links: common.map((r) => ({ label: draftLabel(r, byId), href: `#brouillon-${r.draft_id}` })),
    });
  }

  const closed = waiting.filter((r) => has(r, "fenetre"));
  if (closed.length > 0) {
    items.push({
      key: "fenetres",
      title: `Écarter ${closed.length} ${plural(closed.length, "brouillon dont la fenêtre a fermé", "brouillons dont la fenêtre a fermé")}`,
      detail: closed.length > 1 ? "Ils ne peuvent plus partir." : "Il ne peut plus partir.",
      touched: closed.length,
      unblocked: 0,
      links: closed.map((r) => ({ label: draftLabel(r, byId), href: `#brouillon-${r.draft_id}` })),
    });
  }

  items.sort((a, b) => b.unblocked - a.unblocked || b.touched - a.touched);

  // Envoi direct non réglé : ce qui peut partir par e-mail (questions d'une offre, lettre d'une prise de contact) passe par la
  // messagerie du patron. Information, en dernier. Une lettre par la poste ou par téléphone ne part jamais par e-mail.
  const ready = rows.filter((r) => r.sendable && !withMail.has(r.company_id) && (!r.canal || r.canal === "email"));
  const mailless = [...new Set(ready.map((r) => r.company_id))].flatMap((id) => {
    const company = byId.get(id);
    return company ? [company] : [];
  });
  if (mailless.length > 0) {
    const names = mailless.map((c) => shortCompanyName(c.name));
    items.push({
      key: "envoi-direct",
      title: `Envoi direct non réglé pour ${joinFr(names)}`,
      detail: "Vos brouillons partent depuis votre messagerie.",
      touched: ready.length,
      unblocked: 0,
      links: mailless.map((c) => ({ label: `Régler l'envoi ${ofName(shortCompanyName(c.name))}`, href: `/entreprises/${c.id}#envoi` })),
    });
  }
  return items;
}
