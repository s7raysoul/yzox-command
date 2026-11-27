// MAQUETTE « l'aide devant un poste de devis sans prix », en trois étapes (choix du patron, 27.11.2026). Les exemples, tirés des
// vraies données locales (lecture seule, 27.11.2026) : les articles payés de prix_achat_lignes (Gétaz-Miauton), les postes de
// la bibliothèque (price_items), et les calculs de l'étude, refaits avec garder() de src/achats/poste-sans-prix.ts. Rien n'est lu
// ici : tout est recopié. Une seule exception, dite à l'écran : l'exemple « proche » (aucun calcul n'est proche aujourd'hui).

import { formatAmount } from "@/estimates/numbers";

export const AUJOURDHUI = "2026-11-27";

/**
 * Un prix d'achat à l'écran, comme prixEnClair de src/achats/prix-achat.ts (au centime dès 1 franc). Recopié : hors du module
 * des achats, aucun fichier n'importe @/achats (garde-fou de prix-achat.test.ts, « rien de ce que voit un client… »). L'écran
 * construit devra faire entrer le panneau d'un poste dans ce garde-fou, sans ouvrir l'espace du client.
 */
export function prixEnClair(prix: number): string {
  if (Math.abs(prix) >= 1) return formatAmount(prix);
  const [ent, dec = ""] = prix.toFixed(4).split(".");
  return `${ent}.${dec.replace(/0+$/, "").padEnd(2, "0")}`;
}

/** Un article des prix d'achat, comme une ligne de /prix-achat (prix payés seulement). */
export type ArticleMaquette = {
  id: string;
  /** Telle qu'imprimée sur la facture. */
  designation: string;
  complement: string;
  /** Court, pour une phrase (« Fermacell 15 mm »). */
  court: string;
  fournisseur: string;
  /** Prix nets par m², du plus récent au plus ancien, avec le rabais imprimé et la date. */
  prix: { prix: number; rabais: number | null; le: string }[];
  /** Exemple inventé (l'état « proche ») : dit à l'écran. */
  exemple?: boolean;
};

export const ARTICLES: ArticleMaquette[] = [
  {
    id: "3plis-27",
    designation: "3 PLIS EPICEA C/C 27MM",
    complement: "AW100 5000X2050MM (PQT 20 PCES)",
    court: "3 plis épicéa 27 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [
      { prix: 27.42, rabais: -40, le: "2026-09-16" },
      { prix: 27.42, rabais: -40, le: "2026-09-09" },
    ],
  },
  {
    id: "fermacell-15",
    designation: "FERMACELL 15MM ART 72101",
    complement: "1500X1000MM",
    court: "Fermacell 15 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [
      { prix: 20.75, rabais: null, le: "2026-10-14" },
      { prix: 13.4875, rabais: -35, le: "2026-07-29" },
    ],
  },
  {
    id: "fermacell-125-tb",
    designation: "Fermacell 12,5mm Art 71324",
    complement: "avec bordure TB 1000x1250mm, bordure sur quatre côtés",
    court: "Fermacell 12,5 mm à bordure TB",
    fournisseur: "Gétaz-Miauton",
    prix: [{ prix: 11.803, rabais: -26, le: "2026-08-19" }],
  },
  {
    id: "pbm-60",
    designation: "PBM 030 ép. 60 mm panneau",
    complement: "125x60 cm Isover",
    court: "laine PBM 030, 60 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [
      { prix: 11.3491, rabais: -52, le: "2026-08-19" },
      { prix: 11.3491, rabais: -52, le: "2026-08-12" },
    ],
  },
  {
    id: "pbm-140",
    designation: "PBM 030 ép. 140 mm panneau",
    complement: "125x60 cm Isover",
    court: "laine PBM 030, 140 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [
      { prix: 25.6342, rabais: -52, le: "2026-08-19" },
      { prix: 25.6342, rabais: -52, le: "2026-08-12" },
    ],
  },
  {
    id: "pbm-200",
    designation: "PBM 030 ép. 200 mm panneau",
    complement: "125x60 cm Isover",
    court: "laine PBM 030, 200 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [{ prix: 36.2185, rabais: -52, le: "2026-08-19" }],
  },
  {
    id: "uniroll-200",
    designation: "Uniroll 034 EP 200 mm Rl",
    complement: "2,20x1,20 m Isover",
    court: "laine Uniroll 034, 200 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [
      { prix: 18.282, rabais: -52, le: "2026-08-19" },
      { prix: 18.282, rabais: -52, le: "2026-08-12" },
    ],
  },
  {
    id: "isorigid-80",
    designation: "Isover Isorigid ép. 80 mm",
    complement: "panneau 237 x 57 cm",
    court: "Isorigid 80 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [{ prix: 22.2048, rabais: -40, le: "2026-09-02" }],
  },
  {
    id: "osb-15",
    designation: "OSB-3 PP R+C EGGER NON PONCE",
    complement: "S/FORMALDEHIDE 15MM 2500X675MM",
    court: "OSB/3 Egger 15 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [{ prix: 11.375, rabais: -65, le: "2026-09-02" }],
  },
  {
    id: "osb-25",
    designation: "OSB-3 PP R+C EGGER NON PONCE",
    complement: "S/FORMALDEHIDE 25MM 2500X675MM",
    court: "OSB/3 Egger 25 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [{ prix: 12.166, rabais: -78, le: "2026-07-27" }],
  },
  {
    // Exemple inventé pour l'état « proche » : aucun OSB de 18 mm n'a été payé.
    id: "osb-18-exemple",
    designation: "OSB-3 PP R+C EGGER NON PONCE",
    complement: "S/FORMALDEHIDE 18MM 2500X675MM",
    court: "OSB/3 Egger 18 mm",
    fournisseur: "Gétaz-Miauton",
    prix: [{ prix: 13.65, rabais: -65, le: "2026-09-02" }],
    exemple: true,
  },
];

export const article = (id: string) => ARTICLES.find((a) => a.id === id)!;

/** Les articles qu'une recherche montre : chaque mot doit s'y trouver (désignation, complément, fournisseur). L'exemple inventé
 * n'est jamais montré. */
export function chercher(q: string): ArticleMaquette[] {
  const plat = (t: string) =>
    t
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/(\d),(\d)/g, "$1.$2");
  const mots = plat(q).split(/[\s/]+/).filter(Boolean);
  if (mots.length === 0) return [];
  // Un nombre se compare entier (« 15 » trouve « 15MM », jamais « 1500X1000MM ») ; un mot, par son début. La famille compte
  // comme un mot de l'article : « laine » trouve PBM et Uniroll (les familles de poste-sans-prix.ts).
  const trouve = (m: string, t: string) => t === m || t === `${m}mm` || (!/^\d/.test(m) && t.startsWith(m));
  return ARTICLES.filter((a) => !a.exemple).filter((a) => {
    const jetons = plat(`${a.designation} ${a.complement} ${a.fournisseur} ${FAMILLE[a.id] ?? ""}`).split(/[\s,()/]+/);
    return mots.every((m) => jetons.some((t) => trouve(m, t)));
  });
}

/** Le nom de famille d'un article (motifs de FAMILLES, poste-sans-prix.ts), pour la recherche. */
const FAMILLE: Record<string, string> = {
  "pbm-60": "laine minérale",
  "pbm-140": "laine minérale",
  "pbm-200": "laine minérale",
  "uniroll-200": "laine minérale",
  "isorigid-80": "laine minérale",
  "3plis-27": "trois plis",
  "fermacell-15": "fibres-gypse plaque",
  "fermacell-125-tb": "fibres-gypse plaque",
  "osb-15": "osb panneau",
  "osb-25": "osb panneau",
};

/** Un poste de la bibliothèque d'une entreprise (prix posé). */
export type PosteBiblio = {
  id: string;
  entreprise: string;
  designation: string;
  /** Court, pour une phrase. */
  court: string;
  prix: number;
  /** Le lien « ce poste utilise cet article » quand il est déjà retenu, et combien par m². */
  lie?: { article: string; parUnite: number };
  /** Ce qui se lit dans sa désignation pour la quantité (« 1 plaque par face »), et ce que cela fait. */
  quantiteLue?: { texte: string; nombre: number };
};

export const BIBLIOTHEQUE: PosteBiblio[] = [
  {
    id: "cloison-fg-125",
    entreprise: "FS Plâtrerie",
    designation:
      "Cloison en plaques fibres-gypse 12.5 mm (type fermacell / Rigidur), ossature CW 75 / UW 75, 1 plaque par face, laine minérale 60 mm, joints collés/enduits Q2, hauteur jusqu'à 3.00 m",
    court: "Cloison fibres-gypse 12.5 mm",
    prix: 94.05,
    quantiteLue: { texte: "1 plaque par face", nombre: 2 },
  },
  {
    id: "cloison-h2",
    entreprise: "FS Plâtrerie",
    designation: "Cloison hydrofuge sur ossature CW 75 / UW 75, 1 plaque hydrofuge H2 (RBI/GKBI) 12.5 mm par face, laine minérale 60 mm, joints Q2, pour locaux humides, hauteur jusqu'à 3.00 m",
    court: "Cloison hydrofuge 12.5 mm",
    prix: 86.45,
    quantiteLue: { texte: "1 plaque par face", nombre: 2 },
  },
  {
    id: "cloison-100",
    entreprise: "FS Plâtrerie",
    designation: "Cloison légère type 100 mm sur ossature CW 75 / UW 75, 1 plaque standard 12.5 mm par face, laine minérale 60 mm, joints Q2, hauteur jusqu'à 3.00 m",
    court: "Cloison légère 100 mm",
    prix: 80.6,
    quantiteLue: { texte: "1 plaque par face", nombre: 2 },
  },
  {
    id: "3plis-19",
    entreprise: "MS Charpente",
    designation: "Panneaux 3 plis épicéa 19 mm rainés-crêtés, posés vissés sur ossature ou solivage, y compris coupes et fixations",
    court: "Panneaux 3 plis épicéa 19 mm",
    prix: 55.2,
  },
  {
    id: "laine-140",
    entreprise: "MS Charpente",
    designation:
      "Isolation thermique entre chevrons ou montants d'ossature, panneaux/feutres de laine minérale autoserrants, lambda D max. 0.036 W/mK, RF1, épaisseur 140 mm, y compris coupes et ajustements",
    court: "Isolation laine minérale 140 mm",
    prix: 32.0,
    lie: { article: "pbm-140", parUnite: 1 },
  },
  {
    id: "osb-15",
    entreprise: "MS Charpente",
    designation: "Panneaux OSB/3 épaisseur 15 mm, posés cloués/vissés sur ossature, chevrons ou solivage, y compris coupes et fixations",
    court: "Panneaux OSB/3 15 mm",
    prix: 32.2,
    lie: { article: "osb-15", parUnite: 1 },
  },
];

export const posteBiblio = (id: string) => BIBLIOTHEQUE.find((p) => p.id === id)!;

/** Le poste du devis, sans prix. */
export type PosteDevis = {
  id: string;
  rang: number;
  /** Numéro du poste dans l'offre (F). */
  position: string;
  entreprise: string;
  designation: string;
  quantite: number;
  unite: string;
  /** Ce que la règle stricte trouve : « sur » (même produit, même épaisseur, même unité), « choisir » (plusieurs prix), « aucun »
   * (main-d'œuvre, régie). */
  materiel: { sorte: "sur"; article: string; parUnite: number; lu?: string } | { sorte: "choisir"; recherche: string } | { sorte: "aucun" };
  /** Les postes voisins de la bibliothèque, du plus proche au moins proche. */
  voisins: string[];
};

export const POSTES: Record<string, PosteDevis> = {
  "3plis": {
    id: "3plis",
    rang: 3,
    position: "211.3",
    entreprise: "MS Charpente",
    designation: "Panneaux 3 plis épicéa 27 mm, posés vissés sur solivage, y compris coupes et fixations",
    quantite: 36,
    unite: "m²",
    materiel: { sorte: "sur", article: "3plis-27", parUnite: 1 },
    voisins: ["3plis-19"],
  },
  fermacell: {
    id: "fermacell",
    rang: 4,
    position: "212.1",
    entreprise: "FS Plâtrerie",
    designation: "Cloison en plaques Fermacell 15 mm, ossature CW 75 / UW 75, 1 plaque par face, laine minérale 60 mm, joints Q2",
    quantite: 42,
    unite: "m²",
    materiel: { sorte: "sur", article: "fermacell-15", parUnite: 2, lu: "1 plaque par face" },
    voisins: ["cloison-fg-125", "cloison-h2", "cloison-100"],
  },
  laine60: {
    id: "laine60",
    rang: 5,
    position: "213.0",
    entreprise: "MS Charpente",
    designation: "Isolation entre chevrons, laine minérale autoserrante 60 mm, y compris coupes et ajustements",
    quantite: 58,
    unite: "m²",
    materiel: { sorte: "sur", article: "pbm-60", parUnite: 1 },
    voisins: ["laine-140"],
  },
  osb25: {
    id: "osb25",
    rang: 2,
    position: "211.2",
    entreprise: "MS Charpente",
    designation: "Panneaux OSB/3 25 mm non poncés, vissés sur solivage, y compris coupes",
    quantite: 24,
    unite: "m²",
    materiel: { sorte: "sur", article: "osb-25", parUnite: 1 },
    voisins: ["osb-15"],
  },
  osb18: {
    id: "osb18",
    rang: 1,
    position: "211.1",
    entreprise: "MS Charpente",
    designation: "Panneaux OSB/3 18 mm, vissés sur ossature, y compris coupes et fixations",
    quantite: 30,
    unite: "m²",
    materiel: { sorte: "sur", article: "osb-18-exemple", parUnite: 1 },
    voisins: ["osb-15"],
  },
  laine200: {
    id: "laine200",
    rang: 6,
    position: "412.0",
    entreprise: "FS Plâtrerie",
    designation: "Isolation en laine minérale 200 mm posée en nappe sur plafond suspendu",
    quantite: 60,
    unite: "m²",
    materiel: { sorte: "choisir", recherche: "laine 200" },
    voisins: [],
  },
  regie: {
    id: "regie",
    rang: 7,
    position: "R.1",
    entreprise: "FS Plâtrerie",
    designation: "Travaux en régie, ouvrier qualifié",
    quantite: 16,
    unite: "h",
    materiel: { sorte: "aucun" },
    voisins: [],
  },
};

// ——— Le calcul, tel que l'étude l'a fait (garder() et arrondi5() de src/achats/poste-sans-prix.ts) ———

export type Verdict =
  | { sorte: "proche"; raison: string }
  | { sorte: "verifier"; raison: string; autres: string[] }
  | { sorte: "refuse"; raison: string };

/**
 * Le verdict de chaque paire (voisin, poste) des exemples, recopié du calcul réel puis dit avec des mots simples. Une paire absente
 * de cette table : le voisin n'a pas de matériel retenu, ou la recherche ne trouve rien.
 */
export const VERDICTS: Record<string, Verdict> = {
  // 94.05 − 2 × 11.80 + 2 × 13.49 = 97.42, arrondi à 97.40. Quatre remarques de garder(), les deux du 15 mm réunies.
  "cloison-fg-125|fermacell": {
    sorte: "verifier",
    raison: "Les deux plaques ne sont pas de la même gamme : l'une a une bordure TB, l'autre non.",
    autres: [
      "La plaque de 12,5 mm n'a été payée qu'une fois.",
      "La plaque de 15 mm a été payée 13.49 le 29 juil. et 20.75 le 14 oct. : c'est 13.49 qui compte ici, payé au même rabais que l'autre plaque.",
    ],
  },
  // 32.00 − 25.63 + 11.35 = 17.72, arrondi à 17.70.
  "laine-140|laine60": {
    sorte: "verifier",
    raison: "Le matériel fait 80 % du prix posé de votre poste voisin : il reste peu pour la pose.",
    autres: ["Avec 60 mm, le matériel ferait encore 64 % du prix proposé."],
  },
  // Rabais −65 % et −78 % : garder() refuse (plus de 10 points d'écart).
  "osb-15|osb25": { sorte: "refuse", raison: "Les rabais des deux matériels sont trop différents pour comparer (−65 % et −78 %)." },
  // Exemple inventé (aucun OSB de 18 mm n'a été payé) : 32.20 − 11.375 + 13.65 = 34.475, arrondi à 34.50.
  "osb-15|osb18": { sorte: "proche", raison: "Même gamme chez le fournisseur, même rabais, prix récents." },
};

/** Le prix proposé arrondi aux 5 centimes (arrondi5 de poste-sans-prix.ts). */
export const arrondi5 = (x: number) => Math.round(x * 20) / 20;

/** Le prix d'un article qui compte dans un calcul : au même niveau de rabais que l'autre matériel (prixComparables), sinon le
 * dernier. Pour les exemples : le premier prix dont le rabais est imprimé. */
export function prixRetenu(a: ArticleMaquette) {
  return a.prix.find((p) => p.rabais !== null) ?? a.prix[0];
}
