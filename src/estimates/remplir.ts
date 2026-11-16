import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { NOM_APPLICATION } from "@/brand/nom";
import { round2 } from "./numbers";
import type { EstimatePosition, PosteSansQuantite } from "./positions";

// Remplir le bordereau de l'adjudicateur avec les prix de l'entreprise (lot 4, accord du patron du 16.11.2026), module pur.
// Le classeur est retouché directement : seules les cases du prix unitaire changent, dans le XML de leur feuille, et
// workbook.xml demande à Excel de recalculer les totaux à l'ouverture. Tout le reste (formules et totaux de l'adjudicateur,
// mises en forme, cellules fusionnées, protection, validations, macros d'un .xlsm, propriétés du fichier) reste octet pour
// octet. Aucune remarque, aucun nom de l'application dans le fichier rendu : c'est le patron qui le dépose.

/** Une case remplie : le poste, la case, le prix mis, et pourquoi le relire (un rapprochement « moyen »). */
export type CaseMise = { feuille: string; case: string; position: string | null; designation: string; prix: number; aVerifier: string | null };
/** Une case laissée vide (jamais zéro) et la raison, en clair. */
export type CaseVide = { feuille: string; case: string | null; position: string | null; designation: string; raison: string };

export type BordereauRempli = {
  /** Le classeur rempli ; null : rien n'est rendu (raison). */
  fichier: Uint8Array | null;
  /** Le nom du fichier d'origine, tel quel. */
  nom: string;
  raison: string | null;
  mis: CaseMise[];
  vides: CaseVide[];
  /** « 41 prix mis, 5 cases laissées vides, 2 à vérifier ». */
  resume: string;
};

export const RAISONS = {
  pdf: "Le bordereau est un PDF : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  xls: "Le bordereau est à l'ancien format Excel (.xls) : il ne se remplit pas. Ouvrez-le dans Excel, enregistrez-le au format .xlsx, puis déposez-le à nouveau ; en attendant, servez-vous de la feuille de travail (Aide au chiffrage).",
  csv: "Le bordereau est un fichier CSV : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  format: "Ce format de fichier ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  illisible: "Le bordereau ne s'ouvre pas comme un classeur Excel : il ne se remplit pas. Servez-vous de la feuille de travail (Aide au chiffrage).",
  colonne: "La colonne du prix unitaire est introuvable dans le bordereau : rien n'est rempli. Servez-vous de la feuille de travail (Aide au chiffrage).",
  marque: "Le fichier rendu contiendrait le nom de l'application : il n'est pas rendu.",
} as const;

const CASE = {
  sansColonne: "Pas de colonne de prix sur cette feuille.",
  sansPrix: "Sans prix : à chiffrer par vous.",
  faible: "À vérifier : le rapprochement avec votre bibliothèque est peu sûr. Mettez le prix à la main si c'est le bon.",
  regie: "En régie : à remplir par vous.",
  verrouillee: "Case verrouillée par l'adjudicateur.",
  formule: "La case contient une formule de l'adjudicateur.",
  remplie: "La case contient déjà une valeur.",
  feuille: "Feuille introuvable dans le classeur.",
  sansQuantite: "Sans quantité (« p.m. ») : à chiffrer par vous.",
} as const;
const MOYENNE = "À vérifier : l'article de votre bibliothèque est proche, mais pas identique.";

const REGIE = /\bregie\b/;
const sansAccents = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

const extension = (nom: string) => nom.toLowerCase().split(".").pop() ?? "";
/** Le nom du fichier lui-même (sans le chemin dans un ZIP du dossier, « dossier.zip › CFC/serie.xlsx »). */
const nomSeul = (nom: string) => (nom.split(" › ").pop() ?? nom).split("/").pop() ?? nom;

const decoder = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const attribut = (balise: string, nom: string) => new RegExp(`\\s${nom}="([^"]*)"`).exec(balise)?.[1] ?? null;

/** « E12 » → colonne 5, ligne 12. */
function lireReference(ref: string): { colonne: number; ligne: number } | null {
  const m = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref);
  if (!m) return null;
  let colonne = 0;
  for (const ch of m[1]) colonne = colonne * 26 + (ch.charCodeAt(0) - 64);
  return { colonne, ligne: Number(m[2]) };
}

type Classeur = Record<string, Uint8Array>;

/** Les feuilles du classeur : nom → chemin de sa partie XML (workbook.xml et ses liens). */
function feuillesDu(classeur: Classeur): Map<string, string> {
  const wb = classeur["xl/workbook.xml"];
  const rels = classeur["xl/_rels/workbook.xml.rels"];
  const feuilles = new Map<string, string>();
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
    if (nom !== null && chemin && classeur[chemin]) feuilles.set(decoder(nom), chemin);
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

/** Les textes partagés (pour reconnaître une case qui ne contient qu'un texte vide). */
function textesPartages(classeur: Classeur): string[] {
  const sst = classeur["xl/sharedStrings.xml"];
  if (!sst) return [];
  return [...strFromU8(sst).matchAll(/<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g)].map((m) =>
    decoder([...m[1].matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((t) => t[1]).join("")),
  );
}

type Retouche = { xml: string; prefixe: string; protegee: boolean };

/** Ce que contient une case : vide (absente, sans valeur, texte vide), formule, ou valeur. */
function contenuDe(element: string | null, textes: string[]): "vide" | "formule" | "valeur" {
  if (!element) return "vide";
  const dedans = /^<[^>]*\/>$/.test(element) ? "" : element.replace(/^<[^>]*>/, "").replace(/<\/[^>]*>$/, "");
  if (/<(?:\w+:)?f\b/.test(dedans)) return "formule";
  const type = attribut(element.slice(0, element.indexOf(">") + 1), "t");
  if (type === "inlineStr") {
    const texte = [...dedans.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((t) => t[1]).join("");
    return decoder(texte).trim() === "" ? "vide" : "valeur";
  }
  const v = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(dedans)?.[1];
  if (v === undefined || v.trim() === "") return "vide";
  if (type === "s") return (textes[Number(v)] ?? "").trim() === "" ? "vide" : "valeur";
  if (type === "str") return decoder(v).trim() === "" ? "vide" : "valeur";
  return "valeur";
}

/**
 * Écrit le prix dans la case (ref) de la feuille, seulement si elle est vide et déverrouillée. Rend la raison d'un refus, ou
 * null quand le prix est écrit. La case garde son style ; une case absente est ajoutée à sa place dans la ligne.
 */
function ecrire(f: Retouche, ref: string, prix: number, ouverts: Set<number>, textes: string[]): string | null {
  const pos = lireReference(ref);
  if (!pos) return CASE.sansColonne;
  const p = f.prefixe;
  const reCase = new RegExp(`<${p}c\\b[^>]*\\sr="${ref}"[^>]*?(?:\\/>|>[\\s\\S]*?<\\/${p}c>)`);
  const trouve = reCase.exec(f.xml);
  const ouverture = trouve ? trouve[0].slice(0, trouve[0].indexOf(">") + 1) : null;
  const style = ouverture ? Number(attribut(ouverture, "s") ?? "0") : 0;
  if (f.protegee && !ouverts.has(style)) return CASE.verrouillee;
  const contenu = contenuDe(trouve?.[0] ?? null, textes);
  if (contenu === "formule") return CASE.formule;
  if (contenu === "valeur") return CASE.remplie;
  const valeur = `<${p}v>${String(round2(prix))}</${p}v>`;
  if (trouve && ouverture) {
    // Même balise, sans son type (le prix est un nombre), avec la valeur.
    const attributs = ouverture
      .replace(/^<[^\s>/]+/, "")
      .replace(/\/?>$/, "")
      .replace(/\st="[^"]*"/, "");
    f.xml = f.xml.slice(0, trouve.index) + `<${p}c${attributs}>${valeur}</${p}c>` + f.xml.slice(trouve.index + trouve[0].length);
    return null;
  }
  // Case absente : ajoutée dans sa ligne, avant la première case d'une colonne plus à droite.
  const nouvelle = `<${p}c r="${ref}">${valeur}</${p}c>`;
  const reLigne = new RegExp(`<${p}row\\b[^>]*\\sr="${pos.ligne}"[^>]*?(?:\\/>|>([\\s\\S]*?)<\\/${p}row>)`);
  const ligne = reLigne.exec(f.xml);
  if (ligne) {
    const tete = ligne[0].slice(0, ligne[0].indexOf(">") + 1);
    if (tete.endsWith("/>")) {
      f.xml = f.xml.slice(0, ligne.index) + `${tete.slice(0, -2)}>${nouvelle}</${p}row>` + f.xml.slice(ligne.index + ligne[0].length);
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
    const debut = ligne.index + tete.length;
    f.xml = f.xml.slice(0, debut + insertion) + nouvelle + f.xml.slice(debut + insertion);
    return null;
  }
  // Ligne absente : ajoutée à sa place dans sheetData.
  const donnees = new RegExp(`<${p}sheetData\\b[^>]*?(\\/>|>)`).exec(f.xml);
  if (!donnees) return CASE.feuille;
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

/** Excel recalcule les formules de l'adjudicateur (montants, totaux) à l'ouverture. */
function recalculerALOuverture(xml: string): string {
  const calc = /<((?:\w+:)?)calcPr\b([^>]*?)\s*\/>/.exec(xml);
  if (calc) {
    if (/\sfullCalcOnLoad=/.test(calc[2])) return xml.replace(calc[0], calc[0].replace(/\sfullCalcOnLoad="[^"]*"/, ' fullCalcOnLoad="1"'));
    return xml.replace(calc[0], `<${calc[1]}calcPr${calc[2]} fullCalcOnLoad="1"/>`);
  }
  const fin = /<\/((?:\w+:)?)workbook>\s*$/.exec(xml);
  if (!fin) return xml;
  // calcPr vient avant oleSize, customWorkbookViews, pivotCaches… : après sa place dans l'ordre du schéma.
  const avant = new RegExp(`<${fin[1]}(oleSize|customWorkbookViews|pivotCaches|smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)\\b`).exec(xml);
  const at = avant ? avant.index : fin.index;
  return `${xml.slice(0, at)}<${fin[1]}calcPr fullCalcOnLoad="1"/>${xml.slice(at)}`;
}

/** Les mentions du nom de l'application dans un classeur (toutes ses parties). Le module n'écrit que des nombres ; les tests
 *  vérifient aussi l'ancien nom. */
function marques(classeur: Classeur): number {
  const re = new RegExp(NOM_APPLICATION.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return Object.values(classeur).reduce((n, data) => n + (Buffer.from(data).toString("latin1").match(re)?.length ?? 0), 0);
}

function resumer(mis: CaseMise[], vides: CaseVide[]): string {
  const k = mis.filter((m) => m.aVerifier).length;
  return [
    `${mis.length} prix mis`,
    `${vides.length} ${vides.length > 1 ? "cases laissées vides" : "case laissée vide"}`,
    ...(k > 0 ? [`${k} à vérifier`] : []),
  ].join(", ");
}

/**
 * Remplit le bordereau d'origine avec les prix des postes (lus par la lecture fidèle : feuille, case du prix). Règles :
 * seulement les prix unitaires ; un poste sans prix, un rapprochement « faible » non validé à la main, un poste en régie →
 * case vide (jamais zéro), signalée ; un rapprochement « moyen » → prix mis et signalé ; une case verrouillée, qui a une
 * formule ou déjà une valeur → jamais écrasée. Un PDF, un .xls, un CSV, un classeur illisible ou sans colonne de prix → pas
 * de fichier, la raison en clair. Le fichier rendu garde le nom d'origine.
 */
export function remplirBordereau({
  fichier,
  nom,
  postes,
  sansQuantite = [],
}: {
  fichier: Uint8Array;
  nom: string;
  postes: readonly EstimatePosition[];
  sansQuantite?: readonly PosteSansQuantite[];
}): BordereauRempli {
  const nomRendu = nomSeul(nom);
  const refus = (raison: string): BordereauRempli => ({ fichier: null, nom: nomRendu, raison, mis: [], vides: [], resume: "Rien n'est rempli." });
  const ext = extension(nomRendu);
  if (ext === "pdf") return refus(RAISONS.pdf);
  if (ext === "xls") return refus(RAISONS.xls);
  if (ext === "csv" || ext === "txt") return refus(RAISONS.csv);
  if (ext !== "xlsx" && ext !== "xlsm") return refus(RAISONS.format);
  let classeur: Classeur;
  try {
    classeur = unzipSync(fichier);
  } catch {
    return refus(RAISONS.illisible);
  }
  const feuilles = feuillesDu(classeur);
  if (feuilles.size === 0) return refus(RAISONS.illisible);
  if (!postes.some((p) => p.case_prix)) return refus(RAISONS.colonne);

  const ouverts = stylesDeverrouilles(classeur);
  const textes = textesPartages(classeur);
  const retouches = new Map<string, Retouche>();
  const retouche = (chemin: string) => {
    let f = retouches.get(chemin);
    if (!f) {
      const xml = strFromU8(classeur[chemin]);
      const prefixe = /<((?:\w+:)?)worksheet\b/.exec(xml)?.[1] ?? "";
      const protection = new RegExp(`<${prefixe}sheetProtection\\b[^>]*>`).exec(xml)?.[0];
      const protegee = Boolean(protection) && !/\ssheet="(0|false)"/.test(protection!) && /\ssheet="(1|true)"/.test(protection!);
      f = { xml, prefixe, protegee };
      retouches.set(chemin, f);
    }
    return f;
  };

  const mis: CaseMise[] = [];
  const vides: CaseVide[] = [];
  for (const p of postes) {
    const feuille = p.feuille ?? "";
    const base = { feuille, position: p.position, designation: p.designation };
    const vide = (raison: string) => vides.push({ ...base, case: p.case_prix ?? null, raison });
    if (!p.case_prix) {
      vide(CASE.sansColonne);
      continue;
    }
    if (REGIE.test(sansAccents(`${p.designation} ${p.context ?? ""}`))) {
      vide(CASE.regie);
      continue;
    }
    if (p.unit_price === null || !Number.isFinite(p.unit_price) || p.unit_price < 0) {
      vide(CASE.sansPrix);
      continue;
    }
    if (p.confidence === "faible" && !p.edited) {
      vide(CASE.faible);
      continue;
    }
    const chemin = feuilles.get(feuille);
    if (!chemin) {
      vide(CASE.feuille);
      continue;
    }
    const refuse = ecrire(retouche(chemin), p.case_prix, p.unit_price, ouverts, textes);
    if (refuse) {
      vide(refuse);
      continue;
    }
    mis.push({ ...base, case: p.case_prix, prix: round2(p.unit_price), aVerifier: p.confidence === "moyenne" && !p.edited ? MOYENNE : null });
  }
  for (const s of sansQuantite) vides.push({ feuille: s.feuille, case: s.case_prix, position: s.position, designation: s.designation, raison: CASE.sansQuantite });

  const resume = resumer(mis, vides);
  if (mis.length === 0) return { fichier: null, nom: nomRendu, raison: "Aucun prix à mettre dans le bordereau.", mis, vides, resume };

  // Seules les feuilles retouchées et workbook.xml changent ; toutes les autres parties sont reprises telles quelles.
  const sortie: Classeur = {};
  for (const [chemin, data] of Object.entries(classeur)) {
    const f = retouches.get(chemin);
    if (f) sortie[chemin] = strToU8(f.xml);
    else if (chemin === "xl/workbook.xml") sortie[chemin] = strToU8(recalculerALOuverture(strFromU8(data)));
    else sortie[chemin] = data;
  }
  // Garde-fou : jamais une mention de l'application de plus que dans le fichier de l'adjudicateur.
  if (marques(sortie) !== marques(classeur)) return refus(RAISONS.marque);
  return { fichier: zipSync(sortie), nom: nomRendu, raison: null, mis, vides, resume };
}
