import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { NOM_APPLICATION } from "@/brand/nom";
import { bordereauDEssai, classeurXml, entete, feuilleXml, ligne, nombre, poste, texte } from "./bordereau-essai";
import { empreinteFichier, lireBordereau } from "./lecture";
import { lectureDu, type EstimatePosition, type LectureBordereau } from "./positions";
import { CONSEIL, RAISONS, remplirBordereau } from "./remplir";

// Remplir le bordereau de l'adjudicateur (lot 4) : seulement le fichier chiffré, seulement des lignes revérifiées, seulement
// les cases vides du prix unitaire. Classeurs fabriqués par les tests (bordereau-essai.ts), prix inventés : aucun fichier réel,
// aucun rapprochement par l'IA. Les cas T4 à T23 sont ceux du relecteur (16.11.2026).

type Prix = Partial<EstimatePosition>;

/** Lit le classeur comme le chiffrage, puis pose des prix comme après le rapprochement (par défaut : 10, confiance haute). */
async function chiffrer(data: Uint8Array, nom = "serie.xlsx", prix: (p: EstimatePosition) => Prix = () => ({ unit_price: 10, confidence: "haute" })) {
  const lu = await lireBordereau(data, nom);
  return { postes: lu.positions.map((p) => ({ ...p, ...prix(p) })), lecture: lu.lecture };
}
async function remplir(data: Uint8Array, prix?: (p: EstimatePosition) => Prix, nom = "serie.xlsx") {
  const { postes, lecture } = await chiffrer(data, nom, prix);
  return remplirBordereau({ fichier: data, nom, postes, lecture });
}
/** Une lecture faite à la main (pour des cas qu'ExcelJS ne lit pas) : même empreinte que le fichier. */
function lectureDe(fichier: Uint8Array, nom = "serie.xlsx"): LectureBordereau {
  return { version: 1, fichier: { nom, empreinte: empreinteFichier(fichier), taille: fichier.length }, feuilles: [], nonLus: [], tronque: false };
}
const posteFait = (cas: string, plus: Prix = {}): EstimatePosition => ({
  row: 2,
  position: "1.2",
  designation: "[Essai] Poste 2",
  context: null,
  quantity: 3,
  unit: "m2",
  matched_item_id: "p",
  item_label: "[Essai] Article",
  unit_price: 10,
  total: 30,
  confidence: "haute",
  note: null,
  feuille: "D",
  case_prix: cas,
  etat_case_prix: "vide",
  case_verrouillee: false,
  verif: [],
  ...plus,
});
const une = (xml: string, opts: Parameters<typeof classeurXml>[1] = {}) => classeurXml([{ nom: "D", fichier: "sheet1.xml", xml }], opts);
const xmlDe = (data: Uint8Array, chemin: string) => strFromU8(unzipSync(data)[chemin]);
const caseXml = (data: Uint8Array, ref: string, chemin = "xl/worksheets/sheet1.xml") => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>[\\s\\S]*?</c>)`).exec(xmlDe(data, chemin))?.[0];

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
    const sansCases = (xml: string) => xml.replace(/<c\b[^>]*\sr="[A-Z]+\d+"[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g, "");
    assert.equal(sansCases(strFromU8(B[n])), sansCases(strFromU8(A[n])), `${n} : hors des cases, rien ne change`);
  }
  return { parties, casesChangees, B };
}

/** Aucune mention de l'application (ni de son ancien nom) dans aucune partie. */
function sansMarque(data: Uint8Array) {
  for (const [nom, d] of Object.entries(unzipSync(data))) {
    const t = Buffer.from(d).toString("latin1");
    assert.doesNotMatch(t, /erigo|yzox/i, nom);
    assert.ok(!t.includes(NOM_APPLICATION), nom);
  }
}

const PRIX_ESSAI: Record<string, Prix> = {
  "281.100": { unit_price: 38.5, confidence: "haute" },
  "281.200": { unit_price: 92, confidence: "moyenne" },
  "281.300": { unit_price: 14, confidence: "haute" },
  "281.400": { unit_price: 85, confidence: "haute" },
  "281.500": { unit_price: 300, confidence: "haute" },
  "282.100": { unit_price: 61.25, confidence: "faible" },
};

test("bordereau rempli : seules les cases de prix prévues changent ; le compte rendu dit tout ce qui n'est pas rempli", async () => {
  const origine = await bordereauDEssai();
  const { postes, lecture } = await chiffrer(origine, "x.xlsx", (p) => PRIX_ESSAI[p.position ?? ""] ?? {});
  assert.equal(lectureDu(postes)?.fichier.empreinte, empreinteFichier(origine), "la lecture est gardée sur le premier poste");
  const r = remplirBordereau({ fichier: origine, nom: "Dossier AO.zip › Soumission/Série de prix CFC 281.xlsx", postes, lecture });
  assert.equal(r.raison, null);
  assert.equal(r.nom, "Série de prix CFC 281.xlsx", "le nom du fichier d'origine");
  assert.deepEqual(r.mis.map((m) => [m.feuille, m.case, m.prix, Boolean(m.aVerifier)]), [
    ["CFC 281", "E5", 38.5, false],
    ["CFC 281", "E6", 92, true],
  ]);
  assert.deepEqual(r.vides.map((v) => [v.case, v.raison]), [
    ["E8", "En régie : à remplir par vous."],
    ["E2", "À vérifier : le rapprochement avec votre bibliothèque est peu sûr. Mettez le prix à la main si c'est le bon."],
    ["E10", "Sans quantité (« p.m. ») : à chiffrer par vous."],
  ]);
  assert.deepEqual(r.dejaRemplies.map((v) => [v.case, v.raison]), [
    ["E7", "La case contient une formule de l'adjudicateur."],
    ["E9", "La case contient déjà une valeur de l'adjudicateur."],
  ]);
  assert.deepEqual(r.feuilles, ["Feuille « Page de garde » : non lue, en-tête non reconnu (il faut « Désignation » et « Quantité »)."]);
  assert.equal(r.resume, "2 prix mis, 3 cases laissées vides, 2 cases déjà remplies par l'adjudicateur, 1 à vérifier");
  assert.equal(r.conseil, CONSEIL);
  assert.equal(r.conseil, "Ouvrez le fichier dans Excel, relisez, enregistrez, puis déposez : les totaux se recalculent à l'ouverture.");

  const { parties, casesChangees, B } = differences(origine, r.fichier!);
  assert.deepEqual(parties, ["xl/workbook.xml", "xl/worksheets/sheet2.xml"]);
  assert.deepEqual(casesChangees, { "xl/worksheets/sheet2.xml": ["E5", "E6"] });
  assert.match(cases(strFromU8(B["xl/worksheets/sheet2.xml"])).get("E5")!, /^<c r="E5" s="\d+"><v>38\.5<\/v><\/c>$/);
  assert.match(strFromU8(B["xl/workbook.xml"]), /fullCalcOnLoad="1"/);
  sansMarque(r.fichier!);
  const relu = new ExcelJS.Workbook();
  await relu.xlsx.load(Buffer.from(r.fichier!) as unknown as ArrayBuffer);
  const f = relu.getWorksheet("CFC 281")!;
  assert.deepEqual([f.getCell("E5").value, f.getCell("E6").value, f.getCell("E8").value, f.getCell("E9").value], [38.5, 92, null, 250]);
  assert.equal(f.getCell("F11").formula, "SUM(F5:F10)");
  assert.equal((f as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection?.sheet, true);
});

test("B1 (T19) : un autre fichier que celui chiffré est refusé ; une ligne qui ne porte plus la même chose aussi, sans rien écrire", async () => {
  const P = (r: number, d: string) => poste(r, "", d);
  const v1 = une(feuilleXml(entete() + P(2, "[Essai] Chape") + P(3, "[Essai] Carrelage") + P(4, "[Essai] Plinthes")));
  const v2 = une(feuilleXml(entete() + P(2, "[Essai] Démolition (ajouté)") + P(3, "[Essai] Chape") + P(4, "[Essai] Carrelage") + P(5, "[Essai] Plinthes")));
  const { postes, lecture } = await chiffrer(v1);
  const r = remplirBordereau({ fichier: v2, nom: "serie.xlsx", postes, lecture });
  assert.deepEqual([r.fichier, r.raison], [null, RAISONS.autreFichier]);
  assert.equal(r.raison, "Ce n'est pas le fichier qui a été chiffré : relancez le chiffrage sur ce fichier.");
  // En défense de plus : même empreinte (lecture altérée), mais la ligne ne porte plus la même désignation : aucun fichier.
  const altere = { ...lecture, fichier: { ...lecture.fichier, empreinte: empreinteFichier(v2) } };
  const r2 = remplirBordereau({ fichier: v2, nom: "serie.xlsx", postes, lecture: altere });
  assert.equal(r2.fichier, null);
  assert.match(r2.raison ?? "", /^Le bordereau ne correspond plus à sa lecture \(feuille « D », case [AB]2\)/);
});

test("S1 (T5, T20, T21) : quantités illisibles, feuille non reconnue, récapitulation : tout est dit, rien en double", async () => {
  const lignes =
    entete() +
    ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] pm") + texte("C2", "p.m.") + texte("D2", "m")) +
    ligne(3, texte("A3", "1.2") + texte("B3", "[Essai] zero") + nombre("C3", 0) + texte("D3", "m")) +
    ligne(4, texte("A4", "1.3") + texte("B4", "[Essai] env") + texte("C4", "env. 20") + texte("D4", "m")) +
    poste(5);
  const inconnue = feuilleXml(entete(1, ["Article", "Ouvrage", "Qté", "Unité", "Prix unitaire", "Montant"]) + poste(2));
  const recap = feuilleXml(entete(1, ["N°", "Désignation", "Quantité", "Unité", "Prix", "Montant"]) + ligne(2, texte("A2", "281") + texte("B2", "CFC 281 Revêtements de sol") + nombre("C2", 1) + texte("D2", "fft")));
  const f = classeurXml([
    { nom: "D", fichier: "sheet1.xml", xml: feuilleXml(lignes) },
    { nom: "Descriptif", fichier: "sheet2.xml", xml: inconnue },
    { nom: "Récapitulation", fichier: "sheet3.xml", xml: recap },
  ]);
  const { postes, lecture } = await chiffrer(f);
  assert.deepEqual(postes.map((p) => `${p.feuille}!${p.case_prix}`), ["D!E5"], "ni la récapitulation, ni la feuille non reconnue");
  const r = remplirBordereau({ fichier: f, nom: "serie.xlsx", postes, lecture });
  assert.deepEqual(r.vides.map((v) => [v.case, v.raison]), [
    ["E2", "Quantité « p.m. » : à chiffrer par vous."],
    ["E3", "Quantité nulle : à chiffrer par vous."],
    ["E4", "Quantité « env. 20 » : à chiffrer par vous."],
  ]);
  assert.deepEqual(r.feuilles, [
    "Feuille « Descriptif » : non lue, en-tête non reconnu (il faut « Désignation » et « Quantité »).",
    "Feuille « Récapitulation » : récapitulation : non lue (ses lignes sont des totaux).",
  ]);
  // Bordereau coupé à la lecture : jamais un fichier à moitié rempli.
  const coupe = remplirBordereau({ fichier: f, nom: "serie.xlsx", postes, lecture: { ...lecture, tronque: true } });
  assert.deepEqual([coupe.fichier, coupe.raison], [null, RAISONS.tronque]);
});

test("S2 (T10) : un prix à 0 ou arrondi à 0 laisse la case vide ; à 0 saisi par le patron, il est mis et signalé", async () => {
  const f = une(feuilleXml(entete() + poste(2) + poste(3) + poste(4) + poste(5) + poste(6)));
  const valeurs = [0, 0.004, 1e21, 12.345, 0];
  const r = await remplir(f, (p) => ({ unit_price: valeurs[p.row - 2], confidence: "haute", ...(p.row === 6 ? { edited: true } : {}) }));
  assert.deepEqual(r.mis.map((m) => [m.case, m.prix, m.aVerifier]), [
    ["E5", 12.35, null],
    ["E6", 0, "Prix à 0 saisi par vous."],
  ]);
  assert.deepEqual(r.vides.map((v) => [v.case, v.raison]), [
    ["E2", "Sans prix : à chiffrer par vous."],
    ["E3", "Sans prix : à chiffrer par vous."],
    ["E4", "Prix hors limites : à vérifier et à remplir par vous."],
  ]);
  assert.equal(caseXml(r.fichier!, "E2"), undefined, "jamais <v>0</v> pour un prix de la bibliothèque");
});

test("S3 (T9, T9b, T16b) : une valeur de l'adjudicateur n'est jamais écrasée ; des cases sans adresse : refus clair", async () => {
  const sst = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="3" uniqueCount="3"><si/><si><t>compris</t></si><si><t>x</t></si></sst>`;
  const f = une(feuilleXml(entete() + poste(2, '<c r="E2" t="s"><v>1</v></c>')), { sst });
  const r = await remplir(f);
  assert.equal(r.fichier, null);
  assert.deepEqual(r.dejaRemplies.map((v) => [v.case, v.raison]), [["E2", "La case contient déjà une valeur de l'adjudicateur."]]);
  // L'état lu dit « vide » (lecture altérée), mais le XML dit « compris » : la seconde vérification refuse aussi.
  const { postes, lecture } = await chiffrer(f);
  const r2 = remplirBordereau({ fichier: f, nom: "serie.xlsx", postes: postes.map((p) => ({ ...p, etat_case_prix: "vide" as const })), lecture });
  assert.deepEqual(r2.dejaRemplies.map((v) => v.raison), ["La case contient déjà une valeur de l'adjudicateur."]);
  // Une entrée <si/> ne décale pas les autres : « compris » reste « compris ».
  assert.equal(r2.mis.length, 0);
  // Cases sans adresse (T16b) : refus, aucun doublon.
  const sansR = une(feuilleXml(entete() + ligne(2, '<c t="inlineStr"><is><t>1.2</t></is></c><c t="inlineStr"><is><t>[Essai] Poste 2</t></is></c><c><v>3</v></c><c t="inlineStr"><is><t>m2</t></is></c><c><v>99</v></c>')));
  const r3 = remplirBordereau({ fichier: sansR, nom: "serie.xlsx", postes: [posteFait("E2", { verif: [{ case: "B2", texte: "x" }] })], lecture: lectureDe(sansR) });
  assert.deepEqual([r3.fichier, r3.raison], [null, RAISONS.sansReference]);
});

test("S4 (T3, T4) : jamais un total pour le prix unitaire ; deux colonnes candidates : rien n'est rempli, la raison est dite", async () => {
  const colonne = async (cols: string[]) => {
    const f = une(feuilleXml(entete(1, cols) + ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] X") + nombre("C2", 3) + texte("D2", "m2"))));
    const { postes, lecture } = await chiffrer(f);
    return { prix: postes[0].case_prix, montant: postes[0].case_total, feuille: lecture.feuilles[0].raison, f, postes, lecture };
  };
  assert.deepEqual((await colonne(["Pos.", "Désignation", "Qté", "Unité", "Prix tot.", "Prix unit."])).prix, "F2");
  assert.deepEqual([(await colonne(["Pos.", "Désignation", "Qté", "Unité", "P.U.", "Prix tot."])).prix, (await colonne(["Pos.", "Désignation", "Qté", "Unité", "P.U.", "Prix tot."])).montant], ["E2", "F2"]);
  assert.deepEqual((await colonne(["Pos.", "Désignation", "Qté", "Unité", "Prix", "Prix tot."])).prix, "E2");
  assert.deepEqual((await colonne(["Pos.", "Désignation", "Qté", "Unité", "Prix CHF", "Rabais", "Prix net"])).prix, "E2");
  assert.deepEqual((await colonne(["Pos", "Bezeichnung", "Menge", "Einheit", "EP", "GP"])).prix, "E2");
  assert.equal((await colonne(["Pos.", "Désignation", "Qté", "Unité", "Prix tot."])).prix, null, "un total seul n'est jamais le prix unitaire");
  const deux = await colonne(["Pos.", "Désignation", "Qté", "Unité", "Prix unitaire variante", "Prix unitaire"]);
  assert.equal(deux.prix, null);
  assert.equal(deux.feuille, "deux colonnes de prix unitaire (« Prix unitaire variante » et « Prix unitaire ») : rien n'est rempli sur cette feuille.");
  const r = remplirBordereau({ fichier: deux.f, nom: "serie.xlsx", postes: deux.postes, lecture: deux.lecture });
  assert.deepEqual([r.fichier, r.raison], [null, "Feuille « D » : deux colonnes de prix unitaire (« Prix unitaire variante » et « Prix unitaire ») : rien n'est rempli sur cette feuille."]);
});

test("T6 : la case absente prend le style de sa colonne ou de sa ligne ; déverrouillée par lui, elle se remplit", async () => {
  const PROT = '<sheetProtection sheet="1" objects="1" scenarios="1"/>';
  // T6a : feuille protégée, colonne E déverrouillée par son style.
  const a = une(feuilleXml(entete() + poste(2), PROT, '<cols><col min="5" max="5" width="12" style="1" customWidth="1"/></cols>'));
  const ra = await remplir(a);
  assert.deepEqual(ra.mis.map((m) => m.case), ["E2"]);
  assert.equal(caseXml(ra.fichier!, "E2"), '<c r="E2" s="1"><v>10</v></c>');
  // T6b : non protégée, colonne au format #,##0.00 : la case ajoutée le reprend.
  const b = une(feuilleXml(entete() + poste(2), "", '<cols><col min="5" max="5" width="12" style="2" customWidth="1"/></cols>'));
  const rb = await remplir(b, () => ({ unit_price: 1234.5, confidence: "haute" }));
  assert.equal(caseXml(rb.fichier!, "E2"), '<c r="E2" s="2"><v>1234.5</v></c>');
  const relu = new ExcelJS.Workbook();
  await relu.xlsx.load(Buffer.from(rb.fichier!) as unknown as ArrayBuffer);
  assert.equal(relu.getWorksheet("D")!.getCell("E2").numFmt, "#,##0.00");
  // T6c : ligne au style déverrouillé (customFormat), feuille protégée.
  const c = une(feuilleXml(entete() + poste(2).replace('<row r="2">', '<row r="2" s="1" customFormat="1">'), PROT));
  assert.deepEqual((await remplir(c)).mis.map((m) => m.case), ["E2"]);
  // Feuille protégée sans style déverrouillé : la case absente reste verrouillée.
  const d = une(feuilleXml(entete() + poste(2), PROT));
  assert.deepEqual((await remplir(d)).vides.map((v) => v.raison), ["Case verrouillée par l'adjudicateur."]);
});

test("T7, T8 : lignes, colonnes et feuilles masquées, cases cachées par une fusion : jamais remplies, signalées", async () => {
  const visible = feuilleXml(entete() + poste(2).replace('<row r="2">', '<row r="2" hidden="1">') + poste(3));
  const cachee = feuilleXml(entete() + poste(2));
  const f = classeurXml([
    { nom: "Visible", fichier: "sheet1.xml", xml: visible },
    { nom: "Calcul interne", fichier: "sheet2.xml", xml: cachee, etat: "hidden" },
  ]);
  const r = await remplir(f);
  assert.deepEqual(r.mis.map((m) => `${m.feuille}!${m.case}`), ["Visible!E3"]);
  assert.deepEqual(r.vides.map((v) => [v.case, v.raison]), [["E2", "Ligne masquée par l'adjudicateur : jamais remplie."]]);
  assert.deepEqual(r.feuilles, ["Feuille « Calcul interne » : masquée par l'adjudicateur : non lue, jamais remplie."]);
  // Colonne du prix masquée.
  const col = une(feuilleXml(entete() + poste(2), "", '<cols><col min="5" max="5" hidden="1"/></cols>'));
  assert.deepEqual((await remplir(col)).vides.map((v) => v.raison), ["Case masquée par l'adjudicateur (ligne, colonne ou feuille) : jamais remplie."]);
  // T8 : la case du prix cachée par la fusion D2:E2.
  const fusion = une(feuilleXml(entete() + poste(2, '<c r="E2" s="1"/>') + poste(3), '<mergeCells count="1"><mergeCell ref="D2:E2"/></mergeCells>'));
  const rf = await remplir(fusion);
  assert.deepEqual(rf.mis.map((m) => m.case), ["E3"]);
  assert.deepEqual(rf.vides.map((v) => [v.case, v.raison]), [["E2", "Case cachée par une fusion de cellules."]]);
});

test("T11 : calcPr en deux balises, absent (extLst dans la vue), fullCalcOnLoad à 0 : un seul calcPr, à sa place", async () => {
  for (const [nom, opts] of [
    ["deux balises", { calcPr: '<calcPr calcId="191029"></calcPr>' }],
    ["absent, extLst dans la vue", { calcPr: "", vue: '><extLst><ext uri="{x}"/></extLst></workbookView>' }],
    ["fullCalcOnLoad=0", { calcPr: '<calcPr calcId="191029" fullCalcOnLoad="0" calcMode="manual"/>' }],
  ] as const) {
    const r = await remplir(une(feuilleXml(entete() + poste(2)), opts));
    const wb = xmlDe(r.fichier!, "xl/workbook.xml");
    assert.equal(wb.match(/<calcPr\b/g)?.length, 1, nom);
    assert.match(wb, /<\/sheets><calcPr[^>]*fullCalcOnLoad="1"/, nom);
    assert.doesNotMatch(wb, /<workbookView[^>]*>[^]*<calcPr[^]*<\/workbookView>/, `${nom} : jamais dans la vue`);
    assert.equal(r.recalcul, true);
    const relu = new ExcelJS.Workbook();
    await relu.xlsx.load(Buffer.from(r.fichier!) as unknown as ArrayBuffer);
    assert.equal(relu.getWorksheet("D")!.getCell("E2").value, 10, `${nom} : le fichier reste lisible`);
  }
  // Sans place où le mettre : workbook.xml n'est pas touché, et le patron est prévenu.
  const f = une(feuilleXml(entete() + poste(2)));
  const p = unzipSync(f);
  p["xl/workbook.xml"] = strToU8(strFromU8(p["xl/workbook.xml"]).replace(/<calcPr[^>]*\/>/, "<calcPr/><calcPr/>"));
  const double = zipSync(p);
  const r = await remplir(double);
  assert.equal(r.recalcul, false);
  assert.equal(xmlDe(r.fichier!, "xl/workbook.xml"), strFromU8(p["xl/workbook.xml"]));
  assert.match(r.conseil, /recalculez \(touche F9\)/);
});

test("T12, T13 et garde-fous : signé, chiffré, chiffrage d'avant, bombe ZIP, UTF-16, PDF, .xls, CSV", async () => {
  const f = une(feuilleXml(entete() + poste(2)), { parties: { "_xmlsignatures/sig1.xml": "<Signature/>", "_xmlsignatures/origin.sigs": "" } });
  assert.equal((await remplir(f)).raison, RAISONS.signe);
  // Chiffré par mot de passe : un conteneur OLE.
  const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);
  assert.equal(remplirBordereau({ fichier: ole, nom: "serie.xlsx", postes: [posteFait("E2")], lecture: lectureDe(ole) }).raison, RAISONS.chiffre);
  // Chiffrage d'avant la lecture fidèle (postes sans case ni revérification, pas de lecture).
  const simple = une(feuilleXml(entete() + poste(2)));
  const ancien = remplirBordereau({ fichier: simple, nom: "serie.xlsx", postes: [posteFait(undefined as never, { feuille: undefined, case_prix: undefined, verif: undefined })], lecture: null });
  assert.equal(ancien.raison, "Relancez le chiffrage de ce bordereau.");
  assert.equal(remplirBordereau({ fichier: simple, nom: "serie.xlsx", postes: [], lecture: null }).raison, RAISONS.relancer);
  // Bombe ZIP : trop de parties.
  const parties: Record<string, string> = {};
  for (let i = 0; i < 5001; i++) parties[`xl/media/vide${i}.txt`] = "";
  const bombe = une(feuilleXml(entete() + poste(2)), { parties });
  assert.equal(remplirBordereau({ fichier: bombe, nom: "serie.xlsx", postes: [posteFait("E2", { verif: [{ case: "B2", texte: "[Essai] Poste 2" }] })], lecture: lectureDe(bombe) }).raison, RAISONS.trop);
  // Feuille en UTF-16.
  const p = unzipSync(simple);
  p["xl/worksheets/sheet1.xml"] = new Uint8Array([0xff, 0xfe, ...Buffer.from(strFromU8(p["xl/worksheets/sheet1.xml"]), "utf16le")]);
  const utf16 = zipSync(p);
  assert.equal(remplirBordereau({ fichier: utf16, nom: "serie.xlsx", postes: [posteFait("E2", { verif: [{ case: "B2", texte: "[Essai] Poste 2" }] })], lecture: lectureDe(utf16) }).raison, RAISONS.utf16);
  for (const [nom, raison] of [["serie.pdf", RAISONS.pdf], ["serie.xls", RAISONS.xls], ["serie.csv", RAISONS.csv], ["serie.ods", RAISONS.format]] as const) {
    assert.equal(remplirBordereau({ fichier: simple, nom, postes: [], lecture: null }).raison, raison);
  }
});

test("T1, T15, T16, T17, T18 : ordre des feuilles, colonne après Z, préfixe x: et BOM, deux postes sur la même case, feuille inconnue", async () => {
  // T1 : l'ordre des feuilles n'est pas celui des fichiers ; un nom avec « & » et une apostrophe.
  const a = feuilleXml(entete() + ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] Poste A") + nombre("C2", 3) + texte("D2", "m2")));
  const b = feuilleXml(entete() + ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] Poste B") + nombre("C2", 5) + texte("D2", "m2")));
  const t1 = classeurXml([{ nom: "Gros œuvre &amp; Démol'it", fichier: "sheet2.xml", xml: a }, { nom: "B", fichier: "sheet1.xml", xml: b }]);
  const r1 = await remplir(t1, (p) => ({ unit_price: p.designation.endsWith("A") ? 11 : 22, confidence: "haute" }));
  assert.equal(caseXml(r1.fichier!, "E2", "xl/worksheets/sheet2.xml"), '<c r="E2"><v>11</v></c>');
  assert.equal(caseXml(r1.fichier!, "E2", "xl/worksheets/sheet1.xml"), '<c r="E2"><v>22</v></c>');
  // T15 : la case AA2 s'insère entre Z2 et AB2.
  const t15 = une(feuilleXml(ligne(2, texte("A2", "1") + texte("Z2", "z") + texte("AB2", "ab"))));
  const r15 = remplirBordereau({ fichier: t15, nom: "serie.xlsx", postes: [posteFait("AA2", { verif: [{ case: "A2", texte: "1" }] })], lecture: lectureDe(t15) });
  assert.match(xmlDe(r15.fichier!, "xl/worksheets/sheet1.xml"), /<c r="Z2"[^]*?<\/c><c r="AA2"><v>10<\/v><\/c><c r="AB2"/);
  // T16 : préfixe x: et BOM gardés.
  const xml = `﻿<?xml version="1.0" encoding="UTF-8"?><x:worksheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><x:sheetData><x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>a</x:t></x:is></x:c><x:c r="E2" s="1"/></x:row></x:sheetData></x:worksheet>`;
  const t16 = une(xml);
  const r16 = remplirBordereau({ fichier: t16, nom: "serie.xlsx", postes: [posteFait("E2", { verif: [{ case: "A2", texte: "a" }] })], lecture: lectureDe(t16) });
  const brut = unzipSync(r16.fichier!)["xl/worksheets/sheet1.xml"];
  assert.deepEqual([...brut.subarray(0, 3)], [0xef, 0xbb, 0xbf], "BOM gardé");
  assert.match(strFromU8(brut), /<x:c r="E2" s="1"><x:v>10<\/x:v><\/x:c>/);
  // T17 : deux postes sur la même case : le second laisse la case.
  const t17 = une(feuilleXml(entete() + poste(2)));
  const v = [{ case: "B2", texte: "[Essai] Poste 2" }];
  const r17 = remplirBordereau({ fichier: t17, nom: "serie.xlsx", postes: [posteFait("E2", { verif: v }), posteFait("E2", { verif: v, unit_price: 99 })], lecture: lectureDe(t17) });
  assert.deepEqual([r17.mis.map((m) => m.prix), r17.vides.map((x) => x.raison)], [[10], ["Case déjà visée par un autre poste."]]);
  // T18 : feuille inconnue (casse différente).
  const r18 = remplirBordereau({ fichier: t17, nom: "serie.xlsx", postes: [posteFait("E2", { feuille: "d", verif: v })], lecture: lectureDe(t17) });
  assert.deepEqual(r18.vides.map((x) => x.raison), ["Feuille introuvable dans le classeur."]);
});

test("T22, T23 : numéro de position en nombre ; poste sur deux lignes, chiffré mais jamais rempli", async () => {
  const t22 = une(feuilleXml(entete() + ligne(2, '<c r="A2"><v>281.1</v></c>' + texte("B2", "[Essai] chape") + nombre("C2", 3) + texte("D2", "m2")) + ligne(3, '<c r="A3"><v>281.2</v></c>' + texte("B3", "[Essai] pm") + texte("D3", "m"))));
  const r22 = await remplir(t22);
  assert.deepEqual(r22.mis.map((m) => [m.position, m.case]), [["281.1", "E2"]], "la revérification relit le nombre comme la lecture");
  assert.deepEqual(r22.vides.map((v) => [v.position, v.raison]), [["281.2", "Sans quantité (« p.m. ») : à chiffrer par vous."]]);
  const t23 = une(feuilleXml(entete() + ligne(2, texte("A2", "281.100") + texte("B2", "[Essai] Chape ciment,") + texte("D2", "m2")) + ligne(3, texte("B3", "[Essai] épaisseur 60 mm") + nombre("C3", 120))));
  const { postes } = await chiffrer(t23);
  assert.deepEqual(postes.map((p) => [p.position, p.designation, p.unit, p.quantity, p.deux_lignes]), [["281.100", "[Essai] Chape ciment, [Essai] épaisseur 60 mm", "m2", 120, true]]);
  const r23 = await remplir(t23);
  assert.deepEqual([r23.fichier, r23.vides.map((v) => v.raison)], [null, ["Poste écrit sur deux lignes : à remplir par vous."]]);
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
  const r = await remplir(origine, (x) => PRIX_ESSAI[x.position ?? ""] ?? {}, "serie.xlsm");
  assert.equal(r.nom, "serie.xlsm");
  const { parties, B } = differences(origine, r.fichier!);
  assert.deepEqual(parties, ["xl/workbook.xml", "xl/worksheets/sheet2.xml"]);
  assert.deepEqual([...B["xl/vbaProject.bin"]], [0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]);
  sansMarque(r.fichier!);
  assert.match(strFromU8(B["docProps/core.xml"]), /<dc:creator>\[Essai\] Bureau d&apos;architectes<\/dc:creator>/);
});

test("1 500 postes : rempli d'un coup, en un temps raisonnable", async () => {
  let lignes = entete();
  for (let r = 2; r < 1502; r++) lignes += poste(r, `<c r="E${r}" s="1"/><c r="F${r}"><f>C${r}*E${r}</f><v>0</v></c>`);
  const f = une(feuilleXml(lignes));
  const { postes, lecture } = await chiffrer(f);
  assert.equal(postes.length, 1500);
  const t0 = Date.now();
  const r = remplirBordereau({ fichier: f, nom: "serie.xlsx", postes, lecture });
  assert.equal(r.mis.length, 1500);
  assert.ok(Date.now() - t0 < 20_000, `${Date.now() - t0} ms`);
});
