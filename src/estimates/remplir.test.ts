import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { NOM_APPLICATION } from "@/brand/nom";
import { bordereauDEssai } from "./bordereau-essai";
import { parsePositionsDuClasseur, type EstimatePosition } from "./positions";
import { RAISONS, remplirBordereau } from "./remplir";
import { readWorkbook } from "./sheet";

// Remplir le bordereau de l'adjudicateur (lot 4) : seules les cases du prix unitaire changent. Classeur fabriqué par les
// tests (bordereau-essai.ts), prix inventés : aucun fichier réel, aucun rapprochement par l'IA.

/** Les postes lus, avec des prix et des confiances comme après le rapprochement. */
async function postesChiffres(data: Uint8Array, nom = "serie.xlsx") {
  const lu = parsePositionsDuClasseur(await readWorkbook(data, nom));
  const prix: Record<string, Partial<EstimatePosition>> = {
    "281.100": { unit_price: 38.5, confidence: "haute" },
    "281.200": { unit_price: 92, confidence: "moyenne" },
    "281.300": { unit_price: 14, confidence: "haute" },
    "281.400": { unit_price: 85, confidence: "haute" },
    "281.500": { unit_price: 300, confidence: "haute" },
    "282.100": { unit_price: 61.25, confidence: "faible" },
  };
  return { ...lu, positions: lu.positions.map((p) => ({ ...p, ...prix[p.position ?? ""] })) };
}

/** Les cases d'une feuille : référence → le XML exact de la case. */
function cases(xml: string) {
  const m = new Map<string, string>();
  for (const c of xml.matchAll(/<c\b[^>]*\sr="([A-Z]+\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)) m.set(c[1], c[0]);
  return m;
}

/** Les parties qui diffèrent entre deux classeurs, et les cases changées dans chaque feuille. */
function differences(a: Uint8Array, b: Uint8Array) {
  const A = unzipSync(a);
  const B = unzipSync(b);
  const noms = [...new Set([...Object.keys(A), ...Object.keys(B)])].sort();
  const parties = noms.filter((n) => !A[n] || !B[n] || Buffer.compare(Buffer.from(A[n]), Buffer.from(B[n])) !== 0);
  const casesChangees: Record<string, string[]> = {};
  for (const n of parties.filter((x) => x.startsWith("xl/worksheets/") && A[x] && B[x])) {
    const ca = cases(strFromU8(A[n]));
    const cb = cases(strFromU8(B[n]));
    casesChangees[n] = [...new Set([...ca.keys(), ...cb.keys()])].filter((r) => ca.get(r) !== cb.get(r)).sort();
    // Hors des cases, la feuille est la même au caractère près.
    const sansCases = (xml: string) => xml.replace(/<c\b[^>]*\sr="[A-Z]+\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, "");
    assert.equal(sansCases(strFromU8(B[n])), sansCases(strFromU8(A[n])), `${n} : hors des cases, rien ne change`);
  }
  return { parties, casesChangees, A, B };
}

test("bordereau rempli : seules les cases de prix prévues changent ; toutes les autres parties identiques octet pour octet", async () => {
  const origine = await bordereauDEssai();
  const { positions, sansQuantite } = await postesChiffres(origine);
  const r = remplirBordereau({ fichier: origine, nom: "Dossier AO.zip › Soumission/Série de prix CFC 281.xlsx", postes: positions, sansQuantite });
  assert.equal(r.raison, null);
  assert.equal(r.nom, "Série de prix CFC 281.xlsx", "le nom du fichier d'origine");
  assert.deepEqual(r.mis.map((m) => [m.feuille, m.case, m.prix, Boolean(m.aVerifier)]), [
    ["CFC 281", "E5", 38.5, false],
    ["CFC 281", "E6", 92, true],
  ]);
  assert.deepEqual(r.vides.map((v) => [v.case, v.raison]), [
    ["E7", "Case verrouillée par l'adjudicateur."],
    ["E8", "En régie : à remplir par vous."],
    ["E9", "La case contient déjà une valeur."],
    ["E2", "À vérifier : le rapprochement avec votre bibliothèque est peu sûr. Mettez le prix à la main si c'est le bon."],
    ["E10", "Sans quantité (« p.m. ») : à chiffrer par vous."],
  ]);
  assert.equal(r.resume, "2 prix mis, 5 cases laissées vides, 1 à vérifier");

  const { parties, casesChangees, B } = differences(origine, r.fichier!);
  assert.deepEqual(parties, ["xl/workbook.xml", "xl/worksheets/sheet2.xml"]);
  assert.deepEqual(casesChangees, { "xl/worksheets/sheet2.xml": ["E5", "E6"] });
  // La case garde son style ; le prix est un nombre.
  assert.match(cases(strFromU8(B["xl/worksheets/sheet2.xml"])).get("E5")!, /^<c r="E5" s="\d+"><v>38\.5<\/v><\/c>$/);
  // workbook.xml : seulement le recalcul à l'ouverture.
  const wb = strFromU8(B["xl/workbook.xml"]);
  assert.match(wb, /fullCalcOnLoad="1"/);
  // Protection et formules de l'adjudicateur intactes, relues par ExcelJS ; la case verrouillée reste vide.
  const relu = new ExcelJS.Workbook();
  await relu.xlsx.load(Buffer.from(r.fichier!) as unknown as ArrayBuffer);
  const f = relu.getWorksheet("CFC 281")!;
  assert.deepEqual([f.getCell("E5").value, f.getCell("E6").value, f.getCell("E8").value, f.getCell("E9").value], [38.5, 92, null, 250]);
  assert.equal(f.getCell("F5").formula, "IF(ISNUMBER(C5),C5*E5,E5)");
  assert.equal(f.getCell("F11").formula, "SUM(F5:F10)");
  assert.deepEqual(f.getCell("E7").value, { formula: "0" });
  assert.equal((f as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet, true);
});

test("bordereau rempli : un prix validé à la main passe même « faible » ; une case absente est ajoutée à sa place, le classeur reste lisible", async () => {
  const origine = await bordereauDEssai();
  const { positions } = await postesChiffres(origine);
  const valide = positions.map((p) => (p.position === "282.100" ? { ...p, edited: true } : p));
  const r = remplirBordereau({ fichier: origine, nom: "serie.xlsx", postes: valide });
  assert.ok(r.mis.some((m) => m.case === "E2" && m.feuille === "CFC 282" && m.prix === 61.25 && m.aVerifier === null));
  const { casesChangees } = differences(origine, r.fichier!);
  assert.deepEqual(casesChangees["xl/worksheets/sheet3.xml"], ["E2"]);
  const relu = new ExcelJS.Workbook();
  await relu.xlsx.load(Buffer.from(r.fichier!) as unknown as ArrayBuffer);
  assert.deepEqual([relu.getWorksheet("CFC 282")!.getCell("E2").value, relu.getWorksheet("CFC 282")!.getCell("D2").value], [61.25, "m2"]);
  // Aucun prix : jamais zéro, la case reste vide.
  const sans = remplirBordereau({ fichier: origine, nom: "serie.xlsx", postes: positions.map((p) => ({ ...p, unit_price: null })) });
  assert.equal(sans.fichier, null);
  assert.equal(sans.mis.length, 0);
  assert.ok(sans.vides.filter((v) => v.raison === "Sans prix : à chiffrer par vous.").length >= 4);
});

test("bordereau .xlsm : la macro et le type du fichier restent intacts ; aucune trace du nom de l'application", async () => {
  const p = unzipSync(await bordereauDEssai());
  p["xl/vbaProject.bin"] = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]);
  p["[Content_Types].xml"] = strToU8(
    strFromU8(p["[Content_Types].xml"])
      .replace("</Types>", '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/></Types>')
      .replace("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml", "application/vnd.ms-excel.sheet.macroEnabled.main+xml"),
  );
  p["xl/_rels/workbook.xml.rels"] = strToU8(
    strFromU8(p["xl/_rels/workbook.xml.rels"]).replace("</Relationships>", '<Relationship Id="rIdVba" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>'),
  );
  const origine = zipSync(p);
  const { positions } = await postesChiffres(origine, "serie.xlsm");
  const r = remplirBordereau({ fichier: origine, nom: "serie.xlsm", postes: positions });
  assert.equal(r.nom, "serie.xlsm");
  const { parties, B } = differences(origine, r.fichier!);
  assert.deepEqual(parties, ["xl/workbook.xml", "xl/worksheets/sheet2.xml"]);
  assert.deepEqual([...B["xl/vbaProject.bin"]], [0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]);
  // Aucune mention de l'application, dans aucune partie (propriétés du fichier comprises).
  for (const [nom, data] of Object.entries(B)) {
    const texte = Buffer.from(data).toString("latin1");
    assert.doesNotMatch(texte, /erigo|yzox/i, nom);
    assert.ok(!texte.includes(NOM_APPLICATION), nom);
  }
  // Les propriétés restent celles de l'adjudicateur.
  assert.match(strFromU8(B["docProps/core.xml"]), /<dc:creator>\[Essai\] Bureau d&apos;architectes<\/dc:creator>/);
});

test("pas de fichier, la raison en clair : PDF, .xls, CSV, classeur illisible, colonne du prix introuvable", async () => {
  const origine = await bordereauDEssai();
  const { positions } = await postesChiffres(origine);
  const essai = (nom: string, fichier = origine, postes = positions) => remplirBordereau({ fichier, nom, postes });
  assert.deepEqual([essai("serie.pdf").fichier, essai("serie.pdf").raison], [null, RAISONS.pdf]);
  assert.equal(essai("serie.xls").raison, RAISONS.xls);
  assert.equal(essai("serie.csv").raison, RAISONS.csv);
  assert.equal(essai("serie.xlsx", new Uint8Array([1, 2, 3])).raison, RAISONS.illisible);
  assert.equal(essai("serie.xlsx", origine, positions.map((p) => ({ ...p, case_prix: null }))).raison, RAISONS.colonne);
  // Un poste sur une feuille sans colonne de prix : case vide, signalée.
  const r = essai("serie.xlsx", origine, positions.map((p, i) => (i === 0 ? { ...p, case_prix: null } : p)));
  assert.equal(r.vides[0].raison, "Pas de colonne de prix sur cette feuille.");
});
