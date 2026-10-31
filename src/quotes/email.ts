import { formatAmount } from "@/estimates/numbers";
import type { Tables } from "@/lib/database.types";
import { signatureBlock } from "@/offers/emails";

// E-mail proposé pour l'envoi d'un devis sur plans ; l'utilisateur le relit et le modifie avant l'envoi.

type Company = Parameters<typeof signatureBlock>[0];

/** Objet et message par défaut, signés comme les autres e-mails de l'entreprise ; montant TTC du devis enregistré. */
export function quoteEmail(quote: Pick<Tables<"quotes">, "number" | "title">, company: Company, totals: { gross: number }) {
  return {
    subject: `Devis n° ${quote.number} – ${quote.title}`.slice(0, 200),
    body:
      `Bonjour,\n\nVeuillez trouver ci-joint notre devis n° ${quote.number} pour ${quote.title}, d'un montant de CHF ${formatAmount(totals.gross)} TTC.\n\n` +
      `Nous restons à votre disposition pour tout renseignement.\n\nMeilleures salutations\n\n${signatureBlock(company)}`,
  };
}
