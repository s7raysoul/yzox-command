import { formatAmount, formatQuantity } from "@/estimates/numbers";

// Prix d'achat fournisseurs (lot « prix-achat », écrans) : ce que les écrans font des lignes lues dans la base (la fonction
// prix_achat_articles pour la liste, les tables prix_achat_documents et prix_achat_lignes pour la fiche d'un article et les
// factures déposées). Module pur : des mots, des nombres écrits à la suisse, des adresses. Aucun prix n'y est deviné : un prix
// d'achat est un fait lu sur un document, il se montre tel qu'il a été lu.
//
// Jamais mélangé à la bibliothèque de prix (les prix posés de chaque entreprise, price_items) : rien ici ne la lit ni ne l'écrit.

export type Sorte = "factures" | "offres";

/** La sorte lue dans l'adresse : « offres » (prix proposés) seulement si elle est dite, sinon les prix payés. */
export function sorteLue(valeur: string | string[] | undefined): Sorte {
  return (Array.isArray(valeur) ? valeur[0] : valeur) === "offres" ? "offres" : "factures";
}

/** Un texte court lu dans l'adresse : une seule valeur, sans espaces de trop, 100 caractères au plus. */
export function texteLu(valeur: string | string[] | undefined, max = 100): string {
  const brut = Array.isArray(valeur) ? valeur[0] : valeur;
  return (brut ?? "").slice(0, max).replace(/\s+/g, " ").trim();
}

/** L'adresse de la liste : texte cherché, sorte (payés par défaut), fournisseur choisi (sa clé). */
export function adressePrixAchat({ q = "", sorte = "factures", f = "" }: { q?: string; sorte?: Sorte; f?: string } = {}): string {
  const p = new URLSearchParams();
  if (q.trim()) p.set("q", q.trim());
  if (sorte === "offres") p.set("sorte", "offres");
  if (f) p.set("f", f);
  const s = p.toString();
  return s ? `/prix-achat?${s}` : "/prix-achat";
}

/** Ce qui désigne un article, comme la base le regroupe : fournisseur, article (numéro ou désignation), unité, monnaie. */
export type CleArticle = { f: string; a: string; u: string; m: string };

/** L'adresse de la fiche d'un article ; sorte : la liste d'où l'on vient (le retour y mène). */
export function adresseArticle(cle: CleArticle, sorte: Sorte, q = ""): string {
  const p = new URLSearchParams({ f: cle.f, a: cle.a, u: cle.u, m: cle.m });
  if (sorte === "offres") p.set("sorte", "offres");
  if (q.trim()) p.set("q", q.trim());
  return `/prix-achat/article?${p.toString()}`;
}

/** La clé d'un article lue dans l'adresse, ou null si elle est incomplète ou illisible (la page dit alors « introuvable »). */
export function cleArticleLue(params: Record<string, string | string[] | undefined>): CleArticle | null {
  const f = texteLu(params.f, 200);
  const a = (Array.isArray(params.a) ? params.a[0] : params.a ?? "").slice(0, 600);
  const u = texteLu(params.u, 20);
  const m = texteLu(params.m, 3);
  if (!f || !/^[nd]:/.test(a) || !/^[A-Z]{3}$/.test(m)) return null;
  return { f, a, u, m };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Mots et nombres.

/** Le nom d'un fournisseur sans sa forme juridique (« Würth AG » : « Würth » ; « Roulin Frères SA » : « Roulin Frères »). */
export function fournisseurCourt(nom: string): string {
  const court = nom
    .replace(/\s*\([^)]*\)\s*$/, "")
    .replace(/[\s,]+(SA|AG|S\.A\.|Sàrl|SARL|Sarl|GmbH|Ltd|Limited|Company Limited|SNC|Gmbh)\.?$/i, "")
    .trim();
  return court || nom.trim();
}

/** Les unités connues : comment dire « le prix pour une » (« la pièce ») et une quantité (« 1 pièce », « 1'200 pièces »). */
const UNITES: { re: RegExp; par: string; un: string; plusieurs: string }[] = [
  { re: /^(p|pc|pce|pces|pièce|pièces|piece|pieces|st|stk|stück|u|un|unité|unite)$/, par: "la pièce", un: "pièce", plusieurs: "pièces" },
  { re: /^(m2|m²|qm)$/, par: "le m²", un: "m²", plusieurs: "m²" },
  { re: /^(m3|m³)$/, par: "le m³", un: "m³", plusieurs: "m³" },
  { re: /^(m|ml|m1|lm|mètre|metre)$/, par: "le mètre", un: "m", plusieurs: "m" },
  { re: /^(kg|kilo)$/, par: "le kilo", un: "kg", plusieurs: "kg" },
  { re: /^(t|to|tonne)$/, par: "la tonne", un: "t", plusieurs: "t" },
  { re: /^(l|lt|litre)$/, par: "le litre", un: "l", plusieurs: "l" },
  { re: /^(h|heure)$/, par: "l'heure", un: "h", plusieurs: "h" },
  { re: /^(j|jour)$/, par: "le jour", un: "jour", plusieurs: "jours" },
  { re: /^(pqt|paq|pq|paquet)$/, par: "le paquet", un: "paquet", plusieurs: "paquets" },
  { re: /^(rl|rouleau)$/, par: "le rouleau", un: "rouleau", plusieurs: "rouleaux" },
  { re: /^(pair|paire|pr)$/, par: "la paire", un: "paire", plusieurs: "paires" },
  { re: /^(car|carton)$/, par: "le carton", un: "carton", plusieurs: "cartons" },
  { re: /^(bnd|botte)$/, par: "la botte", un: "botte", plusieurs: "bottes" },
  { re: /^(fft|ft|forfait|gl)$/, par: "le forfait", un: "forfait", plusieurs: "forfaits" },
  { re: /^(période|periode)$/, par: "la période", un: "période", plusieurs: "périodes" },
  { re: /^(sac)$/, par: "le sac", un: "sac", plusieurs: "sacs" },
];

const uniteConnue = (unite: string) => UNITES.find((u) => u.re.test(unite.trim().toLowerCase())) ?? null;

/** « CHF la pièce », « CHF le m² » ; une unité inconnue se dit telle qu'imprimée (« CHF / BOU ») ; sans unité : « CHF ». */
export function parUnite(unite: string | null | undefined, monnaie = "CHF"): string {
  const u = (unite ?? "").trim();
  if (!u) return monnaie;
  const connue = uniteConnue(u);
  return connue ? `${monnaie} ${connue.par}` : `${monnaie} / ${u}`;
}

/** Une quantité et son unité, en mots : « 1'200 pièces », « 6.474 m³ », « 1 rouleau », « 8.09 t » ; inconnue : telle qu'imprimée. */
export function quantiteEnMots(quantite: number, unite: string | null | undefined): string {
  const q = formatQuantity(quantite);
  const u = (unite ?? "").trim();
  if (!u) return q;
  const connue = uniteConnue(u);
  if (!connue) return `${q} ${u}`;
  return `${q} ${Math.abs(quantite) < 2 ? connue.un : connue.plusieurs}`;
}

/**
 * Un prix d'achat par unité, écrit à la suisse : au centime dès 1 franc (« 723.00 », « 1'342.70 »), jusqu'à 4 décimales en
 * dessous (« 0.0579 » la vis, « 0.935 » le mètre de latte), comme la base le tient. Jamais arrondi à zéro.
 */
export function prixEnClair(prix: number): string {
  if (Math.abs(prix) >= 1) return formatAmount(prix);
  const [ent, dec = ""] = prix.toFixed(4).split(".");
  return `${ent}.${dec.replace(/0+$/, "").padEnd(2, "0")}`;
}

/** Un montant (total d'une facture) : « 1'234.50 ». */
export const montantEnClair = formatAmount;

/** Le type d'un document, en mots, avec sa majuscule (« Facture », « Confirmation de commande »). */
export function typeEnMots(type: string): string {
  switch (type) {
    case "facture":
      return "Facture";
    case "avoir":
      return "Avoir";
    case "offre":
      return "Offre";
    case "confirmation de commande":
      return "Confirmation de commande";
    default:
      return "Document";
  }
}

/** La pastille d'un prix proposé : « Offre », ou « Commande » pour une confirmation de commande (pas encore facturée). */
export function pastilleProposee(type: string | null | undefined): "Offre" | "Commande" {
  return type === "confirmation de commande" ? "Commande" : "Offre";
}

/** Le verbe d'une date de prix : payé le (facture), proposé le (offre), confirmé le (confirmation de commande). */
export function verbeDuPrix(type: string | null | undefined): string {
  return type === "facture" ? "payé le" : type === "confirmation de commande" ? "confirmé le" : "proposé le";
}

// ---------------------------------------------------------------------------------------------------------------------------
// La liste : une ligne par article, et les fournisseurs pour le filtre.

/** Une ligne rendue par prix_achat_articles (les colonnes dont les écrans se servent). */
export type ArticleLu = {
  cle_fournisseur: string;
  cle_article: string;
  cle_unite: string;
  fournisseur: string;
  article: string | null;
  designation: string | null;
  complement: string | null;
  unite: string | null;
  monnaie: string;
  dernier_prix: number;
  dernier_le: string | null;
  dernier_type: string | null;
  dernier_numero: string | null;
  prix_min: number;
  prix_max: number;
  achats: number;
  total: number;
};

export function cleDe(a: Pick<ArticleLu, "cle_fournisseur" | "cle_article" | "cle_unite" | "monnaie">): CleArticle {
  return { f: a.cle_fournisseur, a: a.cle_article, u: a.cle_unite, m: a.monnaie };
}

/** Le titre d'un article : sa désignation ; à défaut son numéro (« Article 0170766120 »). */
export function titreArticle(a: Pick<ArticleLu, "designation" | "article">): string {
  return a.designation?.trim() || (a.article ? `Article ${a.article}` : "Article sans nom");
}

/** Les fournisseurs présents dans la liste, du plus fourni au moins fourni, puis par nom ; chacun avec son nombre d'articles. */
export function fournisseursDe(articles: readonly Pick<ArticleLu, "cle_fournisseur" | "fournisseur">[]): { cle: string; nom: string; n: number }[] {
  const par = new Map<string, { cle: string; nom: string; n: number }>();
  for (const a of articles) {
    const f = par.get(a.cle_fournisseur);
    if (f) f.n += 1;
    else par.set(a.cle_fournisseur, { cle: a.cle_fournisseur, nom: fournisseurCourt(a.fournisseur), n: 1 });
  }
  return [...par.values()].sort((x, y) => y.n - x.n || x.nom.localeCompare(y.nom, "fr"));
}

// ---------------------------------------------------------------------------------------------------------------------------
// La fiche d'un article : ses lignes d'achat, payées et proposées.

export type LigneAchat = {
  id: string;
  rang: number;
  article: string | null;
  designation: string | null;
  complement: string | null;
  quantite: number;
  unite: string | null;
  prix_net_unitaire: number;
  montant: number;
  hors_total: boolean;
  nature: string;
  controle: string;
  explication: string | null;
  document: {
    id: string;
    fournisseur: string;
    type_document: string;
    numero_document: string | null;
    version: string | null;
    date_document: string | null;
    monnaie: string;
    depose_le: string;
  };
};

/** Même règle que prix_achat_articles : unité comparée sans majuscules ni espaces autour. */
export const cleUnite = (unite: string | null | undefined) => (unite ?? "").trim().toLowerCase();

/** Une ligne compte pour un prix payé : facture, article, quantité et prix positifs, hors variantes (prix_achat_articles). */
export function estPayee(l: Pick<LigneAchat, "nature" | "quantite" | "prix_net_unitaire" | "hors_total" | "document">): boolean {
  return l.document.type_document === "facture" && l.nature === "article" && l.quantite > 0 && l.prix_net_unitaire > 0 && !l.hors_total;
}

/** Une ligne compte pour un prix proposé : offre ou confirmation de commande, article, quantité et prix positifs (variantes comprises). */
export function estProposee(l: Pick<LigneAchat, "nature" | "quantite" | "prix_net_unitaire" | "document">): boolean {
  return ["offre", "confirmation de commande"].includes(l.document.type_document) && l.nature === "article" && l.quantite > 0 && l.prix_net_unitaire > 0;
}

/** Le plus récent d'abord : date du document, puis dépôt, puis rang (l'ordre de prix_achat_articles). */
function plusRecentDAbord(x: LigneAchat, y: LigneAchat): number {
  const dx = x.document.date_document ?? "";
  const dy = y.document.date_document ?? "";
  if (dx !== dy) return dx < dy ? 1 : -1;
  if (x.document.depose_le !== y.document.depose_le) return x.document.depose_le < y.document.depose_le ? 1 : -1;
  return y.rang - x.rang;
}

export type Releve = {
  lignes: LigneAchat[];
  dernier: LigneAchat;
  plusBas: number;
  plusHaut: number;
  /** Documents distincts (deux lignes d'une même facture font un achat). */
  achats: number;
  quantite: number;
};

function releve(lignes: LigneAchat[]): Releve | null {
  if (lignes.length === 0) return null;
  const tri = [...lignes].sort(plusRecentDAbord);
  const prix = tri.map((l) => l.prix_net_unitaire);
  return {
    lignes: tri,
    dernier: tri[0],
    plusBas: Math.min(...prix),
    plusHaut: Math.max(...prix),
    achats: new Set(tri.map((l) => l.document.id)).size,
    quantite: tri.reduce((t, l) => t + l.quantite, 0),
  };
}

/**
 * Les lignes d'un article, rangées comme la liste les compte : les prix payés (factures) et les prix proposés (offres,
 * confirmations), chacun avec son dernier prix, le plus bas, le plus haut. Seules les lignes de cette unité (même règle que la
 * base). Un prix proposé ne remplace jamais le dernier prix payé : ce sont deux relevés à part.
 */
export function releverArticle(lignes: readonly LigneAchat[], unite: string): { payes: Releve | null; proposes: Releve | null } {
  const ici = lignes.filter((l) => cleUnite(l.unite) === unite);
  return { payes: releve(ici.filter(estPayee)), proposes: releve(ici.filter(estProposee)) };
}

// ---------------------------------------------------------------------------------------------------------------------------
// Les factures déposées : l'état de chaque document, en mots.

export type DocumentLu = {
  id: string;
  fournisseur: string;
  type_document: string;
  numero_document: string | null;
  version: string | null;
  date_document: string | null;
  monnaie: string;
  total_ht_imprime: number | null;
  somme_des_lignes: number;
  ecart: number | null;
  verdict: string;
  explication: string | null;
  nombre_lignes: number;
  lignes_non_lues: number;
  depose_le: string;
  /**
   * Partie base du dépôt (contrat du 26.11.2026) : les prix comptent (verdict juste, ou lignes mises de côté, ou gardé quand
   * même) ; absents tant que la base n'a pas sa migration (la règle d'avant s'applique alors).
   */
  compte?: boolean | null;
  garde_le?: string | null;
  lignes_de_cote?: LigneDeCote[] | null;
  a_regarder?: boolean | null;
  /** Les deux lectures de l'IA ne s'accordent pas sur la nature du document : ses prix ne comptent qu'après « Garder ». */
  doute?: string | null;
};

/**
 * Une ligne mise de côté à la lecture, telle qu'imprimée : à voir, laissée de côté, ou saisie par le patron ; `montant` : son
 * montant imprimé, quand la lecture l'a lu sans ambiguïté.
 */
export type LigneDeCote = { rang: number; texte: string; raison: string; etat: "a_voir" | "laissee" | "saisie"; montant?: number };

export type EtatDocument = {
  ton: "juste" | "ecart" | "non-lu";
  /** « Lue, total juste », « Total différent », « Pas lue ». */
  titre: string;
  /** Ce qui précise : l'écart et les deux nombres, les lignes mises de côté. */
  detail: string | null;
};

/**
 * Un document à regarder, qui attend un choix du patron. Avec la partie base du dépôt : un total différent (ou rien de lu) qu'il
 * n'a pas gardé quand même (`compte` faux), ou une ligne mise de côté encore à voir ; la colonne `a_regarder` de la base, si
 * elle existe, l'emporte. Sans elle (base d'avant) : un total qui ne tombe pas juste, ou des lignes non lues.
 */
export const aRegarder = (d: Pick<DocumentLu, "verdict" | "lignes_non_lues"> & Partial<Pick<DocumentLu, "compte" | "garde_le" | "lignes_de_cote" | "a_regarder">>) => {
  if (typeof d.a_regarder === "boolean") return d.a_regarder;
  if (typeof d.compte === "boolean") return (!d.compte && !d.garde_le) || (d.lignes_de_cote ?? []).some((l) => l?.etat === "a_voir");
  return d.verdict !== "juste" || d.lignes_non_lues > 0;
};

/**
 * Les gestes sur les lignes mises de côté (« Taper le prix », « Laisser de côté ») sont-ils proposés ? Pas tant qu'un doute
 * sur la nature du document n'est pas levé par « Garder quand même » : il faut d'abord décider si c'est un achat (le garder,
 * ou retirer le document).
 */
export const gestesDesLignesPermis = (d: Partial<Pick<DocumentLu, "doute" | "compte">>) => !(d.doute && !d.compte);

/** Les lignes mises de côté encore à voir. */
export const lignesAVoir = (d: Partial<Pick<DocumentLu, "lignes_de_cote">>) => (d.lignes_de_cote ?? []).filter((l) => l?.etat === "a_voir");

/**
 * La note laissée par la lecture, sans redire ce que l'écran dit déjà : « écart de -0.01 : toutes les lignes sont lues… » se
 * lit « Toutes les lignes sont lues… » (l'écart est dans le titre) ; « lignes non lues : 0996… » se lit « Telle qu'imprimée :
 * 0996… » (la ligne mise de côté, jamais devinée).
 */
export function noteDeLecture(explication: string | null | undefined): string | null {
  const t = (explication ?? "").trim();
  if (!t) return null;
  const sansEcart = t.replace(/^écart de [-+−]?[\d'.,]+\s*(CHF|EUR)?\s*:\s*/i, "");
  const ligne = sansEcart.match(/^lignes? non lues?\s*:\s*([\s\S]+)$/i);
  const phrase = ligne ? `Telle qu'imprimée : ${ligne[1]}` : sansEcart;
  return `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)}${/[.!?]$/.test(phrase) ? "" : "."}`;
}

/** « Lue » ou « Lu » selon le document (une facture, une offre, une confirmation ; un avoir, un document). */
function lu(type: string): string {
  return type === "avoir" || type === "autre" ? "Lu" : "Lue";
}

/** L'état d'un document en mots : jamais un code (juste, écart, non lu). */
export function etatDocument(
  d: Pick<DocumentLu, "type_document" | "verdict" | "total_ht_imprime" | "somme_des_lignes" | "ecart" | "lignes_non_lues" | "monnaie"> & Partial<Pick<DocumentLu, "lignes_de_cote">>,
): EtatDocument {
  // Les lignes de côté gardées avec leur texte (dépôt) : seulement celles encore à voir ; sinon (documents d'avant), le nombre.
  const n = d.lignes_de_cote && d.lignes_de_cote.length > 0 ? lignesAVoir(d).length : d.lignes_non_lues;
  const deCote = n > 0 ? `${n} ligne${n > 1 ? "s" : ""} mise${n > 1 ? "s" : ""} de côté` : null;
  if (d.verdict === "juste") {
    return { ton: "juste", titre: `${lu(d.type_document)}, total juste`, detail: deCote };
  }
  if (d.verdict === "écart" && d.total_ht_imprime !== null) {
    const ecart = d.ecart ?? d.total_ht_imprime - d.somme_des_lignes;
    const phrase = `Les lignes font ${montantEnClair(d.somme_des_lignes)}, le document dit ${montantEnClair(d.total_ht_imprime)}`;
    return {
      ton: "ecart",
      // Le montant et sa monnaie restent ensemble (espace insécable).
      titre: `Total différent de ${montantEnClair(Math.abs(ecart))} ${d.monnaie}`,
      detail: [phrase, deCote].filter(Boolean).join(". ") + ".",
    };
  }
  return { ton: "non-lu", titre: d.type_document === "avoir" ? "Pas lu" : "Pas lue", detail: deCote };
}

/** Le nom d'un document : « Facture 28620361 », « Offre 1234, version 2 », « Avoir » sans numéro. */
export function nomDocument(d: Pick<DocumentLu, "type_document" | "numero_document" | "version">): string {
  const n = d.numero_document ? ` ${d.numero_document}` : "";
  return `${typeEnMots(d.type_document)}${n}${d.version ? `, version ${d.version}` : ""}`;
}

/** Les documents par mois du document (« novembre 2026 »), le plus récent d'abord ; sans date : à la fin. */
export function parMois<T extends Pick<DocumentLu, "date_document">>(docs: readonly T[]): { cle: string; docs: T[] }[] {
  const groupes = new Map<string, T[]>();
  for (const d of docs) {
    const cle = d.date_document ? d.date_document.slice(0, 7) : "";
    groupes.set(cle, [...(groupes.get(cle) ?? []), d]);
  }
  return [...groupes.entries()].sort(([x], [y]) => (x === "" ? 1 : y === "" ? -1 : x < y ? 1 : -1)).map(([cle, docs]) => ({ cle, docs }));
}

/** « 88 documents : 61 factures, 13 offres, 12 confirmations de commande et 2 avoirs. » */
export function phraseDocuments(docs: readonly Pick<DocumentLu, "type_document">[]): string {
  if (docs.length === 0) return "Aucun document déposé pour l'instant.";
  const noms: [string, string, string][] = [
    ["facture", "facture", "factures"],
    ["offre", "offre", "offres"],
    ["confirmation de commande", "confirmation de commande", "confirmations de commande"],
    ["avoir", "avoir", "avoirs"],
    ["autre", "autre document", "autres documents"],
  ];
  const parties = noms.flatMap(([type, un, plusieurs]) => {
    const n = docs.filter((d) => d.type_document === type).length;
    return n > 0 ? [`${n} ${n > 1 ? plusieurs : un}`] : [];
  });
  const liste = parties.length > 1 ? `${parties.slice(0, -1).join(", ")} et ${parties.at(-1)}` : parties[0];
  return `${docs.length} document${docs.length > 1 ? "s" : ""} : ${liste}.`;
}

/** L'adresse d'un document déposé (ses lignes, ses gestes, son fichier). */
export const adresseDuDocument = (id: string) => `/prix-achat/document?id=${encodeURIComponent(id)}`;

/** Le document en mots, pour une ligne : « Würth, facture 4062710872 ». */
export const titreDuDocument = (d: Pick<DocumentLu, "fournisseur" | "type_document" | "numero_document" | "version">) =>
  `${fournisseurCourt(d.fournisseur)}, ${nomDocument(d).replace(/^./, (c) => c.toLowerCase())}`;

/** Ce qu'on pré-remplit pour « Taper le prix » : des textes, tels qu'imprimés. */
export type ChampsTapes = { designation: string; quantite: string; unite: string; prix: string; prixPour: string; montant: string };

const NOMBRE_IMPRIME = /^[-−]?[\d'’ ]*\d(?:[.,]\d+)?-?$/;

/**
 * Ce qui est imprimé sur une ligne mise de côté, pour pré-remplir « Taper le prix » : le montant gardé par la base, et, quand
 * le texte suit la forme qu'écrit la lecture (« position | article | désignation | complément | quantité unité | prix | pour N
 * | montant »), la désignation, la quantité, l'unité, le prix et le « prix pour ». Rien n'est deviné : ce qui ne se reconnaît
 * pas reste vide (une ligne illisible recopiée librement ne donne que son montant). La désignation n'est jamais la ligne brute.
 */
export function champsImprimes(texte: string, montant?: number): ChampsTapes {
  const champs: ChampsTapes = { designation: "", quantite: "", unite: "", prix: "", prixPour: "", montant: montant !== undefined ? String(montant) : "" };
  const parts = texte.split(" | ").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) return champs;
  let fin = parts.length;
  if (NOMBRE_IMPRIME.test(parts[fin - 1])) {
    if (!champs.montant) champs.montant = parts[fin - 1];
    fin--;
  }
  const pour = parts.slice(0, fin).findIndex((p) => /^pour \d+$/.test(p));
  if (pour >= 0) {
    champs.prixPour = parts[pour].slice(5);
    fin = pour;
  }
  // Le prix : le dernier nombre de la partie des prix (« 12.30 -5 % 11.69 » : 11.69).
  const prixPart = parts[fin - 1] ?? "";
  const nombres = prixPart.match(/[-−]?[\d'’]*\d(?:[.,]\d+)?-?(?! ?%)/g);
  if (nombres && !/[a-zA-Zà-ü]{2,}/.test(prixPart.replace(/%/g, ""))) {
    champs.prix = nombres[nombres.length - 1];
    fin--;
  }
  // La quantité et son unité : « 225 PCE », « 0.468 M3 », « 1 ».
  const q = (parts[fin - 1] ?? "").match(/^([-−]?[\d'’]*\d(?:[.,]\d+)?-?)(?: (\S{1,8}))?$/);
  if (q) {
    champs.quantite = q[1];
    champs.unite = q[2] ?? "";
    fin--;
  }
  // La désignation : la première partie qui a des lettres (ni position, ni numéro d'article).
  champs.designation = parts.slice(0, fin).find((p) => /[a-zA-Zà-üÀ-Ü]{2,}/.test(p)) ?? "";
  return champs;
}
