// La date d'un devis, imprimée sur le PDF et montrée sur l'aperçu (module pur). Une seule règle, accord du patron du
// 17.11.2026 : le jour où il part. Une version déjà partie (par e-mail, par un lien ou remise en main propre) garde le jour
// de son envoi ; une version qui n'est pas encore partie porte la date d'aujourd'hui, celle qu'elle aura si elle part
// maintenant. Jamais la date de création du devis.

type Envoi = { version: number; sent_at: string | null; sent_version: number | null };

/** Date du devis : l'envoi de cette version s'il a eu lieu, sinon `maintenant`. */
export function dateDuDevis(quote: Envoi, maintenant: Date = new Date()): Date {
  return quote.sent_at && quote.sent_version === quote.version ? new Date(quote.sent_at) : maintenant;
}
