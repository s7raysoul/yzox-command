// Une navigation, une seule requête (19.11.2026). Mesuré en ligne, le patron sur son téléphone : trois rendus complets de
// Chantiers partis ensemble, chacun dans son propre processus du serveur (Netlify : une requête par processus), donc six
// lectures lourdes chantiers_page et trois « Par entreprise » en même temps sur la plus petite base ; ces dernières sont
// tombées à 8 secondes. En local, le même tableau se refait en touchant de nouveau l'onglet pendant que la page arrive :
// chaque toucher repart au serveur, et la requête d'avant n'y est jamais arrêtée.
//
// La règle : un toucher sur un lien est ignoré quand il redemanderait ce qui est déjà en route.
//   1. Le même lien vient d'être touché et sa page n'est pas encore là (l'adresse n'a pas encore changé).
//   2. Le lien mène à l'adresse affichée et cette page arrive encore (squelette ou places grises à l'écran).
// Au-delà de ATTENTE_MAX_MS, le toucher passe toujours : rien ne reste bloqué si une réponse ne vient jamais. Une page arrivée
// en entier se relit au toucher comme avant ; un lien vers une autre adresse passe toujours ; « Réessayer » d'une page en
// échec aussi (rien n'y arrive plus).

/** Temps au-delà duquel un toucher n'est plus jamais ignoré (la base coupe une lecture à 8 secondes). */
export const ATTENTE_MAX_MS = 20_000;

export type EtatNavigation = {
  /** Adresse visée par le lien touché (chemin et recherche, sans #). */
  cible: string;
  /** Adresse affichée (chemin et recherche). */
  adresse: string;
  /** Depuis combien de temps l'adresse affichée l'est. */
  depuisMs: number;
  /** La page affichée arrive encore (squelette, places grises des blocs). */
  pageEnRoute: boolean;
  /** Le dernier lien touché dont la page n'est pas encore là, et depuis quand ; null s'il n'y en a pas. */
  enRoute: { cible: string; depuisMs: number } | null;
};

/** Le toucher redemanderait-il ce qui est déjà en route ? */
export function toucherIgnore(e: EtatNavigation): boolean {
  if (e.enRoute && e.enRoute.cible === e.cible && e.enRoute.depuisMs < ATTENTE_MAX_MS) return true;
  return e.cible === e.adresse && e.pageEnRoute && e.depuisMs < ATTENTE_MAX_MS;
}

/**
 * L'adresse d'un lien de l'application, comparable à l'adresse affichée (chemin et recherche, sans #) ; null pour un lien qui
 * ne demande pas de page au serveur de l'application (autre site, ancre de la même page, téléchargement, nouvel onglet).
 */
export function cibleDuLien(href: string, ici: { origin: string; pathname: string; search: string }, lien: { target?: string | null; download?: boolean } = {}): string | null {
  if (lien.download || (lien.target && lien.target !== "_self")) return null;
  let url: URL;
  try {
    url = new URL(href, `${ici.origin}${ici.pathname}${ici.search}`);
  } catch {
    return null;
  }
  if (url.origin !== ici.origin) return null;
  // Une ancre de la page affichée : le navigateur défile, aucune requête.
  if (url.hash && url.pathname === ici.pathname && url.search === ici.search) return null;
  return `${url.pathname}${url.search}`;
}
