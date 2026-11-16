import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { NOM_APPLICATION } from "@/brand/nom";
import { apercuBordereau, confirmationValable, type ConfirmationApercu } from "./apercu";
import { empreinteFichier, nomDuFichier } from "./lecture";
import { formatQuantity, normalizeUnit, prixExact } from "./numbers";
import { texteComparable, type EstimatePosition, type LectureBordereau } from "./positions";

// Remplir le bordereau de l'adjudicateur avec les prix de l'entreprise (lot 4, accord du patron du 16.11.2026), module pur.
// Seulement le fichier qui a été chiffré (son empreinte), seulement après que le patron a confirmé l'aperçu de ce que
// l'application a compris (apercu.ts), et seulement des lignes revérifiées une à une. Le classeur est
// retouché directement : seules les cases vides du prix unitaire reçoivent un nombre, dans le XML de leur feuille, et
// workbook.xml demande à Excel de recalculer les totaux à l'ouverture. Tout le reste (formules et totaux de l'adjudicateur,
// mises en forme, cellules fusionnées, protection, validations, macros d'un .xlsm, propriétés du fichier) reste octet pour
// octet. Aucune remarque, aucun nom de l'application dans le fichier rendu : c'est le patron qui le dépose.

/** Une case remplie : le poste, la case, le prix mis, et pourquoi le relire. */
/** Une case remplie : le poste, la case, le prix mis, l'article de la bibliothèque d'où il vient (null : saisi à la main), et
 *  pourquoi le relire. */
export type CaseMise = { feuille: string; case: string; position: string | null; designation: string; prix: number; article: string | null; aVerifier: string | null };
/** Une case laissée vide (jamais zéro), ou déjà remplie par l'adjudicateur, et la raison, en clair. */
export type CaseVide = {
  feuille: string;
  case: string | null;
  position: string | null;
  designation: string;
  raison: string;
  /**
   * Tour 13, 4 : une ligne qui ne se lit pas comme un poste chiffré (masquée, sans quantité…), pas un poste lu : comptée à part
   * (« 1 ligne non lue »), jamais avec les postes laissés vides.
   */
  nonLue?: true;
};

export type BordereauRempli = {
  /** Le classeur rempli ; null : rien n'est rendu (raison). */
  fichier: Uint8Array | null;
  /** Le nom du fichier d'origine, tel quel. */
  nom: string;
  raison: string | null;
  mis: CaseMise[];
  /** Les cases laissées vides, avec la raison. */
  vides: CaseVide[];
  /** Les cases que l'adjudicateur a déjà remplies (une formule, un texte, un nombre) : jamais touchées. */
  dejaRemplies: CaseVide[];
  /** Les lignes de total (« Sous-total… », « Total intermédiaire ») : jamais remplies, dites à part des cases laissées vides. */
  lignesDeTotal: CaseVide[];
  /** Les feuilles dont la colonne du prix contient une unité (« m2 ») : rien n'y est écrit (la première case trouvée). */
  colonnesAUnites?: { feuille: string; texte: string; case: string }[];
  /** Les feuilles non lues, ou lues sans pouvoir y mettre de prix : « Feuille « Descriptif » : non lue, en-tête non reconnu. » */
  feuilles: string[];
  /** « 41 prix mis, 5 cases laissées vides, 3 cases déjà remplies par l'adjudicateur, 2 à vérifier ». */
  resume: string;
  /** Excel recalcule les totaux à l'ouverture (fullCalcOnLoad posé). */
  recalcul: boolean;
  /** La phrase pour le patron, avant le téléchargement. */
  conseil: string;
};

export const RAISONS = {
  pdf: "Le bordereau est un PDF : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  xls: "Le bordereau est à l'ancien format Excel (.xls) : il ne se remplit pas. Ouvrez-le dans Excel, enregistrez-le au format .xlsx, puis déposez-le à nouveau ; en attendant, servez-vous de la feuille de travail (Aide au chiffrage).",
  csv: "Le bordereau est un fichier CSV : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  format: "Ce format de fichier ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  illisible: "Le bordereau ne s'ouvre pas comme un classeur Excel : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  chiffre: "Le bordereau est protégé par un mot de passe (fichier chiffré) : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  signe: "Le bordereau est signé numériquement : le remplir casserait la signature de l'adjudicateur. Servez-vous de la feuille de travail (Aide au chiffrage).",
  trop: "Le bordereau est trop volumineux une fois ouvert : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  utf16: "Une feuille du bordereau est enregistrée dans un codage que l'application ne réécrit pas (UTF-16) : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  sansReference: "Une feuille du bordereau a des cases sans adresse (fichier produit par un autre logiciel) : il ne se remplit pas sans risque. Servez-vous de la feuille de travail (Aide au chiffrage).",
  relancer: "Relancez le chiffrage de ce bordereau.",
  aConfirmer: "Confirmez d'abord ce que l'application a compris du bordereau (l'aperçu) : rien n'est rempli.",
  apercuChange: "Ce que l'application a compris du bordereau a changé depuis votre confirmation (ou le chiffrage a été refait) : relisez l'aperçu et confirmez à nouveau. Rien n'est rempli.",
  sansReponse: (feuille: string) => `Répondez pour la feuille « ${feuille} » (« Oui, c'est la bonne colonne » ou « Non, ce n'est pas ça ») : rien n'est rempli.`,
  coupe: "Le bordereau a des cases au-delà de la ligne 20 000 ou de la 60ᵉ colonne : il n'a été lu qu'en partie, rien n'est rempli. Servez-vous de la feuille de travail (Aide au chiffrage).",
  autreFichier: "Ce n'est pas le fichier qui a été chiffré : relancez le chiffrage sur ce fichier.",
  tronque: "Le bordereau dépasse 1 500 postes : il n'a été lu qu'en partie, rien n'est rempli. Servez-vous de la feuille de travail (Aide au chiffrage).",
  colonne: "La colonne du prix unitaire est introuvable dans le bordereau : rien n'est rempli. Servez-vous de la feuille de travail (Aide au chiffrage).",
  nonLusTronque: "Le bordereau a trop de lignes qui ne se lisent pas comme des postes : rien n'est rempli. Servez-vous de la feuille de travail (Aide au chiffrage).",
  colonneDUnites: (texte: string, feuille: string, cellule: string) =>
    `La colonne choisie pour le prix unitaire contient une unité (« ${texte} », feuille « ${feuille} », case ${cellule}) : ce n'est pas la bonne colonne, rien n'est rempli. Servez-vous de la feuille de travail (Aide au chiffrage).`,
  aucun: "Aucun prix à mettre dans le bordereau.",
  marque: "Le fichier rendu contiendrait le nom de l'application : il n'est pas rendu.",
} as const;

const CASE = {
  sansColonne: "Pas de colonne de prix unitaire sur cette feuille.",
  sansPrix: "Sans prix : à chiffrer par vous.",
  zeroSaisi: "Prix à 0 saisi par vous.",
  faible: "À vérifier : le rapprochement avec votre bibliothèque est peu sûr. Mettez le prix à la main si c'est le bon.",
  regie: "En régie : à remplir par vous.",
  horsLimites: "Prix hors limites : à vérifier et à remplir par vous.",
  deuxLignes: "Poste écrit sur deux lignes : à remplir par vous.",
  verrouillee: "Case verrouillée par l'adjudicateur.",
  fusion: "Case cachée par une fusion de cellules.",
  masquee: "Case masquée par l'adjudicateur (ligne, colonne ou feuille) : jamais remplie.",
  formule: "La case contient une formule de l'adjudicateur.",
  remplie: "La case contient déjà une valeur de l'adjudicateur.",
  feuille: "Feuille introuvable dans le classeur.",
  doublon: "Case déjà visée par un autre poste.",
  tropPetit: "Prix plus petit que 0,0001 : à vérifier et à remplir par vous.",
  feuilleNonRemplie: "Feuille non remplie (la raison est dite avec la feuille) : à remplir par vous.",
  feuilleRefusee: "Vous avez répondu « Non, ce n'est pas ça » pour cette feuille : à remplir par vous.",
  saisiSansUnite: "Prix saisi à la main : unité non contrôlée.",
  colonneAUnites: "La colonne choisie pour le prix contient des unités sur cette feuille : rien n'y est écrit, répondez « Non, ce n'est pas ça » pour cette feuille.",
  repris: "Repris d'un chiffrage précédent.",
  validation: "L'adjudicateur limite les valeurs de cette case : ce prix n'y est pas permis, à vérifier et à remplir par vous.",
  validationIllisible: "L'adjudicateur limite les valeurs de cette case d'une façon que l'application ne lit pas : à remplir par vous.",
} as const;
/** Le montant de l'adjudicateur ne se calcule pas avec la case du prix (colonne décalée ?) : le prix n'est pas écrit. */
const montantHorsPrix = (formule: string | null | undefined) =>
  `Le montant de l'adjudicateur ne se calcule pas avec cette case (${formule ? `formule « =${formule} »` : "montant vide"}) : à remplir par vous.`;
/** L'unité de l'article de la bibliothèque n'est pas sûrement celle du bordereau : le prix n'est pas écrit. */
const uniteDifferente = (bordereau: string | null, bibliotheque: string | null | undefined) =>
  `Unité différente : à vérifier (bordereau : ${bordereau?.trim() || "aucune"}, bibliothèque : ${bibliotheque?.trim() || "inconnue"}). À remplir par vous.`;
const MOYENNE = "À vérifier : l'article de votre bibliothèque est proche, mais pas identique.";
export const CONSEIL = "Ouvrez le fichier dans Excel, relisez, enregistrez, puis déposez : les totaux se recalculent à l'ouverture.";
const CONSEIL_SANS_RECALCUL =
  "Ouvrez le fichier dans Excel, relisez, recalculez (touche F9), enregistrez, puis déposez : les totaux ne se recalculent pas d'eux-mêmes dans ce fichier.";

// Garde-fous du dépliage (bombe ZIP) : un vrai bordereau a quelques dizaines de parties et quelques mégaoctets.
const MAX_PARTIES = 5000;
const MAX_DEPLIE = 300 * 1024 * 1024;
// Un prix unitaire plus grand est une erreur de saisie ou de lecture.
const PRIX_MAX = 100_000_000;

const REGIE = /\bregie\b/;
const sansAccents = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
const extension = (nom: string) => nom.toLowerCase().split(".").pop() ?? "";

const decoder = (s: string) =>
  s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const attribut = (balise: string, nom: string) => new RegExp(`\\s${nom}="([^"]*)"`).exec(balise)?.[1] ?? null;
const vrai = (v: string | null) => v === "1" || v === "true";

export { prixExact };

// Une case de la colonne visée qui ne contient qu'une unité : la colonne n'est pas celle du prix (lecture à revoir).
const TEXTE_D_UNITE = /^(m|m1|ml|m2|m²|m3|m³|mm|cm|km|pce|pces|pc|pcs|p|st|stk|kg|t|to|h|hr|j|fft|ft|gl|l|lt|u|ens|%|forfait)\.?$/i;

/** « E12 » → colonne 5, ligne 12. */
function lireReference(ref: string): { colonne: number; ligne: number } | null {
  const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref);
  if (!m) return null;
  let colonne = 0;
  for (const ch of m[1]) colonne = colonne * 26 + (ch.charCodeAt(0) - 64);
  return { colonne, ligne: Number(m[2]) };
}

type Classeur = Record<string, Uint8Array>;
type InfoFeuille = { chemin: string; masquee: boolean };

/** Les feuilles du classeur : nom → chemin de sa partie XML et si elle est masquée (workbook.xml et ses liens). */
function feuillesDu(classeur: Classeur): Map<string, InfoFeuille> {
  const wb = classeur["xl/workbook.xml"];
  const rels = classeur["xl/_rels/workbook.xml.rels"];
  const feuilles = new Map<string, InfoFeuille>();
  if (!wb || !rels) return feuilles;
  const liens = new Map<string, string>();
  for (const m of strFromU8(rels).matchAll(/<(?:\w+:)?Relationship\b[^>]*>/g)) {
    const id = attribut(m[0], "Id");
    const cible = attribut(m[0], "Target");
    if (id && cible) liens.set(id, cible.startsWith("/") ? cible.slice(1) : `xl/${cible}`);
  }
  for (const m of strFromU8(wb).matchAll(/<(?:\w+:)?sheet\b[^>]*>/g)) {
    const nom = attribut(m[0], "name");
    const id = attribut(m[0], "r:id");
    const chemin = id ? liens.get(id) : undefined;
    const etat = attribut(m[0], "state");
    if (nom !== null && chemin && classeur[chemin]) feuilles.set(decoder(nom), { chemin, masquee: etat === "hidden" || etat === "veryHidden" });
  }
  return feuilles;
}

/** Les styles de cellule (cellXfs) déverrouillés : la règle d'Excel, verrouillée sauf protection locked="0". */
function stylesDeverrouilles(classeur: Classeur): Set<number> {
  const styles = classeur["xl/styles.xml"];
  const ouverts = new Set<number>();
  if (!styles) return ouverts;
  const bloc = /<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/.exec(strFromU8(styles))?.[1] ?? "";
  let i = 0;
  for (const m of bloc.matchAll(/<(?:\w+:)?xf\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?xf>)/g)) {
    const protection = /<(?:\w+:)?protection\b[^>]*>/.exec(m[1] ?? "")?.[0];
    const locked = protection ? attribut(protection, "locked") : null;
    if (locked === "0" || locked === "false") ouverts.add(i);
    i++;
  }
  return ouverts;
}

/** Les textes partagés, dans l'ordre (une entrée vide <si/> compte : sinon tout serait décalé). */
function textesPartages(classeur: Classeur): string[] {
  const sst = classeur["xl/sharedStrings.xml"];
  if (!sst) return [];
  // Les annotations phonétiques (rPh) ne font pas partie du texte de la case.
  return [...strFromU8(sst).matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)].map((m) =>
    decoder(
      [...(m[1] ?? "").replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "").matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)]
        .map((t) => t[1] ?? "")
        .join(""),
    ),
  );
}

/** Une feuille ouverte pour la retoucher : son XML, son préfixe d'espace de noms, sa protection, ses colonnes et fusions. */
type Retouche = {
  xml: string;
  bom: boolean;
  p: string;
  protegee: boolean;
  colonnes: { min: number; max: number; style: number | null; masquee: boolean }[];
  fusions: { c1: number; l1: number; c2: number; l2: number }[];
  /** Les validations des données de la feuille (plages couvertes et règle) ; illisible : une règle que l'application ne lit pas. */
  validations: { plages: Plage[]; regle: RegleNombre | "illisible" }[];
};
type Plage = { c1: number; l1: number; c2: number; l2: number };
type RegleNombre = { entier: boolean; operateur: string; a: number; b: number | null };

const TOUT: Plage = { c1: 1, l1: 1, c2: 16_384, l2: 1_048_576 };
/** Les plages d'un sqref (« E2:E400 G5 », « E:E », « 3:7 ») ; un sqref illisible couvre toute la feuille. */
function plagesDe(sqref: string): Plage[] {
  const morceaux = sqref.trim().split(/\s+/).filter(Boolean);
  const plages = morceaux.flatMap((morceau): Plage[] => {
    const [x, y = x] = morceau.replace(/\$/g, "").split(":");
    if (/^[A-Z]{1,3}$/.test(x) && /^[A-Z]{1,3}$/.test(y)) {
      const a = lireReference(`${x}1`)!.colonne;
      const b = lireReference(`${y}1`)!.colonne;
      return [{ ...TOUT, c1: Math.min(a, b), c2: Math.max(a, b) }];
    }
    if (/^\d{1,7}$/.test(x) && /^\d{1,7}$/.test(y)) return [{ ...TOUT, l1: Math.min(Number(x), Number(y)), l2: Math.max(Number(x), Number(y)) }];
    const a = lireReference(x);
    const b = lireReference(y);
    return a && b ? [{ c1: Math.min(a.colonne, b.colonne), l1: Math.min(a.ligne, b.ligne), c2: Math.max(a.colonne, b.colonne), l2: Math.max(a.ligne, b.ligne) }] : [TOUT];
  });
  return plages.length > 0 ? plages : [TOUT];
}

/** Les validations d'une feuille : une règle de nombre (decimal, whole) aux bornes écrites en chiffres, sinon « illisible ». */
function validationsDe(xml: string, p: string): Retouche["validations"] {
  const out: Retouche["validations"] = [];
  for (const m of xml.matchAll(new RegExp(`<${p}dataValidation\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${p}dataValidation>)`, "g"))) {
    const ouverture = m[1];
    const sqref = attribut(ouverture, "sqref") ?? "";
    const type = attribut(ouverture, "type") ?? "none";
    const operateur = attribut(ouverture, "operator") ?? "between";
    const formule = (n: number) => new RegExp(`<${p}formula${n}>([\\s\\S]*?)<\\/${p}formula${n}>`).exec(m[2] ?? "")?.[1]?.trim();
    const nombre = (t: string | undefined) => (t !== undefined && /^-?\d+(\.\d+)?(E[+-]?\d+)?$/i.test(t) ? Number(t) : null);
    const a = nombre(formule(1));
    const b = nombre(formule(2));
    const deux = operateur === "between" || operateur === "notBetween";
    let regle: RegleNombre | "illisible" = "illisible";
    if (type === "none") continue;
    if ((type === "decimal" || type === "whole") && a !== null && (!deux || b !== null)) regle = { entier: type === "whole", operateur, a, b };
    out.push({ plages: plagesDe(sqref), regle });
  }
  // Les validations étendues (x14, dans extLst) : jamais lues, la case n'est pas écrite.
  for (const m of xml.matchAll(/<(?:\w+:)?dataValidation\b[^>]*>[\s\S]*?<(?:\w+:)?sqref>([\s\S]*?)<\/(?:\w+:)?sqref>/g)) {
    out.push({ plages: plagesDe(m[1]), regle: "illisible" });
  }
  return out;
}

/** Le prix respecte la règle de nombre de l'adjudicateur. */
function permis(prix: number, r: RegleNombre): boolean {
  if (r.entier && !Number.isInteger(prix)) return false;
  const b = r.b ?? r.a;
  switch (r.operateur) {
    case "between":
      return prix >= Math.min(r.a, b) && prix <= Math.max(r.a, b);
    case "notBetween":
      return prix < Math.min(r.a, b) || prix > Math.max(r.a, b);
    case "equal":
      return prix === r.a;
    case "notEqual":
      return prix !== r.a;
    case "greaterThan":
      return prix > r.a;
    case "lessThan":
      return prix < r.a;
    case "greaterThanOrEqual":
      return prix >= r.a;
    case "lessThanOrEqual":
      return prix <= r.a;
    default:
      return false;
  }
}

function ouvrirFeuille(data: Uint8Array): Retouche | "utf16" {
  if ((data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0xfe && data[1] === 0xff)) return "utf16";
  const bom = data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf;
  const xml = strFromU8(bom ? data.subarray(3) : data);
  if (/^<\?xml[^>]*encoding="utf-16"/i.test(xml)) return "utf16";
  const p = /<((?:\w+:)?)worksheet\b/.exec(xml)?.[1] ?? "";
  const protection = new RegExp(`<${p}sheetProtection\\b[^>]*>`).exec(xml)?.[0];
  const protegee = Boolean(protection) && vrai(attribut(protection!, "sheet"));
  const colonnes = [...xml.matchAll(new RegExp(`<${p}col\\b[^>]*>`, "g"))].map((m) => ({
    min: Number(attribut(m[0], "min") ?? 0),
    max: Number(attribut(m[0], "max") ?? 0),
    style: attribut(m[0], "style") === null ? null : Number(attribut(m[0], "style")),
    masquee: vrai(attribut(m[0], "hidden")),
  }));
  const fusions = [...xml.matchAll(new RegExp(`<${p}mergeCell\\b[^>]*\\sref="([A-Z]+\\d+):([A-Z]+\\d+)"`, "g"))].flatMap((m) => {
    const a = lireReference(m[1]);
    const b = lireReference(m[2]);
    return a && b ? [{ c1: a.colonne, l1: a.ligne, c2: b.colonne, l2: b.ligne }] : [];
  });
  return { xml, bom, p, protegee, colonnes, fusions, validations: validationsDe(xml, p) };
}

/** Des cases (ou des lignes) sans adresse r : l'ordre seul les place, une case ajoutée ferait un doublon. */
function casesSansReference(f: Retouche): boolean {
  const p = f.p;
  return new RegExp(`<${p}c(?![^>]*\\sr=")[\\s/>]`).test(f.xml) || new RegExp(`<${p}row(?![^>]*\\sr=")[\\s/>]`).test(f.xml);
}

const reCase = (p: string, ref: string) => new RegExp(`<${p}c\\b[^>]*\\sr="${ref}"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/${p}c>)`);
const reLigne = (p: string, ligne: number) => new RegExp(`<${p}row\\b[^>]*\\sr="${ligne}"[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/${p}row>)`);

/** Le texte d'une case comme la lecture l'a vu (texte partagé, texte en ligne, nombre, résultat d'une formule). */
function texteDeCase(element: string | null, p: string, textes: string[]): string {
  if (!element) return "";
  const ouverture = element.slice(0, element.indexOf(">") + 1);
  if (ouverture.endsWith("/>")) return "";
  const dedans = element.slice(ouverture.length).replace(new RegExp(`<\\/${p}c>$`), "");
  const type = attribut(ouverture, "t");
  if (type === "inlineStr") {
    return decoder([...dedans.matchAll(new RegExp(`<${p}t\\b[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/${p}t>)`, "g"))].map((t) => t[1] ?? "").join(""));
  }
  const v = new RegExp(`<${p}v>([\\s\\S]*?)<\\/${p}v>`).exec(dedans)?.[1];
  if (v === undefined) return "";
  if (type === "s") return textes[Number(v)] ?? "";
  if (type === "str") return decoder(v);
  if (type === "e") return "";
  if (type === "b") return v === "1" ? "true" : "false";
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : decoder(v);
}

/** Ce que contient une case : vide (absente, sans valeur, texte vide), formule, ou valeur (une erreur « #N/A » en est une). */
function contenuDe(element: string | null, p: string, textes: string[]): "vide" | "formule" | "valeur" {
  if (!element) return "vide";
  if (new RegExp(`<${p}f\\b`).test(element)) return "formule";
  if (attribut(element.slice(0, element.indexOf(">") + 1), "t") === "e") return "valeur";
  return texteDeCase(element, p, textes).trim() === "" ? "vide" : "valeur";
}

/** Le style qu'Excel donne à une case : le sien, sinon celui de la ligne (customFormat), sinon celui de la colonne. */
function styleDe(f: Retouche, ouverture: string | null, ligne: string | null, colonne: number): number {
  const propre = ouverture ? attribut(ouverture, "s") : null;
  if (propre !== null) return Number(propre);
  if (ligne && vrai(attribut(ligne, "customFormat")) && attribut(ligne, "s") !== null) return Number(attribut(ligne, "s"));
  const col = f.colonnes.find((c) => colonne >= c.min && colonne <= c.max);
  return col?.style ?? 0;
}

type Refus = { raison: string; deja?: boolean };

/**
 * Écrit le prix dans la case (ref), seulement si elle est vide, visible, hors d'une fusion et déverrouillée. Rend le refus, ou
 * null quand le prix est écrit. La case garde son style ; une case absente est ajoutée à sa place dans sa ligne, avec le style
 * de sa ligne ou de sa colonne.
 */
function ecrire(f: Retouche, ref: string, prix: number, ouverts: Set<number>, textes: string[]): Refus | null {
  const pos = lireReference(ref);
  if (!pos) return { raison: CASE.sansColonne };
  const p = f.p;
  const ligne = reLigne(p, pos.ligne).exec(f.xml);
  const teteLigne = ligne ? ligne[0].slice(0, ligne[0].indexOf(">") + 1) : null;
  if (teteLigne && vrai(attribut(teteLigne, "hidden"))) return { raison: CASE.masquee };
  if (f.colonnes.some((c) => c.masquee && pos.colonne >= c.min && pos.colonne <= c.max)) return { raison: CASE.masquee };
  if (f.fusions.some((m) => pos.colonne >= m.c1 && pos.colonne <= m.c2 && pos.ligne >= m.l1 && pos.ligne <= m.l2 && !(pos.colonne === m.c1 && pos.ligne === m.l1))) {
    return { raison: CASE.fusion };
  }
  const trouve = reCase(p, ref).exec(f.xml);
  const ouverture = trouve ? trouve[0].slice(0, trouve[0].indexOf(">") + 1) : null;
  const style = styleDe(f, ouverture, teteLigne, pos.colonne);
  if (f.protegee && !ouverts.has(style)) return { raison: CASE.verrouillee };
  const contenu = contenuDe(trouve?.[0] ?? null, p, textes);
  if (contenu === "formule") return { raison: CASE.formule, deja: true };
  if (contenu === "valeur") return { raison: CASE.remplie, deja: true };
  // Une validation des données de l'adjudicateur sur la case : le prix n'est écrit que s'il y est permis.
  for (const v of f.validations) {
    if (!v.plages.some((m) => pos.colonne >= m.c1 && pos.colonne <= m.c2 && pos.ligne >= m.l1 && pos.ligne <= m.l2)) continue;
    if (v.regle === "illisible") return { raison: CASE.validationIllisible };
    if (!permis(prixExact(prix), v.regle)) return { raison: CASE.validation };
  }
  const valeur = `<${p}v>${String(prixExact(prix))}</${p}v>`;
  if (trouve && ouverture) {
    // Même balise, sans son type (le prix est un nombre), avec la valeur.
    const attributs = ouverture
      .replace(/^<[^\s>/]+/, "")
      .replace(/\/?>$/, "")
      .replace(/\st="[^"]*"/, "");
    f.xml = f.xml.slice(0, trouve.index) + `<${p}c${attributs}>${valeur}</${p}c>` + f.xml.slice(trouve.index + trouve[0].length);
    return null;
  }
  // Case absente : ajoutée dans sa ligne, avant la première case d'une colonne plus à droite, avec le style hérité.
  const nouvelle = `<${p}c r="${ref}"${style ? ` s="${style}"` : ""}>${valeur}</${p}c>`;
  if (ligne && teteLigne) {
    if (teteLigne.endsWith("/>")) {
      f.xml = f.xml.slice(0, ligne.index) + `${teteLigne.slice(0, -2)}>${nouvelle}</${p}row>` + f.xml.slice(ligne.index + ligne[0].length);
      return null;
    }
    const corps = ligne[1] ?? "";
    let insertion = corps.length;
    for (const c of corps.matchAll(new RegExp(`<${p}c\\b[^>]*\\sr="([A-Z]+)\\d+"`, "g"))) {
      const autre = lireReference(`${c[1]}1`);
      if (autre && autre.colonne > pos.colonne) {
        insertion = c.index;
        break;
      }
    }
    const debut = ligne.index + teteLigne.length;
    f.xml = f.xml.slice(0, debut + insertion) + nouvelle + f.xml.slice(debut + insertion);
    return null;
  }
  // Ligne absente : ajoutée à sa place dans sheetData.
  const donnees = new RegExp(`<${p}sheetData\\b[^>]*?(\\/>|>)`).exec(f.xml);
  if (!donnees) return { raison: CASE.feuille };
  const rangee = `<${p}row r="${pos.ligne}">${nouvelle}</${p}row>`;
  if (donnees[1] === "/>") {
    f.xml = f.xml.slice(0, donnees.index) + `<${p}sheetData>${rangee}</${p}sheetData>` + f.xml.slice(donnees.index + donnees[0].length);
    return null;
  }
  const apres = donnees.index + donnees[0].length;
  const suite = f.xml.slice(apres);
  let insertion = suite.indexOf(`</${p}sheetData>`);
  for (const r of suite.matchAll(new RegExp(`<${p}row\\b[^>]*\\sr="(\\d+)"`, "g"))) {
    if (Number(r[1]) > pos.ligne) {
      insertion = r.index;
      break;
    }
  }
  f.xml = f.xml.slice(0, apres + insertion) + rangee + f.xml.slice(apres + insertion);
  return null;
}

/**
 * Excel recalcule les formules de l'adjudicateur (montants, totaux) à l'ouverture : fullCalcOnLoad="1" sur calcPr (balise
 * fermée ou non), ou calcPr ajouté à sa place dans l'ordre du schéma (après sheets, definedNames…). null : workbook.xml n'a pas
 * la forme attendue, il n'est pas touché.
 */
function recalculerALOuverture(xml: string): string | null {
  const racine = /<((?:\w+:)?)workbook\b/.exec(xml);
  if (!racine) return null;
  const p = racine[1];
  const calcs = [...xml.matchAll(new RegExp(`<${p}calcPr\\b([^>]*?)(\\/>|>([\\s\\S]*?)<\\/${p}calcPr>)`, "g"))];
  if (calcs.length > 1) return null;
  let sortie: string;
  if (calcs.length === 1) {
    const [tout, attributs, fin] = calcs[0];
    const nouveaux = /\sfullCalcOnLoad=/.test(attributs) ? attributs.replace(/\sfullCalcOnLoad="[^"]*"/, ' fullCalcOnLoad="1"') : `${attributs} fullCalcOnLoad="1"`;
    sortie = xml.replace(tout, `<${p}calcPr${nouveaux}${fin === "/>" ? "/>" : fin}`);
  } else {
    // Après le dernier élément qui le précède dans le schéma : sheets, functionGroups, externalReferences, definedNames.
    let at = -1;
    for (const nom of ["sheets", "functionGroups", "externalReferences", "definedNames"]) {
      const ferme = new RegExp(`<\\/${p}${nom}>`).exec(xml);
      const vide = new RegExp(`<${p}${nom}\\b[^>]*\\/>`).exec(xml);
      const m = ferme ?? vide;
      if (m) at = Math.max(at, m.index + m[0].length);
    }
    if (at < 0) return null;
    sortie = `${xml.slice(0, at)}<${p}calcPr fullCalcOnLoad="1"/>${xml.slice(at)}`;
  }
  // Un seul calcPr, sinon on ne touche à rien.
  return (sortie.match(new RegExp(`<${p}calcPr\\b`, "g"))?.length ?? 0) === 1 ? sortie : null;
}

// Le nom de l'application, et son ancien nom (assemblé : il n'est écrit nulle part ailleurs dans le code).
const ANCIEN_NOM = String.fromCharCode(121, 122, 111, 120);
const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Les mentions du nom de l'application (ou de son ancien nom) dans un classeur, toutes parties. */
function marques(classeur: Classeur): number {
  const re = new RegExp(`${echapper(NOM_APPLICATION)}|${ANCIEN_NOM}`, "gi");
  return Object.values(classeur).reduce((n, data) => n + (Buffer.from(data).toString("latin1").match(re)?.length ?? 0), 0);
}

function resumer(mis: CaseMise[], vides: CaseVide[], deja: CaseVide[], totaux: CaseVide[] = []): string {
  const k = mis.filter((m) => m.aVerifier).length;
  // Tour 13, 4 : les postes lus d'un côté (prix mis + laissés vides + déjà remplis = les postes), les lignes non lues à part.
  const videsPostes = vides.filter((v) => !v.nonLue).length;
  const dejaPostes = deja.filter((d) => !d.nonLue).length;
  const nonLues = vides.length - videsPostes + (deja.length - dejaPostes);
  return [
    `${mis.length} prix mis`,
    `${videsPostes} ${videsPostes > 1 ? "cases laissées vides" : "case laissée vide"}`,
    ...(dejaPostes > 0 ? [`${dejaPostes} ${dejaPostes > 1 ? "cases déjà remplies" : "case déjà remplie"} par l'adjudicateur`] : []),
    ...(nonLues > 0 ? [`${nonLues} ${nonLues > 1 ? "lignes non lues comme des postes (masquées, sans quantité…)" : "ligne non lue comme un poste (masquée, sans quantité…)"}`] : []),
    ...(totaux.length > 0 ? [`${totaux.length} ${totaux.length > 1 ? "lignes de total, jamais remplies" : "ligne de total, jamais remplie"}`] : []),
    ...(k > 0 ? [`${k} à vérifier`] : []),
  ].join(", ");
}

/** Déplie le classeur, avec des limites (nombre de parties, taille dépliée) ; null : illisible ; "trop" : hors limites. */
function deplier(fichier: Uint8Array): Classeur | null | "trop" {
  let parties = 0;
  let taille = 0;
  let trop = false;
  try {
    const classeur = unzipSync(fichier, {
      filter: (f) => {
        parties++;
        taille += f.originalSize;
        if (parties > MAX_PARTIES || taille > MAX_DEPLIE) trop = true;
        return !trop;
      },
    });
    if (trop) return "trop";
    const reel = Object.values(classeur).reduce((n, d) => n + d.length, 0);
    return reel > MAX_DEPLIE ? "trop" : classeur;
  } catch {
    return trop ? "trop" : null;
  }
}

/**
 * Remplit le bordereau d'origine avec les prix des postes, seulement si c'est le fichier qui a été chiffré (lecture.fichier,
 * son empreinte) et si chaque ligne porte encore ce qu'elle portait à la lecture. Règles : seulement les prix unitaires ; un
 * poste sans prix (ou à 0, sauf saisi à la main), un rapprochement « faible » non validé à la main, un poste en régie, sur
 * deux lignes ou masqué → case vide (jamais zéro), signalée ; un rapprochement « moyen » → prix mis et signalé ; une case
 * verrouillée, fusionnée, qui a une formule ou déjà une valeur → jamais touchée ; toute ligne de poste non chiffrée et toute
 * feuille non lue sont dites. Un PDF, un .xls, un CSV, un classeur illisible, chiffré, signé, coupé à la lecture ou sans
 * colonne de prix → pas de fichier, la raison en clair. Le fichier rendu garde le nom d'origine.
 */
export function remplirBordereau({
  fichier,
  nom,
  postes,
  lecture,
  confirmation,
  aBlanc = false,
  compterMarques = marques,
}: {
  fichier: Uint8Array;
  nom: string;
  postes: readonly EstimatePosition[];
  /** La lecture gardée avec le chiffrage (lectureDu) ; absente : chiffrage d'avant, à relancer. */
  lecture: LectureBordereau | null;
  /** La confirmation par le patron de l'aperçu (apercuBordereau) de cette lecture et de ces postes ; sans elle, rien n'est rempli. */
  confirmation: ConfirmationApercu | null;
  /**
   * À blanc, pour l'aperçu : ce qui serait écrit avec les réponses déjà données (confirmation, si elle vaut encore pour cet
   * aperçu : une feuille « Non » ne reçoit rien) et « oui » pour les feuilles sans réponse, avec les mêmes contrôles case par
   * case ; aucun fichier n'est rendu (fichier : null).
   */
  aBlanc?: boolean;
  /**
   * Le compte des mentions de l'application dans un classeur (la garde « marque ») : marques, toujours ; un test seulement le
   * remplace, pour simuler un fichier qui en gagnerait une (un vrai remplissage n'écrit que des nombres).
   */
  compterMarques?: (classeur: Record<string, Uint8Array>) => number;
}): BordereauRempli {
  const nomRendu = nomDuFichier(nom);
  const refus = (raison: string): BordereauRempli => ({
    fichier: null,
    nom: nomRendu,
    raison,
    mis: [],
    vides: [],
    dejaRemplies: [],
    lignesDeTotal: [],
    feuilles: [],
    resume: "Rien n'est rempli.",
    recalcul: false,
    conseil: "",
  });
  const ext = extension(nomRendu);
  if (ext === "pdf") return refus(RAISONS.pdf);
  if (ext === "xls") return refus(RAISONS.xls);
  if (ext === "csv" || ext === "txt") return refus(RAISONS.csv);
  if (ext !== "xlsx" && ext !== "xlsm") return refus(RAISONS.format);
  // Un classeur chiffré par mot de passe est un conteneur OLE, pas un ZIP.
  if (fichier[0] === 0xd0 && fichier[1] === 0xcf && fichier[2] === 0x11 && fichier[3] === 0xe0) return refus(RAISONS.chiffre);
  if (!lecture || !postes.some((p) => p.verif)) return refus(RAISONS.relancer);
  if (empreinteFichier(fichier) !== lecture.fichier.empreinte) return refus(RAISONS.autreFichier);
  if (lecture.tronque) return refus(RAISONS.tronque);
  if (lecture.nonLusTronque) return refus(RAISONS.nonLusTronque);
  if (lecture.coupe) return refus(RAISONS.coupe);
  // Le patron a confirmé ce que l'application a compris, et c'est encore cela (à blanc : rien n'est demandé, tout « oui »).
  const refusees = new Set<string>();
  if (aBlanc) {
    // Les réponses déjà données, si elles valent encore pour cet aperçu et ce chiffrage ; les autres feuilles : « oui ».
    if (confirmation && confirmationValable(confirmation, apercuBordereau(lecture, postes), lecture)) {
      for (const r of confirmation.feuilles) if (r.reponse === "non") refusees.add(r.nom);
    }
  } else {
    if (!confirmation) return refus(RAISONS.aConfirmer);
    const apercu = apercuBordereau(lecture, postes);
    // La confirmation gardée vaut pour cet aperçu et ce chiffrage (la même lecture) ; une feuille n'a qu'une réponse.
    if (!confirmationValable(confirmation, apercu, lecture)) return refus(RAISONS.apercuChange);
    const reponses = Array.isArray(confirmation.feuilles) ? confirmation.feuilles : [];
    if (new Set(reponses.map((r) => r.rang)).size !== reponses.length) return refus(RAISONS.apercuChange);
    // Une réponse pour chaque feuille qui peut recevoir des prix ; « Non, ce n'est pas ça » : cette feuille n'est pas remplie.
    for (const f of apercu.feuilles.filter((x) => x.remplissable)) {
      const reponse = reponses.find((r) => r.rang === f.rang)?.reponse;
      if (reponse !== "oui" && reponse !== "non") return refus(RAISONS.sansReponse(f.nom));
      if (reponse === "non") refusees.add(f.nom);
    }
  }
  const classeur = deplier(fichier);
  if (classeur === "trop") return refus(RAISONS.trop);
  if (!classeur) return refus(RAISONS.illisible);
  if (Object.keys(classeur).some((c) => c.startsWith("_xmlsignatures/"))) return refus(RAISONS.signe);
  const feuilles = feuillesDu(classeur);
  if (feuilles.size === 0) return refus(RAISONS.illisible);

  const feuillesDites = [
    ...lecture.feuilles.filter((f) => f.raison).map((f) => `Feuille « ${f.nom} » : ${f.raison}`),
    ...[...refusees].map((nom) => `Feuille « ${nom} » : vous avez répondu « Non, ce n'est pas ça », rien n'est rempli sur cette feuille.`),
  ];
  const nonRemplies = new Set(lecture.feuilles.filter((f) => f.lue && f.remplissable !== true).map((f) => f.nom));
  if (!postes.some((p) => p.case_prix)) {
    const raisonnee = lecture.feuilles.find((f) => f.lue && f.raison);
    return { ...refus(raisonnee ? `Feuille « ${raisonnee.nom} » : ${raisonnee.raison}` : RAISONS.colonne), feuilles: feuillesDites };
  }

  const ouverts = stylesDeverrouilles(classeur);
  const textes = textesPartages(classeur);
  const retouches = new Map<string, Retouche>();
  let refusFeuille: string | null = null;
  const retouche = (chemin: string): Retouche | null => {
    const deja = retouches.get(chemin);
    if (deja) return deja;
    const f = ouvrirFeuille(classeur[chemin]);
    if (f === "utf16") {
      refusFeuille = RAISONS.utf16;
      return null;
    }
    if (casesSansReference(f)) {
      refusFeuille = RAISONS.sansReference;
      return null;
    }
    retouches.set(chemin, f);
    return f;
  };

  // 1. Chaque poste : sa ligne porte-t-elle encore ce qu'elle portait à la lecture ? Un seul écart : aucun fichier.
  for (const p of postes) {
    if (!p.case_prix) continue;
    const info = feuilles.get(p.feuille ?? "");
    if (!info) continue;
    const f = retouche(info.chemin);
    if (!f) return refus(refusFeuille ?? RAISONS.illisible);
    for (const v of p.verif ?? []) {
      const texte = texteComparable(texteDeCase(reCase(f.p, v.case).exec(f.xml)?.[0] ?? null, f.p, textes));
      if (texte !== v.texte) {
        return refus(`Le bordereau ne correspond plus à sa lecture (feuille « ${p.feuille} », case ${v.case}) : rien n'est rempli. Relancez le chiffrage sur ce fichier.`);
      }
    }
    if (!p.verif?.length) return refus(RAISONS.relancer);
  }

  // Bon sens, feuille par feuille : sur les lignes de poste, la colonne visée ne contient que des cases vides, des nombres ou
  // des formules ; une unité (« m2 », « pce ») y dit que ce n'est pas la colonne du prix : cette feuille ne reçoit rien (les
  // autres, si).
  const colonnesAUnites: { feuille: string; texte: string; case: string }[] = [];
  for (const p of postes) {
    if (colonnesAUnites.some((c) => c.feuille === (p.feuille ?? ""))) continue;
    // Une feuille refusée par le patron n'est pas lue pour ce contrôle : elle ne reçoit rien.
    const info = p.case_prix && !refusees.has(p.feuille ?? "") ? feuilles.get(p.feuille ?? "") : undefined;
    const f = info ? retouche(info.chemin) : null;
    if (!f || !p.case_prix) continue;
    const texte = texteDeCase(reCase(f.p, p.case_prix).exec(f.xml)?.[0] ?? null, f.p, textes).trim();
    if (texte && TEXTE_D_UNITE.test(texte)) colonnesAUnites.push({ feuille: p.feuille ?? "", texte: texte.length > 20 ? `${texte.slice(0, 19)}…` : texte, case: p.case_prix });
  }
  const aUnites = new Set(colonnesAUnites.map((c) => c.feuille));
  feuillesDites.push(
    ...colonnesAUnites.map(
      (c) => `Feuille « ${c.feuille} » : la colonne choisie pour le prix contient une unité (« ${c.texte} », case ${c.case}) : rien n'est rempli sur cette feuille.`,
    ),
  );

  // 2. Les prix, case par case.
  const mis: CaseMise[] = [];
  const vides: CaseVide[] = [];
  const dejaRemplies: CaseVide[] = [];
  const visees = new Set<string>();
  for (const p of postes) {
    const feuille = p.feuille ?? "";
    const base = { feuille, position: p.position, designation: p.designation };
    // Une case que l'adjudicateur a déjà remplie (formule, valeur) n'est jamais comptée « laissée vide ».
    const vide = (raison: string) =>
      p.etat_case_prix === "formule" || p.etat_case_prix === "nombre" || p.etat_case_prix === "texte"
        ? dejaRemplies.push({ ...base, case: p.case_prix ?? null, raison: p.etat_case_prix === "formule" ? CASE.formule : CASE.remplie })
        : vides.push({ ...base, case: p.case_prix ?? null, raison });
    if (!p.case_prix || nonRemplies.has(feuille) || refusees.has(feuille)) {
      vide(refusees.has(feuille) ? CASE.feuilleRefusee : nonRemplies.has(feuille) ? CASE.feuilleNonRemplie : CASE.sansColonne);
      continue;
    }
    if (aUnites.has(feuille)) {
      vide(CASE.colonneAUnites);
      continue;
    }
    if (p.deux_lignes) {
      vide(CASE.deuxLignes);
      continue;
    }
    if (REGIE.test(sansAccents(`${p.designation} ${p.context ?? ""}`))) {
      vide(CASE.regie);
      continue;
    }
    // Le prix exact de l'offre (jusqu'à 4 décimales), jamais arrondi au centime ; « sans prix » seulement à 0 ou absent.
    const prix = p.unit_price === null || !Number.isFinite(p.unit_price) ? null : prixExact(p.unit_price);
    if (prix === null || prix < 0 || (p.unit_price === 0 && !p.edited)) {
      vide(CASE.sansPrix);
      continue;
    }
    if (prix === 0 && !p.edited) {
      vide(CASE.tropPetit);
      continue;
    }
    if (prix > PRIX_MAX) {
      vide(CASE.horsLimites);
      continue;
    }
    if (p.confidence === "faible" && !p.edited) {
      vide(CASE.faible);
      continue;
    }
    // L'unité de l'article de la bibliothèque, gardée au rapprochement, doit être celle du bordereau (un prix au m n'est pas un
    // prix au m2). Un prix saisi à la main l'a été en voyant l'unité du bordereau : écrit, mais signalé à vérifier.
    const u = normalizeUnit(p.unit);
    const uniteSure = Boolean(u) && u === normalizeUnit(p.item_unit);
    if (!p.edited && !uniteSure) {
      vide(uniteDifferente(p.unit, p.item_unit));
      continue;
    }
    // Le montant de l'adjudicateur doit se calculer avec la case du prix (sinon la colonne a peut-être changé).
    if (p.montant_hors_prix) {
      vide(montantHorsPrix(p.formule_total));
      continue;
    }
    // L'état noté à la lecture d'abord : seule une case vide se remplit.
    if (p.case_masquee) {
      vide(CASE.masquee);
      continue;
    }
    if (p.etat_case_prix === "fusionnee") {
      vide(CASE.fusion);
      continue;
    }
    if (p.etat_case_prix === "formule" || p.etat_case_prix === "nombre" || p.etat_case_prix === "texte") {
      dejaRemplies.push({ ...base, case: p.case_prix, raison: p.etat_case_prix === "formule" ? CASE.formule : CASE.remplie });
      continue;
    }
    if (p.case_verrouillee) {
      vide(CASE.verrouillee);
      continue;
    }
    if (p.etat_case_prix !== "vide" && p.etat_case_prix !== null && p.etat_case_prix !== undefined) {
      vide(CASE.remplie);
      continue;
    }
    const info = feuilles.get(feuille);
    if (!info) {
      vide(CASE.feuille);
      continue;
    }
    if (info.masquee) {
      vide(CASE.masquee);
      continue;
    }
    const cle = `${info.chemin}!${p.case_prix}`;
    if (visees.has(cle)) {
      vide(CASE.doublon);
      continue;
    }
    visees.add(cle);
    // Puis le XML, au moment d'écrire : vide, visible, hors fusion, déverrouillée.
    const f = retouche(info.chemin);
    if (!f) return refus(refusFeuille ?? RAISONS.illisible);
    const refuse = ecrire(f, p.case_prix, prix, ouverts, textes);
    if (refuse) {
      (refuse.deja ? dejaRemplies : vides).push({ ...base, case: p.case_prix, raison: refuse.raison });
      continue;
    }
    mis.push({
      ...base,
      case: p.case_prix,
      prix,
      // L'article de la bibliothèque d'où vient le prix ; un prix modifié à la main n'en vient plus.
      article: p.edited ? null : (p.item_label ?? null),
      aVerifier:
        prix === 0
          ? CASE.zeroSaisi
          : p.edited && !u
            ? // Un prix tapé par le patron sur un poste dont l'unité est lue est son prix pour ce poste : pas d'alerte. Seulement
              // sans unité lue (ou une unité que la lecture ne connaît pas).
              CASE.saisiSansUnite
            : p.prix_repris
              ? typeof p.quantite_avant === "number" && p.quantite_avant !== p.quantity
                ? `Repris d'un chiffrage précédent (quantité : ${formatQuantity(p.quantite_avant)} → ${formatQuantity(p.quantity)}).`
                : CASE.repris
              : p.confidence === "moyenne" && !p.edited
                ? MOYENNE
                : null,
    });
  }
  // Les lignes de poste que la lecture n'a pas chiffrées : laissées vides, ou déjà remplies par l'adjudicateur (formule, valeur) ;
  // les lignes de total à part.
  const lignesDeTotal: CaseVide[] = [];
  for (const n of lecture.nonLus) {
    const info = feuilles.get(n.feuille);
    const f = info && n.case_prix ? retouche(info.chemin) : null;
    const contenu = f && n.case_prix ? contenuDe(reCase(f.p, n.case_prix).exec(f.xml)?.[0] ?? null, f.p, textes) : "vide";
    const ligne = { feuille: n.feuille, case: n.case_prix, position: n.position, designation: n.designation };
    if (n.raison.startsWith("Ligne de total")) lignesDeTotal.push({ ...ligne, raison: n.raison });
    else if (contenu === "vide") vides.push({ ...ligne, raison: n.raison, nonLue: true });
    else dejaRemplies.push({ ...ligne, raison: contenu === "formule" ? CASE.formule : CASE.remplie, nonLue: true });
  }

  const resume = resumer(mis, vides, dejaRemplies, lignesDeTotal);
  const aussi = { vides, dejaRemplies, lignesDeTotal, feuilles: feuillesDites, resume, ...(colonnesAUnites.length > 0 ? { colonnesAUnites } : {}) };
  if (mis.length === 0) {
    // Rien à écrire, et une feuille a sa colonne pleine d'unités : c'est ce qui est dit (et non « aucun prix »).
    const u = colonnesAUnites[0];
    return { ...refus(u ? RAISONS.colonneDUnites(u.texte, u.feuille, u.case) : RAISONS.aucun), ...aussi };
  }
  // 3. Seules les feuilles retouchées et workbook.xml changent ; toutes les autres parties sont reprises telles quelles.
  const touchees = new Set(mis.map((m) => feuilles.get(m.feuille)!.chemin));
  const wb = recalculerALOuverture(strFromU8(classeur["xl/workbook.xml"]));
  const sortie: Classeur = {};
  for (const [chemin, data] of Object.entries(classeur)) {
    const f = retouches.get(chemin);
    if (f && touchees.has(chemin)) {
      const xml = strToU8(f.xml);
      sortie[chemin] = f.bom ? new Uint8Array([0xef, 0xbb, 0xbf, ...xml]) : xml;
    } else if (chemin === "xl/workbook.xml" && wb !== null) sortie[chemin] = strToU8(wb);
    else sortie[chemin] = data;
  }
  // Garde-fou : jamais une mention de l'application de plus que dans le fichier de l'adjudicateur (aussi à blanc : le compte
  // rendu ne promet jamais un fichier que le vrai remplissage refuserait, M6).
  if (compterMarques(sortie) !== compterMarques(classeur)) return refus(RAISONS.marque);
  // À blanc : ce qui serait écrit, sans fabriquer le fichier (le ZIP) ; le conseil est celui du fichier qui serait rendu.
  if (aBlanc) return { ...refus(RAISONS.aucun), raison: null, mis, ...aussi, recalcul: wb !== null, conseil: wb !== null ? CONSEIL : CONSEIL_SANS_RECALCUL };
  return {
    fichier: zipSync(sortie),
    nom: nomRendu,
    raison: null,
    mis,
    vides,
    dejaRemplies,
    lignesDeTotal,
    feuilles: feuillesDites,
    resume,
    ...(colonnesAUnites.length > 0 ? { colonnesAUnites } : {}),
    recalcul: wb !== null,
    conseil: wb !== null ? CONSEIL : CONSEIL_SANS_RECALCUL,
  };
}
