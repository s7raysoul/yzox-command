import { joinFr, ofName, shortCompanyName } from "@/app/(app)/tri/labels";
import { shortDate } from "@/lib/format";

// Brouillons qui peuvent partir (module pur) : la définition reste en SQL (draft_readiness) ; ce module lit ses lignes et
// écrit les phrases d'À valider (causes, ligne « Il manque », feuille « Feu vert »). Il ne recalcule rien.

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
  sendable: boolean;
};

export type DraftBlocker =
  | { cause: "fenetre"; closedOn: string }
  | { cause: "message_commun" }
  | { cause: "destinataire" }
  | { cause: "texte"; placeholders: number; empty: boolean };

type ProfileGap = "signataire" | "téléphone" | "e-mail";

const NBSP = " ";

function plural(count: number, one: string, many: string) {
  return count > 1 ? many : one;
}

/**
 * Causes d'un brouillon, dans cet ordre ; [] s'il peut partir. Une fenêtre fermée ou un message commun passent devant :
 * compléter le brouillon ne le ferait pas partir.
 */
export function draftBlockers(row: ReadinessRow): DraftBlocker[] {
  if (row.sendable) return [];
  const causes: DraftBlocker[] = [];
  if (row.window_closed_on) causes.push({ cause: "fenetre", closedOn: row.window_closed_on });
  if (row.common_message) causes.push({ cause: "message_commun" });
  if (row.missing_recipient) causes.push({ cause: "destinataire" });
  if (row.placeholders > 0 || row.empty_text) causes.push({ cause: "texte", placeholders: row.placeholders, empty: row.empty_text });
  return causes;
}

/** Cause qui range le brouillon dans un groupe de « Bloqués » : la première de draftBlockers. */
export function primaryBlocker(row: ReadinessRow): DraftBlocker | null {
  return draftBlockers(row)[0] ?? null;
}

function draftHref(row: Pick<ReadinessRow, "project_id" | "company_id">, anchor?: "destinataire" | "texte") {
  return `/projets/${row.project_id}/offre/${row.company_id}?depuis=a-valider${anchor ? `#${anchor}` : ""}`;
}

/** Lien vers le champ de la fiche d'entreprise : le signataire est dans « Administratif », téléphone et e-mail dans « Coordonnées ». */
function companyHref(companyId: string, gaps: readonly ProfileGap[]) {
  return `/entreprises/${companyId}#${gaps.includes("signataire") ? "administratif" : "coordonnees"}`;
}

const GAP_WORDS: Record<ProfileGap, string> = { signataire: "le signataire", téléphone: "le téléphone", "e-mail": "l'e-mail" };

function emptyWords(kind: ReadinessRow["kind"]) {
  return kind === "offre" ? "les questions à l'adjudicateur" : "le texte de l'e-mail";
}

/**
 * Ligne « Il manque : … » et son lien vers le champ exact (§ 6.6.3) : « le destinataire », « le signataire, le téléphone et
 * l'e-mail de FS Plâtrerie » (texte à compléter et fiche incomplète), « 2 passages à compléter dans le texte » (fiche
 * complète), « les questions à l'adjudicateur » ; plusieurs causes en une phrase, le lien de la première. Fenêtre fermée :
 * « La fenêtre a fermé le 30 oct. » (texte simple, sans lien à l'écran ; href mène au brouillon) ; message commun : « Un
 * message commun part déjà pour ce chantier. » et le lien du message. null si le brouillon peut partir.
 */
export function missingLine(
  row: ReadinessRow,
  ctx: { projectId: string; companyId: string; companyShort: string; profileGaps: ("signataire" | "téléphone" | "e-mail")[] },
): { text: string; href: string } | null {
  const causes = draftBlockers(row);
  const first = causes[0];
  if (!first) return null;
  const target = { project_id: ctx.projectId, company_id: ctx.companyId };
  if (first.cause === "fenetre") {
    // « 30 oct. » finit déjà par un point.
    const day = shortDate(first.closedOn) ?? first.closedOn;
    return { text: `La fenêtre a fermé le ${day}${day.endsWith(".") ? "" : "."}`, href: draftHref(target) };
  }
  if (first.cause === "message_commun") {
    return { text: "Un message commun part déjà pour ce chantier.", href: `/projets/${ctx.projectId}/contact?depuis=a-valider` };
  }

  // Destinataire, puis texte vide, puis passages à compléter : « de FS Plâtrerie » suit les manques de la fiche, toujours
  // en fin de phrase. Le lien est celui de la première cause.
  const parts: string[] = [];
  const links: string[] = [];
  let gapsUsed = false;
  if (row.missing_recipient) {
    parts.push("le destinataire");
    links.push(draftHref(target, "destinataire"));
  }
  if (row.empty_text) {
    parts.push(emptyWords(row.kind));
    links.push(draftHref(target, "texte"));
  }
  if (row.placeholders > 0 && ctx.profileGaps.length > 0) {
    // Les « [à compléter] » viennent de la fiche quand elle a des manques : c'est elle qu'il faut compléter d'abord.
    parts.push(...ctx.profileGaps.map((gap) => GAP_WORDS[gap]));
    links.push(companyHref(ctx.companyId, ctx.profileGaps));
    gapsUsed = true;
  } else if (row.placeholders > 0) {
    parts.push(`${row.placeholders} ${plural(row.placeholders, "passage", "passages")} à compléter dans le texte`);
    links.push(draftHref(target, "texte"));
  }
  if (parts.length === 0) return null;
  return { text: `Il manque${NBSP}: ${joinFr(parts)}${gapsUsed ? ` ${ofName(ctx.companyShort)}` : ""}`, href: links[0] };
}

/** touched : brouillons concernés par ce geste ; unblocked : brouillons qui pourront partir si ce seul geste est fait (les
 *  autres causes de chaque brouillon comptées). « Saisir 5 destinataires » : touched 5, unblocked 1 (4 ont aussi des « [à compléter] »). */
export type FeuVertItem = { key: string; title: string; detail: string; touched: number; unblocked: number; links: { label: string; href: string }[] };

type FeuVertRow = ReadinessRow & { title?: string };

type FeuVertCompany = { id: string; name: string; signatory_name: string | null; phone: string | null; email: string | null };

/** Manques de la fiche d'une entreprise qui mettent des « [à compléter] » dans les textes. */
function profileGaps(company: FeuVertCompany | undefined): ProfileGap[] {
  if (!company) return [];
  const gaps: ProfileGap[] = [];
  if (!company.signatory_name?.trim()) gaps.push("signataire");
  if (!company.phone?.trim()) gaps.push("téléphone");
  if (!company.email?.trim()) gaps.push("e-mail");
  return gaps;
}

/** Ce qui retiendra encore un brouillon une fois ce geste fait (première cause restante). */
const STILL: Record<DraftBlocker["cause"], [string, string]> = {
  fenetre: ["aura sa fenêtre fermée", "auront leur fenêtre fermée"],
  message_commun: ["restera couvert par un message commun", "resteront couverts par un message commun"],
  destinataire: ["attendra encore son destinataire", "attendront encore leur destinataire"],
  texte: ["aura encore du texte à compléter", "auront encore du texte à compléter"],
};

/** « 1 brouillon pourra partir, 4 auront encore du texte à compléter. » */
function outcomeDetail(rows: FeuVertRow[], solved: DraftBlocker["cause"]) {
  const rest = rows.map((r) => draftBlockers(r).filter((b) => b.cause !== solved));
  const free = rest.filter((causes) => causes.length === 0).length;
  const parts: string[] = [];
  if (free > 0) parts.push(`${free} ${plural(free, "brouillon pourra partir", "brouillons pourront partir")}`);
  const remaining = new Map<DraftBlocker["cause"], number>();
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
 * Réglages et gestes qui débloquent le plus de brouillons : tri par unblocked, puis par touched, décroissants (§ 6.6.4) ;
 * l'information sur l'envoi direct (rien ne bloque : les brouillons partent par la messagerie) toujours en dernier.
 * Une ligne peut porter le titre court du chantier (title), repris dans les liens.
 */
export function feuVert(
  rows: FeuVertRow[],
  companies: { id: string; name: string; signatory_name: string | null; phone: string | null; email: string | null }[],
  withMail: ReadonlySet<string>,
): FeuVertItem[] {
  const byId = new Map(companies.map((c) => [c.id, c]));
  const blocked = rows.filter((r) => !r.sendable);
  const items: FeuVertItem[] = [];
  const has = (row: FeuVertRow, cause: DraftBlocker["cause"]) => draftBlockers(row).some((b) => b.cause === cause);

  // Fiches incomplètes : leurs manques sont les « [à compléter] » des textes déjà écrits.
  const withPlaceholders = blocked.filter((r) => r.placeholders > 0 && !has(r, "fenetre") && !has(r, "message_commun"));
  const companyIds = [...new Set(withPlaceholders.map((r) => r.company_id))];
  for (const id of companyIds) {
    const company = byId.get(id);
    const gaps = profileGaps(company);
    if (!company || gaps.length === 0) continue;
    const own = withPlaceholders.filter((r) => r.company_id === id);
    const missing = joinFr(gaps.map((gap) => GAP_WORDS[gap]));
    items.push({
      key: `fiche:${id}`,
      title: `Compléter la fiche ${ofName(shortCompanyName(company.name))}`,
      detail: `Il manque ${missing}. Puis remplacez les passages à compléter ${own.length > 1 ? `de ses ${own.length} brouillons` : "de son brouillon"}.`,
      touched: own.length,
      // La fiche complétée ne réécrit pas les textes déjà préparés : aucun brouillon ne part de ce seul geste.
      unblocked: 0,
      links: [{ label: "Ouvrir la fiche", href: companyHref(id, gaps) }],
    });
  }

  // Un brouillon dont la fenêtre a fermé ou qu'un message commun couvre ne se complète pas : il s'écarte.
  const fixable = blocked.filter((r) => !has(r, "fenetre") && !has(r, "message_commun"));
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
    items.push({
      key: "textes",
      title: texts.length > 1 ? `Compléter le texte de ${texts.length} brouillons` : "Compléter le texte d'un brouillon",
      detail,
      touched: texts.length,
      unblocked,
      links: texts.map((r) => ({ label: draftLabel(r, byId), href: draftHref(r, "texte") })),
    });
  }

  const common = blocked.filter((r) => has(r, "message_commun") && !has(r, "fenetre"));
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

  const closed = blocked.filter((r) => has(r, "fenetre"));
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

  // Envoi direct non réglé : les brouillons qui peuvent partir passent par la messagerie du patron. Information, en dernier.
  const ready = rows.filter((r) => r.sendable && !withMail.has(r.company_id));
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
