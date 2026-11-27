// « L'aide devant un poste de devis sans prix » (étude du 26.11.2026, branche poste-sans-prix) : la partie pure, sans réseau
// ni base. Le calcul voulu par le patron (25.11.2026, maquette validée le 26.11.2026) :
//   prix posé du POSTE VOISIN de sa bibliothèque (même ouvrage, autre matière ou autre dimension)
//   − prix d'achat du matériel de ce poste voisin
//   + prix d'achat du nouveau matériel
//   = le prix proposé, qu'il prend ou non. Le prix d'achat seul ne remplit jamais la case.
// Rien n'est inventé : sans poste voisin, sans matériel sûr pour l'un des deux postes, ou si un garde-fou refuse, rien n'est
// proposé, et l'écran dit pourquoi. Toutes les règles sont déterministes (mots, cotes, unités) : aucune IA ici.
//
// Lecture seule des deux sources : la bibliothèque de prix (price_items, jamais écrite) et les prix d'achat lus sur les
// factures (prix_achat_articles). Les prix d'achat sont des données internes : rien de ce module ne doit aller dans la
// désignation d'un poste, ni dans ce que voit le client (PDF, e-mail, Excel, page du devis).
//
// Écrans (lot « poste-materiel », 27.11.2026) : le matériel du poste VOISIN vient du lien confirmé par le patron
// (poste_materiel_liens, avec sa quantité par unité), plus des règles ; celui du poste sans prix, des règles strictes ou du
// choix du patron dans la recherche. calculer() fait le calcul d'une paire déjà connue, avec les mêmes garde-fous.

import { shortDate } from "@/lib/format";
import { prixEnClair } from "./prix-achat";

// ——— Textes et unités ———

/** Minuscules, sans accents, « × » et « X » entre deux nombres écrits « x », virgule décimale en point, espaces unifiés. */
export function normaliser(t: string): string {
  return t
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[‘’ʼ´`]/g, "'")
    .replace(/[‐-―−]/g, "-")
    .replace(/(\d)\s*[×*]\s*(?=\d)/g, "$1x")
    .replace(/(\d),(\d)/g, "$1.$2")
    .replace(/\s+/g, " ")
    .trim();
}

export type Unite = "m2" | "m" | "m3" | "pce" | "kg" | "t" | "h" | "fft";

/** L'unité ramenée à une forme : m², m, m³, pièce, kg, t, heure, forfait ; null si elle n'est pas reconnue (ROULEAU, PQT…). */
export function uniteCanonique(u: string | null | undefined): Unite | null {
  const x = normaliser(u ?? "").replace(/\.$/, "");
  if (/^(m2|m²|qm)$/.test(x)) return "m2";
  if (/^(m3|m³)$/.test(x)) return "m3";
  if (/^(m|ml|m1|lm|m'|mct|metre)$/.test(x)) return "m";
  if (/^(p|pc|pce|pces|piece|pieces|st|stk|stuck|u|un|unite)$/.test(x)) return "pce";
  if (/^(kg|kilo)$/.test(x)) return "kg";
  if (/^(t|to|tonne)$/.test(x)) return "t";
  if (/^(h|heure)$/.test(x)) return "h";
  if (/^(fft|ft|forfait|gl)$/.test(x)) return "fft";
  return null;
}

// ——— Familles de matériel ———

/**
 * Les familles reconnues. La famille principale d'un texte est celle nommée en premier (« Lattage 24x48 mm pour tuiles » :
 * des lattes ; « Isolation entre chevrons, laine minérale » : de la laine). Un mot qui dit où l'on pose (« pour tuiles »,
 * « sur couverture en tuiles ») ne compte pas. Une famille sans article d'achat possible n'est pas listée (régie, appareils
 * sanitaires, cuisines…) : le poste n'a alors pas de matériel.
 */
export const FAMILLES: readonly { nom: string; motif: RegExp; cotes: "epaisseur" | "section" | "format" | "diametre" | "aucune" }[] = [
  { nom: "fibres-gypse", motif: /\b(fermacell|fibres?-gypse|rigidur)\b/, cotes: "epaisseur" },
  { nom: "plaque-platre", motif: /\b(plaques? (de )?platre|plaques? (standard|hydrofuges?|coupe-feu|acoustiques?|perforees?|haute durete)|[1-3]\s*(x\s*[1-3]\s*)?plaques? \d|gkb|gkf|placo)\b/, cotes: "epaisseur" },
  { nom: "osb", motif: /\bosb\b/, cotes: "epaisseur" },
  { nom: "trois-plis", motif: /\b(3|trois)[ -]plis (epicea|sapin|meleze|douglas)|\bpanneaux? (3|trois)[ -]plis\b/, cotes: "epaisseur" },
  { nom: "panneau-coffrage", motif: /\bpanneaux? de coffrage\b/, cotes: "epaisseur" },
  { nom: "fibres-bois", motif: /\b(fibres? de bois|gutex|pavatex|steico|pavaflex)\b/, cotes: "epaisseur" },
  { nom: "laine", motif: /\b(laine (minerale|de verre|de roche|de pierre)|isover|pbm|uniroll|isorigid|flumroc|knauf insulation)\b/, cotes: "epaisseur" },
  { nom: "xps", motif: /\bxps\b/, cotes: "epaisseur" },
  { nom: "pir", motif: /\b(pir|pur)\b/, cotes: "epaisseur" },
  { nom: "eps", motif: /\b(eps|polystyrene expanse)\b/, cotes: "epaisseur" },
  { nom: "fibres-ciment", motif: /\b(ardoises?|fibres-ciment|swisspearl|eternit)\b/, cotes: "format" },
  { nom: "tuile-faitiere", motif: /\bfaitier(e|es)\b/, cotes: "aucune" },
  { nom: "tuile-virevent", motif: /\bvirevents?\b/, cotes: "aucune" },
  { nom: "tuile", motif: /\btuiles?\b/, cotes: "aucune" },
  { nom: "lames-bois", motif: /\b(lambris\w*|bardage|lames? (d'|de )?avant-toit)\b/, cotes: "epaisseur" },
  { nom: "latte", motif: /\b(lattes?|lattage|contre-latt\w*|chanlattes?)\b/, cotes: "section" },
  { nom: "carrelet", motif: /\bcarrelets?\b/, cotes: "section" },
  { nom: "lamelle-colle", motif: /\b(lamelle-colle|blc|gl2[48]h?)\b/, cotes: "section" },
  { nom: "bois-massif", motif: /\b(bois (de construction )?massif|kvh|duo\/trio|duo trio|c24)\b/, cotes: "section" },
  { nom: "carrelage", motif: /\b(gres cerame|carrelage|faience|mosaique)\b/, cotes: "format" },
  { nom: "tuyau-pvc", motif: /\b(tuyau|conduite|canalisation)s?\b.*\bpvc\b|\bpvc\b.*\b(tuyau|conduite|canalisation)s?\b/, cotes: "diametre" },
  { nom: "pare-vapeur", motif: /\b(pare-vapeur|frein-vapeur)\b/, cotes: "aucune" },
  { nom: "sous-toiture", motif: /\b(sous-toiture|sous-couverture)\b/, cotes: "aucune" },
];

/** Un ouvrage sans matériel à acheter : dépose, démontage, nettoyage, plus-value, régie… */
const SANS_MATERIEL = /^(demontage|depose|evacuation|nettoyage|plus-value|reparation|traitement|travaux en regie|regie|forfait|entretien|mise en service|detartrage|rincage|vidange|controle)\b/;

/**
 * De la main-d'œuvre ou de la régie : un poste à l'heure, ou qui commence par un ouvrage sans matériel (dépose, régie…), ou
 * qui parle de régie. L'aide ne montre alors rien du tout (pas même « Trouver le matériel »). Sans désignation : rien non plus.
 */
export function sansMateriel(designation: string, unit: string | null | undefined): boolean {
  const t = normaliser(designation);
  if (!t) return true;
  if (uniteCanonique(unit) === "h") return true;
  return SANS_MATERIEL.test(t) || /\bregie\b/.test(t);
}

/** Où se pose l'ouvrage, pas ce qu'il est : « pour tuiles », « sur couverture en tuiles », « dans cloison ». */
const LIEU = /\b(pour|sur|sous|entre|dans|derriere|contre|avec) ((la |le |les |une |un )?(couverture|toiture|charpente|cloison|contre-cloison|plafond|ossature|facade|support)s? (complete )?(en |de |d')?)?$/;

/** Les familles nommées dans un texte, de la première nommée à la dernière ; la première est la famille principale. */
export function famillesDe(texte: string): string[] {
  // Ce qui suit « y compris » est un accessoire de l'ouvrage (la collerette d'une fenêtre de toit), pas l'ouvrage.
  const t = normaliser(texte).split(/\by (compris|c\.)\s/)[0];
  if (SANS_MATERIEL.test(t)) return [];
  const vues: { nom: string; pos: number }[] = [];
  for (const f of FAMILLES) {
    for (const m of t.matchAll(new RegExp(f.motif.source, "g"))) {
      if (LIEU.test(t.slice(Math.max(0, m.index - 40), m.index))) continue;
      vues.push({ nom: f.nom, pos: m.index });
      break;
    }
  }
  // Une matière (plaque, laine, EPS…) passe avant un usage (sous-couverture, pare-vapeur) : « Panneaux isolants de
  // sous-couverture en fibres de bois » sont des panneaux de fibres de bois.
  return vues.sort((a, b) => Number(FAMILLES_MATIERE.has(b.nom)) - Number(FAMILLES_MATIERE.has(a.nom)) || a.pos - b.pos).map((v) => v.nom);
}

/**
 * La partie du texte qui parle de cette famille : du premier segment qui la nomme (segments coupés aux virgules, « + » et
 * parenthèses) jusqu'au segment qui nomme une autre famille. Dans une cloison : « 1 plaque standard 12.5 mm par face », sans
 * la laine de 60 mm qui suit.
 */
export function partieDe(texte: string, famille: string): string {
  const t = normaliser(texte);
  const def = FAMILLES.find((f) => f.nom === famille);
  const segments = t.split(/[,;+()]/);
  const debut = def ? segments.findIndex((s) => def.motif.test(s)) : -1;
  if (debut < 0) return t;
  const partie = [segments[debut]];
  for (const s of segments.slice(debut + 1)) {
    if (FAMILLES.some((f) => f.nom !== famille && f.motif.test(s))) break;
    partie.push(s);
  }
  return partie.join(",");
}

/** Familles de matière (pas de structure) : deux d'entre elles dans un même poste en font un poste composé (cloison…). */
const FAMILLES_MATIERE = new Set(["fibres-gypse", "plaque-platre", "osb", "trois-plis", "fibres-bois", "laine", "xps", "pir", "eps"]);

// ——— Cotes ———

export type Cotes = {
  /** Épaisseurs en mm (panneaux, isolants, lames). */
  epaisseurs: number[];
  /** Nombre de couches dit (« 2 couches 2x150 mm ») : 1 sinon. */
  couches: number;
  /** Sections de bois en mm, petite cote d'abord. */
  sections: [number, number][];
  /** Formats de panneau ou de carreau en mm, petite cote d'abord. */
  formats: [number, number][];
  /** Diamètres en mm (« d 160 mm », « DN 100 »). */
  diametres: number[];
  /** Conductivité thermique dite (λ en W/mK) et si c'est un maximum. */
  lambda: { valeur: number; max: boolean } | null;
  /** Qualité d'aspect du bois : visible (apparent, raboté visible) ou non visible ; null si rien n'est dit. */
  aspect: "visible" | "non-visible" | null;
  /** Classe d'un polystyrène expansé (« EPS 20 », « EPS 15 ») ; null si elle n'est pas dite. */
  classeEps: number | null;
};

/**
 * Le nombre de plaques par m² d'ouvrage, quand il est écrit : « 2 x 2 plaques … par face » d'une cloison (4), « 1 plaque par
 * face » d'une cloison (2), « 2 plaques » d'une contre-cloison (2). Rien d'écrit : 1.
 */
export function plaquesParUnite(texte: string): number {
  const t = normaliser(texte);
  const double = t.match(/\b([1-3])\s*x\s*([1-3])\s*plaques?\b/);
  const simple = t.match(/\b([1-3])\s*plaques?\b/);
  const n = double ? Number(double[1]) * Number(double[2]) : simple ? Number(simple[1]) : 1;
  const deuxFaces = /^cloison\b/.test(t) && /\bpar face\b/.test(t);
  return double ? n : deuxFaces ? n * 2 : n;
}

const enMm = (n: number, unite: string | undefined) => (unite === "cm" ? n * 10 : unite === "m" ? n * 1000 : n);
const paire = (a: number, b: number): [number, number] => (a <= b ? [a, b] : [b, a]);

/** Les cotes lues dans une désignation (et son complément) : rien n'est deviné, une cote absente reste absente. */
export function lireCotes(texte: string): Cotes {
  let t = normaliser(texte);
  const cotes: Cotes = { epaisseurs: [], couches: 1, sections: [], formats: [], diametres: [], lambda: null, aspect: null, classeEps: null };
  const eps = t.match(/\beps\s*(1[05]|20|25|30)\b/);
  if (eps) cotes.classeEps = Number(eps[1]);
  t = t.replace(/\beps\s*(1[05]|20|25|30)\b/g, "eps");
  // λ : « λD 0.036 », « lambda D max. 0.036 », « λ 0.030 » ; codes Isover et swisspor (« PBM 030 », « Uniroll 034 »,
  // « swissporLAMBDA 030 »).
  const l = t.match(/(?:λ|lambda)\s*d?\s*(max\.?\s*)?(0\.0\d\d)/);
  if (l) cotes.lambda = { valeur: Number(l[2]), max: Boolean(l[1]) };
  else {
    const code = t.match(/\b(?:pbm|uniroll|isorigid|swissporlambda|lambda)\s*(0[23]\d)\b/);
    if (code) cotes.lambda = { valeur: Number(code[1]) / 1000, max: false };
  }
  if (/\bnon[- ]?(visible|apparente?s?)\b|\bnsi\b/.test(t)) cotes.aspect = "non-visible";
  else if (/\b(visible|apparente?s?)\b/.test(t)) cotes.aspect = "visible";
  // Diamètres.
  for (const m of t.matchAll(/\b(?:dn|d|ø|diametre)\s*(\d{2,4})(?:\s*mm)?\b/g)) cotes.diametres.push(Number(m[1]));
  t = t.replace(/\b(?:dn|d|ø|diametre)\s*\d{2,4}(?:\s*mm)?\b/g, " ");
  // Couches : « 2 couches 2x150 mm », « 2x120 mm (240 mm) ».
  const couches = t.match(/\b([2-4])\s*x\s*(\d{2,3})\s*mm\b/);
  if (couches) {
    cotes.couches = Number(couches[1]);
    cotes.epaisseurs.push(Number(couches[2]));
    t = t.replace(couches[0], " ").replace(/\(\s*\d+\s*mm\s*\)/, " ");
  }
  // Trois cotes : section et longueur de bois (60x100x13000 mm), ou format et épaisseur de panneau (1000x500x25 mm).
  for (const m of t.matchAll(/\b(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(mm|cm|m)?\b/g)) {
    const [a, b, c] = [m[1], m[2], m[3]].map((n) => enMm(Number(n), m[4])).sort((x, y) => x - y);
    if (a < 40 && b >= 400) {
      cotes.epaisseurs.push(a);
      cotes.formats.push(paire(b, c));
    } else cotes.sections.push(paire(a, b));
  }
  t = t.replace(/\b\d+(?:\.\d+)?\s*x\s*\d+(?:\.\d+)?\s*x\s*\d+(?:\.\d+)?\s*(mm|cm|m)?\b/g, " ");
  // Deux cotes : une section (60x60 mm) ou un format (1500x1000 mm, 30x60 cm). « 2 x 2 plaques » n'est pas une cote.
  for (const m of t.matchAll(/\b(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)(?:\/\d+)?\s*(mm|cm|m)?\b/g)) {
    if (!m[3] && (Number(m[1]) < 10 || Number(m[2]) < 10)) continue;
    const [a, b] = paire(enMm(Number(m[1]), m[3]), enMm(Number(m[2]), m[3]));
    if (a >= 250) cotes.formats.push([a, b]);
    else cotes.sections.push([a, b]);
  }
  t = t.replace(/\b\d+(?:\.\d+)?\s*x\s*\d+(?:\.\d+)?(?:\/\d+)?\s*(mm|cm|m)?\b/g, " ");
  // Les fourchettes (« 90 à 115 mm », « 400-450 mm ») et les cotes qui ne sont pas des épaisseurs ne comptent pas.
  t = t.replace(/\b\d+(?:\.\d+)?\s*(?:a|-)\s*\d+(?:\.\d+)?\s*(mm|cm)\b/g, " ");
  t = t.replace(/\b(largeur|hauteur|longueur|long\.?|lg|l=|entraxe|grain|agrafe|developpement|jusqu'a|pourtour|prof\.?|h)\s*(env\.?\s*)?\d+(?:\.\d+)?\s*(mm|cm|m)\b/g, " ");
  // Épaisseur dite (« ép. 60 mm », « épaisseur env. 20 mm »), ou cote seule en mm (« 15MM », « 12.5 mm »).
  for (const m of t.matchAll(/\b(?:ep\.?|epaisseur)\s*(?:env\.?\s*)?(\d+(?:\.\d+)?)\s*(mm|cm)\b/g)) cotes.epaisseurs.push(enMm(Number(m[1]), m[2]));
  t = t.replace(/\b(?:ep\.?|epaisseur)\s*(?:env\.?\s*)?\d+(?:\.\d+)?\s*(mm|cm)\b/g, " ");
  for (const m of t.matchAll(/\b(\d+(?:\.\d+)?)\s*mm\b/g)) {
    const n = Number(m[1]);
    if (n > 0 && n <= 400) cotes.epaisseurs.push(n);
  }
  cotes.epaisseurs = [...new Set(cotes.epaisseurs)];
  return cotes;
}

// ——— Les mots d'un ouvrage ———

const MOTS_VIDES = new Set(
  (
    "de du des la le les l d en et ou a au aux pour avec sans sur sous par y compris dans un une env type art pce pces pan pqt rl " +
    "fourni fournie fournis fourniture pose posee posees poses fourni-pose mm cm m m2 m3 ml ep epaisseur jusqu qualite " +
    "conso delai jrs articles stock conditions emb crt bou bid sac paquet"
  ).split(" "),
);

/** Les mots d'un texte, sans cotes, sans nombres, sans mots vides, au singulier approché. */
export function mots(texte: string): string[] {
  return normaliser(texte)
    .replace(/[^a-z0-9' ]/g, " ")
    .split(/[ ']/)
    .filter((m) => m.length >= 3 && !/\d/.test(m) && !MOTS_VIDES.has(m))
    .map((m) => m.replace(/(s|x)$/, ""));
}

function jaccard(a: Iterable<string>, b: Iterable<string>): number {
  const x = new Set(a);
  const y = new Set(b);
  if (x.size === 0 && y.size === 0) return 1;
  let communs = 0;
  for (const m of x) if (y.has(m)) communs++;
  return communs / (x.size + y.size - communs);
}

// ——— Les deux sources ———

/** Un poste de la bibliothèque (price_items) : lu, jamais écrit. */
export type PosteBiblio = { id: string; designation: string; unit: string | null; unit_price: number | null };

/** Un prix d'une ligne d'achat : prix net par unité d'achat, rabais imprimé sur la ligne (négatif) ou null, date du document. */
export type PrixLu = { prix: number; rabais_pct: number | null; le: string | null };

/** Un article d'achat (une ligne de prix_achat_articles, sorte « factures » ou « offres »). */
export type ArticleAchat = {
  cle: string;
  fournisseur: string;
  designation: string | null;
  complement: string | null;
  unite: string | null;
  monnaie: string;
  /** Dernier prix net par unité d'achat, hors TVA. */
  dernier_prix: number;
  dernier_le: string | null;
  prix_min: number;
  prix_max: number;
  /** Nombre de documents où l'article figure. */
  achats: number;
  /** « paye » : facture ; « propose » : offre ou confirmation de commande. Jamais mélangés dans un calcul. */
  sorte: "paye" | "propose";
  /**
   * Les prix lus ligne par ligne (prix_achat_lignes), du plus récent au plus ancien, quand on les a : ils servent à comparer
   * deux matériels au même niveau de rabais. Absents : seul le dernier prix compte (rabais inconnu).
   */
  lignes?: PrixLu[];
};

/** Le texte d'un article : désignation et complément (le complément porte souvent l'épaisseur, la section, le format). */
export const texteArticle = (a: Pick<ArticleAchat, "designation" | "complement">) => `${a.designation ?? ""} ${a.complement ?? ""}`;

/** La gamme d'un article : les mots de sa désignation et du complément, sans cotes ni numéros (OSB-3 EGGER 15 et 25 mm). */
export function gamme(a: Pick<ArticleAchat, "designation" | "complement">): string[] {
  return [...new Set(mots(texteArticle(a)))];
}

/** Même gamme : même fournisseur, mêmes mots à 70 % au moins (Jaccard), seules les cotes changent. */
export function memeGamme(a: ArticleAchat, b: ArticleAchat): boolean {
  return normaliser(a.fournisseur) === normaliser(b.fournisseur) && jaccard(gamme(a), gamme(b)) >= 0.7;
}

// ——— Le matériel d'un poste ———

export type Materiel = {
  article: ArticleAchat;
  famille: string;
  /** Prix d'achat ramené à l'unité du poste (CHF hors TVA) : le dernier prix × facteur. */
  prix_par_unite: number;
  /** Quantité de matériel par unité de poste, quand elle est écrite (couches, plaques, section) : 1 sinon. */
  facteur: number;
  /** Comment l'unité a été convertie, en mots (« 0.0200 m³ par mètre : section 100x200 mm »), ou null. */
  conversion: string | null;
};

export type MaterielTrouve =
  | { trouve: true; materiel: Materiel; autres: ArticleAchat[]; remarques: string[] }
  | { trouve: false; raison: string; candidats: Materiel[] };

/** Écart relatif au-delà duquel deux articles candidats au même poste ne sont pas « le même prix ». */
export const ECART_CANDIDATS_MAX = 0.1;

function memesCotes(x: number[], y: number[]): boolean {
  return x.length === y.length && x.every((v) => y.some((w) => Math.abs(v - w) < 0.01));
}

const memeSection = (x: [number, number], y: [number, number]) => x[0] === y[0] && x[1] === y[1];

/**
 * Les articles d'achat qui peuvent être le matériel de ce poste : même famille, même épaisseur, section, format ou diamètre,
 * même aspect du bois, λ et classe d'EPS compatibles, unité identique ou convertible sans supposition (m de bois depuis un
 * prix au m³ par sa section écrite ; couches et plaques écrites). Une seule sorte de prix à la fois (payé ou proposé).
 */
export function materielsPossibles(
  poste: { texte: string; unit: string | null; famille?: string },
  articles: readonly ArticleAchat[],
  sorte: ArticleAchat["sorte"] = "paye",
): { famille: string | null; unite: Unite | null; memeFamille: number; possibles: Materiel[] } {
  const famille = poste.famille ?? famillesDe(poste.texte)[0] ?? null;
  const unite = uniteCanonique(poste.unit);
  if (!famille || !unite) return { famille, unite, memeFamille: 0, possibles: [] };
  const def = FAMILLES.find((f) => f.nom === famille)!;
  // Les cotes de la partie du poste qui parle de ce matériel (une cloison a une plaque de 12.5 mm et une laine de 60 mm).
  const cp = lireCotes(partieDe(poste.texte, famille));
  const plaques = famille === "fibres-gypse" || famille === "plaque-platre" ? plaquesParUnite(poste.texte) : 1;
  const memeFamille = articles.filter((a) => a.sorte === sorte && a.monnaie === "CHF" && a.dernier_prix > 0 && famillesDe(texteArticle(a))[0] === famille);
  const possibles: Materiel[] = [];
  for (const a of memeFamille) {
    const ca = lireCotes(texteArticle(a));
    const ua = uniteCanonique(a.unite);
    if (!ua) continue;
    if (def.cotes === "epaisseur" && (cp.epaisseurs.length !== 1 || !memesCotes(cp.epaisseurs, ca.epaisseurs))) continue;
    if (def.cotes === "section" && (cp.sections.length !== 1 || !ca.sections.some((s) => memeSection(s, cp.sections[0])))) continue;
    if (def.cotes === "format" && (cp.formats.length !== 1 || !ca.formats.some((s) => memeSection(s, cp.formats[0])))) continue;
    if (def.cotes === "diametre" && (cp.diametres.length !== 1 || !memesCotes(cp.diametres, ca.diametres))) continue;
    if (cp.aspect && ca.aspect && cp.aspect !== ca.aspect) continue;
    if (cp.aspect === "visible" && ca.aspect !== "visible") continue;
    if (cp.lambda && ca.lambda && (cp.lambda.max ? ca.lambda.valeur > cp.lambda.valeur + 1e-9 : Math.abs(ca.lambda.valeur - cp.lambda.valeur) > 0.0015)) continue;
    if (cp.classeEps != null && ca.classeEps != null && cp.classeEps !== ca.classeEps) continue;
    let facteur = cp.couches * plaques;
    let conversion: string | null = cp.couches > 1 ? `${cp.couches} couches` : plaques > 1 ? `${plaques} plaques par m²` : null;
    if (ua !== unite) {
      if (unite === "m" && ua === "m3" && cp.sections.length === 1) {
        const s = cp.sections[0];
        facteur = (s[0] * s[1]) / 1e6;
        conversion = `${facteur.toFixed(4)} m³ par mètre : section ${s[0]}x${s[1]} mm`;
      } else continue;
    }
    possibles.push({ article: a, famille, prix_par_unite: a.dernier_prix * facteur, facteur, conversion });
  }
  return { famille, unite, memeFamille: memeFamille.length, possibles };
}

/**
 * L'unique article d'achat qui est le matériel de ce poste (voir materielsPossibles). Plusieurs articles possibles à des prix
 * différents de plus de 10 % : aucun n'est choisi (le patron, ou une aide à choisir, tranche) ; au même prix : le plus récent.
 */
export function trouverMateriel(
  poste: { texte: string; unit: string | null; famille?: string },
  articles: readonly ArticleAchat[],
  sorte: ArticleAchat["sorte"] = "paye",
): MaterielTrouve {
  const { famille, unite, memeFamille, possibles } = materielsPossibles(poste, articles, sorte);
  if (!famille) return { trouve: false, raison: "Le poste ne nomme pas de matériel reconnu.", candidats: [] };
  if (!unite) return { trouve: false, raison: "Unité du poste non reconnue.", candidats: [] };
  if (possibles.length === 0) {
    const raison =
      memeFamille === 0
        ? `Aucun prix d'achat ${sorte === "paye" ? "payé" : "proposé"} pour cette famille (${famille}).`
        : `Des articles de la famille ${famille} existent, mais aucun aux mêmes cotes ni dans une unité convertible sans supposition.`;
    return { trouve: false, raison, candidats: [] };
  }
  const prix = possibles.map((c) => c.prix_par_unite);
  const [bas, haut] = [Math.min(...prix), Math.max(...prix)];
  if (haut > bas * (1 + ECART_CANDIDATS_MAX)) {
    return { trouve: false, raison: `${possibles.length} articles possibles à des prix différents (${bas.toFixed(2)} à ${haut.toFixed(2)}) : à choisir.`, candidats: possibles };
  }
  const tri = [...possibles].sort((x, y) => (y.article.dernier_le ?? "").localeCompare(x.article.dernier_le ?? "") || y.article.achats - x.article.achats);
  const [m, ...autres] = tri;
  const remarques: string[] = [];
  const familles = famillesDe(poste.texte);
  if (FAMILLES_MATIERE.has(m.famille) && familles.filter((f) => FAMILLES_MATIERE.has(f)).length > 1) remarques.push("Poste composé de plusieurs matériaux : cet article n'en est qu'une partie.");
  if (autres.length > 0) remarques.push(`${autres.length + 1} articles proches au même prix : le plus récent est retenu.`);
  return { trouve: true, materiel: m, autres: autres.map((x) => x.article), remarques };
}

// ——— Le poste voisin ———

export type Voisin = { poste: PosteBiblio; score: number; change: string };

/** Ressemblance minimale des mots (hors cotes) entre le poste sans prix et son voisin. */
export const SCORE_VOISIN_MIN = 0.7;

function signatureCotes(c: Cotes): string {
  return JSON.stringify([[...c.epaisseurs].sort(), c.couches, c.sections, c.formats, c.diametres, c.lambda?.valeur ?? null, c.aspect, c.classeEps]);
}

/** Ce qui change d'un poste à l'autre, en mots courts (« épaisseur 15 → 25 mm »). */
export function ceQuiChange(de: string, vers: string): string {
  const a = lireCotes(de);
  const b = lireCotes(vers);
  const parts: string[] = [];
  if (!memesCotes(a.epaisseurs, b.epaisseurs)) parts.push(`épaisseur ${a.epaisseurs.join("+") || "?"} → ${b.epaisseurs.join("+") || "?"} mm`);
  if (a.couches !== b.couches) parts.push(`${a.couches} → ${b.couches} couches`);
  const s = (c: Cotes) => c.sections.map((x) => x.join("x")).join(", ");
  if (s(a) !== s(b)) parts.push(`section ${s(a) || "?"} → ${s(b) || "?"} mm`);
  const f = (c: Cotes) => c.formats.map((x) => x.join("x")).join(", ");
  if (f(a) !== f(b)) parts.push(`format ${f(a) || "?"} → ${f(b) || "?"}`);
  if ((a.lambda?.valeur ?? null) !== (b.lambda?.valeur ?? null)) parts.push(`λ ${a.lambda?.valeur ?? "?"} → ${b.lambda?.valeur ?? "?"}`);
  const ma = new Set(mots(de));
  const mb = new Set(mots(vers));
  const moins = [...ma].filter((m) => !mb.has(m));
  const plus = [...mb].filter((m) => !ma.has(m));
  if (moins.length + plus.length > 0) parts.push(`mots ${moins.join(" ") || "-"} → ${plus.join(" ") || "-"}`);
  return parts.join(" ; ") || "rien";
}

/**
 * Les postes voisins d'un poste sans prix dans la bibliothèque de la même entreprise, du plus proche au moins proche : même
 * unité, même famille principale quand les deux en nomment une, mots (hors cotes) communs à 70 % au moins, un prix, et
 * quelque chose qui change (une cote ou un mot). Le même poste écrit deux fois n'est pas un voisin : c'est le même prix.
 */
export function voisins(poste: { designation: string; unit: string | null }, bibliotheque: readonly PosteBiblio[]): Voisin[] {
  const unite = uniteCanonique(poste.unit);
  if (!unite) return [];
  const famille = famillesDe(poste.designation)[0] ?? null;
  const mp = mots(poste.designation);
  const sp = signatureCotes(lireCotes(poste.designation));
  return bibliotheque
    .filter((v) => v.unit_price != null && Number(v.unit_price) > 0 && uniteCanonique(v.unit) === unite && (famillesDe(v.designation)[0] ?? null) === famille)
    .map((v) => ({ v, score: jaccard(mp, mots(v.designation)), memeCotes: signatureCotes(lireCotes(v.designation)) === sp }))
    .filter((x) => x.score >= SCORE_VOISIN_MIN && !(x.memeCotes && x.score === 1))
    .sort((x, y) => y.score - x.score)
    .map((x) => ({ poste: x.v, score: Number(x.score.toFixed(2)), change: ceQuiChange(x.v.designation, poste.designation) }));
}

// ——— Le calcul et ses garde-fous ———

/** Écart de prix au-delà duquel deux matériels de la même gamme ne sont pas comparés (erreur d'unité ou d'article probable). */
export const FACTEUR_MAX = 3;
/**
 * Deux matériels de gammes différentes (Fermacell à bord droit et à bordure TB ; EPS de façade et EPS périmétrique) ne se
 * comparent que s'ils coûtent à peu près la même chose : au-delà de cet écart, ce ne sont sans doute pas les mêmes produits.
 */
export const FACTEUR_MAX_AUTRE_GAMME = 1.5;
/** Au-delà de cette part du prix posé du voisin, son matériel est « à vérifier » (la pose restante devient mince). */
export const PART_MATERIEL_ALERTE = 0.6;
/** Part du prix posé du voisin que son matériel ne peut dépasser : au-delà, la pose restante est invraisemblable. */
export const PART_MATERIEL_MAX = 0.85;
/** Le prix proposé ne s'écarte pas de plus de la moitié du prix du voisin : au-delà, ce n'est plus « le même ouvrage ». */
export const ECART_AU_VOISIN_MAX = 0.5;
/** Un prix d'achat plus vieux que cela (en jours) n'est pas utilisé. */
export const AGE_MAX_JOURS = 365;
/** Deux prix d'achat lus à plus de cet écart (en jours) : à vérifier (les prix ont pu bouger entre-temps). */
export const ECART_DATES_MAX_JOURS = 180;
/** Un article payé à des prix qui varient de plus de cela (plus bas → plus haut) : à vérifier. */
export const VARIATION_MAX = 0.15;
/** Deux rabais qui diffèrent de plus de cela (en points) : la différence des deux matériels n'est pas sûre, rien n'est proposé. */
export const ECART_RABAIS_MAX = 10;
/**
 * Deux rabais qui diffèrent de plus de cela (en points) : « À vérifier ». Sur les rabais lus (de 25 à 80 %), un point de rabais
 * change à lui seul le prix net de 1.5 à 5 % : au-delà d'un point, la différence des deux prix ne mesure plus seulement la
 * différence des deux matériels. En dessous, les rabais sont dits « très proches », jamais « les mêmes ».
 */
export const ECART_RABAIS_ALERTE = 1;
/** Deux rabais sont « les mêmes » à l'arrondi près de l'impression (−52 % et −52.0 %). */
export const MEME_RABAIS = 0.05;

export function arrondi5(x: number): number {
  return Math.round(Number((x * 20).toPrecision(15))) / 20;
}

const jours = (de: string, a: string) => (Date.parse(a) - Date.parse(de)) / 86_400_000;

/**
 * Les prix d'achat qui peuvent servir : de moins d'un an, avec une date. Une ligne payée sans date ne sert jamais (ni de
 * « dernier prix », ni dans un calcul) : on ne sait pas de quand elle est.
 */
function prixRecents(x: ArticleAchat, aujourdhui: string): PrixLu[] {
  const lignes = x.lignes && x.lignes.length > 0 ? x.lignes : [{ prix: x.dernier_prix, rabais_pct: null, le: x.dernier_le }];
  return lignes.filter((l) => l.prix > 0 && l.le != null && jours(l.le, aujourdhui) <= AGE_MAX_JOURS);
}

/**
 * Les deux prix à comparer, un par matériel, au rabais le plus proche : parmi les lignes de chaque article (datées, de moins
 * d'un an), la paire dont les deux rabais sont connus et les plus proches, puis la plus récente. Un rabais qui n'est pas
 * imprimé d'un côté n'est jamais « le même » : écart inconnu (null), une telle paire ne vient qu'en dernier. Le même article
 * des deux côtés : la même ligne (la plus récente), écart nul. Sans lignes : les derniers prix, rabais inconnu.
 */
export function prixComparables(a: ArticleAchat, n: ArticleAchat, aujourdhui: string): { a: PrixLu; n: PrixLu; ecartRabais: number | null } {
  const ra = prixRecents(a, aujourdhui);
  if (a.cle === n.cle && ra[0]) return { a: ra[0], n: ra[0], ecartRabais: ra[0].rabais_pct == null ? null : 0 };
  const paires = ra.flatMap((la) =>
    prixRecents(n, aujourdhui).map((ln) => ({
      a: la,
      n: ln,
      ecartRabais: la.rabais_pct == null || ln.rabais_pct == null ? null : Math.abs(la.rabais_pct - ln.rabais_pct),
      // La plus ancienne des deux dates : une paire récente des deux côtés passe avant.
      date: [la.le ?? "", ln.le ?? ""].sort()[0],
    })),
  );
  paires.sort((x, y) => Number(x.ecartRabais == null) - Number(y.ecartRabais == null) || (x.ecartRabais ?? 0) - (y.ecartRabais ?? 0) || y.date.localeCompare(x.date));
  const p = paires[0];
  return p ? { a: p.a, n: p.n, ecartRabais: p.ecartRabais } : { a: { prix: a.dernier_prix, rabais_pct: null, le: a.dernier_le }, n: { prix: n.dernier_prix, rabais_pct: null, le: n.dernier_le }, ecartRabais: null };
}

/**
 * LE choix du prix d'achat que prend le calcul, en un seul endroit (question posée au patron le 27.11.2026) :
 *   « meme_rabais » (aujourd'hui) : pour chaque matériel, la ligne au rabais le plus proche de l'autre (prixComparables) ;
 *   « dernier » : le dernier prix payé daté de chaque matériel (dernierPrixDate), rabais tels qu'imprimés.
 * Les garde-fous (rabais trop différents, ancienneté, parts, écarts) s'appliquent pareil aux deux. Afficher deux résultats
 * demanderait de calculer deux fois (calculer) avec chacun : rien d'autre à changer ici.
 */
export const PRIX_DU_CALCUL: "meme_rabais" | "dernier" = "meme_rabais";

/** Le dernier prix payé daté de chaque article (sans lignes : le dernier prix), avec l'écart de leurs rabais. */
export function dernierPrixDate(a: ArticleAchat, n: ArticleAchat, aujourdhui: string): { a: PrixLu; n: PrixLu; ecartRabais: number | null } {
  const pa = prixRecents(a, aujourdhui)[0] ?? { prix: a.dernier_prix, rabais_pct: null, le: a.dernier_le };
  const pn = prixRecents(n, aujourdhui)[0] ?? { prix: n.dernier_prix, rabais_pct: null, le: n.dernier_le };
  return { a: pa, n: pn, ecartRabais: pa.rabais_pct == null || pn.rabais_pct == null ? null : Math.abs(pa.rabais_pct - pn.rabais_pct) };
}

/** Les deux prix que prend le calcul, selon PRIX_DU_CALCUL. */
export function prixDuCalcul(a: ArticleAchat, n: ArticleAchat, aujourdhui: string): { a: PrixLu; n: PrixLu; ecartRabais: number | null } {
  return PRIX_DU_CALCUL === "dernier" ? dernierPrixDate(a, n, aujourdhui) : prixComparables(a, n, aujourdhui);
}

// ——— Les unités dites en mots (raisons et questions) ———

const UNITES_DITES: Readonly<Record<Unite, { au: string; un: string; des: string }>> = {
  m2: { au: "au m²", un: "m²", des: "m²" },
  m: { au: "au mètre", un: "mètre", des: "mètres" },
  m3: { au: "au m³", un: "m³", des: "m³" },
  pce: { au: "à la pièce", un: "pièce", des: "pièces" },
  kg: { au: "au kilo", un: "kilo", des: "kilos" },
  t: { au: "à la tonne", un: "tonne", des: "tonnes" },
  h: { au: "à l'heure", un: "heure", des: "heures" },
  fft: { au: "au forfait", un: "forfait", des: "forfaits" },
};

/** Une unité en mots : « m² », « mètre » ou « mètres » (pluriel), « pièces » ; inconnue : telle qu'imprimée, en minuscules. */
export function uniteDite(u: string | null | undefined, pluriel = false): string {
  const c = uniteCanonique(u);
  if (c) return pluriel ? UNITES_DITES[c].des : UNITES_DITES[c].un;
  return (u ?? "").trim().toLowerCase() || "unité";
}

/** « au mètre », « à la pièce » ; inconnue : « par rl ». */
export function uniteAu(u: string | null | undefined): string {
  const c = uniteCanonique(u);
  return c ? UNITES_DITES[c].au : `par ${uniteDite(u)}`;
}

/** Deux écritures de la même unité (« m² », « m2 », « M2 », « qm ») ; deux unités inconnues : la même écriture. */
export function unitesEgales(a: string | null | undefined, b: string | null | undefined): boolean {
  const ca = uniteCanonique(a);
  const cb = uniteCanonique(b);
  if (ca || cb) return ca === cb;
  return normaliser(a ?? "") === normaliser(b ?? "") && normaliser(a ?? "") !== "";
}

const nb = (q: number) => String(Number(q.toFixed(6)));

export type Confiance = "proche" | "à vérifier";

export type Proposition =
  | {
      propose: true;
      /** Arrondi aux 5 centimes. */
      prix: number;
      /** Avant l'arrondi : l'écran dit quand l'arrondi change le montant. */
      brut: number;
      confiance: Confiance;
      voisin: Voisin;
      ancien: Materiel;
      nouveau: Materiel;
      /** Les deux matériels par unité du poste (prix retenus × quantité), et les prix retenus (au rabais le plus proche). */
      a: number;
      n: number;
      prixA: PrixLu;
      prixN: PrixLu;
      /** Le poste et son voisin ont le même article à la même quantité : le prix posé du voisin, tel quel. */
      memeMateriel: boolean;
      /**
       * Le second résultat, avec le dernier prix payé du matériel du poste (secondResultat) ; null : un seul résultat. Montré, il
       * rend toujours le calcul « À vérifier ».
       */
      avecDernier: { prix: number; brut: number; n: number; prixN: PrixLu } | null;
      /** Le calcul ligne par ligne, tel que l'écran le montre (jamais au client). */
      lignes: { libelle: string; montant: number; detail: string }[];
      remarques: string[];
    }
  | {
      propose: false;
      raison: string;
      /** Le matériel du poste, s'il est trouvé : l'écran peut le montrer (« Matériel : 20.75 CHF le m² »), sans remplir la case. */
      materiel: Materiel | null;
      voisin: Voisin | null;
    };

type Verdict = { ok: true; a: number; n: number; prixA: PrixLu; prixN: PrixLu; remarques: Remarque[]; memeMateriel: boolean } | { ok: false; raison: string };

/**
 * Une raison de « À vérifier », en mots du métier, et son poids : l'écran montre la plus lourde, les autres repliées. Les poids,
 * du plus lourd au plus léger : une quantité d'une unité à l'autre, les rabais, le dernier prix plus haut que celui du calcul, deux
 * produits différents, le matériel qui pèse trop, les dates, les prix qui varient, un seul achat, le poste composé, un voisin
 * peu ressemblant.
 */
export type Remarque = { poids: number; texte: string };

const enOrdre = (r: readonly Remarque[]) => [...r].sort((x, y) => y.poids - x.poids).map((x) => x.texte);

/** « 2 m² par m² », « 2.9 mètres par m² » : une quantité de matériel par unité du poste. */
const parUniteDuPoste = (q: number, uniteArticle: string | null, unitePoste: string | null) => `${nb(q)} ${uniteDite(uniteArticle, q >= 2)} par ${uniteDite(unitePoste)}`;

/**
 * Les garde-fous d'un calcul : refus net (rien n'est proposé) ou remarques (proposé, « à vérifier »). unitePoste : l'unité du
 * poste sans prix (celle du voisin est la même, voisins() et le choix du patron l'exigent).
 */
export function garder(d: { voisin: Voisin; ancien: Materiel; nouveau: Materiel; aujourdhui: string; unitePoste?: string | null }): Verdict {
  const { ancien, nouveau, aujourdhui } = d;
  const pv = Number(d.voisin.poste.unit_price);
  const uv = d.voisin.poste.unit;
  const up = d.unitePoste === undefined ? uv : d.unitePoste;
  const A = ancien.article;
  const N = nouveau.article;
  const memeArticle = A.cle === N.cle;
  // Le même article à la même quantité : le prix posé du voisin tel quel (les autres garde-fous s'appliquent).
  const memeMateriel = memeArticle && Math.abs(ancien.facteur - nouveau.facteur) < 1e-9;
  if (A.sorte !== N.sorte) return { ok: false, raison: "Un prix payé et un prix proposé ne se comparent pas." };
  if (normaliser(A.fournisseur) !== normaliser(N.fournisseur)) return { ok: false, raison: `Pas le même fournisseur (${A.fournisseur}, ${N.fournisseur}) : leurs prix ne se comparent pas.` };
  if (A.monnaie !== "CHF" || N.monnaie !== "CHF") return { ok: false, raison: "Seuls les prix en francs suisses se comparent." };
  for (const x of memeArticle ? [A] : [A, N]) {
    if (!x.dernier_le) return { ok: false, raison: `Le prix de « ${x.designation} » n'a pas de date.` };
    if (jours(x.dernier_le, aujourdhui) > AGE_MAX_JOURS) return { ok: false, raison: `Le prix de « ${x.designation} » a plus d'un an.` };
  }
  const c = prixDuCalcul(A, N, aujourdhui);
  const rabais = (p: PrixLu) => (p.rabais_pct == null ? "rabais non imprimé" : `${p.rabais_pct} %`);
  if (c.ecartRabais != null && c.ecartRabais > ECART_RABAIS_MAX) {
    return { ok: false, raison: `Les deux matériels n'ont pas été payés au même rabais (${rabais(c.a)} et ${rabais(c.n)}) : leur différence de prix n'est pas sûre.` };
  }
  const a = c.a.prix * ancien.facteur;
  const n = c.n.prix * nouveau.facteur;
  if (a >= pv * PART_MATERIEL_MAX) return { ok: false, raison: `Le matériel de votre poste voisin (${a.toFixed(2)}) ferait ${Math.round((a / pv) * 100)} % de son prix posé (${pv.toFixed(2)}) : ce n'est sans doute pas son matériel, ou pas cette quantité.` };
  const gammeCommune = memeArticle || memeGamme(A, N);
  const facteurMax = gammeCommune ? FACTEUR_MAX : FACTEUR_MAX_AUTRE_GAMME;
  if (n / a > facteurMax || a / n > facteurMax) {
    // La vraie cause est la quantité quand les deux prix d'achat, seuls, se ressemblent : on le dit.
    const brutA = c.a.prix;
    const brutN = c.n.prix;
    const quantites = Math.abs(ancien.facteur - nouveau.facteur) > 1e-9 && brutN / brutA <= facteurMax && brutA / brutN <= facteurMax;
    return {
      ok: false,
      raison: quantites
        ? `Votre poste voisin compte ${parUniteDuPoste(ancien.facteur, A.unite, uv)}, ce poste ${parUniteDuPoste(nouveau.facteur, N.unite, up)} : vérifiez la quantité de ce poste.`
        : gammeCommune
          ? `Les deux matériels coûtent plus de ${FACTEUR_MAX} fois l'un l'autre : pas le même article, ou pas la même unité.`
          : `Ce ne sont sans doute pas les mêmes produits : par ${uniteDite(up)}, l'un coûte ${a.toFixed(2)}, l'autre ${n.toFixed(2)}.`,
    };
  }
  const prix = pv - a + n;
  if (Math.abs(prix - pv) > ECART_AU_VOISIN_MAX * pv) return { ok: false, raison: `Le prix calculé (${prix.toFixed(2)}) s'écarte de plus de ${ECART_AU_VOISIN_MAX * 100} % du prix posé du voisin (${pv.toFixed(2)}) : ce n'est plus le même ouvrage.` };
  if (n >= prix * PART_MATERIEL_MAX) return { ok: false, raison: `Le matériel ferait ${Math.round((n / prix) * 100)} % du prix calculé (${prix.toFixed(2)}) : il ne resterait presque rien pour la pose.` };
  const r: Remarque[] = [];
  const le = (iso: string | null) => (iso ? (shortDate(iso, aujourdhui) ?? iso) : "?");
  // Les rabais : « les mêmes » seulement à l'arrondi près ; un rabais non imprimé n'est jamais « le même ».
  if (!memeArticle) {
    if (c.ecartRabais == null) {
      const inconnus = [c.a, c.n].filter((p) => p.rabais_pct == null).length;
      r.push({ poids: 9, texte: inconnus === 2 ? "Les rabais des deux factures ne sont pas imprimés : on ne sait pas s'ils sont les mêmes." : "Le rabais d'une des deux factures n'est pas imprimé : on ne sait pas si les deux matériels ont été payés au même rabais." });
    } else if (c.ecartRabais > ECART_RABAIS_ALERTE) {
      r.push({ poids: 9, texte: `Les deux matériels n'ont pas été payés au même rabais (${rabais(c.a)} et ${rabais(c.n)}) : la différence de prix n'est pas sûre.` });
    }
  }
  if (!gammeCommune) r.push({ poids: 7, texte: `Pas le même produit chez le fournisseur : « ${A.designation} » et « ${N.designation} ».` });
  if (a > pv * PART_MATERIEL_ALERTE) r.push({ poids: 6, texte: `Le matériel fait ${Math.round((a / pv) * 100)} % du prix posé de votre poste voisin : est-ce bien le matériel de ce poste ?` });
  if (n > prix * PART_MATERIEL_ALERTE) r.push({ poids: 6, texte: `Le matériel ferait ${Math.round((n / prix) * 100)} % du prix proposé : il reste peu pour la pose.` });
  if (c.a.le && c.n.le && Math.abs(jours(c.a.le, c.n.le)) > ECART_DATES_MAX_JOURS) r.push({ poids: 5, texte: "Les deux prix d'achat ont été payés à plus de six mois d'écart." });
  for (const [x, p] of (memeArticle ? [[A, c.a]] : [[A, c.a], [N, c.n]]) as [ArticleAchat, PrixLu][]) {
    // Le calcul ne prend pas le dernier prix payé (rabais le plus proche) : on dit lequel, et le dernier.
    if (Math.abs(p.prix - x.dernier_prix) > 1e-9) {
      r.push({
        poids: x.dernier_prix > p.prix ? 8 : 4,
        texte: `« ${x.designation} » : calculé avec ${prixEnClair(p.prix)} (facture du ${le(p.le)}) ; le dernier prix payé est ${prixEnClair(x.dernier_prix)} (${le(x.dernier_le)}).`,
      });
    }
    if (x.prix_max > x.prix_min * (1 + VARIATION_MAX)) r.push({ poids: 3, texte: `« ${x.designation} » a été payé de ${prixEnClair(x.prix_min)} à ${prixEnClair(x.prix_max)}.` });
    else if (x.achats < 2) r.push({ poids: 2, texte: `« ${x.designation} » n'a été payé qu'une fois.` });
  }
  return { ok: true, a, n, prixA: c.a, prixN: c.n, remarques: r, memeMateriel };
}

/**
 * Le second résultat (décision du patron du 27.11.2026, « les deux résultats ») : quand le matériel du poste a été payé à des
 * prix qui varient (les deux bornes, lignes datées) et que son dernier prix payé est plus haut que celui que le calcul prend,
 * le même calcul avec ce dernier prix. Seul le prix du matériel du poste change : le matériel du voisin reste celui du premier
 * calcul. Les garde-fous qui jugent le résultat s'appliquent (écart au prix du voisin, part du matériel) ; pas celui qui juge
 * si les deux matériels sont les mêmes produits (déjà jugé au premier calcul : c'est le même article, à un autre prix). null
 * sinon : un seul résultat.
 */
function secondResultat(d: { pv: number; a: number; prixN: PrixLu; nouveau: Materiel; aujourdhui: string }): { prix: number; brut: number; n: number; prixN: PrixLu } | null {
  const N = d.nouveau.article;
  if (!bornesDuPrix(N)) return null;
  const dernier = prixRecents(N, d.aujourdhui)[0];
  if (!dernier || dernier.prix <= d.prixN.prix + 1e-9) return null;
  const n = dernier.prix * d.nouveau.facteur;
  const brut = d.pv - d.a + n;
  if (Math.abs(brut - d.pv) > ECART_AU_VOISIN_MAX * d.pv || n >= brut * PART_MATERIEL_MAX) return null;
  return { prix: arrondi5(brut), brut, n, prixN: dernier };
}

/**
 * Le calcul d'une paire déjà connue : le poste voisin (choisi par le patron ou trouvé par voisins()), son matériel (le lien
 * confirmé, materielDuLien) et le matériel du poste (règles strictes ou choix du patron). Les mêmes garde-fous que
 * proposerPrix (garder) : rien n'est affaibli, un refus dit pourquoi. Une quantité qui passe d'une unité à l'autre (des mètres
 * de latte par m² de lattage) n'est jamais « Proche » : elle vient d'une estimation, on ne la devine pas.
 */
export function calculer(d: {
  poste: { designation: string; unit: string | null };
  voisin: Voisin;
  ancien: Materiel;
  nouveau: Materiel;
  aujourdhui: string;
  /** Des raisons de plus, venues de qui appelle (la quantité reprise du voisin) : jamais moins que les garde-fous. */
  enPlus?: readonly Remarque[];
}): Proposition {
  const { poste, voisin: v, ancien, nouveau, aujourdhui } = d;
  const verdict = garder({ voisin: v, ancien, nouveau, aujourdhui, unitePoste: poste.unit });
  if (!verdict.ok) return { propose: false, raison: verdict.raison, materiel: nouveau, voisin: v };
  const famille = famillesDe(poste.designation)[0] ?? nouveau.famille;
  const r: Remarque[] = [...verdict.remarques, ...(d.enPlus ?? [])];
  for (const [m, unitePoste, de] of [
    [ancien, v.poste.unit, "votre poste voisin"],
    [nouveau, poste.unit, "ce poste"],
  ] as const) {
    if (!unitesEgales(m.article.unite, unitePoste)) {
      r.push({
        poids: 10,
        texte: `Le matériel de ${de} est payé ${uniteAu(m.article.unite)}, le poste se compte ${uniteAu(unitePoste)} : la quantité (${parUniteDuPoste(m.facteur, m.article.unite, unitePoste)}) est une estimation, vérifiez-la.`,
      });
    }
  }
  if (FAMILLES_MATIERE.has(famille) && famillesDe(poste.designation).filter((f) => FAMILLES_MATIERE.has(f)).length > 1) r.push({ poids: 1, texte: "Ce poste a plusieurs matériaux : seul celui-ci change, les autres sont repris du voisin." });
  if (v.score < 0.85) r.push({ poids: 1, texte: "Votre poste voisin n'est pas tout à fait le même ouvrage : vérifiez qu'il se pose de la même façon." });
  const pv = Number(v.poste.unit_price);
  const fois = (m: Materiel) => (m.facteur !== 1 ? ` × ${Number(m.facteur.toFixed(4))}` : "");
  const brut = verdict.memeMateriel ? pv : pv - verdict.a + verdict.n;
  const avecDernier = verdict.memeMateriel ? null : secondResultat({ pv, a: verdict.a, prixN: verdict.prixN, nouveau, aujourdhui });
  // Les deux résultats montrés : la raison « calculé avec … ; le dernier prix payé est … » se dit autrement, une fois.
  const N = nouveau.article;
  const rr = avecDernier
    ? r
        .filter((x) => !x.texte.startsWith(`« ${N.designation} » : calculé avec`) && !x.texte.startsWith(`« ${N.designation} » a été payé de`))
        .concat({
          poids: 8,
          texte: `« ${N.designation} » a été payé à des prix qui varient : avec ${prixEnClair(verdict.prixN.prix)} (au rabais le plus proche de celui du matériel du voisin), ou avec le dernier prix payé, ${prixEnClair(avecDernier.prixN.prix)}. Deux prix sont proposés.`,
        })
    : r;
  const remarques = enOrdre(rr);
  return {
    propose: true,
    prix: arrondi5(brut),
    brut,
    avecDernier,
    memeMateriel: verdict.memeMateriel,
    confiance: remarques.length === 0 ? "proche" : "à vérifier",
    voisin: v,
    ancien,
    nouveau,
    a: verdict.a,
    n: verdict.n,
    prixA: verdict.prixA,
    prixN: verdict.prixN,
    lignes: [
      { libelle: "Prix posé du poste voisin", montant: pv, detail: v.poste.designation },
      { libelle: "− son matériel", montant: -verdict.a, detail: `${ancien.article.designation ?? ""} ${verdict.prixA.prix}${fois(ancien)} (${verdict.prixA.le ?? "?"})` },
      { libelle: "+ le nouveau matériel", montant: verdict.n, detail: `${nouveau.article.designation ?? ""} ${verdict.prixN.prix}${fois(nouveau)} (${verdict.prixN.le ?? "?"})` },
    ],
    remarques,
  };
}

/** La dimension qui compte pour une famille : l'épaisseur (panneaux, isolants), la section (lattes, bois), sinon aucune. */
function dimensionDe(famille: string | undefined): "epaisseur" | "section" | null {
  const c = FAMILLES.find((f) => f.nom === famille)?.cotes;
  return c === "epaisseur" ? "epaisseur" : c === "section" ? "section" : null;
}

/** Un contre-lattage n'est pas un lattage : le rôle dit par le mot, quand il est dit. */
const estContre = (t: string) => /\bcontre-?latt/.test(normaliser(t));

/**
 * Un poste de la bibliothèque est-il du même ouvrage que le poste sans prix (pour le proposer d'un appui) : même matière
 * principale, et pas un contre-lattage pour un lattage (ni l'inverse). Sans matière reconnue : des mots communs à moitié.
 */
export function memeOuvrage(poste: { designation: string }, candidat: { designation: string }): boolean {
  const fp = famillesDe(poste.designation)[0];
  const fc = famillesDe(candidat.designation)[0];
  if (!fp) return jaccard(mots(poste.designation), mots(candidat.designation)) >= 0.5;
  return fp === fc && estContre(poste.designation) === estContre(candidat.designation);
}

/**
 * À quel point un poste de la bibliothèque ressemble à un poste sans prix, pour ranger la liste « Choisir le poste voisin »
 * (jamais pour choisir tout seul : voisins() reste strict). Le même ouvrage d'abord (même matière principale, pas un
 * contre-lattage pour un lattage), puis les matières communes, puis la dimension qui compte pour la famille, la plus proche
 * d'abord (l'épaisseur d'un panneau, la section d'une latte), puis les mots communs. Plus haut : plus ressemblant.
 */
export function ressemblance(poste: { designation: string }, candidat: { designation: string }): number {
  const fp = famillesDe(poste.designation);
  const fc = famillesDe(candidat.designation);
  let s = 0;
  if (memeOuvrage(poste, candidat)) s += 4;
  else if (fp[0] && fp[0] === fc[0]) s += 2;
  s += fp.filter((f) => fc.includes(f)).length;
  if (fp[0] && fp[0] === fc[0]) {
    const dim = dimensionDe(fp[0]);
    const cp = lireCotes(partieDe(poste.designation, fp[0]));
    const cc = lireCotes(partieDe(candidat.designation, fp[0]));
    if (dim === "epaisseur" && cp.epaisseurs.length === 1 && cc.epaisseurs.length >= 1) {
      const ecart = Math.min(...cc.epaisseurs.map((e) => Math.abs(e - cp.epaisseurs[0])));
      s += ecart < 0.01 ? 2 : 1 - Math.min(1, ecart / Math.max(cp.epaisseurs[0], 1));
    }
    if (dim === "section" && cp.sections.length === 1 && cc.sections.length >= 1) {
      const [a, b] = cp.sections[0];
      const ecart = Math.min(...cc.sections.map(([x, y]) => Math.abs(x - a) + Math.abs(y - b)));
      s += ecart < 0.01 ? 2 : 1 - Math.min(1, ecart / Math.max(a + b, 1));
    }
  }
  return s + jaccard(mots(poste.designation), mots(candidat.designation));
}

/**
 * Ce qui distingue un poste de la bibliothèque, à montrer sous sa désignation coupée : la dimension qui compte pour sa famille,
 * lue dans la partie qui parle de la matière, avec celle du poste : « Épaisseur 140 mm (ce poste : 60 mm) », « Même épaisseur
 * (25 mm) », « Section 45x50 mm (ce poste : 27x60 mm) ». Jamais une épaisseur pour une latte (un entraxe de 240 mm n'en est
 * pas une), jamais plusieurs valeurs ni des couches (« 2x120 mm (240 mm) ») : dans le doute, rien. Rien d'inventé.
 */
export function coteDistinctive(poste: { designation: string }, candidat: { designation: string }): string | null {
  // La matière du poste proposé lui-même, et seulement si c'est aussi celle du poste à chiffrer : sinon un nombre lu dans
  // sa désignation (une vis de 35 mm, une bande de 100 mm) serait étiqueté « Épaisseur » sans en être une.
  const famille = famillesDe(candidat.designation)[0];
  const dim = dimensionDe(famille);
  if (!famille || !dim || !famillesDe(poste.designation).includes(famille)) return null;
  const c = lireCotes(partieDe(candidat.designation, famille));
  const p = lireCotes(partieDe(poste.designation, famille));
  if (c.couches !== 1) return null;
  if (dim === "epaisseur") {
    if (c.epaisseurs.length !== 1) return null;
    const ec = enNombre(c.epaisseurs[0]);
    const lue = p.couches === 1 && p.epaisseurs.length === 1 ? enNombre(p.epaisseurs[0]) : null;
    if (lue === ec) return `Même épaisseur (${ec} mm)`;
    return `Épaisseur ${ec} mm${lue ? ` (ce poste : ${lue} mm)` : ""}`;
  }
  if (c.sections.length !== 1) return null;
  const sc = c.sections[0].join("x");
  const sp = p.sections.length === 1 ? p.sections[0].join("x") : null;
  if (sp === sc) return `Même section (${sc} mm)`;
  return `Section ${sc} mm${sp ? ` (ce poste : ${sp} mm)` : ""}`;
}

/** Le voisin d'un poste, choisi par le patron dans sa bibliothèque : sa ressemblance (mots) et ce qui change, comme voisins(). */
export function voisinChoisi(poste: { designation: string }, choisi: PosteBiblio): Voisin {
  return { poste: choisi, score: Number(jaccard(mots(poste.designation), mots(choisi.designation)).toFixed(2)), change: ceQuiChange(choisi.designation, poste.designation) };
}

/**
 * Le matériel d'un poste de la bibliothèque, tel que le patron l'a confirmé (le lien) : l'article et sa quantité par unité du
 * poste. La quantité porte la conversion (2 m² de plaque par m² de cloison, 0.02 m³ de bois par mètre).
 */
export function materielDuLien(article: ArticleAchat, quantite: number, famille?: string | null): Materiel {
  return {
    article,
    famille: famille ?? famillesDe(texteArticle(article))[0] ?? "",
    prix_par_unite: article.dernier_prix * quantite,
    facteur: quantite,
    conversion: quantite !== 1 ? `${Number(quantite.toFixed(6))} par unité du poste` : null,
  };
}

/**
 * La quantité de matériel par unité que la désignation DIT, 1 compris : « 1 plaque » d'un doublage : 1 ; « 1 plaque par face »
 * ou « une plaque par face » d'une cloison : 2 ; « 2 plaques par face » : 4 ; « 2 couches » : 2. Rien d'écrit (« Cloison
 * Fermacell 15 mm ») : null, la désignation est muette. Sert à savoir si deux postes disent la même chose de leur quantité.
 */
export function quantiteDite(designation: string): number | null {
  const famille = famillesDe(designation)[0];
  const t = normaliser(designation);
  if (famille === "fibres-gypse" || famille === "plaque-platre") {
    return /\b[1-3]\s*(x\s*[1-3]\s*)?plaques?\b|\bpar face\b/.test(t) ? plaquesParUnite(designation) : null;
  }
  if (!famille) return null;
  const c = lireCotes(partieDe(designation, famille));
  return c.couches > 1 ? c.couches : null;
}

/**
 * Ce que la désignation dit de la quantité de matériel par unité du poste, à proposer d'un appui (jamais posé d'office) :
 * « 1 plaque par face » d'une cloison : 2 ; « 2 x 2 plaques … par face » : 4 ; « 2 couches 2x150 mm » : 2. Rien d'écrit : null.
 */
export function quantiteLue(designation: string): { texte: string; nombre: number } | null {
  const t = normaliser(designation);
  const familles = famillesDe(designation);
  if (familles[0] === "fibres-gypse" || familles[0] === "plaque-platre") {
    const n = plaquesParUnite(designation);
    if (n === 1) return null;
    const m = t.match(/\b[1-3]\s*x\s*[1-3]\s*plaques?\b[^,;]*?\bpar face\b|\b[1-3]\s*plaques?\b[^,;]*?\bpar face\b|\b[1-3]\s*x\s*[1-3]\s*plaques?\b|\b[1-3]\s*plaques?\b/);
    const brut = m ? m[0].replace(/\s+/g, " ") : `${n} plaques`;
    // Le texte lu, court : « 1 plaque par face », sans les cotes du milieu (« 1 plaque standard 12.5 mm par face »).
    const texte = brut.replace(/^(([1-3]\s*x\s*)?[1-3]\s*plaques?)\b.*\b(par face)$/, "$1 $3");
    return { texte, nombre: n };
  }
  const c = lireCotes(partieDe(designation, familles[0] ?? ""));
  if (c.couches > 1) return { texte: `${c.couches} couches`, nombre: c.couches };
  return null;
}

/**
 * Le prix proposé pour un poste sans prix. Les voisins sont essayés du plus proche au moins proche ; pour chacun, les paires
 * (matériel du voisin, matériel du poste) possibles : une paire de la même gamme chez le fournisseur l'emporte (PBM 030 de
 * 140 et de 200 mm plutôt qu'un rouleau Uniroll) ; plusieurs paires possibles sans gamme commune : rien (à choisir). Le premier
 * calcul que les garde-fous laissent passer est proposé ; sinon rien, avec la dernière raison.
 */
export function proposerPrix(d: {
  poste: { designation: string; unit: string | null };
  bibliotheque: readonly PosteBiblio[];
  articles: readonly ArticleAchat[];
  aujourdhui: string;
}): Proposition {
  const { poste, bibliotheque, articles, aujourdhui } = d;
  const tous = voisins(poste, bibliotheque);
  const famille = famillesDe(poste.designation)[0];
  const seul = trouverMateriel({ texte: poste.designation, unit: poste.unit }, articles);
  const materiel = seul.trouve ? seul.materiel : null;
  if (!famille) return { propose: false, raison: "Le poste ne nomme pas de matériel reconnu.", materiel: null, voisin: tous[0] ?? null };
  if (tous.length === 0) return { propose: false, raison: "Aucun poste voisin dans votre bibliothèque (même ouvrage, même unité).", materiel, voisin: null };
  const nouveaux = materielsPossibles({ texte: poste.designation, unit: poste.unit, famille }, articles).possibles;
  if (nouveaux.length === 0) return { propose: false, raison: `Matériel du poste : ${seul.trouve ? "" : seul.raison}`, materiel: null, voisin: tous[0] };
  // La raison dite à l'écran : celle d'un garde-fou si l'un a refusé un calcul, sinon la première rencontrée.
  let derniere = "";
  let refusGardeFou = "";
  for (const v of tous) {
    const anciens = materielsPossibles({ texte: v.poste.designation, unit: v.poste.unit, famille }, articles).possibles;
    if (anciens.length === 0) {
      derniere ||= `Aucun prix d'achat pour le matériel des postes voisins (le plus proche : « ${v.poste.designation.slice(0, 60)}… »).`;
      continue;
    }
    const paires = anciens.flatMap((a) => nouveaux.filter((n) => n.article.cle !== a.article.cle).map((n) => ({ a, n, gamme: memeGamme(a.article, n.article) })));
    const memeG = paires.filter((p) => p.gamme);
    const choix = memeG.length === 1 ? memeG[0] : memeG.length === 0 && paires.length === 1 ? paires[0] : null;
    if (!choix) {
      derniere ||= paires.length === 0 ? "Le voisin et le poste ont le même article." : `${paires.length} façons d'apparier les matériels du voisin et du poste : à choisir.`;
      continue;
    }
    const r = calculer({ poste, voisin: v, ancien: choix.a, nouveau: choix.n, aujourdhui });
    if (!r.propose) {
      refusGardeFou ||= r.raison;
      continue;
    }
    return r;
  }
  return { propose: false, raison: refusGardeFou || derniere, materiel, voisin: tous[0] };
}

// ——— La recherche du matériel (écrans) ———

/** Le nom court d'une famille, comme on le tape : il préremplit la recherche et rend un article trouvable par sa famille. */
export const LIBELLE_FAMILLE: Readonly<Record<string, string>> = {
  "fibres-gypse": "fibres-gypse",
  "plaque-platre": "plaque de plâtre",
  osb: "OSB",
  "trois-plis": "3 plis",
  "panneau-coffrage": "panneau de coffrage",
  "fibres-bois": "fibres de bois",
  laine: "laine",
  xps: "XPS",
  pir: "PIR",
  eps: "EPS",
  "fibres-ciment": "fibres-ciment",
  "tuile-faitiere": "faîtière",
  "tuile-virevent": "virevent",
  tuile: "tuile",
  "lames-bois": "lames",
  latte: "latte",
  carrelet: "carrelet",
  "lamelle-colle": "lamellé-collé",
  "bois-massif": "bois massif",
  carrelage: "carrelage",
  "tuyau-pvc": "tuyau PVC",
  "pare-vapeur": "pare-vapeur",
  "sous-toiture": "sous-toiture",
};

/**
 * Les mots qu'un poste emploie pour une famille et qu'une facture n'imprime pas (« laine minérale » pour « PBM 030 ») : ils
 * rendent l'article trouvable par la recherche, rien de plus (aucune famille nouvelle, rien en base).
 */
const MOTS_FAMILLE: Readonly<Record<string, string>> = {
  "fibres-gypse": "fibres gypse plaque plaques",
  "plaque-platre": "plaque plaques platre",
  osb: "panneau panneaux",
  "trois-plis": "trois plis panneau panneaux",
  "fibres-bois": "fibres bois isolant isolation",
  laine: "laine minerale verre roche pierre isolant isolation",
  xps: "isolant isolation",
  pir: "isolant isolation",
  eps: "isolant isolation polystyrene",
  "lames-bois": "lames lambris bardage",
  latte: "latte lattes lattage",
  "lamelle-colle": "lamelle colle bois",
  "bois-massif": "bois massif",
  carrelage: "carrelage carreaux gres",
  "tuyau-pvc": "tuyau tuyaux pvc",
};

const enNombre = (n: number) => String(Number(n.toFixed(2)));

/**
 * Ce que la recherche du matériel tape d'abord pour un poste : le nom court de sa famille et sa cote (« laine 200 »,
 * « fibres-gypse 12.5 », « latte 27x60 ») ; sans famille reconnue : rien (le patron tape).
 */
export function rechercheDuPoste(designation: string): string {
  const famille = famillesDe(designation)[0];
  if (!famille) return "";
  const c = lireCotes(partieDe(designation, famille));
  const libelle = LIBELLE_FAMILLE[famille] ?? famille;
  if (c.epaisseurs.length === 1) return `${libelle} ${enNombre(c.epaisseurs[0])}`;
  if (c.sections.length === 1) return `${libelle} ${c.sections[0].join("x")}`;
  if (c.diametres.length === 1) return `${libelle} ${c.diametres[0]}`;
  return libelle;
}

/** Un article tel que la recherche le voit (son numéro, quand il en a un, se cherche aussi). */
type ArticleCherche = ArticleAchat & { numero?: string | null };

/** Les mots d'un article pour la recherche : désignation, complément, fournisseur, numéro, et le nom de sa famille. */
function jetons(a: ArticleCherche): string[] {
  const famille = famillesDe(texteArticle(a))[0];
  const brut = normaliser(`${texteArticle(a)} ${a.fournisseur} ${a.numero ?? ""} ${famille ? `${famille} ${LIBELLE_FAMILLE[famille] ?? ""} ${MOTS_FAMILLE[famille] ?? ""}` : ""}`);
  const t = brut
    .split(/[\s,()/+;:*]+/)
    .map((x) => x.replace(/[.:'-]+$/, ""))
    .filter(Boolean);
  // « 2500x675mm » se cherche aussi par « 2500 » et « 675mm » ; « fibres-gypse » par « fibres » et « gypse ».
  const parts = t.flatMap((x) => (/^\d+(\.\d+)?x\d/.test(x) ? x.split("x") : x.includes("-") ? x.split("-") : []));
  return [...t, ...parts];
}

/**
 * La recherche libre dans les prix d'achat : chaque mot tapé doit se trouver dans l'article. Un nombre se compare entier
 * (« 15 » trouve « 15MM », jamais « 1500X1000MM ») ; un mot, par son début. Le nom de la famille compte comme un mot de
 * l'article : « laine 200 » trouve « PBM 030 ép. 200 mm ».
 */
export function chercherArticles<A extends ArticleCherche>(q: string, articles: readonly A[]): A[] {
  const motsTapes = normaliser(q)
    .split(/[\s/,]+/)
    .map((m) => m.replace(/[.:]+$/, ""))
    .filter(Boolean);
  if (motsTapes.length === 0) return [];
  const trouve = (m: string, t: string) => t === m || t === `${m}mm` || (!/^\d/.test(m) && t.startsWith(m));
  return articles.filter((a) => {
    const j = jetons(a);
    return motsTapes.every((m) => j.some((t) => trouve(m, t)));
  });
}

/**
 * Les articles à montrer pour un poste : ceux que les règles strictes retiennent (même famille, mêmes cotes, unité
 * convertible) d'abord, marqués « pour ce poste », puis le reste de la recherche, le plus récent d'abord. Sans texte : les
 * articles retenus seuls. Une seule sorte de prix : les prix payés.
 */
export function articlesPourLePoste<A extends ArticleCherche>(
  poste: { designation: string; unit: string | null },
  articles: readonly A[],
  q: string,
): { articles: A[]; pourLePoste: ReadonlySet<string> } {
  const payes = articles.filter((a) => a.sorte === "paye");
  const pour = new Set(materielsPossibles({ texte: poste.designation, unit: poste.unit }, payes).possibles.map((m) => m.article.cle));
  const liste = q.trim() ? chercherArticles(q, payes) : payes.filter((a) => pour.has(a.cle));
  const tri = [...liste].sort((x, y) => Number(pour.has(y.cle)) - Number(pour.has(x.cle)) || (y.dernier_le ?? "").localeCompare(x.dernier_le ?? "") || y.achats - x.achats);
  return { articles: tri, pourLePoste: pour };
}

/** Un article payé à des prix qui varient de plus de VARIATION_MAX : ses deux bornes se montrent, jamais un seul chiffre. */
export function bornesDuPrix(a: Pick<ArticleAchat, "prix_min" | "prix_max">): [number, number] | null {
  return a.prix_max > a.prix_min * (1 + VARIATION_MAX) ? [a.prix_min, a.prix_max] : null;
}
