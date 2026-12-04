// Les motifs d'une recherche des coordonnées (module pur, la seule liste) : pourquoi un e-mail, un téléphone ou un site
// n'ont pas été gardés. Ils sont écrits au registre (architectes_recherches.motifs, 20261211100000 : 20 codes au plus, sans
// « @ » ni sept chiffres de suite) et dits en clair dans les Réglages, à côté de chaque recherche sans résultat. Ils servent à
// régler les règles avec les vraies données. Un code s'écrit « sorte:motif » (« email:nom_absent », « telephone:fax »,
// « site:non_verifie », « service:echec »).

export type Sorte = "email" | "telephone" | "site" | "service";

/** Chaque motif, avec sa phrase (sans la sorte). */
export const MOTIFS = {
  // Ce que la recherche a rendu (l'IA payante, ou la session de travail : src/architects/session.ts). Les codes gardent
  // « modele » (ils sont au registre) ; les phrases valent pour les deux.
  modele_rien_rendu: "la recherche n'a rien trouvé",
  invalide: "ce que la recherche a rendu n'est pas valable (adresse mal formée, numéro qui n'est pas suisse)",
  confiance_faible: "la recherche elle-même n'en était pas sûre",
  type_autre: "selon la recherche, la page n'est ni le site du bureau ni un annuaire professionnel",
  privee: "elle semble privée (fiche qui n'est pas un bureau)",
  adresse_du_bureau: "c'est l'adresse générale du bureau de cette personne (déjà sur la fiche du bureau)",
  mobile_hors_site: "un mobile d'une personne, trouvé ailleurs que sur le site de son bureau",
  // La page source.
  url_invalide: "la page indiquée n'est pas une adresse publique",
  site_interdit: "la page est sur un site interdit (local.ch, search.ch, architectes.ch ou un relais)",
  autre_metier: "la page est le site d'une autre entreprise (promotion, artisan…)",
  page_illisible: "la page n'a pas pu être relue",
  // La vérification sur la page (src/architects/page.ts).
  nom_absent: "le nom de la fiche n'est pas sur la page",
  absente: "elle n'est pas écrite sur la page",
  fax: "c'est un numéro de fax",
  trop_loin: "elle n'est pas juste après le nom de la fiche",
  coupure: "elle est dans une autre entrée de la liste (ou un autre bloc) que le nom",
  autre_entre: "un autre nom ou une autre coordonnée s'intercale entre le nom et elle",
  etiquette_suivant: "elle est l'étiquette du nom qui la suit",
  citation: "le nom n'est cité que dans l'entrée d'un voisin",
  lieu_absent: "la page a plusieurs lieux et la localité de la fiche n'est pas à côté",
  plusieurs_numeros: "le site porte plusieurs numéros et celui-ci n'est ni dans le contact ni près du nom",
  // L'écriture.
  ecrite_entre_temps: "la fiche a reçu une coordonnée (ou la marque « ne plus contacter ») pendant la recherche",
  // Le site.
  non_verifie: "le site rendu n'a pas pu être vérifié (domaine, nom ou localité absents de sa page d'accueil)",
  // Le service.
  echec: "la recherche a échoué (voir l'erreur)",
} as const;

export type Motif = keyof typeof MOTIFS;

const SORTES: Record<Sorte, string> = { email: "E-mail", telephone: "Téléphone", site: "Site", service: "Recherche" };

/** Le code écrit au registre : « email:nom_absent ». */
export function code(sorte: Sorte, motif: Motif): string {
  return `${sorte}:${motif}`;
}

/** La phrase d'un code lu au registre : « E-mail : le nom de la fiche n'est pas sur la page. » ; un code inconnu : tel quel. */
export function phraseDuMotif(c: string): string {
  const [sorte, motif] = c.split(":");
  const phrase = (MOTIFS as Record<string, string>)[motif ?? ""];
  const quoi = SORTES[sorte as Sorte];
  if (!phrase || !quoi) return c;
  return `${quoi} : ${phrase}.`;
}

/** Les codes d'une recherche, sans doublon, 20 au plus (la limite de la base). */
export function motifsAEcrire(codes: readonly string[]): string[] {
  return [...new Set(codes)].slice(0, 20);
}
