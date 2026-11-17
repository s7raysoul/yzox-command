import { hasClientLink } from "./channel";

// « Corriger puis renvoyer » un devis envoyé, pas signé (décision du patron du 17.11.2026, maquette C2a) : avant toute
// correction de ce que voit le client, l'avertissement ; après, le devis repart avec le même numéro et la date du nouvel
// envoi, et l'ancien lien mène à une page qui dit qu'une nouvelle version a été envoyée. Un devis signé reste verrouillé.
// Module pur.

type Envoi = { version: number; sent_at: string | null; sent_version: number | null; sent_channel: string | null; accepted_at: string | null };

/**
 * L'avertissement à donner avant de corriger ce devis, ou null s'il n'y en a pas besoin : la version que le client a reçue
 * est celle de l'écran (déjà corrigée depuis l'envoi : plus rien à dire). Un devis signé est refusé ailleurs (DEVIS_SIGNE).
 */
export function avertissementCorrection(quote: Envoi): string | null {
  if (quote.accepted_at || !quote.sent_at || quote.sent_version !== quote.version) return null;
  return hasClientLink(quote)
    ? "Ce devis est chez le client. Si vous le corrigez, le lien qu'il a reçu ne vaudra plus. Il faudra lui renvoyer le devis corrigé, daté du jour du nouvel envoi."
    : "Ce devis a été remis au client. Si vous le corrigez, il faudra lui remettre le devis corrigé, daté du jour du nouvel envoi.";
}

/** Page de l'ancien lien quand une nouvelle version a été envoyée depuis : titre et phrase, sobres (la page garde son allure). */
export function texteNouvelleVersion(number: string | null, entreprise: string, corrige = true) {
  const devis = number ? `Le devis n° ${number}` : "Ce devis";
  return {
    titre: corrige ? "Une nouvelle version vous a été envoyée" : "Un nouveau lien vous a été envoyé",
    phrase: corrige
      ? `${devis} a été corrigé et vous a été renvoyé : ouvrez le lien du dernier message reçu de ${entreprise}.`
      : `${devis} vous a été renvoyé avec un nouveau lien : ouvrez le lien du dernier message reçu de ${entreprise}.`,
    suite: `Vous ne le trouvez pas ? Demandez-le à ${entreprise} : votre demande lui parvient aussitôt.`,
  };
}
