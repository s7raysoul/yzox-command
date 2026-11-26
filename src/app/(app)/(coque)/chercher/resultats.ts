import type { Famille, ResultatRecherche } from "@/chantiers/lecture";
import { lienDuDevis } from "@/quotes/lien-du-devis";

// Chercher (lot 7a) : ce que l'écran fait des résultats de la recherche générale (recherche_generale avec p_companies,
// src/chantiers/lecture-recherche.ts). Module pur : les textes, les liens, et les nombres que la base rend (le total de chaque
// famille, « 6 sur 57 ») ; aucun n'est calculé ici.

/** Résultats par famille au premier passage, puis avec « Voir plus de résultats » (la base en rend 20 au plus). */
export const LIMITE = 6;
export const LIMITE_PLUS = 20;

/** Le texte cherché, lu dans l'adresse : une seule valeur, sans espaces de trop, 100 caractères au plus (comme la base). */
export function texteCherche(valeur: string | string[] | undefined): string {
  const brut = Array.isArray(valeur) ? valeur[0] : valeur;
  return (brut ?? "").slice(0, 100).replace(/\s+/g, " ").trim();
}

/** L'adresse de l'écran pour un texte (vide : l'écran des outils) ; plus : la seconde lecture, plus longue. */
export function adresseChercher(texte: string, plus = false): string {
  const q = texte.replace(/\s+/g, " ").trim();
  if (!q) return "/chercher";
  const params = new URLSearchParams({ q });
  if (plus) params.set("plus", "1");
  return `/chercher?${params.toString()}`;
}

/** Le même champ sur une autre page (Prix d'achat) : son adresse avec le texte (q), et ce qu'elle garde de son adresse (filtres). */
export function adresseAvecTexte(chemin: string, texte: string, garder: Record<string, string> = {}): string {
  const params = new URLSearchParams();
  const q = texte.replace(/\s+/g, " ").trim();
  if (q) params.set("q", q);
  for (const [cle, valeur] of Object.entries(garder)) if (valeur && cle !== "q") params.set(cle, valeur);
  const s = params.toString();
  return s ? `${chemin}?${s}` : chemin;
}

/** Titres des familles, dans l'ordre où la base les rend. */
export const TITRES: Record<Famille, string> = {
  chantier: "Chantiers",
  architecte: "Architectes",
  client: "Clients",
  lettre: "Lettres et offres",
  devis: "Devis",
};

/** Le détail rendu par la base (« Lausanne · Rue du Lac 4 · 2026-0412 ») écrit comme une phrase : « Lausanne, Rue du Lac 4, 2026-0412 ». */
export function detailEnClair(detail: string | null | undefined): string | null {
  const parties = (detail ?? "")
    .split(" · ")
    // Un nom saisi avec un tiret de trop à la fin (« Kuntzer - ») se lit sans lui, comme le titre d'un client.
    .map((p) => p.trim().replace(/\s*[-–—]$/, ""))
    .filter(Boolean);
  return parties.length > 0 ? parties.join(", ") : null;
}

/**
 * L'adresse d'un chantier lue dans son détail (« Cressier · Rue des Prélards 5E · 124564 » : « Rue des Prélards 5E »), seulement
 * quand le détail a ses trois parties (commune, adresse, n° de dossier) : deux chantiers au même titre se distinguent ainsi.
 * Avec deux parties, la seconde est le n° de dossier, jamais pris pour une adresse.
 */
export function adresseDuDetail(detail: string | null | undefined): string | null {
  const parties = (detail ?? "").split(" · ").map((p) => p.trim());
  return parties.length === 3 && parties[1] ? parties[1] : null;
}

/** Les noms courts d'entreprises connus, dans l'ordre des identifiants ; une entreprise inconnue (inactive) n'est pas devinée. */
export function nomsEntreprises(ids: readonly string[], noms: ReadonlyMap<string, string>): string | null {
  const connus = ids.flatMap((id) => (noms.has(id) ? [noms.get(id)!] : []));
  if (connus.length === 0) return null;
  if (connus.length === 1) return connus[0];
  return `${connus.slice(0, -1).join(", ")} et ${connus.at(-1)}`;
}

/** Devis : « 2026-002, Kuntzer » (numéro et client). */
export function detailDevis(r: Pick<ResultatRecherche, "detail">): string | null {
  return detailEnClair(r.detail);
}

/**
 * Où mène une ligne. Chantier : sa page (retour à la recherche) ; architecte : sa fiche ; client : son dernier devis (l'entreprise
 * de ce devis est lue à part, entrepriseDuDevis) ; lettre ou offre : son écran sur le chantier, ou le chantier pour un message
 * commun ; devis : sa page. null : rien d'assez sûr pour y mener.
 */
export function lienResultat(r: Pick<ResultatRecherche, "famille" | "id" | "projectId" | "sorte" | "entreprises">, entrepriseDuDevis?: string | null): string | null {
  switch (r.famille) {
    case "chantier":
      return `/chantiers/${r.projectId ?? r.id}?depuis=recherche`;
    case "architecte":
      return `/architectes/${r.id}`;
    case "client":
      return entrepriseDuDevis ? lienDuDevis(r.id, "recherche") : null;
    case "lettre": {
      if (!r.projectId) return null;
      const entreprise = r.entreprises.length === 1 ? r.entreprises[0] : null;
      if (r.sorte === "offre" && entreprise) return `/chantiers/${r.projectId}/offre/${entreprise}?depuis=recherche`;
      if (r.sorte === "prise_de_contact" && entreprise) return `/chantiers/${r.projectId}/lettre/${entreprise}?depuis=recherche`;
      return `/chantiers/${r.projectId}?depuis=recherche`;
    }
    case "devis":
      // La page v4 du devis (lot 5), jamais l'ancienne ; son rond retour ramène à la recherche.
      return r.entreprises[0] ? lienDuDevis(r.id, "recherche") : null;
  }
}

/** Ce que dit la ligne d'une lettre : « Offre », « Lettre », « Message commun ». */
export function sorteLettre(sorte: string | null): string {
  return sorte === "offre" ? "Offre" : sorte === "message_commun" ? "Message commun" : "Lettre";
}

/** L'objet d'une lettre sans sa sorte répétée devant (« Offre – Rénovation du CID » : « Rénovation du CID ») : la ligne grise la dit. */
export function objetLettre(titre: string): string {
  const objet = titre.replace(/^\s*(offre|lettre|message)\s*[–—:-]\s*/i, "").trim();
  return objet ? objet.charAt(0).toUpperCase() + objet.slice(1) : titre;
}

/**
 * Ce que le champ sait de l'adresse : le dernier texte de l'adresse qu'il a vu passer, et les frappes qu'il a envoyées et dont
 * la réponse n'est pas encore arrivée (dans l'ordre).
 */
export type SuiviAdresse = { vu: string; enAttente: string[] };

/**
 * Quand l'adresse change (texte « depart »), le champ reprend-il ce texte ? null : rien de neuf (même adresse qu'avant).
 *  - La réponse d'une de ses frappes (même la plus ancienne, arrivée en retard) : jamais ; elle et les frappes d'avant sont
 *    arrivées, les plus récentes attendent encore.
 *  - Une adresse venue d'ailleurs (recherche rapide, retour arrière) : seulement si aucune frappe n'est partie depuis ; sinon la
 *    frappe la plus récente gagne (sa réponse arrive).
 */
export function suivreAdresse(suivi: SuiviAdresse, depart: string): { suivi: SuiviAdresse; reprendre: string | null } | null {
  if (texteCherche(depart) === texteCherche(suivi.vu)) return null;
  const i = suivi.enAttente.findIndex((t) => texteCherche(t) === texteCherche(depart));
  if (i >= 0) return { suivi: { vu: depart, enAttente: suivi.enAttente.slice(i + 1) }, reprendre: null };
  if (suivi.enAttente.length > 0) return { suivi: { vu: depart, enAttente: suivi.enAttente }, reprendre: null };
  return { suivi: { vu: depart, enAttente: [] }, reprendre: depart };
}

/** Une frappe part : elle attend sa réponse, après celles déjà parties. */
export function frappeEnvoyee(suivi: SuiviAdresse, texte: string): SuiviAdresse {
  return { vu: suivi.vu, enAttente: [...suivi.enAttente, texteCherche(texte)] };
}

/** Ce qu'une ligne ouvre : son lien et sa flèche ensemble ; sans lien (devis illisible, entreprise inconnue), ni l'un ni l'autre. */
export function ouverture(href: string | null | undefined): { href?: string; fleche: boolean } {
  return href ? { href, fleche: true } : { fleche: false };
}

/** Le compteur d'une famille : « 6 sur 57 » quand toutes ne sont pas montrées, sinon le nombre. */
export function compteurFamille(montrees: number, total: number): string {
  return total > montrees ? `${montrees} sur ${total}` : String(total);
}

/** Sous une famille coupée : ce qu'il reste, et comment le voir. */
export function resteFamille(montrees: number, total: number, plus: boolean): string {
  const reste = total - montrees;
  const autres = `${reste} ${reste > 1 ? "autres" : "autre"}`;
  return plus ? `Et ${autres} : ajoutez un mot pour préciser.` : `Et ${autres}.`;
}

/** Une famille au moins a plus de résultats que montrés : l'écran propose d'en voir plus. */
export function resteAVoir(groupes: Record<Famille, { lignes: readonly unknown[]; total: number }>): boolean {
  return Object.values(groupes).some((g) => g.total > g.lignes.length);
}

/** Aucune ligne dans aucune famille. */
export function rienTrouve(groupes: Record<Famille, { lignes: readonly unknown[] }>): boolean {
  return Object.values(groupes).every((g) => g.lignes.length === 0);
}

/**
 * La recherche ressemble-t-elle à un numéro de devis (« 2026-001 », son début « 2026-0 », avec ou sans le sigle de
 * l'entreprise : « FSC 2026-001 ») ? Le tiret est exigé : « 2026 » seul peut être un NPA.
 */
export function ressembleAUnNumeroDeDevis(texte: string): boolean {
  return /^(?:[a-z]{1,6}\s*)?20\d{2}-\d{0,4}$/i.test(texte.trim());
}

/**
 * L'ordre d'affichage des familles trouvées : celui de la lecture, sauf pour un numéro de devis, où les devis passent en
 * premier (ils arrivaient sous des chantiers sans rapport). La lecture ne change pas, seulement l'ordre des cartes.
 */
export function ordreDesFamilles<F extends string>(texte: string, familles: readonly F[]): F[] {
  if (!ressembleAUnNumeroDeDevis(texte)) return [...familles];
  return [...familles.filter((f) => f === "devis"), ...familles.filter((f) => f !== "devis")];
}
