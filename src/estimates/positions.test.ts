import assert from "node:assert/strict";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { bordereauDEssai } from "./bordereau-essai";
import { parsePositions, parsePositionsDuClasseur } from "./positions";
import { readWorkbook, referenceCase } from "./sheet";

// Lecture fidèle d'une série de prix (lot 4, bordereau) : toutes les feuilles, la case du prix de chaque poste et son état,
// les postes sans quantité. Classeur fabriqué ici, textes marqués « [Essai] » : aucun fichier réel d'un adjudicateur.

test("lecture fidèle : toutes les feuilles, la case du prix et du montant, l'état de la case, la page de garde ignorée", async () => {
  const lu = parsePositionsDuClasseur(await readWorkbook(await bordereauDEssai(), "serie.xlsx"));
  assert.deepEqual(
    lu.positions.map((p) => [p.feuille, p.feuille_rang, p.position, p.row, p.case_prix, p.case_total, p.etat_case_prix, p.case_verrouillee]),
    [
      ["CFC 281", 2, "281.100", 5, "E5", "F5", "vide", false],
      ["CFC 281", 2, "281.200", 6, "E6", "F6", "vide", false],
      ["CFC 281", 2, "281.300", 7, "E7", "F7", "formule", true],
      ["CFC 281", 2, "281.400", 8, "E8", "F8", "vide", false],
      ["CFC 281", 2, "281.500", 9, "E9", "F9", "nombre", false],
      ["CFC 282", 3, "282.100", 2, "E2", "F2", "vide", false],
    ],
  );
  assert.equal(lu.positions[4].quantity, 1, "« fft » : une unité");
  assert.equal(lu.positions[0].context, "281 [Essai] Chapes et carrelages");
  // Le poste sans quantité : signalé à part, jamais rapproché.
  assert.deepEqual(lu.nonLus, [
    { feuille: "CFC 281", feuille_rang: 2, row: 10, position: "281.600", designation: "[Essai] Joints de dilatation (p.m.)", unit: "m", case_prix: "E10", raison: "Sans quantité (« p.m. ») : à chiffrer par vous." },
  ]);
  // Les feuilles : la page de garde n'est pas lue, et le dit.
  assert.deepEqual(
    lu.feuilles.map(({ nom, rang, lue, raison, remplissable }) => ({ nom, rang, lue, raison, remplissable })),
    [
      { nom: "Page de garde", rang: 1, lue: false, raison: "non lue, en-tête non reconnu (il faut « Désignation » et « Quantité »).", remplissable: undefined },
      { nom: "CFC 281", rang: 2, lue: true, raison: null, remplissable: true },
      { nom: "CFC 282", rang: 3, lue: true, raison: null, remplissable: true },
    ],
  );
  // Ce que la lecture a retenu de chaque feuille lue : la ligne d'en-tête et ses textes tels quels, et les colonnes reconnues.
  assert.deepEqual(lu.feuilles[1].entete, {
    ligne: 3,
    textes: ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montant"].map((entete, i) => ({ lettre: "ABCDEF"[i], entete })),
  });
  assert.deepEqual(lu.feuilles[2].colonnes, {
    position: { lettre: "A", entete: "N°" },
    designation: { lettre: "B", entete: "Libellé" },
    quantite: { lettre: "C", entete: "Qté" },
    unite: { lettre: "D", entete: "Unité" },
    prix: { lettre: "E", entete: "PU" },
    montant: { lettre: "F", entete: "Prix total" },
  });
  // Ce que la ligne portait, revérifié avant d'écrire.
  assert.deepEqual(lu.positions[0].verif, [
    { case: "A5", texte: "281.100" },
    { case: "B5", texte: "[Essai] Chape ciment 60 mm" },
    { case: "D5", texte: "m2" },
  ]);
});

test("lecture fidèle : .xlsm lu comme .xlsx ; .xls et PDF refusés en clair ; aucune feuille lisible : l'erreur de l'en-tête", async () => {
  const data = await bordereauDEssai();
  assert.equal(parsePositionsDuClasseur(await readWorkbook(data, "serie.xlsm")).positions.length, 6);
  await assert.rejects(readWorkbook(data, "serie.xls"), /Ancien format Excel \(\.xls\)/);
  await assert.rejects(readWorkbook(data, "serie.pdf"), /Format non pris en charge/);
  const vide = new ExcelJS.Workbook();
  vide.addWorksheet("Garde").addRow(["[Essai] Rien que du texte"]);
  const feuilles = await readWorkbook(new Uint8Array(await vide.xlsx.writeBuffer()), "x.xlsx");
  assert.throws(() => parsePositionsDuClasseur(feuilles), /Ligne d'en-tête introuvable/);
});

test("lecture d'un tableau (CSV, bibliothèque) : comme avant, sans renseignement de case", async () => {
  const rows = [["Pos.", "Désignation", "Quantité", "Unité"], ["1", "[Essai] Poste", "3", "m2"], ["2", "[Essai] Titre"], ["3", "[Essai] Autre", "2", "pce"]];
  const { positions } = parsePositions(rows);
  assert.deepEqual(Object.keys(positions[0]).sort(), ["confidence", "context", "designation", "item_label", "matched_item_id", "note", "position", "quantity", "row", "total", "unit", "unit_price"]);
  assert.deepEqual(positions.map((p) => [p.row, p.position, p.quantity, p.context]), [[2, "1", 3, null], [4, "3", 2, "2 [Essai] Titre"]]);
  assert.deepEqual([referenceCase(12, 5), referenceCase(1, 26), referenceCase(3, 27), referenceCase(7, 53)], ["E12", "Z1", "AA3", "BA7"]);
});

test("lignes non lues bornées : au-delà de MAX_NON_LUS, la liste est coupée et la lecture le dit", async () => {
  const { classeurXml, feuilleXml, entete, ligne, texte, nombre } = await import("./bordereau-essai");
  const { lireBordereau } = await import("./lecture");
  const { MAX_NON_LUS } = await import("./positions");
  let lignes = entete() + ligne(2, texte("A2", "1.1") + texte("B2", "(Essai) Chape") + nombre("C2", 3) + texte("D2", "m2"));
  for (let r = 3; r < MAX_NON_LUS + 5; r++) lignes += ligne(r, texte(`A${r}`, `9.${r}`) + texte(`B${r}`, "(Essai) p.m.") + texte(`D${r}`, "m"));
  const { lecture } = await lireBordereau(classeurXml([{ nom: "D", fichier: "sheet1.xml", xml: feuilleXml(lignes) }]), "x.xlsx");
  assert.equal(lecture.nonLus.length, MAX_NON_LUS);
  assert.equal(lecture.nonLusTronque, true);
});
