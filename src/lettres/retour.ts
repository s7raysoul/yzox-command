// La flèche de retour ramène d'où l'on vient (lot 4, étape 4, G12), module pur : un écran ouvert depuis un autre reçoit
// « ?retour=<chemin> » ; seul un chemin de l'application est accepté (jamais une autre adresse).

/** Le chemin de retour s'il est sûr (« /chantiers/… », sans « // » ni « \ ») ; null sinon. */
export function retourSur(valeur: string | string[] | undefined | null): string | null {
  const v = Array.isArray(valeur) ? valeur[0] : valeur;
  if (typeof v !== "string" || !v.startsWith("/") || v.startsWith("//") || v.includes("\\") || v.length > 300) return null;
  return /^\/(chantiers|lettres-a-imprimer|lettres-et-offres|carte-entreprise|entreprises)(\/|\?|$)/.test(v) ? v : null;
}

/** Le nom de l'écran de retour, pour la flèche (« la lettre », « l'offre »). */
export function nomRetour(chemin: string): string {
  if (/^\/chantiers\/[^/]+\/lettre\//.test(chemin)) return "la lettre";
  if (/^\/chantiers\/[^/]+\/offre\//.test(chemin)) return "l'offre";
  if (chemin.startsWith("/chantiers/")) return "le chantier";
  if (chemin.startsWith("/lettres-a-imprimer")) return "les lettres à imprimer";
  if (chemin.startsWith("/lettres-et-offres")) return "la liste";
  if (chemin.startsWith("/carte-entreprise")) return "la carte";
  return "la page d'avant";
}

/** Ajoute « retour=<chemin> » à un lien. */
export function avecRetour(href: string, retour: string): string {
  return `${href}${href.includes("?") ? "&" : "?"}retour=${encodeURIComponent(retour)}`;
}

/**
 * Une ligne ouverte depuis « Vos lettres et offres » (cheminListe : la liste entière ou une famille) : son rond retour y
 * ramène. La lettre et l'offre lisent « retour » ; la page d'un devis lit « depuis » (retourDuDevis), qui reçoit ce chemin à la
 * place de « accueil ». Les autres liens (les lettres à imprimer) ne changent pas.
 */
export function lienDepuisLaListe(lien: string, cheminListe: string): string {
  if (lien.startsWith("/chantiers/devis/")) {
    const [chemin, recherche = ""] = lien.split("?");
    const params = new URLSearchParams(recherche);
    params.set("depuis", cheminListe);
    return `${chemin}?${params.toString()}`;
  }
  if (lien.startsWith("/chantiers/")) return avecRetour(lien, cheminListe);
  return lien;
}

/** Le rond retour d'une famille de « Vos lettres et offres » : la liste entière si l'on en vient (depuis=liste), sinon Aujourd'hui. */
export function retourDeLaFamille(depuis: string | string[] | undefined | null): { href: string; label: string } {
  const d = Array.isArray(depuis) ? depuis[0] : depuis;
  return d === "liste" ? { href: "/lettres-et-offres", label: "Vos lettres et offres" } : { href: "/", label: "Aujourd'hui" };
}

/**
 * Les boutons d'une liste vide (« Lettres à imprimer » après « Oui, postée », étape 14) : revenir d'où l'on vient (le
 * chantier, la lettre), et l'accueil quand on ne venait pas de là.
 */
export function boutonsListeVide(retour: { href: string; label: string }): { href: string; texte: string; principal: boolean }[] {
  const accueil = { href: "/", texte: "Revenir à Aujourd'hui", principal: retour.href === "/" };
  if (retour.href === "/") return [accueil];
  // Venu d'une lettre : son chantier d'abord (la lettre postée y est suivie), puis la lettre.
  const chantier = /^\/chantiers\/([^/?]+)\/lettre\//.exec(retour.href)?.[1];
  return [
    ...(chantier ? [{ href: `/chantiers/${chantier}`, texte: "Revenir au chantier", principal: true }] : []),
    { href: retour.href, texte: `Revenir à ${retour.label}`, principal: !chantier },
    accueil,
  ];
}
