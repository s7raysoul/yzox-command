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
