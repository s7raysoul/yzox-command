import { formatAmount } from "@/estimates/numbers";
import type { Tables } from "@/lib/database.types";
import { signatureBlock } from "@/offers/emails";
import { chantierEcrit } from "./chantier-ecrit";

// E-mail proposé pour l'envoi d'un devis sur plans ; l'utilisateur le relit et le modifie avant l'envoi.

type Company = Parameters<typeof signatureBlock>[0];

/**
 * Repère du lien d'acceptation dans le message : le jeton n'existe qu'au moment de l'envoi (un nouveau à chaque envoi),
 * le serveur remplace alors ce repère par le lien personnel du client. L'équipe ne voit jamais le lien lui-même.
 */
export const ACCEPT_LINK_MARKER = "[lien d'acceptation]";

/** Le devis a déjà été envoyé et a changé depuis : le message dit « corrigé » (décision du patron du 17.11.2026, point B). */
export function estUnRenvoiCorrige(q: { sent_at: string | null; sent_version: number | null; version: number }): boolean {
  return q.sent_at !== null && q.sent_version !== null && q.version !== q.sent_version;
}

/**
 * Objet et message par défaut, signés comme les autres e-mails de l'entreprise ; montant TTC du devis enregistré (sans
 * option), lien d'acceptation, et les options à choisir en ligne s'il y en a. Sans chantier indiqué (le titre ne redit que
 * le client), ni l'objet ni le message ne redisent le nom du client comme chantier (point A). `corrige` : renvoi d'un
 * devis déjà envoyé et changé depuis, le message le dit (« notre devis corrigé », point B).
 */
export function quoteEmail(
  quote: Pick<Tables<"quotes">, "number" | "title"> & { client_name?: string | null },
  company: Company,
  totals: { gross: number; options?: number },
  { corrige = false }: { corrige?: boolean } = {},
) {
  const chantier = chantierEcrit(quote.title, quote.client_name);
  const options = totals.options ?? 0;
  const optionsLine =
    options > 0
      ? `Nous vous proposons aussi ${options === 1 ? "une option" : `${options} options`} : vous pouvez ${options === 1 ? "l'ajouter" : "choisir celles qui vous intéressent"} en ligne, le total se met à jour avant votre signature.\n\n`
      : "";
  return {
    subject: (chantier ? `Devis n° ${quote.number} – ${chantier}` : `Devis n° ${quote.number}`).slice(0, 200),
    body:
      `Bonjour,\n\nVeuillez trouver ci-joint notre devis${corrige ? " corrigé" : ""} n° ${quote.number}${chantier ? ` pour ${chantier}` : ""}, d'un montant de CHF ${formatAmount(totals.gross)} TTC` +
      `${options > 0 ? " sans option" : ""}.\n\n` +
      optionsLine +
      `Pour consulter et accepter ce devis en ligne : ${ACCEPT_LINK_MARKER}\n\n` +
      `Nous restons à votre disposition pour tout renseignement.\n\nMeilleures salutations\n\n${signatureBlock(company)}`,
  };
}

/** Ligne du lien dans une relance de devis : remplacée à l'envoi par le lien, s'il permet encore d'accepter le devis. */
export const FOLLOW_UP_LINK_LINE = `Pour consulter et accepter le devis en ligne : ${ACCEPT_LINK_MARKER}`;

/** Ajoute la ligne du lien à une relance rédigée, avant sa dernière ligne (formule de politesse). */
export function withAcceptLinkLine(body: string) {
  const lines = body.trim().split("\n");
  const last = lines.length - 1;
  if (last < 1) return `${body.trim()}\n\n${FOLLOW_UP_LINK_LINE}`;
  return [...lines.slice(0, last), "", FOLLOW_UP_LINK_LINE, "", lines[last]].join("\n").replace(/\n{3,}/g, "\n\n");
}

/** Texte envoyé : le repère devient le lien ; sans lien valable, les lignes qui le contiennent sont retirées. */
export function fillAcceptLink(text: string, url: string | null) {
  if (!text.includes(ACCEPT_LINK_MARKER)) return text;
  if (url) return text.replaceAll(ACCEPT_LINK_MARKER, url);
  return text
    .split("\n")
    .filter((line) => !line.includes(ACCEPT_LINK_MARKER))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
