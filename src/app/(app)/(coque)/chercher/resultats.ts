import type { Famille, ResultatRecherche } from "@/chantiers/lecture";

// Chercher (lot 7a) : ce que l'écran fait des résultats de la recherche générale (recherche_generale, src/chantiers/lecture.ts).
// Module pur : les textes, les liens et ce qu'on dit quand une famille est pleine. Aucun nombre n'est calculé ici : l'écran ne
// montre que les lignes rendues par la lecture (jamais un total qu'elle ne donne pas).

/** Résultats par famille au premier passage, puis avec « Voir plus de résultats » (la base en rend 20 au plus). */
export const LIMITE = 6;
export const LIMITE_PLUS = 20;

/** Le texte cherché, lu dans l'adresse : une seule valeur, sans espaces de trop, 100 caractères au plus (comme la base). */
export function texteCherche(valeur: string | string[] | undefined): string {
  const brut = Array.isArray(valeur) ? valeur[0] : valeur;
  return (brut ?? "").slice(0, 100).replace(/\s+/g, " ").trim();
}

/**
 * L'adresse de l'écran pour un texte (vide : l'écran des outils) ; plus : la seconde lecture, plus longue ; canton : les
 * chantiers de ce canton seulement (une commune trouvée par la recherche rapide : Cressier NE n'est pas Cressier FR).
 */
export function adresseChercher(texte: string, plus = false, canton: string | null = null): string {
  const q = texte.replace(/\s+/g, " ").trim();
  if (!q) return "/chercher";
  const params = new URLSearchParams({ q });
  if (canton) params.set("canton", canton);
  if (plus) params.set("plus", "1");
  return `/chercher?${params.toString()}`;
}

/** Le canton lu dans l'adresse : un des quatre codes connus, sinon rien (jamais deviné). */
export function cantonCherche(valeur: string | string[] | undefined, connus: readonly string[]): string | null {
  const brut = (Array.isArray(valeur) ? valeur[0] : valeur)?.trim().toUpperCase();
  return brut && connus.includes(brut) ? brut : null;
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
    .map((p) => p.trim())
    .filter(Boolean);
  return parties.length > 0 ? parties.join(", ") : null;
}

/** Une famille pleine (autant de lignes que la limite) : il y en a peut-être d'autres, la base ne dit pas combien. */
export function famillePleine(lignes: readonly unknown[], limite: number): boolean {
  return lignes.length >= limite;
}

/** Au moins une famille est pleine au premier passage : l'écran propose d'en voir plus. */
export function proposerPlus(groupes: Record<Famille, readonly unknown[]>, limite: number): boolean {
  return Object.values(groupes).some((lignes) => famillePleine(lignes, limite));
}

/** Aucune ligne dans aucune famille. */
export function rienTrouve(groupes: Record<Famille, readonly unknown[]>): boolean {
  return Object.values(groupes).every((lignes) => lignes.length === 0);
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
      return entrepriseDuDevis ? `/entreprises/${entrepriseDuDevis}/devis/${r.id}` : null;
    case "lettre": {
      if (!r.projectId) return null;
      const entreprise = r.entreprises.length === 1 ? r.entreprises[0] : null;
      if (r.sorte === "offre" && entreprise) return `/chantiers/${r.projectId}/offre/${entreprise}?depuis=recherche`;
      if (r.sorte === "prise_de_contact" && entreprise) return `/chantiers/${r.projectId}/lettre/${entreprise}?depuis=recherche`;
      return `/chantiers/${r.projectId}?depuis=recherche`;
    }
    case "devis":
      return r.entreprises[0] ? `/entreprises/${r.entreprises[0]}/devis/${r.id}` : null;
  }
}

/** Ce que dit la ligne d'une lettre : « Offre », « Lettre », « Message commun ». */
export function sorteLettre(sorte: string | null): string {
  return sorte === "offre" ? "Offre" : sorte === "message_commun" ? "Message commun" : "Lettre";
}

/** Familles qui appartiennent à une entreprise (par la lettre ou le devis) : avec une entreprise choisie, seules les siennes. */
const FAMILLES_D_ENTREPRISE: readonly Famille[] = ["client", "lettre", "devis"];

/**
 * Les résultats pour l'entreprise choisie, chaque famille ramenée à `limite` lignes, et les familles « pleines » (il y en a
 * peut-être d'autres). Avec une entreprise : clients, lettres et devis d'autres entreprises sont retirés (chaque entreprise à
 * part) ; les chantiers restent tous (leur étape dit « Pas pour … »), sauf ceux d'un autre canton quand un canton est demandé. `lue` : la limite demandée à la base ; une famille qui
 * l'a atteinte est pleine, même après le filtre (la base n'a peut-être pas tout rendu). Toutes : rien n'est retiré.
 */
export function garderPour<R extends Pick<ResultatRecherche, "famille" | "entreprises" | "canton">>(
  groupes: Record<Famille, R[]>,
  entreprise: string | null,
  limite: number,
  lue: number,
  canton: string | null = null,
): { groupes: Record<Famille, R[]>; pleines: Set<Famille> } {
  const pleines = new Set<Famille>();
  const sortie = {} as Record<Famille, R[]>;
  for (const f of Object.keys(groupes) as Famille[]) {
    let lignes = entreprise && FAMILLES_D_ENTREPRISE.includes(f) ? groupes[f].filter((r) => r.entreprises.includes(entreprise)) : groupes[f];
    // Un canton demandé (commune de la recherche rapide) : les chantiers de ce canton seulement.
    if (canton && f === "chantier") lignes = lignes.filter((r) => r.canton === canton);
    if (lignes.length > limite || groupes[f].length >= lue) pleines.add(f);
    sortie[f] = lignes.slice(0, limite);
  }
  return { groupes: sortie, pleines };
}

/** L'objet d'une lettre sans sa sorte répétée devant (« Offre – Rénovation du CID » : « Rénovation du CID ») : la ligne grise la dit. */
export function objetLettre(titre: string): string {
  const objet = titre.replace(/^\s*(offre|lettre|message)\s*[–—:-]\s*/i, "").trim();
  return objet ? objet.charAt(0).toUpperCase() + objet.slice(1) : titre;
}

/**
 * Le texte que le champ doit reprendre quand l'adresse change : celui de l'adresse s'il n'est pas le dernier que le champ y a
 * mis (recherche rapide, retour arrière) ; null sinon (l'adresse suit le champ : une frappe plus récente n'est pas écrasée).
 */
export function texteAReprendre(depart: string, envoye: string): string | null {
  return texteCherche(depart) === texteCherche(envoye) ? null : depart;
}

/** Ce qu'une ligne ouvre : son lien et sa flèche ensemble ; sans lien (devis illisible, entreprise inconnue), ni l'un ni l'autre. */
export function ouverture(href: string | null | undefined): { href?: string; fleche: boolean } {
  return href ? { href, fleche: true } : { fleche: false };
}
