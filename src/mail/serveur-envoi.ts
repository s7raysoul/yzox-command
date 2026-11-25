import { lookup } from "node:dns/promises";
import { isPrivateAddress, isSafePublicUrl } from "@/architects/safe-url";

// Contrôles des réglages d'envoi d'e-mails d'une entreprise (Réglages, administrateurs), module sans Next. Le serveur d'envoi
// est joint depuis le serveur de l'application : comme pour les pages qu'elle ouvre (src/architects/safe-url.ts), jamais une
// adresse du réseau interne ou de la machine elle-même. Un vrai serveur d'envoi (nom public qui résout vers des adresses
// publiques, comme mail.infomaniak.com) passe tel quel.

/** Un port de serveur : un entier de 1 à 65535. */
export function portValide(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export const SERVEUR_INTERDIT = "Serveur d'envoi refusé : indiquez le nom public du serveur de votre boîte e-mail (par exemple mail.infomaniak.com).";
export const SERVEUR_INTROUVABLE = "Serveur d'envoi introuvable : vérifiez son nom.";

type Resoudre = (hote: string) => Promise<{ address: string }[]>;
const resoudreParDefaut: Resoudre = (hote) => lookup(hote, { all: true });

/**
 * Refus du nom du serveur d'envoi, sinon null : un nom de domaine public (pas d'adresse IP, pas de nom interne ni local), dont
 * toutes les adresses sont publiques après résolution. `resoudre` : remplacé dans les tests (aucune requête DNS).
 */
export async function refusDuServeurDEnvoi(hote: string, resoudre: Resoudre = resoudreParDefaut): Promise<string | null> {
  const nom = hote.trim().toLowerCase().replace(/\.$/, "");
  if (!nom || nom.length > 253 || !/^[a-z0-9.-]+$/.test(nom) || !isSafePublicUrl(`https://${nom}/`)) return SERVEUR_INTERDIT;
  let adresses: { address: string }[];
  try {
    adresses = await resoudre(nom);
  } catch {
    return SERVEUR_INTROUVABLE;
  }
  if (adresses.length === 0) return SERVEUR_INTROUVABLE;
  return adresses.some((a) => isPrivateAddress(a.address)) ? SERVEUR_INTERDIT : null;
}

/**
 * La phrase montrée quand la vérification de la connexion échoue, en mots simples et sans détail du réseau (le détail va au
 * journal du serveur). Les codes sont ceux de nodemailer.
 */
export function phraseDEchecDeConnexion(erreur: unknown): string {
  const code = (erreur as { code?: unknown } | null)?.code;
  const debut = "Enregistré, mais la connexion au serveur d'envoi a échoué";
  if (code === "EAUTH") return `${debut} : l'adresse ou le mot de passe est refusé. Vérifiez-les.`;
  if (code === "ETIMEDOUT" || code === "ECONNECTION" || code === "EDNS") return `${debut} : le serveur ne répond pas. Vérifiez son nom et le port.`;
  if (code === "ETLS" || code === "EREQUIRETLS" || code === "ESOCKET") return `${debut} : la connexion chiffrée n'a pas pu s'établir. Vérifiez le port (465 en général).`;
  return `${debut} : vérifiez le serveur, le port, l'adresse et le mot de passe.`;
}
