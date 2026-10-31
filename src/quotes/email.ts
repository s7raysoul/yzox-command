import { formatAmount } from "@/estimates/numbers";
import type { Tables } from "@/lib/database.types";
import { signatureBlock } from "@/offers/emails";

// E-mail proposé pour l'envoi d'un devis sur plans ; l'utilisateur le relit et le modifie avant l'envoi.

type Company = Parameters<typeof signatureBlock>[0];

/**
 * Repère du lien d'acceptation dans le message : le jeton n'existe qu'au moment de l'envoi (un nouveau à chaque envoi),
 * le serveur remplace alors ce repère par le lien personnel du client. L'équipe ne voit jamais le lien lui-même.
 */
export const ACCEPT_LINK_MARKER = "[lien d'acceptation]";

/** Objet et message par défaut, signés comme les autres e-mails de l'entreprise ; montant TTC du devis enregistré, lien d'acceptation. */
export function quoteEmail(quote: Pick<Tables<"quotes">, "number" | "title">, company: Company, totals: { gross: number }) {
  return {
    subject: `Devis n° ${quote.number} – ${quote.title}`.slice(0, 200),
    body:
      `Bonjour,\n\nVeuillez trouver ci-joint notre devis n° ${quote.number} pour ${quote.title}, d'un montant de CHF ${formatAmount(totals.gross)} TTC.\n\n` +
      `Pour accepter ce devis en ligne : ${ACCEPT_LINK_MARKER}\n\n` +
      `Nous restons à votre disposition pour tout renseignement.\n\nMeilleures salutations\n\n${signatureBlock(company)}`,
  };
}
