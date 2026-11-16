import { formatCount } from "@/estimates/numbers";

// Textes des outils (lot 7b), module pur : les phrases qui comptent quelque chose, écrites une fois et testées. Chaque nombre
// passé ici vient de la lecture qui donne aussi la liste montrée (règle de la maison).

/** « 1 bureau », « 416 bureaux » (formatCount : « 1 024 »). */
export function compte(n: number, un: string, plusieurs: string): string {
  return `${formatCount(n)} ${n > 1 ? plusieurs : un}`;
}

/** Nom de domaine d'un site (sans « https:// » ni « www. ») ; l'adresse telle quelle si elle ne se lit pas. */
export function domaine(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Un site web sûr à ouvrir (http ou https), sinon null. */
export function siteSur(url: string | null | undefined): string | null {
  return url && /^https?:\/\//i.test(url) ? url : null;
}

/**
 * Phrase sous le titre des Architectes. total : bureaux de la lecture (avec la recherche) ; avecEmail : ceux d'entre eux qui ont
 * un e-mail (même lecture, même recherche).
 */
export function phraseArchitectes(total: number, avecEmail: number, recherche: string): string {
  if (recherche) return total === 0 ? `Aucun bureau pour « ${recherche} ».` : `${compte(total, "bureau", "bureaux")} pour « ${recherche} », ${formatCount(avecEmail)} avec e-mail.`;
  if (total === 0) return "Aucun bureau pour l'instant.";
  return `${compte(total, "bureau", "bureaux")}, dont ${formatCount(avecEmail)} avec e-mail.`;
}

/**
 * Sous le nom d'un bureau : sa localité, et son e-mail quand on le connaît. L'e-mail manque pour presque tous les bureaux : le
 * redire sur chaque ligne noierait les rares qui l'ont (le total « dont 2 avec e-mail » est dit en tête). null : rien à dire.
 */
export function ligneArchitecte(localite: string | null, email: string | null): string | null {
  return [localite, email].filter(Boolean).join(", ") || null;
}

/** « Les 200 premiers sur 416 » quand la liste est coupée ; null sinon. */
export function phraseCoupee(montres: number, total: number, quoi: string): string | null {
  return total > montres ? `Les ${formatCount(montres)} premiers ${quoi} sur ${formatCount(total)}. Cherchez un nom pour trouver les autres.` : null;
}

/** Initiales d'une personne (« Marie-Claire Dubois » → « MD ») pour la pastille ronde ; « ? » sans nom. */
export function initiales(nom: string): string {
  const mots = nom
    .trim()
    .split(/\s+/)
    .filter((m) => /\p{L}/u.test(m));
  if (mots.length === 0) return "?";
  const premiere = (m: string) => [...m.replace(/^[^\p{L}]+/u, "")][0]?.toUpperCase() ?? "";
  return mots.length === 1 ? premiere(mots[0]) : `${premiere(mots[0])}${premiere(mots[mots.length - 1])}`;
}

/**
 * Sous « Ses chantiers » d'un architecte : le total (la liste) et, dit comme tel, combien étaient pour vos métiers ces trois
 * derniers mois (architect_overview.relevant_90d) : un seul nombre par sujet, chacun nommé.
 */
export function phraseChantiersArchitecte(total: number, pourVosMetiers: number): string | null {
  if (total <= 0) return null;
  const tout = compte(total, "chantier", "chantiers");
  if (pourVosMetiers <= 0) return `${tout}, aucun pour vos métiers ces trois derniers mois.`;
  return `${tout}, dont ${formatCount(pourVosMetiers)} pour vos métiers ces trois derniers mois.`;
}

/** Sous une lettre ou une offre envoyée : quoi, pour quelle entreprise, quand, et à quelle adresse elle est partie. */
export function ligneEnvoi(sorte: "offre" | "lettre", entreprise: string | null | undefined, envoyeeLe: string | null, adresse: string | null | undefined): string {
  const quoi = sorte === "offre" ? "Offre" : "Lettre";
  return [quoi, entreprise, envoyeeLe && `envoyée le ${envoyeeLe}`, adresse && `à ${adresse}`].filter(Boolean).join(", ");
}
