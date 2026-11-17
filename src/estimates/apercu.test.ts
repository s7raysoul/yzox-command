import assert from "node:assert/strict";
import { test } from "node:test";
import { apercuBordereau, apercuEnTexte } from "./apercu";
import { bordereauDEssai, classeurXml, confirmerTout, entete, feuilleXml, ligne, nombre, poste, texte } from "./bordereau-essai";
import { lireBordereau } from "./lecture";
import { colonnesDePrix, type EstimatePosition } from "./positions";
import { RAISONS, remplirBordereau } from "./remplir";

// L'aperçu à confirmer (relecture du 16.11.2026, troisième refus) : ce que l'application a compris du bordereau est montré au
// patron, qui confirme avant qu'un prix soit écrit ; et les essais du relecteur (rel5 : A, A2, B1, B2, B3, C, D, colonnes) qui
// faisaient écrire un prix dans la mauvaise colonne. Classeurs fabriqués ici, textes marqués « [Essai] », prix inventés.

type Prix = Partial<EstimatePosition>;
const parDefaut = (p: EstimatePosition): Prix => ({ unit_price: 10, confidence: "haute", item_unit: p.unit });

async function lire(data: Uint8Array, prix: (p: EstimatePosition) => Prix = parDefaut, nom = "serie.xlsx") {
  const lu = await lireBordereau(data, nom);
  return { postes: lu.positions.map((p) => ({ ...p, ...prix(p) })), lecture: lu.lecture };
}
/** Lit, confirme l'aperçu comme le patron, puis remplit. */
async function remplir(data: Uint8Array, prix: (p: EstimatePosition) => Prix = parDefaut, nom = "serie.xlsx") {
  const { postes, lecture } = await lire(data, prix, nom);
  const apercu = apercuBordereau(lecture, postes);
  return { apercu, r: remplirBordereau({ fichier: data, nom, postes, lecture, confirmation: confirmerTout(apercu, lecture) }) };
}
const F = (lignes: string, nom = "CFC 271") => classeurXml([{ nom, fichier: "sheet1.xml", xml: lignes.startsWith("<?xml") ? lignes : feuilleXml(lignes) }]);
const H = (r: number, cols: string[], depuis = 0) => ligne(r, cols.map((c, i) => texte(`${String.fromCharCode(65 + depuis + i)}${r}`, c)).join(""));
const chape = (r: number) => ligne(r, texte(`A${r}`, `271.${r}`) + texte(`B${r}`, "[Essai] Chape") + nombre(`C${r}`, 10) + texte(`D${r}`, "m2"));

test("aperçu : par feuille, l'en-tête retenu tel quel, la colonne des prix, les colonnes reconnues, 5 premiers et 2 derniers postes, le douteux", async () => {
  const { postes, lecture } = await lire(await bordereauDEssai());
  const a = apercuBordereau(lecture, postes);
  assert.equal(a.remplissable, true);
  const [garde, f281, f282] = a.feuilles;
  assert.deepEqual([garde.lue, garde.remplissable], [false, false]);
  assert.equal(f281.ligneEntete, 3);
  assert.deepEqual(f281.prix, { lettre: "E", entete: "Prix unitaire" });
  assert.deepEqual(f282.prix, { lettre: "E", entete: "PU" });
  assert.deepEqual(f281.montant, { lettre: "F", entete: "Montant" });
  assert.equal(f281.postes, 5);
  assert.deepEqual(
    f281.premiers.map((p) => [p.numero, p.case]),
    [["281.100", "E5"], ["281.200", "E6"], ["281.300", "E7"], ["281.400", "E8"], ["281.500", "E9"]],
  );
  assert.deepEqual(f281.derniers, [], "cinq postes : aucun « dernier » de plus");
  assert.ok(f281.douteux.some((d) => /verrouillée/.test(d)));
  assert.ok(f281.douteux.some((d) => /déjà remplie/.test(d)));
  assert.ok(f281.douteux.some((d) => /ligne ne se lit pas/.test(d)), "le poste p.m.");
  const t = apercuEnTexte(a);
  assert.match(t, /Feuille « CFC 281 » : 5 postes\n/);
  assert.match(t, /Les prix iront dans la colonne E « Prix unitaire »\./);
  assert.match(t, /281\.100 · \[Essai\] Chape ciment 60 mm · 120 m2 → E5/);
  assert.match(t, /Rien n'est rempli sans votre oui\./);
});

test("aperçu : sept postes et plus, les deux derniers ; un prix changé ne change pas l'aperçu, une case changée oui", async () => {
  let lignes = entete();
  for (let r = 2; r <= 10; r++) lignes += poste(r);
  const { postes, lecture } = await lire(F(lignes));
  const a = apercuBordereau(lecture, postes);
  assert.deepEqual(a.feuilles[0].derniers.map((p) => p.case), ["E9", "E10"]);
  assert.equal(apercuBordereau(lecture, postes.map((p) => ({ ...p, unit_price: 99, edited: true }))).empreinte, a.empreinte);
  assert.notEqual(apercuBordereau(lecture, postes.map((p, i) => (i === 0 ? { ...p, case_prix: "F2" } : p))).empreinte, a.empreinte);
});

test("confirmation exigée : sans elle, ou pour un autre aperçu, rien n'est rempli ; avec la bonne, le prix est écrit", async () => {
  const data = F(entete() + poste(2));
  const { postes, lecture } = await lire(data);
  assert.equal(remplirBordereau({ fichier: data, nom: "x.xlsx", postes, lecture, confirmation: null }).raison, RAISONS.aConfirmer);
  assert.equal(remplirBordereau({ fichier: data, nom: "x.xlsx", postes, lecture, confirmation: { ...confirmerTout(apercuBordereau(lecture, postes), lecture), empreinte: "0".repeat(64) } }).raison, RAISONS.apercuChange);
  // Confirmé, puis la lecture gardée change (une autre colonne de prix) : la confirmation ne vaut plus.
  const confirmation = confirmerTout(apercuBordereau(lecture, postes), lecture);
  const autres = postes.map((p) => ({ ...p, case_prix: "F2" }));
  assert.equal(remplirBordereau({ fichier: data, nom: "x.xlsx", postes: autres, lecture, confirmation }).raison, RAISONS.apercuChange);
  assert.deepEqual(remplirBordereau({ fichier: data, nom: "x.xlsx", postes, lecture, confirmation }).mis.map((m) => m.case), ["E2"]);
  // Une lecture d'avant l'aperçu (version 1) : à relancer.
  assert.equal(remplirBordereau({ fichier: data, nom: "x.xlsx", postes, lecture: null, confirmation }).raison, RAISONS.relancer);
});

test("rel5 A et A2 : en-tête répété au chapitre suivant avec d'autres colonnes (« Remarque » insérée, décalé) → la feuille n'est pas remplie", async () => {
  const ch2 = H(4, ["Pos.", "Désignation", "Quantité", "Unité", "Remarque", "Prix unitaire", "Montant"]) + ligne(5, texte("A5", "272.1") + texte("B5", "[Essai] Faïence") + nombre("C5", 20) + texte("D5", "m2"));
  const a = await remplir(F(entete(1) + chape(2) + ch2));
  assert.equal(a.r.fichier, null);
  assert.deepEqual(a.r.mis, []);
  assert.match(a.r.raison ?? "", /Feuille « CFC 271 » : en-têtes répétés avec des colonnes différentes \(ligne 4\)/);
  assert.equal(a.apercu.feuilles[0].remplissable, false);
  assert.match(apercuEnTexte(a.apercu), /NE SERA PAS REMPLIE[\s\S]*Aucun prix ne sera écrit/);
  // Le chapitre 2 est quand même lu pour le chiffrage, avec ses colonnes (sans case de prix).
  const lu = await lireBordereau(F(entete(1) + chape(2) + ch2), "x.xlsx");
  assert.deepEqual(lu.positions.map((p) => [p.position, p.case_prix]), [["271.2", null], ["272.1", null]]);

  const ch2b = H(4, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montant"], 1) + ligne(5, texte("B5", "272.1") + texte("C5", "[Essai] Faïence") + nombre("D5", 20) + texte("E5", "m2"));
  const a2 = await remplir(F(entete(1) + chape(2) + ch2b));
  assert.equal(a2.r.fichier, null);
  assert.match(a2.r.raison ?? "", /colonnes différentes \(ligne 4\)/);
  // Le même en-tête répété (nouvelle page) : passé, la feuille se remplit.
  const meme = await remplir(F(entete(1) + chape(2) + entete(4) + chape(5)));
  assert.deepEqual(meme.r.mis.map((m) => m.case), ["E2", "E5"]);
  assert.ok(meme.apercu.feuilles[0].douteux.some((d) => /en-tête répété avec les mêmes colonnes \(ligne 4\)/.test(d)));
});

test("rel5 B1 : chapitre 2 sans colonne « Unité » (le prix serait allé dans « Montant ») → la feuille n'est pas remplie", async () => {
  const ch2 = H(4, ["Pos.", "Désignation", "Quantité", "Prix unitaire", "Montant"]) + ligne(5, texte("A5", "272.1") + texte("B5", "[Essai] Faïence 20 m2") + nombre("C5", 20));
  const { r } = await remplir(F(entete(1) + chape(2) + ch2));
  assert.equal(r.fichier, null);
  assert.match(r.raison ?? "", /en-têtes répétés avec des colonnes différentes \(ligne 4\)/);
});

test("rel5 B2 : « Prix unitaire de référence » remplie par l'adjudicateur → jamais la colonne du prix ; « Prix » déjà rempli sur plus d'un poste sur cinq → feuille refusée", async () => {
  const b2 = H(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire de référence", "Prix"]) +
    ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] Chape") + nombre("C2", 10) + texte("D2", "m2") + nombre("E2", 42)) +
    ligne(3, texte("A3", "1.2") + texte("B3", "[Essai] Plinthe") + nombre("C3", 10) + texte("D3", "m"));
  const { r, apercu } = await remplir(F(b2));
  assert.deepEqual(apercu.feuilles[0].prix, { lettre: "F", entete: "Prix" }, "la colonne de référence est écartée");
  assert.deepEqual(r.mis.map((m) => m.case), ["F2", "F3"]);
  // La colonne retenue contient déjà des prix sur plus d'un poste sur cinq : ce n'est pas une colonne à remplir.
  const pleine = H(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix"]) +
    ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] Chape") + nombre("C2", 10) + texte("D2", "m2") + nombre("E2", 42)) +
    poste(3) + poste(4) + poste(5);
  const p = await remplir(F(pleine));
  assert.equal(p.r.fichier, null);
  assert.match(p.r.raison ?? "", /la colonne « Prix » contient déjà des prix sur 1 postes sur 4 : ce n'est pas une colonne à remplir/);
  // Un sur cinq exactement : la feuille reste remplissable (la case remplie n'est jamais touchée).
  const un = await remplir(F(pleine + poste(6)));
  assert.deepEqual(un.r.mis.map((m) => m.case), ["E3", "E4", "E5", "E6"]);
});

test("rel5 B2 : les colonnes d'information de l'adjudicateur ne sont jamais la colonne du prix ; « Votre prix », « Prix offert » le sont", () => {
  const cas: [string[], number | null, string[] | null][] = [
    [["Prix de référence", "Prix"], 5, null],
    [["Prix unitaire de référence", "Prix"], 5, null],
    [["Prix indicatif"], null, null],
    [["Prix estimé", "Prix unitaire"], 5, null],
    [["Prix du marché", "Montant"], null, null],
    [["Prix catalogue", "Rabais %", "Prix net"], null, null],
    [["Prix public", "Prix unitaire"], 5, null],
    [["PU fourniture", "PU pose"], null, ["PU fourniture", "PU pose"]],
    [["Prix unitaire en lettres", "Prix unitaire en chiffres"], null, ["Prix unitaire en lettres", "Prix unitaire en chiffres"]],
    [["Rabais %", "PU"], 5, null],
    [["PRIX UNITAIRE\nCHF HT"], 4, null],
    [["Prix\nunitaire", "Prix\ntotal"], 4, null],
    [["Prix brut", "Rabais", "Prix net"], null, null],
    [["Prix unitaire offert", "Prix unitaire adjudicateur"], 4, null],
    [["Prix unitaire estimé par le maître d'ouvrage", "Votre prix"], 5, null],
    [["Budget", "Prix cible", "Prix offert"], 6, null],
    [["Prix indicatif", "Prix de l'offre"], 5, null],
    [["Prix soumissionnaire"], 4, null],
  ];
  for (const [h, prix, ambigu] of cas) {
    const c = colonnesDePrix(["Pos", "Désignation", "Quantité", "Unité", ...h], [0, 1, 2, 3]);
    assert.deepEqual([c.prix, c.ambigu], [prix, ambigu], JSON.stringify(h));
  }
});

test("rel5 B3 / B6 : l'unité de l'article doit être celle du bordereau ; sans unité, différente ou inconnue → prix non écrit, signalé", async () => {
  const sansUnite = await remplir(F(H(1, ["Pos.", "Désignation", "Quantité", "PU", "Montant"]) + ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] Chape, en m2") + nombre("C2", 10))));
  assert.deepEqual(sansUnite.r.mis, []);
  assert.match(sansUnite.r.vides[0].raison, /^Unité différente : à vérifier \(bordereau : aucune, bibliothèque : inconnue\)/);
  assert.ok(sansUnite.apercu.feuilles[0].douteux.some((d) => /1 poste sans unité/.test(d)));
  const data = F(entete() + poste(2) + poste(3) + poste(4) + poste(5));
  const r = await remplir(data, (p) => ({
    unit_price: 10,
    confidence: "haute",
    item_unit: { 2: "m2", 3: "m", 4: null, 5: "m²" }[p.row] ?? null,
  }));
  assert.deepEqual(r.r.mis.map((m) => m.case), ["E2", "E5"], "m2 = m²");
  assert.deepEqual(r.r.vides.map((v) => [v.case, v.raison.slice(0, 29)]), [["E3", "Unité différente : à vérifier"], ["E4", "Unité différente : à vérifier"]]);
  // Un prix saisi à la main l'a été en voyant l'unité du bordereau : écrit.
  const main = await remplir(data, () => ({ unit_price: 12, edited: true, item_unit: null }));
  assert.equal(main.r.mis.length, 4);
});

test("rel5 C / B4 : un poste au-delà de la ligne 20 000 → bordereau coupé, aucun fichier", async () => {
  let rows = entete(1) + chape(2);
  for (let r = 3; r < 20005; r += 50) rows += ligne(r, texte(`B${r}`, `[Essai] texte ${r}`));
  rows += ligne(20005, texte("A20005", "9.9") + texte("B20005", "[Essai] Poste tout en bas") + nombre("C20005", 5) + texte("D20005", "m2"));
  const { r, apercu } = await remplir(F(rows));
  assert.equal(r.fichier, null);
  assert.equal(r.raison, RAISONS.coupe);
  assert.equal(apercu.remplissable, false);
  // Au-delà de la 60ᵉ colonne aussi.
  const large = await remplir(F(entete(1) + ligne(2, texte("A2", "1.2") + texte("B2", "[Essai] Chape") + nombre("C2", 3) + texte("D2", "m2") + texte("BJ2", "[Essai] note"))));
  assert.equal(large.r.raison, RAISONS.coupe);
});

test("rel5 D / B5 : « Sous-total… », « Total intermédiaire » avec une quantité et sans numéro → jamais remplis, signalés", async () => {
  const { r } = await remplir(
    F(entete() + chape(2) + ligne(3, texte("B3", "Sous-total chapitre 281") + nombre("C3", 1) + texte("D3", "fft")) + ligne(4, texte("B4", "Total intermédiaire") + nombre("C4", 1))),
  );
  assert.deepEqual(r.mis.map((m) => m.case), ["E2"]);
  assert.deepEqual(r.vides, [], "les lignes de total sont dites à part des cases laissées vides");
  assert.match(r.resume, /2 lignes de total, jamais remplies/);
  assert.deepEqual(r.lignesDeTotal.map((v) => [v.case, v.raison]), [
    ["E3", "Ligne de total (sans numéro de position) : jamais remplie."],
    ["E4", "Ligne de total (sans numéro de position) : jamais remplie."],
  ]);
});

test("B8 : une validation des données sur la colonne du prix est dite dans l'aperçu ; un prix hors des valeurs permises n'est pas écrit", async () => {
  const dv = `<dataValidations count="2"><dataValidation type="decimal" operator="between" allowBlank="1" sqref="E2:E3"><formula1>0</formula1><formula2>100</formula2></dataValidation><dataValidation type="list" sqref="E4"><formula1>"10,20"</formula1></dataValidation></dataValidations>`;
  const data = F(feuilleXml(entete() + poste(2) + poste(3) + poste(4) + poste(5), dv));
  const { r, apercu } = await remplir(data, (p) => ({ unit_price: p.row === 3 ? 150 : 10, confidence: "haute", item_unit: p.unit }));
  assert.ok(apercu.feuilles[0].douteux.some((d) => /l'adjudicateur limite les valeurs de cette colonne/.test(d)));
  assert.deepEqual(r.mis.map((m) => m.case), ["E2", "E5"]);
  assert.deepEqual(r.vides.map((v) => [v.case, v.raison.slice(0, 60)]), [
    ["E3", "L'adjudicateur limite les valeurs de cette case : ce prix n'"],
    ["E4", "L'adjudicateur limite les valeurs de cette case d'une façon "],
  ]);
});

test("B9 : deux tableaux côte à côte → feuille non remplie, raison dite", async () => {
  const cols = ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montant"];
  const deux = H(1, [...cols, ...cols]) + ligne(2, texte("A2", "1.2") + texte("B2", "[Essai] Chape") + nombre("C2", 3) + texte("D2", "m2") + texte("G2", "2.2") + texte("H2", "[Essai] Faïence") + nombre("I2", 4) + texte("J2", "m2"));
  const { r } = await remplir(F(deux));
  assert.equal(r.fichier, null);
  assert.match(r.raison ?? "", /deux tableaux côte à côte/);
});

test("D1 : une réponse par feuille ; « Non, ce n'est pas ça » → cette feuille n'est pas remplie, le compte rendu le dit ; sans réponse, rien", async () => {
  const deux = classeurXml([
    { nom: "CFC 281", fichier: "sheet1.xml", xml: feuilleXml(entete() + poste(2)) },
    { nom: "CFC 282", fichier: "sheet2.xml", xml: feuilleXml(entete() + poste(2)) },
  ]);
  const { postes, lecture } = await lire(deux);
  const apercu = apercuBordereau(lecture, postes);
  const avec = (reponses: ("oui" | "non" | null)[]) => ({
    ...confirmerTout(apercu, lecture),
    feuilles: reponses.flatMap((reponse, i) => (reponse ? [{ rang: i + 1, nom: `CFC 28${i + 1}`, reponse, par: "essai", le: "2026-11-16T10:00:00.000Z" }] : [])),
  });
  const r = remplirBordereau({ fichier: deux, nom: "x.xlsx", postes, lecture, confirmation: avec(["oui", "non"]) });
  assert.deepEqual(r.mis.map((m) => [m.feuille, m.case]), [["CFC 281", "E2"]]);
  assert.deepEqual(r.vides.map((v) => [v.feuille, v.raison]), [["CFC 282", "Vous avez répondu « Non, ce n'est pas ça » pour cette feuille : à remplir par vous."]]);
  assert.ok(r.feuilles.includes("Feuille « CFC 282 » : vous avez répondu « Non, ce n'est pas ça », rien n'est rempli sur cette feuille."));
  // La feuille refusée reste telle quelle dans le fichier rendu.
  assert.ok(r.fichier);
  assert.equal(remplirBordereau({ fichier: deux, nom: "x.xlsx", postes, lecture, confirmation: avec(["oui", null]) }).raison, RAISONS.sansReponse("CFC 282"));
  const non = remplirBordereau({ fichier: deux, nom: "x.xlsx", postes, lecture, confirmation: avec(["non", "non"]) });
  assert.equal(non.fichier, null);
  assert.equal(non.raison, RAISONS.aucun);
  assert.match(apercuEnTexte(apercu), /« Oui, c'est la bonne colonne » ou « Non, ce n'est pas ça » \?/);
});

// Tour 7 (relecture du 16.11.2026, rel6) : S1 colonne décalée sans nouvel en-tête, S2 en-tête sur deux lignes, S3 confirmation
// gardée avec le chiffrage, M1 empreinte après jsonb, M2 prix saisi sans unité, M3 l'article de chaque prix.
const formule = (ref: string, f: string) => `<c r="${ref}"><f>${f}</f></c>`;
const posteF = (r: number, montant: string) => ligne(r, texte(`A${r}`, `281.${r}`) + texte(`B${r}`, `[Essai] Poste ${r}`) + nombre(`C${r}`, 3) + texte(`D${r}`, "m2") + montant);

test("S1 (rel6 t1) : une colonne insérée sans nouvel en-tête à la ligne 8 (montant =C*F) → la feuille n'est pas remplie, raison dite", async () => {
  let rows = entete(1);
  for (let r = 2; r <= 13; r++) rows += posteF(r, r >= 8 ? formule(`G${r}`, `C${r}*F${r}`) : formule(`F${r}`, `C${r}*E${r}`));
  const { r, apercu } = await remplir(F(rows));
  assert.equal(r.fichier, null);
  assert.match(r.raison ?? "", /le montant de 6 postes ne se calcule pas avec la colonne du prix \(ligne 8 : montant vide\)/);
  assert.equal(apercu.feuilles[0].remplissable, false);
  // L'aperçu montre un poste fautif (pas seulement les cinq premiers, qui ont l'air sains).
  assert.deepEqual(apercu.feuilles[0].fautifs[0], { ligne: 8, numero: "281.8", designation: "[Essai] Poste 8", formuleMontant: null });
  assert.match(apercuEnTexte(apercu), /Postes dont le montant ne se calcule pas avec le prix :\n {4}ligne 8 · 281\.8 · \[Essai\] Poste 8 · montant vide/);
  // Un seul poste dans ce cas : lui seul n'est pas rempli.
  let un = entete(1);
  for (let r = 2; r <= 5; r++) un += posteF(r, r === 4 ? formule(`F${r}`, `C${r}*G${r}`) : formule(`F${r}`, `C${r}*E${r}`));
  const u = await remplir(F(un));
  assert.deepEqual(u.r.mis.map((m) => m.case), ["E2", "E3", "E5"]);
  assert.deepEqual(u.r.vides.map((v) => [v.case, v.raison]), [["E4", "Le montant de l'adjudicateur ne se calcule pas avec cette case (formule « =C4*G4 ») : à remplir par vous."]]);
  assert.ok(u.apercu.feuilles[0].douteux.some((d) => /1 poste dont le montant ne se calcule pas avec la case du prix/.test(d)));
  // L'aperçu montre la formule du montant à côté de chaque poste.
  assert.match(apercuEnTexte(u.apercu), /281\.2 · \[Essai\] Poste 2 · 3 m2 → E2 \(montant : =C2\*E2\)/);
});

test("S1 / M-5 : un fichier sans formule de montant le dit dans l'aperçu, avec la case à vérifier ; le oui reste possible", async () => {
  const { r, apercu } = await remplir(F(entete() + poste(2) + poste(3)));
  // Ce qu'il faut faire, dit avec la case du dernier poste et l'en-tête retenu (M-5).
  assert.ok(apercu.feuilles[0].douteux.includes("ce fichier ne calcule pas les montants : ouvrez le fichier et vérifiez que la case E3 est bien sous « Prix unitaire »."));
  assert.deepEqual(r.mis.map((m) => m.case), ["E2", "E3"]);
});

test("S1 : le premier poste de chaque chapitre est montré en plus des cinq premiers et des deux derniers", async () => {
  let rows = entete();
  for (let r = 2; r <= 9; r++) rows += poste(r);
  rows += ligne(10, texte("B10", "[Essai] Chapitre 2"));
  for (let r = 11; r <= 15; r++) rows += poste(r);
  const { postes, lecture } = await lire(F(rows));
  const a = apercuBordereau(lecture, postes);
  assert.deepEqual(a.feuilles[0].chapitres.map((p) => p.case), ["E11"]);
  // Point 15 (a) : le titre du chapitre de chaque premier poste de chapitre.
  assert.deepEqual(a.feuilles[0].chapitres.map((p) => p.chapitre), ["[Essai] Chapitre 2"]);
  assert.match(apercuEnTexte(a), /Premier poste de chaque chapitre suivant :\n {4}Chapitre « \[Essai\] Chapitre 2 » :\n {6}ligne 11 · 1\.11/);
});

test("point 15 : le titre du premier chapitre vient avec les premiers postes ; chaque poste montré a son numéro de ligne, même sans case", async () => {
  let rows = entete() + ligne(2, texte("B2", "[Essai] Chapitre 1"));
  for (let r = 3; r <= 5; r++) rows += poste(r);
  rows += ligne(6, texte("B6", "[Essai] Chapitre 2"));
  for (let r = 7; r <= 8; r++) rows += poste(r);
  const { postes, lecture } = await lire(F(rows));
  // Un poste sans case de prix (lecture où la case manque) : son numéro de ligne reste.
  const sansCase = postes.map((p) => (p.row === 4 ? { ...p, case_prix: undefined } : p));
  const a = apercuBordereau(lecture, sansCase);
  const f = a.feuilles[0];
  assert.deepEqual(
    f.premiers.map((p) => [p.ligne, p.case, p.chapitre ?? null]),
    [
      [3, "E3", "[Essai] Chapitre 1"],
      [4, null, null],
      [5, "E5", null],
      [7, "E7", "[Essai] Chapitre 2"],
      [8, "E8", null],
    ],
  );
  assert.match(apercuEnTexte(a), /\[\[Essai\] Chapitre 1\] ligne 3 · /);
  assert.match(apercuEnTexte(a), /ligne 4 · .* → aucune case/);
});

test("S2 (rel6 t1, T2) : « Prix unitaire » fusionné sur E1:F1, « Fourniture » / « Pose » dessous → la feuille n'est pas remplie, la sous-ligne est montrée", async () => {
  const h = ligne(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire"].map((c, i) => texte(`${String.fromCharCode(65 + i)}1`, c)).join("") + `<c r="F1"/>` + texte("G1", "Montant")) + ligne(2, texte("E2", "Fourniture") + texte("F2", "Pose"));
  let rows = h;
  for (let r = 3; r <= 6; r++) rows += posteF(r, formule(`G${r}`, `C${r}*(E${r}+F${r})`));
  const { r, apercu } = await remplir(F(feuilleXml(rows, '<mergeCells count="1"><mergeCell ref="E1:F1"/></mergeCells>')));
  assert.equal(r.fichier, null);
  assert.match(r.raison ?? "", /deux prix par poste/);
  assert.match(apercuEnTexte(apercu), /Sous l'en-tête, ligne 2 : E « Fourniture » · F « Pose »/);
  // L'en-tête fusionné seul suffit ; une sous-ligne « CHF » (la monnaie) ne compte pas.
  const fusion = await remplir(F(feuilleXml(entete().replace("Prix unitaire</t></is></c>", "Prix unitaire</t></is></c>") + poste(2), '<mergeCells count="1"><mergeCell ref="E1:F1"/></mergeCells>')));
  assert.match(fusion.r.raison ?? "", /deux prix par poste/);
  const chf = await remplir(F(entete() + ligne(2, texte("E2", "CHF") + texte("F2", "CHF")) + poste(3)));
  assert.deepEqual(chf.r.mis.map((m) => m.case), ["E3"]);
});

test("M1 (rel6 t2) : l'empreinte est la même après un passage par jsonb (clés réordonnées)", async () => {
  const { postes, lecture } = await lire(await bordereauDEssai());
  const tri = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(tri) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).map((k) => [k, tri((v as Record<string, unknown>)[k])])) : v;
  const db = tri(JSON.parse(JSON.stringify({ postes, lecture }))) as { postes: EstimatePosition[]; lecture: typeof lecture };
  assert.equal(apercuBordereau(db.lecture, db.postes).empreinte, apercuBordereau(lecture, postes).empreinte);
});

test("S3 : la confirmation gardée ne vaut que pour ce chiffrage (sa lecture) et cet aperçu ; une feuille n'a qu'une réponse", async () => {
  const { avecReponse, confirmationLue, confirmationValable, feuillesSansReponse, PRIX_APRES_LE_OUI } = await import("./apercu");
  const data = F(entete() + poste(2));
  const { postes, lecture } = await lire(data);
  const apercu = apercuBordereau(lecture, postes);
  const c = avecReponse(null, apercu, lecture, { rang: 1, reponse: "oui", par: "u1", le: "2026-11-16T10:00:00.000Z" })!;
  assert.deepEqual(c.feuilles, [{ rang: 1, nom: "CFC 271", reponse: "oui", par: "u1", le: "2026-11-16T10:00:00.000Z" }]);
  assert.deepEqual(feuillesSansReponse(c, apercu, lecture), []);
  // Relue telle que la base la rend (jsonb) : la même.
  assert.deepEqual(confirmationLue(JSON.parse(JSON.stringify(c))), c);
  // Un nouveau chiffrage (une autre lecture du même fichier) : la confirmation ne vaut plus, rien n'est rempli.
  const refait = { ...lecture, lue_le: "2026-11-17T08:00:00.000Z" };
  assert.equal(confirmationValable(c, apercuBordereau(refait, postes), refait), false);
  assert.equal(remplirBordereau({ fichier: data, nom: "x.xlsx", postes, lecture: refait, confirmation: c }).raison, RAISONS.apercuChange);
  // Deux réponses pour la même feuille (« non » puis « oui ») : illisible.
  assert.equal(confirmationLue({ ...c, feuilles: [{ ...c.feuilles[0], reponse: "non" }, c.feuilles[0]] }), null);
  assert.equal(remplirBordereau({ fichier: data, nom: "x.xlsx", postes, lecture, confirmation: { ...c, feuilles: [{ ...c.feuilles[0], reponse: "non" }, c.feuilles[0]] } }).raison, RAISONS.apercuChange);
  // Une réponse remplacée : la dernière seulement.
  assert.deepEqual(avecReponse(c, apercu, lecture, { rang: 1, reponse: "non", par: "u2", le: "2026-11-16T11:00:00.000Z" })!.feuilles.map((f) => [f.reponse, f.par]), [["non", "u2"]]);
  // Les prix ne font pas partie de ce qui est confirmé : un prix changé après le oui part, et le compte rendu le liste.
  const changes = postes.map((p) => ({ ...p, unit_price: 9999, edited: true }));
  const r = remplirBordereau({ fichier: data, nom: "x.xlsx", postes: changes, lecture, confirmation: c });
  assert.deepEqual(r.mis.map((m) => [m.case, m.prix]), [["E2", 9999]]);
  assert.ok(apercuEnTexte(apercu).includes(PRIX_APRES_LE_OUI));
});

test("M2 / M3 : un prix saisi à la main sur un poste sans unité est écrit et signalé ; chaque prix mis nomme son article", async () => {
  const { r } = await remplir(F(ligne(1, ["Pos.", "Désignation", "Quantité", "PU", "Montant"].map((c, i) => texte(`${String.fromCharCode(65 + i)}1`, c)).join("")) + ligne(2, texte("A2", "1.1") + texte("B2", "[Essai] Chape") + nombre("C2", 10)) + ligne(3, texte("A3", "1.2") + texte("B3", "[Essai] Plinthe") + nombre("C3", 4))), (p) =>
    p.row === 2 ? { unit_price: 12, edited: true, item_unit: null } : { unit_price: 8, confidence: "haute", item_unit: "m", item_label: "[Essai] Plinthe bois" },
  );
  assert.deepEqual(r.mis.map((m) => [m.case, m.prix, m.article, m.aVerifier]), [["D2", 12, null, "Prix saisi à la main : unité non contrôlée."]]);
  assert.match(r.vides[0].raison, /^Unité différente/);
  const { r: r2 } = await remplir(F(entete() + poste(2)), (p) => ({ unit_price: 10, confidence: "haute", item_unit: p.unit, item_label: "[Essai] Chape ciment" }));
  assert.deepEqual(r2.mis.map((m) => m.article), ["[Essai] Chape ciment"]);
});

test("M-4 (rel7 t1, C) : une ligne de numéros de colonne « 1 | 2 | 3 | 4 | 5 | 6 » sous l'en-tête n'est pas un poste", async () => {
  const numeros = ligne(2, [1, 2, 3, 4, 5, 6].map((v, i) => nombre(`${String.fromCharCode(65 + i)}2`, v)).join(""));
  const lu = await lireBordereau(F(entete(1) + numeros + poste(3) + poste(4)), "x.xlsx");
  assert.deepEqual(lu.positions.map((p) => p.row), [3, 4]);
  assert.deepEqual(lu.lecture.nonLus, []);
});

test("S-a (rel7 t3, N et N2) : « Fourniture | Pose » sous l'en-tête (texte sous la quantité, ou une ligne plus bas), montant =C*(E+F) → la feuille n'est pas remplie", async () => {
  const H = ligne(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "", "Montant"].map((c, i) => (c ? texte(`${String.fromCharCode(65 + i)}1`, c) : "")).join(""));
  const postes = (de: number) => [0, 1, 2, 3].map((k) => posteF(de + k, formule(`G${de + k}`, `C${de + k}*(E${de + k}+F${de + k})`))).join("");
  const n = await remplir(F(H + ligne(2, texte("C2", "(nombre)") + texte("E2", "Fourniture") + texte("F2", "Pose")) + postes(3)));
  const n2 = await remplir(F(H + ligne(3, texte("E3", "Fourniture") + texte("F3", "Pose")) + postes(4)));
  for (const { r } of [n, n2]) {
    assert.equal(r.fichier, null);
    assert.match(r.raison ?? "", /deux prix par poste/);
  }
  // Sans sous-ligne du tout, la formule seule suffit : elle cite le prix et une autre case de la ligne.
  const seule = await remplir(F(H + postes(2)));
  assert.match(seule.r.raison ?? "", /le montant se calcule aussi avec d'autres cases de la ligne \(ligne 2 : « =C2\*\(E2\+F2\) »\)/);
  // Une sous-ligne de monnaie (« HT », « CHF/u ») n'en est pas un.
  const ht = await remplir(F(entete() + ligne(2, texte("E2", "HT") + texte("F2", "CHF/u")) + posteF(3, formule("F3", "C3*E3"))));
  assert.deepEqual(ht.r.mis.map((m) => m.case), ["E3"]);
});

test("S-c : un prix saisi repris d'un chiffrage précédent est écrit et sort dans « à vérifier »", async () => {
  const { r } = await remplir(F(entete() + poste(2)), (p) => ({ unit_price: 41, edited: true, prix_repris: true, item_unit: p.unit }));
  assert.deepEqual(r.mis.map((m) => [m.case, m.prix, m.aVerifier]), [["E2", 41, "Repris d'un chiffrage précédent."]]);
  // M3 : repris pour une autre quantité, c'est dit.
  const autre = await remplir(F(entete() + poste(2)), (p) => ({ unit_price: 41, edited: true, prix_repris: true, quantite_avant: 1, item_unit: p.unit }));
  assert.deepEqual(autre.r.mis.map((m) => m.aVerifier), ["Repris d'un chiffrage précédent (quantité : 1 → 3)."]);
});

test("M3 : un prix retapé par le patron n'est plus « repris » ; un prix laissé tel quel le reste", async () => {
  const { applyPrices } = await import("./positions");
  const repris = { row: 2, feuille: "CFC 271", position: "1.1", designation: "[Essai] Chape", context: null, quantity: 3, unit: "m2", matched_item_id: null, item_label: null, unit_price: 41, total: 123, confidence: null, note: null, edited: true, prix_repris: true, quantite_avant: 1 } as EstimatePosition;
  const [retape] = applyPrices([repris], new Map([[0, 45]])).positions;
  assert.deepEqual([retape.unit_price, retape.edited, retape.prix_repris, retape.quantite_avant], [45, true, undefined, undefined]);
  const [garde] = applyPrices([repris], new Map([[0, 41]])).positions;
  assert.deepEqual([garde.prix_repris, garde.quantite_avant], [true, 1]);
});

test("N2 : une sous-ligne d'en-tête séparée par une ligne vide est dite à son vrai numéro de ligne", async () => {
  const h = ligne(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire"].map((c, i) => texte(`${String.fromCharCode(65 + i)}1`, c)).join("") + `<c r="F1"/>` + texte("G1", "Montant")) + ligne(3, texte("E3", "Fourniture") + texte("F3", "Pose"));
  let rows = h;
  for (let r = 4; r <= 6; r++) rows += posteF(r, formule(`G${r}`, `C${r}*(E${r}+F${r})`));
  const { apercu } = await remplir(F(feuilleXml(rows, '<mergeCells count="1"><mergeCell ref="E1:F1"/></mergeCells>')));
  assert.equal(apercu.feuilles[0].ligneSousLigne, 3);
  assert.match(apercuEnTexte(apercu), /Sous l'en-tête, ligne 3 : E « Fourniture » · F « Pose »/);
});

test("M4 : une colonne « Pose » ou « MO » juste après le prix : une alerte dans l'aperçu, le oui reste possible", async () => {
  for (const [prix, seconde, total] of [
    ["Prix unitaire", "Pose", "Montant"],
    ["P.U.", "MO", "Total"],
  ]) {
    let rows = H(1, ["Pos.", "Désignation", "Quantité", "Unité", prix, seconde, total]);
    for (let r = 2; r <= 4; r++) rows += posteF(r, formule(`G${r}`, `C${r}*E${r}`));
    const { apercu, r } = await remplir(F(rows));
    const f = apercu.feuilles[0];
    assert.equal(f.prix?.lettre, "E", prix);
    assert.ok(f.remplissable, `${prix} | ${seconde} : le oui reste possible`);
    assert.ok(f.douteux.includes(`une colonne « ${seconde} » suit le prix : vérifiez qu'il n'y a pas deux prix par poste.`), JSON.stringify(f.douteux));
    assert.deepEqual(r.mis.map((m) => m.case), ["E2", "E3", "E4"]);
  }
  // Sans colonne « Pose » : aucune alerte.
  let rows = H(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montant"]);
  for (let r = 2; r <= 3; r++) rows += posteF(r, formule(`F${r}`, `C${r}*E${r}`));
  const sans = await remplir(F(rows));
  assert.ok(!sans.apercu.feuilles[0].douteux.some((d) => /suit le prix/.test(d)));
});

test("M-5 : l'alerte « Pose / MO » regarde aussi la sous-ligne d'en-tête (au-dessus du prix ou de la colonne suivante)", async () => {
  let rows = H(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Remarque", "Montant"]);
  for (let r = 2; r <= 3; r++) rows += posteF(r, formule(`G${r}`, `C${r}*E${r}`));
  const { postes, lecture } = await lire(F(rows));
  assert.ok(!apercuBordereau(lecture, postes).feuilles[0].douteux.some((d) => /deux prix par poste/.test(d)), "« Remarque » : rien");
  // Une sous-ligne « Pose » lue sous l'en-tête (une lecture qui l'a gardée sans refuser la feuille) : l'alerte le dit.
  for (const [lettre, mot] of [["F", "Pose"], ["E", "MO"]] as const) {
    const avec = structuredClone(lecture);
    avec.feuilles[0].entete = { ...avec.feuilles[0].entete!, sousLigne: [{ lettre, entete: mot }], ligneSousLigne: 2 };
    const f = apercuBordereau(avec, postes).feuilles[0];
    assert.ok(f.douteux.includes(`la sous-ligne d'en-tête dit « ${mot} » au-dessus du prix : vérifiez qu'il n'y a pas deux prix par poste.`), JSON.stringify(f.douteux));
  }
});

test("point 12 : un prix tapé par le patron sur un poste dont l'unité est lue est son prix : pas d'alerte ; seulement sans unité lue, ou une unité inconnue", async () => {
  let rows = entete();
  for (let r = 2; r <= 5; r++) rows += ligne(r, texte(`A${r}`, `1.${r}`) + texte(`B${r}`, `[Essai] Poste ${r}`) + nombre(`C${r}`, 3) + texte(`D${r}`, r === 5 ? "zorg" : "m2"));
  // Quatre prix saisis à la main : l'article de la bibliothèque n'a pas d'unité, ou une autre (le patron a vu l'unité du bordereau).
  const { r } = await remplir(F(rows), (p) => ({ unit_price: 20 + p.row, edited: true, item_unit: p.row === 3 ? "m" : null }));
  assert.deepEqual(
    r.mis.map((m) => [m.case, m.aVerifier]),
    [
      ["E2", null],
      ["E3", null],
      ["E4", null],
      ["E5", "Prix saisi à la main : unité non contrôlée."],
    ],
  );
  assert.match(r.resume, /1 à vérifier/);
});

/** Le classeur N2 du relecteur (relecture 10) : « Fourniture | Pose » cinq lignes sous l'en-tête, montant vide, 30 postes, une
 *  ligne masquée, deux feuilles. */
function classeurN2() {
  const P = (r: number) => ligne(r, texte(`A${r}`, `2.${r}`) + texte(`B${r}`, `[Essai] Poste ${r}`) + nombre(`C${r}`, 2) + texte(`D${r}`, "m2"));
  const h = ligne(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "", "Montant"].map((c, i) => (c ? texte(`${String.fromCharCode(65 + i)}1`, c) : "")).join(""));
  let rows = h + ligne(2, texte("B2", "[Essai] Chapitre 1 Maçonnerie"));
  for (let r = 3; r <= 5; r++) rows += P(r);
  rows += ligne(6, texte("E6", "Fourniture") + texte("F6", "Pose"));
  rows += ligne(7, texte("B7", "[Essai] Chapitre 2 Carrelage"));
  for (let r = 8; r <= 36; r++) rows += r === 20 ? ligne(r, texte(`A${r}`, `2.${r}`) + texte(`B${r}`, `[Essai] Poste ${r}`) + nombre(`C${r}`, 2) + texte(`D${r}`, "m2"), ' hidden="1"') : P(r);
  let b = entete(1);
  for (let r = 2; r <= 4; r++) b += posteF(r, formule(`F${r}`, `C${r}*E${r}`));
  return classeurXml([
    { nom: "Lot 1", fichier: "sheet1.xml", xml: feuilleXml(rows) },
    { nom: "Lot 2", fichier: "sheet2.xml", xml: feuilleXml(b) },
  ]);
}

test("S5 (classeur N2) : « Fourniture | Pose » loin sous l'en-tête : alerte, ligne montrée et dans l'empreinte ; rien n'est rempli sans un oui donné en la voyant", async () => {
  const data = classeurN2();
  const { postes, lecture } = await lire(data);
  const apercu = apercuBordereau(lecture, postes);
  const f = apercu.feuilles[0];
  assert.deepEqual(f.lignesDeuxPrix, [{ ligne: 6, textes: [{ lettre: "E", entete: "Fourniture" }, { lettre: "F", entete: "Pose" }] }]);
  assert.ok(f.douteux.includes("la ligne 6 dit « Fourniture » · « Pose » au-dessus de la colonne du prix : vérifiez qu'il n'y a pas deux prix par poste avant de répondre oui."), JSON.stringify(f.douteux));
  assert.match(apercuEnTexte(apercu), /Plus bas, ligne 6 : E « Fourniture » · F « Pose »/);
  assert.equal(apercu.feuilles[1].lignesDeuxPrix.length, 0, "Lot 2 : rien");
  // Un oui donné sur un aperçu qui ne montrait pas la ligne (même lecture, sans elle) ne vaut pas : rien n'est rempli.
  const sansLaLigne = structuredClone(lecture);
  delete sansLaLigne.feuilles[0].lignesDeuxPrix;
  const ancien = apercuBordereau(sansLaLigne, postes);
  assert.notEqual(ancien.empreinte, apercu.empreinte, "la ligne entre dans l'empreinte");
  const refuse = remplirBordereau({ fichier: data, nom: "serie.xlsx", postes, lecture, confirmation: confirmerTout(ancien, lecture) });
  assert.deepEqual([refuse.fichier, refuse.raison], [null, RAISONS.apercuChange]);
  // Le oui donné en la voyant : la feuille est remplie ; le non : rien sur elle.
  const oui = remplirBordereau({ fichier: data, nom: "serie.xlsx", postes, lecture, confirmation: confirmerTout(apercu, lecture) });
  assert.ok(oui.fichier && oui.mis.some((m) => m.feuille === "Lot 1"));
  const non = remplirBordereau({ fichier: data, nom: "serie.xlsx", postes, lecture, confirmation: confirmerTout(apercu, lecture, (r) => (r === 1 ? "non" : "oui")) });
  assert.deepEqual([...new Set(non.mis.map((m) => m.feuille))], ["Lot 2"]);
});

test("M4 : « Fourniture | Pose » plus bas, dans ses formes courantes : alerte ; une désignation ordinaire ou une phrase : pas d'alerte", async () => {
  const { ditUnSecondPrix, lettresFourniturePose } = await import("./positions");
  for (const t of ["Prix fourniture", "PU pose", "Fourn.", "Fourniture HT", "Pose HT", "Mat.", "MO", "M.O.", "Main-d'œuvre", "main d’oeuvre", "Fournitures"]) assert.ok(ditUnSecondPrix(t), t);
  for (const t of ["Pose de carrelage collé sur chape ciment, joints compris", "Prix unitaire", "Montant", "Total HT", "Rabais", "Imposé", "Posé selon plan n° 12 du dossier d'appel d'offres", "", null]) assert.ok(!ditUnSecondPrix(t), String(t));
  assert.ok(lettresFourniturePose("F", "P") && lettresFourniturePose("f.", "p."));
  assert.ok(!lettresFourniturePose("F", "") && !lettresFourniturePose("P", "F"));
  // Dans une feuille : chaque forme, une ligne qui n'est pas un poste, entre l'en-tête et le dernier poste.
  const feuille = (sous: string) => {
    let rows = entete() + ligne(2, texte("B2", "[Essai] Chapitre 1")) + poste(3) + poste(4) + ligne(5, sous);
    for (let r = 6; r <= 9; r++) rows += poste(r);
    return F(rows);
  };
  for (const [nom, sous] of [
    ["Prix fourniture | PU pose", texte("E5", "Prix fourniture") + texte("F5", "PU pose")],
    ["Fourn. | Pose", texte("E5", "Fourn.") + texte("F5", "Pose")],
    ["Fourniture HT | Pose HT", texte("E5", "Fourniture HT") + texte("F5", "Pose HT")],
    ["F | P", texte("E5", "F") + texte("F5", "P")],
  ] as const) {
    const { postes, lecture } = await lire(feuille(sous));
    assert.deepEqual(apercuBordereau(lecture, postes).feuilles[0].lignesDeuxPrix.map((l) => l.ligne), [5], nom);
  }
  for (const [nom, sous] of [
    // Une désignation ordinaire dans la colonne des désignations : jamais.
    ["« Pose de carrelage » en désignation", texte("B5", "[Essai] Pose de carrelage collé, joints compris")],
    ["« Pose » seul en désignation", texte("B5", "Pose")],
    // Une phrase dans la colonne du prix (une remarque), « F » seul : non plus.
    ["une phrase dans la colonne du prix", texte("E5", "Pose et fourniture selon descriptif général du lot")],
    ["« F » seul", texte("E5", "F")],
  ] as const) {
    const { postes, lecture } = await lire(feuille(sous));
    assert.deepEqual(apercuBordereau(lecture, postes).feuilles[0].lignesDeuxPrix, [], nom);
  }
});

test("M8 : les alertes « deux prix par poste » ont leur champ par feuille (aussi dans douteux, même ordre) ; l'empreinte n'en dépend pas", async () => {
  const { createHash } = await import("node:crypto");
  const { jsonCanonique } = await import("./apercu");
  const { postes, lecture } = await lire(classeurN2());
  const a = apercuBordereau(lecture, postes);
  const f = a.feuilles[0];
  assert.deepEqual(f.alertesDeuxPrix, ["la ligne 6 dit « Fourniture » · « Pose » au-dessus de la colonne du prix : vérifiez qu'il n'y a pas deux prix par poste avant de répondre oui."]);
  assert.deepEqual(f.douteux.slice(-f.alertesDeuxPrix.length), f.alertesDeuxPrix, "toujours dans douteux, à la fin, dans le même ordre");
  assert.deepEqual(a.feuilles[1].alertesDeuxPrix, []);
  // L'empreinte : celle de l'aperçu sans ce champ (il ne dit rien de plus que douteux) — la même qu'avant son ajout.
  const { empreinte, ...sans } = a;
  const sansChamp = { ...sans, feuilles: sans.feuilles.map((x) => Object.fromEntries(Object.entries(x).filter(([k]) => k !== "alertesDeuxPrix"))) };
  assert.equal(empreinte, createHash("sha256").update(jsonCanonique(sansChamp)).digest("hex"));
  // La colonne « Pose » juste après le prix : son alerte y est aussi.
  let rows = H(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Pose", "Montant"]);
  for (let r = 2; r <= 3; r++) rows += posteF(r, formule(`G${r}`, `C${r}*E${r}`));
  const pose = await lire(F(rows));
  assert.deepEqual(apercuBordereau(pose.lecture, pose.postes).feuilles[0].alertesDeuxPrix, ["une colonne « Pose » suit le prix : vérifiez qu'il n'y a pas deux prix par poste."]);
});

test("point 2 (M4 rejoué) : montage, livraison, material, lieferung, arbeit, lohn, M.-O. alertent ; « Fourniture et pose », « posée », « comprise », « y.c. » non", async () => {
  const { ditUnSecondPrix } = await import("./positions");
  for (const t of ["Montage", "Livraison", "Material", "Materialpreis", "Lieferung", "Arbeit", "Lohn", "M.-O.", "Prix unitaire de fourniture CHF", "PU pose", "Pose HT", "Poses"]) assert.ok(ditUnSecondPrix(t), t);
  for (const t of ["Fourniture et pose", "Fourniture posée", "Pose comprise", "y.c. pose", "Fourniture + pose", "Material und Montage", "Fourniture, pose comprise", "Einheitspreis", "Gesamtpreis"]) assert.ok(!ditUnSecondPrix(t), t);
  // L'en-tête : « Prix unitaire | Montage | Montant », « Einheitspreis | Montage | Gesamtpreis ».
  for (const cols of [
    ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montage", "Montant"],
    ["Pos.", "Bezeichnung", "Menge", "Einheit", "Einheitspreis", "Montage", "Gesamtpreis"],
  ]) {
    let rows = H(1, cols);
    for (let r = 2; r <= 3; r++) rows += posteF(r, formule(`G${r}`, `C${r}*E${r}`));
    const { postes, lecture } = await lire(F(rows));
    const f = apercuBordereau(lecture, postes).feuilles[0];
    assert.equal(f.prix?.lettre, "E", cols.join(" | "));
    assert.deepEqual(f.alertesDeuxPrix, ["une colonne « Montage » suit le prix : vérifiez qu'il n'y a pas deux prix par poste."], cols.join(" | "));
  }
  // Une ligne plus bas : « Livraison | Montage », « Material | Montage » ; « Fourniture et pose » (un seul prix) : rien.
  const feuille = (sous: string) => {
    let rows = entete() + ligne(2, texte("B2", "[Essai] Chapitre 1")) + poste(3) + poste(4) + ligne(5, sous);
    for (let r = 6; r <= 9; r++) rows += poste(r);
    return F(rows);
  };
  for (const [sous, attendu] of [
    [texte("E5", "Livraison") + texte("F5", "Montage"), [5]],
    [texte("E5", "Material") + texte("F5", "Montage"), [5]],
    [texte("E5", "Prix unitaire de fourniture CHF"), [5]],
    [texte("E5", "Fourniture et pose"), []],
  ] as const) {
    const { postes, lecture } = await lire(feuille(sous));
    assert.deepEqual(apercuBordereau(lecture, postes).feuilles[0].lignesDeuxPrix.map((l) => l.ligne), attendu, sous);
  }
});

test("tour 13, 4 : un seul compte par feuille — recevront + resterontVides + dejaRemplies = postes lus ; la ligne masquée à part (classeur N2)", async () => {
  const { previsionDe } = await import("./apercu");
  const data = classeurN2();
  const { postes, lecture } = await lire(data, (p) => (p.row === 3 || p.row === 4 ? { unit_price: 50, edited: true, item_unit: p.unit } : { unit_price: null, item_unit: p.unit }));
  const apercu = apercuBordereau(lecture, postes);
  const blanc = remplirBordereau({ fichier: data, nom: "serie.xlsx", postes, lecture, confirmation: null, aBlanc: true });
  const [lot1, lot2] = previsionDe(apercu, blanc).feuilles;
  assert.equal(apercu.feuilles[0].postes, 31, "31 postes lus (la ligne 20, masquée, n'en est pas un)");
  assert.deepEqual([lot1.recevront, lot1.resterontVides, lot1.dejaRemplies, lot1.nonLues], [2, 29, 0, 1]);
  assert.equal(lot1.recevront + lot1.resterontVides + lot1.dejaRemplies, apercu.feuilles[0].postes);
  assert.equal(lot2.recevront + lot2.resterontVides + lot2.dejaRemplies, apercu.feuilles[1].postes);
  // Le compte rendu dit le même nombre de cases laissées vides que les postes sans prix (32 sur les deux feuilles), la ligne
  // masquée à part.
  const vrai = remplirBordereau({ fichier: data, nom: "serie.xlsx", postes, lecture, confirmation: confirmerTout(apercu, lecture) });
  const sansPrix = postes.filter((p) => p.unit_price === null).length;
  assert.equal(vrai.vides.filter((v) => !v.nonLue).length, sansPrix);
  assert.match(vrai.resume, new RegExp(`^${postes.length - sansPrix} prix mis, ${sansPrix} cases laissées vides, 1 ligne non lue comme un poste`));
});
