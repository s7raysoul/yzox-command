import { longWeekday } from "@/today/rules";

// « Prévenir le client » du début des travaux (ancienne page « Chantier signé », reprise telle quelle) : un e-mail PRÊT dans
// la messagerie du patron (lien mailto:), qu'il relit et envoie lui-même depuis sa propre boîte, ou pas. L'application
// n'envoie rien, ne note rien après, et ne signe pas à sa place : la signature est le signataire de l'entreprise, sinon son
// nom. Le texte est celui de l'ancienne page, mot pour mot (testé).

export type DebutDesTravaux = {
  /** Le titre de l'affaire : le titre accepté du devis, sinon son titre, sinon le chantier (comme l'ancienne page). */
  titre: string;
  /** AAAA-MM-JJ. */
  debut: string;
  /** Le jour d'aujourd'hui (AAAA-MM-JJ, heure suisse) : l'année n'est écrite que si elle change. */
  aujourdhui: string;
  entreprise: { name: string; signatory_name: string | null };
};

export function emailDebutDesTravaux(d: DebutDesTravaux): { objet: string; message: string } {
  const signer = d.entreprise.signatory_name?.trim() || d.entreprise.name;
  const jour = longWeekday(d.debut, d.aujourdhui);
  return {
    objet: `Début des travaux : ${d.titre}`,
    message: `Bonjour,\n\nNous prévoyons de commencer les travaux (${d.titre}) le ${jour}. Nous vous recontactons quelques jours avant pour l'organisation.\n\nMeilleures salutations\n${signer}`,
  };
}

/**
 * L'adresse à mettre dans le lien : une seule adresse simple (lettres, chiffres, « . _ % + - », un « @ », un domaine), sinon
 * rien (le patron la tape). Rien qui puisse ajouter un destinataire ou un champ au lien (« & », « ? », « , », espaces).
 */
export function adresseDuLien(email: string | null | undefined): string {
  const a = (email ?? "").trim();
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(a) && a.length <= 254 ? a : "";
}

/** Le lien « Prévenir le client » : la messagerie du patron s'ouvre avec l'e-mail prêt (adresse vide si on ne la connaît pas). */
export function lienPrevenirLeClient(email: string | null, d: DebutDesTravaux): string {
  const { objet, message } = emailDebutDesTravaux(d);
  // Encodée selon le lien mailto: (RFC 6068) : l'adresse retenue n'a que des caractères permis, sauf « % », encodé.
  return `mailto:${adresseDuLien(email).replace(/%/g, "%25")}?subject=${encodeURIComponent(objet)}&body=${encodeURIComponent(message)}`;
}
