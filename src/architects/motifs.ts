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
  // L'étape sans IA (l'adresse évidente du site, lue par l'application : src/architects/adresse-evidente.ts).
  evident_verifie: "le site a été trouvé par son adresse évidente, sans IA",
  evident_rien: "aucune adresse évidente du site n'a répondu avec le nom et la localité de la fiche",
  evident_a_verifier: "un site a été trouvé d'après le nom, sans la rue de la fiche : proposé, rien n'est écrit",
  devine_a_verifier: "site trouvé d'après le nom du bureau, sans la rue de la fiche",
  autre_domaine: "l'adresse e-mail est sur un autre domaine que le site du bureau",
  assistant: "donnée par l'assistant du patron (réponse collée sur la fiche)",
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

// ——— Les propositions (20261213100000) ———
// Une coordonnée trouvée mais refusée par la vérification n'est plus jetée : elle est proposée sur la fiche (« Trouvé, à
// vérifier »), avec sa page et la raison du doute. Seuls ces motifs-là en font une proposition ; les autres ne se proposent
// JAMAIS : site interdit, adresse invalide, page source illisible comme adresse (url_invalide), coordonnée absente de la page
// (le modèle a pu l'inventer), fax, coordonnée privée, mobile d'une personne hors du site de son bureau, adresse générale du
// bureau pour une personne, site d'une autre entreprise, écrite entre-temps.

/** Les motifs qui font une proposition, et la raison du doute dite à l'équipe (une phrase courte, sans la sorte). */
export const DOUTES: Partial<Record<Motif, string>> = {
  confiance_faible: "la recherche elle-même doutait",
  type_autre: "la page n'est ni le site du bureau ni un annuaire professionnel",
  page_illisible: "l'application n'a pas pu relire la page",
  nom_absent: "le nom de la fiche n'est pas écrit sur la page",
  trop_loin: "le nom de la fiche n'est pas écrit juste à côté",
  coupure: "elle est dans un autre bloc de la page que le nom",
  autre_entre: "un autre nom ou une autre coordonnée est écrit entre le nom et elle",
  etiquette_suivant: "elle semble aller avec le nom qui la suit",
  citation: "le nom de la fiche n'est que cité sur la page d'un autre",
  lieu_absent: "la page parle de plusieurs lieux, et la localité de la fiche n'est pas à côté",
  plusieurs_numeros: "le site porte plusieurs numéros, et celui-ci n'est ni dans le contact ni près du nom",
  non_verifie: "le nom ou la localité de la fiche ne sont pas sur la page d'accueil de ce site",
  autre_domaine: "l'adresse e-mail est sur un autre domaine que le site du bureau",
  devine_a_verifier: "site trouvé d'après le nom du bureau : vérifiez que c'est bien lui",
  assistant: "donné par votre assistant : à vérifier",
};

/** Le motif fait-il une proposition ? (Les règles de vie privée sont appliquées avant : un motif « privee » n'arrive jamais ici.) */
export function estUnDoute(motif: string): motif is Motif {
  return Object.hasOwn(DOUTES, motif);
}

/** La raison du doute en mots simples, avec une majuscule ; un code inconnu : une phrase neutre. */
export function phraseDuDoute(motif: string): string {
  const p = (DOUTES as Record<string, string>)[motif] ?? "l'application n'a pas pu la confirmer";
  return p.charAt(0).toUpperCase() + p.slice(1) + ".";
}
