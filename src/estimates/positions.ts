import { parseSwissNumber, round2 } from "./numbers";
import { DESIGNATION, UNIT, findHeader, normalizeHeader, referenceCase, type ColumnSpec, type EtatCase, type Feuille, type Table } from "./sheet";

export const MAX_POSITIONS = 1500;
const MAX_DESIGNATION = 1000;
const MAX_CONTEXT = 200;

export type Confidence = "haute" | "moyenne" | "faible";

/** Position d'une série de prix, telle qu'enregistrée dans estimates.positions. */
export type EstimatePosition = {
  /** Ligne du fichier d'origine. */
  row: number;
  position: string | null;
  designation: string;
  /** Titres de chapitre qui précèdent la position. */
  context: string | null;
  quantity: number;
  unit: string | null;
  matched_item_id: string | null;
  /** Désignation de l'article de la bibliothèque au moment du rapprochement. */
  item_label: string | null;
  /** Unité de l'article de la bibliothèque au moment du rapprochement (absente : chiffrage d'avant, l'unité n'est pas sûre). */
  item_unit?: string | null;
  unit_price: number | null;
  total: number | null;
  confidence: Confidence | null;
  note: string | null;
  /** Prix modifié à la main après le rapprochement. */
  edited?: boolean;
  /** Prix saisi à la main repris d'un chiffrage précédent (même poste, même unité) : à vérifier. Effacé quand le prix est retapé. */
  prix_repris?: boolean;
  /** Le prix repris l'était pour une autre quantité (celle du chiffrage précédent) : dit dans « à vérifier ». */
  quantite_avant?: number;
  // Où est le poste dans le fichier de l'adjudicateur (lecture fidèle, pour remplir son bordereau sans rien abîmer) :
  /** Nom et rang (1 pour la première) de la feuille. */
  feuille?: string;
  feuille_rang?: number;
  /** La case du prix unitaire (« E12 ») ; null : pas de colonne de prix dans cette feuille. */
  case_prix?: string | null;
  /** La case du montant (« F12 »), s'il y a une colonne de montant. */
  case_total?: string | null;
  /** L'état de la case du prix à la lecture, et si la feuille protégée la verrouille. */
  etat_case_prix?: EtatCase | null;
  case_verrouillee?: boolean;
  /** La case du prix est sur une colonne masquée. */
  case_masquee?: boolean;
  /** L'adjudicateur limite les valeurs de la case du prix (validation des données). */
  case_validee?: boolean;
  /** La formule de la case du montant (« C8*E8 ») ; null : pas de formule (ou pas de colonne de montant). */
  formule_total?: string | null;
  /** La formule du montant ne cite pas la case du prix visée (colonne décalée ?) : jamais rempli. */
  montant_hors_prix?: boolean;
  /** Poste écrit sur deux lignes (numéro et unité sur la première, quantité sur la seconde) : jamais rempli. */
  deux_lignes?: boolean;
  /** Ce que la ligne portait à la lecture (case → texte) : revérifié avant d'écrire le prix (même fichier, même ligne). */
  verif?: { case: string; texte: string }[];
  /** La lecture du bordereau entier (fichier, feuilles, lignes non lues), gardée sur le premier poste du chiffrage. */
  lecture?: LectureBordereau;
};

/** Une ligne qui ressemble à un poste mais n'est pas chiffrée : sa case de prix reste vide, et le compte rendu dit pourquoi. */
export type PosteNonLu = { feuille: string; feuille_rang: number; row: number; position: string | null; designation: string; unit: string | null; case_prix: string | null; raison: string };
/** Une colonne lue : sa lettre (« E ») et son en-tête tel qu'il est écrit dans le fichier. */
export type ColonneLue = { lettre: string; entete: string };
/** Les colonnes reconnues d'une feuille (null : pas reconnue). */
export type ColonnesLues = Record<"position" | "designation" | "quantite" | "unite" | "prix" | "montant", ColonneLue | null>;
/**
 * Une feuille du bordereau et ce que la lecture en a fait (raison : pourquoi elle n'est pas lue, ou pas remplissable). Pour une
 * feuille lue : sa ligne d'en-tête (ses textes tels quels), les colonnes reconnues, si elle peut recevoir des prix, et ce qui
 * est douteux (montré au patron dans l'aperçu, avant tout remplissage).
 */
export type FeuilleLue = {
  nom: string;
  rang: number;
  lue: boolean;
  raison: string | null;
  /** sousLigne : les textes de la ligne juste sous l'en-tête, au-dessus des colonnes du prix ou du montant (« Fourniture »). */
  entete?: { ligne: number; textes: ColonneLue[]; sousLigne?: ColonneLue[]; /** Le numéro de la ligne de la sous-ligne (une ligne vide peut la séparer de l'en-tête). */ ligneSousLigne?: number };
  /** Les montants de l'adjudicateur : des formules, une colonne sans formule, ou pas de colonne de montant. */
  montants?: "formules" | "sans_formule" | "sans_colonne";
  colonnes?: ColonnesLues;
  remplissable?: boolean;
  douteux?: string[];
  /**
   * S5 : les lignes qui ne sont pas des postes, entre l'en-tête et le dernier poste, qui portent un mot de second prix
   * (« Fourniture », « Pose », « MO », « Main-d'œuvre », « Mat. ») dans la colonne du prix ou la suivante : leur numéro et
   * leurs textes, montrés dans l'aperçu (trois au plus).
   */
  lignesDeuxPrix?: { ligne: number; textes: ColonneLue[] }[];
};

// Un second prix par poste : la fourniture (le matériel, la livraison) d'un côté, la pose (la main-d'œuvre, le montage) de
// l'autre ; en français et en allemand, abréviations comprises.
const MOT_DE_FOURNITURE = /^(fournitures?|fourn\.?|fournit\.?|fourni\.?|mat\.?|mat[ée]riel|mat[ée]riaux|material|materialpreis|livraison|lieferung)$/i;
const MOT_DE_POSE = /^(poses?|mo|m\.o\.?|maindoeuvre|montage|arbeit|lohn)$/i;
// Une même case qui dit les deux à la fois est un seul prix (« Fourniture et pose », « Fourniture posée », « y.c. pose »).
const UN_SEUL_PRIX = /(^|[\s(])(pos(é|ée|és|ées)|compris|comprise|comprises|y\.?\s?c\.?|inkl\.?|inklusive|einschl\.?)($|[\s).,])/i;
// Les petits mots ne comptent pas dans la longueur (« Prix unitaire de fourniture CHF » : trois mots).
const PETITS_MOTS = new Set(["de", "du", "des", "d", "la", "le", "les", "l", "à", "a", "au", "aux", "en", "par", "pour", "chf", "fr", "fr.", "ht", "ttc", "hors", "taxes", "pro", "je", "per", "pro.", "in"]);
/** Au-delà, ce n'est plus un en-tête de colonne mais une phrase (une désignation, une remarque) : pas d'alerte. */
const CASE_COURTE = 40;

/**
 * La case dit-elle un second prix par poste ? Le mot est cherché dans la case (« Prix fourniture », « PU pose », « Fourn. »,
 * « Montage », « Livraison », « Material », « Lohn », « M.-O. »), seulement dans une case courte (au plus 40 caractères et
 * quatre mots, sans compter les petits mots : une désignation comme « Pose de carrelage collé sur chape… » n'en est pas une).
 * Pas d'alerte quand la même case dit fourniture et pose ensemble (« Fourniture et pose », « Fourniture posée », « Pose
 * comprise », « y.c. pose ») : c'est un seul prix. Dans le doute, l'alerte sort (une alerte manquée est plus grave). Module pur.
 */
export function ditUnSecondPrix(texte: string | null | undefined): boolean {
  const t = (texte ?? "").trim().replace(/\s+/g, " ");
  if (!t || t.length > CASE_COURTE) return false;
  const bas = t
    .toLowerCase()
    .replace(/main[\s-]*d['’]?\s*(œ|oe)uvre/g, "maindoeuvre")
    .replace(/\bm\.?\s*-\s*o\.?(?=\s|$)/g, "mo");
  const mots = bas.split(/[\s/|,;:()[\]+&-]+/).filter(Boolean);
  if (mots.filter((m) => !PETITS_MOTS.has(m.replace(/['’]$/, ""))).length > 4) return false;
  const fourniture = mots.some((m) => MOT_DE_FOURNITURE.test(m));
  const pose = mots.some((m) => MOT_DE_POSE.test(m));
  if (!fourniture && !pose) return false;
  // Les deux à la fois (« Fourniture et pose », « Material + Montage »), ou « posée », « compris » : un seul prix.
  if ((fourniture && pose) || UN_SEUL_PRIX.test(bas)) return false;
  return true;
}

/** « F » et « P » (ou « Fourn. » et « P »…) seuls, côte à côte dans la colonne du prix et la suivante : fourniture et pose. */
export function lettresFourniturePose(a: string | null | undefined, b: string | null | undefined): boolean {
  const seule = (x: string | null | undefined) => (x ?? "").trim().toLowerCase().replace(/\.$/, "");
  return seule(a) === "f" && seule(b) === "p";
}

/**
 * La lecture d'un bordereau, gardée avec le chiffrage (dans le JSON des postes, sur le premier) : le fichier lu (nom,
 * empreinte sha256, taille), ses feuilles, les lignes de poste non chiffrées, et si la lecture a été coupée.
 */
export type LectureBordereau = {
  /** 2 depuis l'aperçu à confirmer (colonnes gardées par feuille) ; une lecture plus ancienne est à relancer. */
  version: 2;
  fichier: { nom: string; empreinte: string; taille: number };
  feuilles: FeuilleLue[];
  nonLus: PosteNonLu[];
  tronque: boolean;
  /** Plus de MAX_NON_LUS lignes non chiffrées : la liste est coupée, rien ne se remplit. */
  nonLusTronque?: boolean;
  /** Une feuille lue a des cases au-delà de la ligne 20 000 ou de la 60ᵉ colonne (jamais lues) : rien ne se remplit. */
  coupe?: boolean;
  /** Quand la lecture a été faite (le chiffrage) : une confirmation de l'aperçu ne vaut que pour cette lecture-là. */
  lue_le?: string;
};

/** Au-delà, la liste des lignes non chiffrées est coupée (et le bordereau ne se remplit pas). */
export const MAX_NON_LUS = 2000;

/** La lecture gardée avec le chiffrage ; null pour un chiffrage d'avant la lecture fidèle (à relancer). */
export function lectureDu(postes: readonly EstimatePosition[]): LectureBordereau | null {
  const l = postes[0]?.lecture;
  return l && l.version === 2 && typeof l.fichier?.empreinte === "string" ? l : null;
}

/**
 * La lecture d'un chiffrage : sa colonne (estimates.lecture, depuis 20261116170000), sinon celle d'avant, sur le premier poste ;
 * null : chiffrage d'avant la lecture fidèle (à relancer).
 */
export function lectureDuChiffrage(e: { lecture?: unknown; positions?: unknown }): LectureBordereau | null {
  const l = e.lecture as LectureBordereau | null | undefined;
  if (l && typeof l === "object" && l.version === 2 && typeof l.fichier?.empreinte === "string") return l;
  return Array.isArray(e.positions) ? lectureDu(e.positions as EstimatePosition[]) : null;
}

/** Les postes avec leur lecture gardée sur le premier (sans rien changer d'autre). */
export function avecLecture(postes: EstimatePosition[], lecture: LectureBordereau): EstimatePosition[] {
  return postes.map((p, i) => {
    if (i === 0) return { ...p, lecture };
    if (!p.lecture) return p;
    const reste = { ...p };
    delete reste.lecture;
    return reste;
  });
}

// Série de prix : n° de position, désignation, quantité, unité.
const POSITION_COLUMNS: ColumnSpec[] = [
  { key: "position", label: "Position", pattern: /^(position|pos|n|no|nr|num|numero|art|article)\b/ },
  { key: "designation", label: "Désignation", pattern: DESIGNATION, required: true },
  { key: "quantity", label: "Quantité", pattern: /^(quantite|quantites|qte|qtes|qt|quant|quantity|menge|nombre)\b/, required: true },
  { key: "unit", label: "Unité", pattern: UNIT },
];

// La colonne du prix unitaire (relectures du 16.11.2026) : un en-tête qui COMMENCE par un mot de prix (« prix », « pu »,
// « p.u. », « e.p. », « einheitspreis ») ; jamais « unit », « ep » ou « unitaire » seuls (« Unit. » est l'unité, « Ep. »
// l'épaisseur, « Poids unitaire » un poids) ; jamais un total ni un montant ; jamais une colonne déjà reconnue (position,
// désignation, quantité, unité). Un en-tête explicite (« prix unitaire », « P.U. », « E.P. ») passe avant « Prix » seul ;
// plusieurs candidates : aucune, et la raison est dite. Une colonne d'information de l'adjudicateur (« Prix unitaire de
// référence », « Prix indicatif », « Prix du marché », « Prix catalogue », « Prix brut », « Prix estimé par le maître
// d'ouvrage ») n'est jamais celle du prix ; « Votre prix », « Prix offert », « Prix de l'offre », « Prix soumissionnaire » le sont.
const COLONNE_TOTAL = /\b(tot|total|totaux|montant|gp|g p|gesamtpreis|betrag|global)\b/;
const COLONNE_D_INFORMATION =
  /\b(reference|references|ref|indicatif|indicative|indicatifs|estim\w*|marche|catalogue|public|publics|publique|brut|brute|bruts|maitre d ouvrage|maitre de l ouvrage|adjudicateur|budget\w*|cible)\b/;
const PRIX_EXPLICITE =
  /^(prix unitaire|prix unit|prix par unite|pu|p u|e p|einheitspreis|votre prix|prix offert|prix de l offre|prix soumissionnaire|prix du soumissionnaire)\b/;
const PRIX_SEUL = /^prix\b/;
const NET = /\bnet\b/;
const MONTANT = /^(montant|prix total|prix tot|total|prix global|gesamtpreis|gp|g p|betrag)\b/;

/**
 * Les colonnes du prix unitaire et du montant d'une ligne d'en-tête ; ambigu : les en-têtes candidats (plusieurs) ; prises :
 * les colonnes déjà reconnues (position, désignation, quantité, unité), jamais candidates.
 */
export function colonnesDePrix(entete: readonly string[], prises: readonly number[] = []): { prix: number | null; montant: number | null; ambigu: string[] | null } {
  const cases = entete.map((c, i, all) => (i > 0 && c && c === all[i - 1] ? "" : normalizeHeader(c)));
  const libres = (i: number) => !prises.includes(i);
  const indices = (re: RegExp, sansNet: boolean) =>
    cases.flatMap((c, i) => (c && libres(i) && re.test(c) && !COLONNE_TOTAL.test(c) && !COLONNE_D_INFORMATION.test(c) && !(sansNet && NET.test(c)) ? [i] : []));
  // Un prix unitaire net (« PU net ») est un prix unitaire ; « Prix net » seul est un montant.
  let candidats = indices(PRIX_EXPLICITE, false);
  if (candidats.length === 0) candidats = indices(PRIX_SEUL, true);
  const montant = cases.findIndex((c, i) => c && libres(i) && MONTANT.test(c) && !COLONNE_D_INFORMATION.test(c) && !candidats.includes(i));
  if (candidats.length > 1) return { prix: null, montant: montant >= 0 ? montant : null, ambigu: candidats.map((i) => entete[i]) };
  return { prix: candidats[0] ?? null, montant: montant >= 0 ? montant : null, ambigu: null };
}

// Feuille de récapitulation (totaux par CFC) : jamais lue comme des postes.
const RECAPITULATION = /^(recap|recapitulation|recapitulatif|resume|synthese|zusammenstellung|zusammenfassung|totaux|total)\b/;
// Numéro d'article d'un bordereau (CAN/NPK « 111.112 », « 281.100 ») : une ligne qui le porte, avec une unité mais sans
// quantité, est un poste sans quantité, pas un titre de chapitre.
const NUMERO_ARTICLE = /^\d{1,4}(\.\d{1,4}){1,3}$/;

// Lignes de récapitulation : ni position ni titre de chapitre.
const SUMMARY_ROW = /^(sous[\s-]?total|total|report|a reporter|à reporter|montant|récapitulation|recapitulation)\b/i;
// Une ligne de total (« Sous-total chapitre 281 », « Total intermédiaire ») sans numéro de position, même avec une quantité ou
// une unité (« 1 fft ») : jamais remplie, signalée. Avec un numéro, c'est un poste (« 271.103 Total des raccords »).
const LIGNE_DE_TOTAL = /^(sous[\s-]?(?:total|totaux)|total|totaux|total intermediaire|total intermédiaire|report|a reporter|à reporter|récapitulation|recapitulation)\b/i;
// Forfait écrit en toutes lettres dans la colonne des quantités : une unité.
const LUMP_SUM = /^(fft|ft|forfait|gl|global|ens|ensemble)\.?$/i;
const QUANTITY_WITH_UNIT = /^([\d'’\s.,]*\d)\s*([a-zA-Zµ²³][\w²³'’ .]{0,9})$/;

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** La quantité écrite dans la case : un nombre, « fft » (une unité), « 45 m2 » ; null : vide ; NaN : illisible. */
function lireQuantite(quantityText: string, unitLue: string | null) {
  let unit = unitLue;
  let quantity = parseSwissNumber(quantityText);
  const withUnit = QUANTITY_WITH_UNIT.exec(quantityText);
  if (LUMP_SUM.test(quantityText)) {
    quantity = 1;
    unit = unit ?? "fft";
  } else if (Number.isNaN(quantity) && withUnit) {
    // « 45 m2 » dans la colonne des quantités.
    quantity = parseSwissNumber(withUnit[1]);
    unit = unit ?? withUnit[2].trim();
  }
  return { quantity, unit };
}

const nouveauPoste = (r: number, position: string, designation: string, context: string[], quantity: number, unit: string | null): EstimatePosition => ({
  row: r,
  position: position || null,
  designation: clip(designation, MAX_DESIGNATION),
  context: context.length > 0 ? clip(context.join(" › "), MAX_CONTEXT * 2) : null,
  quantity,
  unit: unit ? clip(unit, 20) : null,
  matched_item_id: null,
  item_label: null,
  unit_price: null,
  total: null,
  confidence: null,
  note: null,
});

/**
 * Positions d'une série de prix lue comme un seul tableau (CSV de la bibliothèque, ou première feuille). Une ligne avec une
 * désignation mais sans quantité est un titre de chapitre : elle sert de contexte aux positions suivantes. Quantité nulle,
 * négative ou illisible : ligne ignorée.
 */
export function parsePositions(rows: Table) {
  const header = findHeader(rows, POSITION_COLUMNS);
  if ("error" in header) throw new Error(header.error);
  const { columns } = header;
  const cell = (row: string[], key: string) => (columns[key] === undefined ? "" : (row[columns[key]] ?? "").trim());
  const positions: EstimatePosition[] = [];
  let context: string[] = [];
  let lastWasPosition = false;
  let skipped = 0;
  let truncated = false;
  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const designation = cell(row, "designation").replace(/\s+/g, " ");
    const quantityText = cell(row, "quantity");
    const position = cell(row, "position");
    if (!designation) {
      if (quantityText) skipped++;
      continue;
    }
    if (SUMMARY_ROW.test(designation)) continue;
    if (!quantityText) {
      // Titre de chapitre (ou début d'un texte de position sur plusieurs lignes).
      if (lastWasPosition) context = [];
      context = [...context, clip(position ? `${position} ${designation}` : designation, MAX_CONTEXT)].slice(-3);
      lastWasPosition = false;
      continue;
    }
    const { quantity, unit } = lireQuantite(quantityText, cell(row, "unit") || null);
    if (quantity === null || Number.isNaN(quantity) || quantity <= 0) {
      skipped++;
      continue;
    }
    if (positions.length >= MAX_POSITIONS) {
      truncated = true;
      break;
    }
    positions.push(nouveauPoste(r + 1, position, designation, context, quantity, unit));
    lastWasPosition = true;
  }
  return { positions, skipped, truncated };
}

/** Texte comparable d'une case (revérification) : blancs réduits, 2000 caractères au plus. */
export const texteComparable = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, 2000);

type LectureClasseur = { positions: EstimatePosition[]; nonLus: PosteNonLu[]; feuilles: FeuilleLue[]; skipped: number; truncated: boolean; nonLusTronque: boolean; coupe: boolean };

/**
 * Les postes d'une feuille du bordereau (lecture fidèle). Comme parsePositions, et en plus : la case du prix et du montant de
 * chaque poste, son état, et le texte de sa ligne (revérifié avant d'écrire) ; un poste sur deux lignes (numéro et unité,
 * puis la quantité) est réuni et marqué ; toute ligne qui ressemble à un poste sans être chiffrée (sans quantité, quantité
 * illisible ou nulle, ligne masquée, sans désignation) est notée avec sa raison.
 */
function lireFeuilleDuClasseur(feuille: Feuille, header: { row: number; columns: Record<string, number> }, prix: number | null, montant: number | null, deja: number) {
  const { rows } = feuille;
  // Les colonnes de la première ligne d'en-tête ; après un en-tête répété avec d'autres colonnes, la suite est lue avec les
  // siennes (pour le chiffrage), mais la feuille ne reçoit plus aucun prix (parsePositionsDuClasseur).
  let columns = header.columns;
  const reference = jeuDeColonnes(header.columns, prix, montant);
  const entetesRepetes: number[] = [];
  let colonnesDifferentes: number | null = null;
  const cell = (row: string[], key: string) => (columns[key] === undefined ? "" : (row[columns[key]] ?? "").trim());
  const refDe = (col: number | null | undefined, r: number) => (col === null || col === undefined ? null : referenceCase(r, col + 1));
  const verifDe = (r: number, row: string[]) =>
    (["position", "designation", "unit"] as const).flatMap((k) => (columns[k] === undefined ? [] : [{ case: referenceCase(r, columns[k] + 1), texte: texteComparable(row[columns[k]] ?? "") }]));
  const positions: EstimatePosition[] = [];
  const nonLus: PosteNonLu[] = [];
  const nonLu = (r: number, position: string, designation: string, unit: string, raison: string) =>
    nonLus.push({ feuille: feuille.nom, feuille_rang: feuille.rang, row: r, position: position || null, designation: clip(designation, MAX_DESIGNATION), unit: unit ? clip(unit, 20) : null, case_prix: refDe(prix, r), raison });
  let context: string[] = [];
  let lastWasPosition = false;
  let skipped = 0;
  let truncated = false;

  for (let r = header.row + 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    // Une ligne qui ressemble à un en-tête (chapitre suivant, nouvelle page) : mêmes colonnes, elle est passée ; d'autres
    // colonnes (« Unité » absente, « Remarque » insérée), la feuille n'est plus remplissable (un seul jeu de colonnes, ou rien).
    const autre = enteteDeLigne(row);
    if (autre) {
      if (autre.jeu === reference) entetesRepetes.push(r + 1);
      else {
        colonnesDifferentes ??= r + 1;
        columns = autre.columns;
      }
      context = [];
      lastWasPosition = false;
      continue;
    }
    // Une ligne de numéros de colonne (« 1 | 2 | 3 | 4 | 5 | 6 ») sous un en-tête : ni un poste, ni un titre.
    if (ligneDeNumeros(row)) continue;
    const designation = cell(row, "designation").replace(/\s+/g, " ");
    const quantityText = cell(row, "quantity");
    const position = cell(row, "position");
    const unitLue = cell(row, "unit");
    if (!designation) {
      if (quantityText) {
        skipped++;
        if (position || unitLue) nonLu(r + 1, position, "", unitLue, "Ligne sans désignation : à chiffrer par vous.");
      }
      continue;
    }
    // Une ligne de total n'a ni numéro, ni quantité, ni unité (« Montant métallique CW 50 », 120 m, est un poste).
    if (SUMMARY_ROW.test(designation) && !position && !quantityText && !unitLue) continue;
    // « Sous-total chapitre 281 » ou « Total intermédiaire » avec une quantité, sans numéro : jamais rempli, signalé.
    if (LIGNE_DE_TOTAL.test(designation) && !position) {
      nonLu(r + 1, position, designation, unitLue, "Ligne de total (sans numéro de position) : jamais remplie.");
      continue;
    }
    if (feuille.ligneMasquee(r + 1) && (quantityText || NUMERO_ARTICLE.test(position))) {
      nonLu(r + 1, position, designation, unitLue, "Ligne masquée par l'adjudicateur : jamais remplie.");
      continue;
    }

    if (!quantityText) {
      // Un poste sur deux lignes : numéro et unité ici, la suite de la désignation et la quantité sur la ligne suivante.
      const suite = rows[r + 1] ?? [];
      const suiteQte = cell(suite, "quantity");
      if (NUMERO_ARTICLE.test(position) && unitLue && suiteQte && !cell(suite, "position") && !cell(suite, "unit") && cell(suite, "designation")) {
        const { quantity } = lireQuantite(suiteQte, unitLue);
        if (quantity !== null && !Number.isNaN(quantity) && quantity > 0 && deja + positions.length < MAX_POSITIONS) {
          const texte = `${designation} ${cell(suite, "designation").replace(/\s+/g, " ")}`;
          positions.push({
            ...nouveauPoste(r + 2, position, texte, context, quantity, unitLue),
            feuille: feuille.nom,
            feuille_rang: feuille.rang,
            case_prix: refDe(prix, r + 2),
            case_total: refDe(montant, r + 2),
            etat_case_prix: null,
            case_verrouillee: false,
            deux_lignes: true,
            formule_total: montant === null ? null : feuille.formuleCase(r + 2, montant + 1),
            verif: [...verifDe(r + 1, row), ...verifDe(r + 2, suite)],
          });
          lastWasPosition = true;
          r++;
          continue;
        }
      }
      // Une désignation et une unité sans quantité : un poste « p.m. », quel que soit son numéro (« 12 », « 3a », « 281.100 »).
      if (unitLue) nonLu(r + 1, position, designation, unitLue, "Sans quantité (« p.m. ») : à chiffrer par vous.");
      // Titre de chapitre (ou début d'un texte de position sur plusieurs lignes).
      if (lastWasPosition) context = [];
      context = [...context, clip(position ? `${position} ${designation}` : designation, MAX_CONTEXT)].slice(-3);
      lastWasPosition = false;
      continue;
    }

    const { quantity, unit } = lireQuantite(quantityText, unitLue || null);
    if (quantity === null || Number.isNaN(quantity) || quantity <= 0) {
      skipped++;
      nonLu(
        r + 1,
        position,
        designation,
        unitLue,
        quantity === null || Number.isNaN(quantity)
          ? `Quantité « ${clip(quantityText, 20)} » : à chiffrer par vous.`
          : quantity < 0
            ? "Quantité négative (moins-value) : à chiffrer par vous."
            : "Quantité nulle : à chiffrer par vous.",
      );
      continue;
    }
    // Un poste en pourcentage (« divers et imprévus, 5 % ») : son prix n'est pas un prix unitaire, jamais rempli.
    if (unit && /^%$|^pour ?cent/i.test(unit.trim())) {
      nonLu(r + 1, position, designation, unitLue, "Poste en pourcentage : à chiffrer par vous.");
      continue;
    }
    if (deja + positions.length >= MAX_POSITIONS) {
      truncated = true;
      break;
    }
    const casePrix = refDe(prix, r + 1);
    const info = casePrix && prix !== null ? feuille.infoCase(r + 1, prix + 1) : null;
    positions.push({
      ...nouveauPoste(r + 1, position, designation, context, quantity, unit),
      feuille: feuille.nom,
      feuille_rang: feuille.rang,
      case_prix: casePrix,
      case_total: refDe(montant, r + 1),
      etat_case_prix: info?.etat ?? null,
      case_verrouillee: info?.verrouillee ?? false,
      ...(info?.masquee ? { case_masquee: true } : {}),
      ...(info?.validee ? { case_validee: true } : {}),
      formule_total: montant === null ? null : feuille.formuleCase(r + 1, montant + 1),
      verif: verifDe(r + 1, row),
    });
    lastWasPosition = true;
  }
  return { positions, nonLus, skipped, truncated, entetesRepetes, colonnesDifferentes };
}

/** Trois cases ou plus, toutes des petits nombres entiers qui se suivent (« 1, 2, 3, 4… ») : les numéros des colonnes. */
function ligneDeNumeros(row: readonly string[]): boolean {
  const cases = row.map((c) => (c ?? "").trim()).filter(Boolean);
  if (cases.length < 3 || !cases.every((c) => /^\d{1,2}$/.test(c))) return false;
  return cases.every((c, i) => i === 0 || Number(c) === Number(cases[i - 1]) + 1);
}

/** Le jeu de colonnes d'un en-tête (position, désignation, quantité, unité, prix, montant), comparable d'un en-tête à l'autre. */
function jeuDeColonnes(columns: Record<string, number>, prix: number | null, montant: number | null) {
  return JSON.stringify([columns.position ?? null, columns.designation ?? null, columns.quantity ?? null, columns.unit ?? null, prix, montant]);
}

/** Une ligne de données qui est un en-tête (« Désignation » et « Quantité ») : ses colonnes ; sinon null. */
function enteteDeLigne(row: string[]) {
  if (!row.some(Boolean)) return null;
  const h = findHeader([row], POSITION_COLUMNS);
  if ("error" in h) return null;
  const { prix, montant } = colonnesDePrix(row, Object.values(h.columns));
  return { columns: h.columns, jeu: jeuDeColonnes(h.columns, prix, montant) };
}

/** La formule cite-t-elle cette case (« C8*E8 » cite E8 ; « $E$8 » aussi ; « 'Autre feuille'!E8 » non) ? */
export function formuleCite(formule: string | null | undefined, ref: string | null | undefined): boolean {
  if (!formule || !ref) return false;
  for (const m of formule.toUpperCase().matchAll(/(?<![A-Z0-9_!.])\$?([A-Z]{1,3})\$?(\d{1,7})(?![\d(A-Z])/g)) if (`${m[1]}${m[2]}` === ref) return true;
  return false;
}

/** Les cases de la même ligne citées par une formule (« C4*(E4+F4) », ligne 4 → C4, E4, F4). */
function casesDeLaLigne(formule: string | null | undefined, ligne: number): string[] {
  if (!formule) return [];
  return [...formule.toUpperCase().matchAll(/(?<![A-Z0-9_!.])\$?([A-Z]{1,3})\$?(\d{1,7})(?![\d(A-Z])/g)].filter((m) => Number(m[2]) === ligne).map((m) => `${m[1]}${m[2]}`);
}

/** Un poste d'une feuille qui ne reçoit pas de prix : sans case de prix ni de montant, ni état de case. */
function sansCaseDePrix(p: EstimatePosition): EstimatePosition {
  const q: EstimatePosition = { ...p, case_prix: null, case_total: null, etat_case_prix: null, case_verrouillee: false };
  delete q.case_masquee;
  delete q.case_validee;
  return q;
}

/** « E » pour la colonne d'indice 4 (0 pour A). */
const lettreDe = (i: number) => referenceCase(1, i + 1).replace(/\d+$/, "");

/** Deux tableaux côte à côte : deux colonnes « Désignation » ou deux colonnes « Quantité » dans la ligne d'en-tête. */
function deuxTableaux(entete: readonly string[]) {
  const cases = entete.map((c, i, all) => (i > 0 && c && c === all[i - 1] ? "" : normalizeHeader(c)));
  const quantite = POSITION_COLUMNS.find((c) => c.key === "quantity")!.pattern;
  return cases.filter((c) => c && DESIGNATION.test(c)).length > 1 || cases.filter((c) => c && quantite.test(c)).length > 1;
}

/**
 * Positions d'une série de prix sur toutes ses feuilles (une page de garde, une feuille par CFC) : chaque feuille visible qui
 * a sa ligne d'en-tête (Désignation et Quantité) donne ses postes, avec la feuille et la case de leur prix. Une feuille
 * masquée, une récapitulation, une feuille dont l'en-tête n'est pas reconnu ne sont pas lues, et le disent (feuilles) ; une
 * feuille à deux colonnes de prix unitaire est lue, sans case de prix. Aucune feuille lisible : l'erreur de la première
 * feuille qui contient des données.
 */
export function parsePositionsDuClasseur(feuilles: Feuille[]): LectureClasseur {
  const lu: LectureClasseur = { positions: [], nonLus: [], feuilles: [], skipped: 0, truncated: false, nonLusTronque: false, coupe: false };
  let premiereErreur: string | null = null;
  let lues = 0;
  for (const feuille of feuilles) {
    const etat = (lue: boolean, raison: string | null) => lu.feuilles.push({ nom: feuille.nom, rang: feuille.rang, lue, raison });
    if (lu.truncated) {
      etat(false, "non lue : le bordereau dépasse 1 500 postes.");
      continue;
    }
    if (!feuille.rows.some((r) => r.some(Boolean))) {
      etat(false, null);
      continue;
    }
    if (feuille.masquee) {
      etat(false, "masquée par l'adjudicateur : non lue, jamais remplie.");
      continue;
    }
    const header = findHeader(feuille.rows, POSITION_COLUMNS);
    if ("error" in header) {
      premiereErreur ??= header.error;
      etat(false, "non lue, en-tête non reconnu (il faut « Désignation » et « Quantité »).");
      continue;
    }
    if (RECAPITULATION.test(normalizeHeader(feuille.nom))) {
      etat(false, "récapitulation : non lue (ses lignes sont des totaux).");
      continue;
    }
    lues++;
    const ligneEntete = feuille.rows[header.row] ?? [];
    const { prix, montant, ambigu } = colonnesDePrix(ligneEntete, Object.values(header.columns));
    const f = lireFeuilleDuClasseur(feuille, header, prix, montant, lu.positions.length);
    const colonne = (i: number | null | undefined): ColonneLue | null => (i === null || i === undefined ? null : { lettre: lettreDe(i), entete: ligneEntete[i] ?? "" });
    const { columns } = header;
    const colonnes: ColonnesLues = {
      position: colonne(columns.position),
      designation: colonne(columns.designation),
      quantite: colonne(columns.quantity),
      unite: colonne(columns.unit),
      prix: colonne(prix),
      montant: colonne(montant),
    };
    // La colonne retenue contient déjà un nombre sur plus d'un poste sur cinq : une colonne de l'adjudicateur, pas à remplir.
    const dejaChiffres = f.positions.filter((p) => p.etat_case_prix === "nombre").length;
    // Deux prix par poste (fourniture et pose) : l'en-tête du prix fusionné sur plusieurs colonnes, ou une sous-ligne d'en-tête
    // qui porte des textes au-dessus des colonnes du prix ou du montant (sans quantité).
    // La sous-ligne : cherchée sur les trois lignes sous l'en-tête (une ligne vide peut les séparer), jusqu'au premier poste.
    let sous: string[] = [];
    // Le numéro de la ligne de la sous-ligne (1 pour la première), tel que le patron le voit dans Excel.
    let ligneSous: number | null = null;
    for (let k = 1; k <= 3; k++) {
      const r = feuille.rows[header.row + k] ?? [];
      if (!r.some((c) => (c ?? "").trim())) continue;
      const qte = columns.quantity === undefined ? "" : (r[columns.quantity] ?? "").trim();
      // Un poste (une quantité en chiffres) : plus de sous-ligne après.
      if (qte && !Number.isNaN(Number(qte.replace(/['’\s]/g, "").replace(",", ".")))) break;
      sous = r;
      ligneSous = header.row + k + 1;
      break;
    }
    const texteSur = (i: number | null) => (i === null ? "" : (sous[i] ?? "").trim());
    // Une sous-ligne « CHF » / « Fr. » (la monnaie) n'est pas un second prix.
    // Une sous-ligne de monnaie ou d'unité (« CHF », « Fr. », « HT », « CHF/u », « [CHF] ») n'est pas un second prix.
    const MONNAIE = /^\[?\s*(chf|fr\.?|sfr\.?|eur|€|ht|ttc|hors taxes?)(\s*\/\s*[\w²³.]{1,6})?\s*\]?$/i;
    const estTexte = (t: string) => t !== "" && !MONNAIE.test(t) && Number.isNaN(Number(t.replace(/['’\s]/g, "").replace(",", ".")));
    const sousLigne = estTexte(texteSur(prix)) || estTexte(texteSur(montant)) || (prix !== null && estTexte(texteSur(prix + 1)))
      ? sous.flatMap((t, i) => (t.trim() ? [{ lettre: lettreDe(i), entete: t.trim() }] : []))
      : [];
    const deuxPrix = (prix !== null && feuille.largeurCase(header.row + 1, prix + 1) > 1) || sousLigne.length > 0;
    // S5 : plus bas que la sous-ligne cherchée (jusqu'au dernier poste), une ligne qui n'est pas un poste et dit « Fourniture »,
    // « Pose »… au-dessus de la colonne du prix ou de la suivante : montrée dans l'aperçu, avec son alerte.
    const lignesDeuxPrix: { ligne: number; textes: ColonneLue[] }[] = [];
    if (prix !== null && f.positions.length > 0) {
      const postes = new Set(f.positions.map((p) => p.row));
      const dernier = Math.max(...f.positions.map((p) => p.row));
      for (let r = header.row + 1; r < dernier - 1 && lignesDeuxPrix.length < 3; r++) {
        if (postes.has(r + 1) || r + 1 === ligneSous) continue;
        const cases = feuille.rows[r] ?? [];
        // Seulement la colonne du prix et la suivante (jamais celle des désignations, de la quantité, de l'unité).
        const autres = new Set([columns.designation, columns.quantity, columns.unit, columns.position].filter((x): x is number => x !== undefined));
        const visees = [prix, prix + 1].filter((i) => !autres.has(i));
        if (!visees.some((i) => ditUnSecondPrix(cases[i])) && !lettresFourniturePose(cases[prix], cases[prix + 1])) continue;
        lignesDeuxPrix.push({ ligne: r + 1, textes: cases.flatMap((t, i) => ((t ?? "").trim() ? [{ lettre: lettreDe(i), entete: (t ?? "").trim() }] : [])) });
      }
    }
    // Le montant de l'adjudicateur doit se calculer avec la case du prix visée : sinon la colonne a peut-être changé en cours
    // de feuille (une colonne insérée sans nouvel en-tête). Dès deux postes dans ce cas, la feuille n'est pas remplie.
    const avecFormule = montant === null ? [] : f.positions.filter((p) => p.formule_total);
    const montants: FeuilleLue["montants"] = montant === null ? "sans_colonne" : avecFormule.length === 0 ? "sans_formule" : "formules";
    const horsPrix = montants === "formules" ? f.positions.filter((p) => !formuleCite(p.formule_total, p.case_prix)) : [];
    const premierHors = horsPrix[0];
    // Le montant ne doit se calculer qu'avec la quantité et le prix visé : une autre case de la même ligne (« =C4*(E4+F4) »,
    // « =C4*E4*(1-F4) ») dit deux prix par poste, ou un rabais : la feuille n'est pas remplie.
    const qteCol = columns.quantity === undefined ? null : lettreDe(columns.quantity);
    // (Un montant qui ne cite pas du tout le prix relève de la règle d'avant : ce poste seul n'est pas rempli.)
    const autreCase =
      montants === "formules"
        ? f.positions.find((p) => formuleCite(p.formule_total, p.case_prix) && casesDeLaLigne(p.formule_total, p.row).some((c) => c !== p.case_prix && c !== `${qteCol}${p.row}`))
        : undefined;
    const raison = deuxTableaux(ligneEntete)
      ? "deux tableaux côte à côte (deux colonnes « Désignation » ou « Quantité ») : seul celui de gauche est lu, rien n'est rempli sur cette feuille."
      : ambigu
        ? `deux colonnes de prix unitaire (${ambigu.map((a) => `« ${a} »`).join(" et ")}) : rien n'est rempli sur cette feuille.`
        : prix === null
          ? "colonne du prix unitaire introuvable : rien n'est rempli sur cette feuille."
          : f.colonnesDifferentes !== null
            ? `en-têtes répétés avec des colonnes différentes (ligne ${f.colonnesDifferentes}) : rien n'est rempli sur cette feuille.`
            : deuxPrix
              ? "deux prix par poste (fourniture et pose, ou un en-tête du prix sur plusieurs colonnes) : rien n'est rempli sur cette feuille."
              : autreCase
                ? `le montant se calcule aussi avec d'autres cases de la ligne (ligne ${autreCase.row} : « =${autreCase.formule_total} ») : deux prix par poste, ou un rabais, rien n'est rempli sur cette feuille.`
                : horsPrix.length >= 2
                ? `le montant de ${horsPrix.length} postes ne se calcule pas avec la colonne du prix (ligne ${premierHors!.row} : ${premierHors!.formule_total ? `« =${premierHors!.formule_total} »` : "montant vide"}) : la colonne a peut-être changé en cours de feuille, rien n'est rempli sur cette feuille.`
                : dejaChiffres * 5 > f.positions.length
              ? `la colonne « ${ligneEntete[prix] ?? ""} » contient déjà des prix sur ${dejaChiffres} postes sur ${f.positions.length} : ce n'est pas une colonne à remplir, rien n'est rempli sur cette feuille.`
              : feuille.coupee
                ? "coupée : des cases au-delà de la ligne 20 000 ou de la 60ᵉ colonne ne sont pas lues, rien n'est rempli."
                : null;
    const remplissable = raison === null;
    if (feuille.coupee) lu.coupe = true;
    const douteux = [
      ...(f.entetesRepetes.length > 0 ? [`en-tête répété avec les mêmes colonnes (ligne${f.entetesRepetes.length > 1 ? "s" : ""} ${f.entetesRepetes.slice(0, 5).join(", ")}${f.entetesRepetes.length > 5 ? "…" : ""}).`] : []),
    ];
    lu.feuilles.push({
      nom: feuille.nom,
      rang: feuille.rang,
      lue: true,
      raison,
      entete: {
        ligne: header.row + 1,
        textes: ligneEntete.flatMap((t, i) => (t ? [{ lettre: lettreDe(i), entete: t }] : [])),
        ...(sousLigne.length > 0 ? { sousLigne, ...(ligneSous !== null ? { ligneSousLigne: ligneSous } : {}) } : {}),
      },
      montants,
      colonnes,
      remplissable,
      douteux,
      ...(lignesDeuxPrix.length > 0 ? { lignesDeuxPrix } : {}),
    });
    // Une feuille qui ne reçoit pas de prix : aucune case visée (ni pour ses postes, ni pour ses lignes non chiffrées).
    const sansCase = <T extends { case_prix?: string | null }>(x: T): T => (remplissable ? x : { ...x, case_prix: null });
    const hors = new Set(horsPrix);
    // Les postes dont le montant ne se calcule pas avec le prix sont marqués, même sur une feuille refusée (l'aperçu les montre).
    lu.positions.push(
      ...f.positions.map((p) => {
        const q = hors.has(p) ? { ...p, montant_hors_prix: true } : p;
        return remplissable ? q : sansCaseDePrix(q);
      }),
    );
    lu.nonLus.push(...f.nonLus.map(sansCase));
    if (lu.nonLus.length > MAX_NON_LUS) {
      lu.nonLus = lu.nonLus.slice(0, MAX_NON_LUS);
      lu.nonLusTronque = true;
    }
    lu.skipped += f.skipped;
    if (f.truncated) lu.truncated = true;
  }
  if (lues === 0) throw new Error(premiereErreur ?? "Le fichier semble vide.");
  return lu;
}

/** Total de la ligne : quantité × prix unitaire, arrondi au centime ; vide sans prix. */
export function lineTotal(quantity: number, unitPrice: number | null) {
  return unitPrice === null ? null : round2(quantity * unitPrice);
}

/** Somme des lignes chiffrées (les lignes sans prix ne comptent pas). */
export function estimateTotal(positions: Pick<EstimatePosition, "total">[]) {
  return round2(positions.reduce((sum, p) => sum + (p.total ?? 0), 0));
}

/**
 * Applique des prix unitaires saisis (index → prix, null = vide) et recalcule chaque ligne et le total.
 * Un prix différent de celui enregistré marque la ligne comme modifiée.
 */
export function applyPrices(positions: EstimatePosition[], prices: Map<number, number | null>) {
  const updated = positions.map((p, i) => {
    if (!prices.has(i)) return { ...p, total: lineTotal(p.quantity, p.unit_price) };
    const unitPrice = prices.get(i) ?? null;
    const change = unitPrice !== p.unit_price;
    const edited = p.edited || change;
    // Un prix retapé par le patron n'est plus « repris d'un chiffrage précédent » (M3).
    const suite: EstimatePosition = { ...p, unit_price: unitPrice, total: lineTotal(p.quantity, unitPrice), ...(edited ? { edited: true } : {}) };
    if (change) {
      delete suite.prix_repris;
      delete suite.quantite_avant;
    }
    return suite;
  });
  return { positions: updated, total: estimateTotal(updated) };
}
