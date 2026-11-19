// Une navigation, une seule requête (19.11.2026). Mesuré en ligne, le patron sur son téléphone : trois rendus complets de
// Chantiers partis ensemble, chacun dans son propre processus du serveur (Netlify : une requête par processus), donc six
// lectures lourdes chantiers_page et trois « Par entreprise » en même temps sur la plus petite base ; ces dernières sont
// tombées à 8 secondes. En local, le même tableau se refait en touchant de nouveau l'onglet pendant que la page arrive :
// chaque toucher repart au serveur, et la requête d'avant n'y est jamais arrêtée.
//
// La règle : un toucher sur le lien d'une page est ignoré quand il redemanderait ce qui est déjà en route.
//   1. Le même lien vient d'être touché (ATTENTE_LIEN_MS au plus) et sa page n'est pas encore là (l'adresse n'a pas changé).
//   2. Le lien mène à l'adresse affichée et cette page arrive encore (squelette ou places grises à l'écran), ATTENTE_MAX_MS
//      au plus.
//   3. Le lien mène à l'adresse affichée et vient d'être touché (ATTENTE_MEME_PAGE_MS au plus) : quand on retouche l'onglet
//      d'une page déjà arrivée, Next relit sans montrer ni squelette ni place grise, et rien d'autre ne retiendrait un triple
//      toucher (relecture du 19.11.2026 : trois touchers, trois rendus entiers de Chantiers).
// Dans le doute, le toucher passe : un toucher en double coûte une lecture, un toucher avalé fait croire à une panne. Ainsi :
// un lien vers l'adresse affichée n'est retenu que ce court instant (une page relue identique, un « Réessayer » qui échoue
// encore, se retouchent deux secondes plus tard au plus) ; un lien de fichier ou d'API (téléchargement, PDF, Word, Excel) n'est jamais regardé ; un lien arrêté
// par une question « Quitter la page ? » refusée n'est pas noté (voir une-seule-navigation.tsx).

/** Temps au-delà duquel une page qui arrive encore ne retient plus aucun toucher (la base coupe une lecture à 8 secondes). */
export const ATTENTE_MAX_MS = 20_000;

/**
 * Temps pendant lequel le même lien, déjà touché, est retenu tant que l'adresse n'a pas changé. Court : il ne sert qu'au
 * double toucher d'impatience ; si la page touchée renvoie vers l'adresse déjà affichée (anciennes adresses, src/lib/renvois.ts),
 * l'adresse ne change jamais, et le lien répond de nouveau passé ce délai.
 */
export const ATTENTE_LIEN_MS = 8_000;

/**
 * Temps pendant lequel un lien vers l'adresse affichée, déjà touché, est retenu : le temps d'un double toucher d'impatience,
 * pas plus. L'adresse ne changera pas et l'écran peut revenir identique (une erreur qui se répète) : rien ne dirait à la garde
 * que la relecture est finie, donc elle rend la main vite.
 */
export const ATTENTE_MEME_PAGE_MS = 2_000;

export type EtatNavigation = {
  /** Adresse visée par le lien touché (chemin et recherche, sans #). */
  cible: string;
  /** Adresse affichée (chemin et recherche). */
  adresse: string;
  /** Depuis combien de temps l'adresse affichée l'est. */
  depuisMs: number;
  /** La page affichée arrive encore (squelette, places grises des blocs). */
  pageEnRoute: boolean;
  /** Le dernier lien noté dont la page n'est pas encore là, et depuis quand ; null s'il n'y en a pas. */
  enRoute: { cible: string; depuisMs: number } | null;
};

/** Le toucher redemanderait-il ce qui est déjà en route ? */
export function toucherIgnore(e: EtatNavigation): boolean {
  const attente = e.cible === e.adresse ? ATTENTE_MEME_PAGE_MS : ATTENTE_LIEN_MS;
  if (e.enRoute && e.enRoute.cible === e.cible && e.enRoute.depuisMs < attente) return true;
  return e.cible === e.adresse && e.pageEnRoute && e.depuisMs < ATTENTE_MAX_MS;
}

/**
 * Adresses qui ne sont pas des pages de l'outil : routes d'API (téléchargements Excel, Word, PDF), session, pages et fichiers
 * du client (lien du devis, aperçu), vérification d'une adresse des devis.
 */
const PAS_UNE_PAGE = /^\/(?:api|auth|_next|\.netlify|apercu|devis\/accepter|verification-adresse-devis)(?:\/|$)/i;

/** Un fichier (dernier segment avec une extension : /agenda.ics, /x.pdf, /manifest.webmanifest). */
const FICHIER = /\.[a-z0-9]{1,12}$/i;

/**
 * L'adresse d'un lien vers une page de l'application, comparable à l'adresse affichée (chemin et recherche, sans #) ; null pour
 * tout autre lien, que la garde laisse passer sans le regarder : autre site, ancre de la même page, téléchargement, nouvel
 * onglet, fichier ou route d'API.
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
  if (PAS_UNE_PAGE.test(url.pathname) || FICHIER.test(url.pathname)) return null;
  // Une ancre de la page affichée : le navigateur défile, aucune requête.
  if (url.hash && url.pathname === ici.pathname && url.search === ici.search) return null;
  return `${url.pathname}${url.search}`;
}
