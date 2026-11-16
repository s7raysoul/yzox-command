import assert from "node:assert/strict";
import { test } from "node:test";
import { PHRASE_COLONNE_A_UNITES, PHRASE_FEUILLE_REFUSEE, apercuBordereau, previsionDe } from "./apercu";
import { classeurXml, confirmerTout, entete, feuilleXml, ligne, nombre, texte } from "./bordereau-essai";
import { lireBordereau } from "./lecture";
import type { EstimatePosition } from "./positions";
import { remplirBordereau } from "./remplir";

// S-2 (relecture du 16.11.2026, quatrième) : ce que l'aperçu annonce (« Voici où iront vos prix ») est exactement ce que le
// remplissage écrit, pour chaque combinaison de réponses. Les essais du relecteur (rel9/cmp : rel5 à rel8, non) repris en
// tests. Classeurs fabriqués, textes « [Essai] », prix inventés ; aucune base, aucun appel à l'IA.

type Reponse = "oui" | "non";
const F = (xml: string, nom = "CFC 281") => classeurXml([{ nom, fichier: "sheet1.xml", xml }]);
const P = (r: number, plus: string, des = `[Essai] Poste ${r}`, q = 3, u = "m2") => ligne(r, texte(`A${r}`, `1.${r}`) + texte(`B${r}`, des) + nombre(`C${r}`, q) + texte(`D${r}`, u) + plus);
const f = (r: string, s: string) => `<c r="${r}"><f>${s}</f></c>`;
// Les prix de l'essai du relecteur : sans prix, rapprochement peu sûr, autre unité, ou un prix ordinaire.
const varie = (p: EstimatePosition): Partial<EstimatePosition> =>
  p.row % 4 === 0
    ? { unit_price: null, confidence: "haute", item_unit: p.unit }
    : p.row % 5 === 0
      ? { unit_price: 12.5, confidence: "faible", item_unit: p.unit }
      : p.row % 7 === 0
        ? { unit_price: 8, confidence: "haute", item_unit: "kg" }
        : { unit_price: 10 + p.row / 100, confidence: "haute", item_unit: p.unit };

/** La prévision, avec ces réponses déjà données, contre le vrai remplissage avec les mêmes réponses (« oui » pour les autres). */
async function comparer(fichier: Uint8Array, reponses: (rang: number) => Reponse | null = () => null, prix = varie) {
  const lu = await lireBordereau(fichier, "x.xlsx");
  const postes = lu.positions.map((p) => ({ ...p, ...prix(p) }));
  const apercu = apercuBordereau(lu.lecture, postes);
  // Les réponses déjà données (une partie seulement, peut-être) : la prévision les suit.
  const donnees = confirmerTout(apercu, lu.lecture, (r) => reponses(r) ?? "oui");
  const partielles = { ...donnees, feuilles: donnees.feuilles.filter((x) => reponses(x.rang) !== null) };
  const blanc = remplirBordereau({ fichier, nom: "x.xlsx", postes, lecture: lu.lecture, confirmation: partielles, aBlanc: true });
  const prevision = previsionDe(apercu, blanc, partielles.feuilles);
  // Le vrai remplissage : les mêmes réponses, « oui » pour les feuilles encore sans réponse.
  const vrai = remplirBordereau({ fichier, nom: "x.xlsx", postes, lecture: lu.lecture, confirmation: donnees });
  const k = (l: readonly object[]) => JSON.stringify(l.map((m) => { const x = m as Record<string, unknown>; return [x.feuille, x.case, x.prix ?? null, x.raison ?? null, x.aVerifier ?? null]; }));
  assert.equal(k(blanc.mis), k(vrai.mis), "les mêmes prix écrits");
  assert.equal(k(blanc.vides), k(vrai.vides), "les mêmes cases laissées vides, avec la même raison");
  assert.equal(k(blanc.dejaRemplies), k(vrai.dejaRemplies), "les mêmes cases déjà remplies");
  assert.equal(prevision.raison, vrai.fichier ? null : vrai.raison, "la même raison pour tout le fichier");
  for (const fe of prevision.feuilles) {
    const ecrits = vrai.mis.filter((m) => m.feuille === fe.nom);
    assert.equal(fe.recevront, ecrits.length, `${fe.nom} : recevront`);
    for (const c of Object.values(fe.cases)) {
      const m = ecrits.find((x) => x.case === c.case);
      if ("prix" in c) assert.equal(m?.prix, c.prix, `${fe.nom}!${c.case} : prix annoncé`);
      else assert.equal(m, undefined, `${fe.nom}!${c.case} : annoncée vide, rien n'y est écrit`);
    }
  }
  return { prevision, vrai, apercu };
}

/** Deux feuilles : CFC 211 ordinaire, CFC 281 avec « m2 » dans la colonne du prix (l'essai « non » du relecteur). */
function deuxFeuilles() {
  let a = entete(1);
  for (let r = 2; r <= 5; r++) a += P(r, f(`F${r}`, `C${r}*E${r}`));
  let b = entete(1);
  for (let r = 2; r <= 5; r++) b += P(r, (r === 3 ? texte(`E${r}`, "m2") : "") + f(`F${r}`, `C${r}*E${r}`));
  return classeurXml([
    { nom: "CFC 211", fichier: "sheet1.xml", xml: feuilleXml(a) },
    { nom: "CFC 281", fichier: "sheet2.xml", xml: feuilleXml(b) },
  ]);
}
const dix = () => ({ unit_price: 10, confidence: "haute" as const });

test("S-2 : une colonne pleine d'unités sur une feuille n'empêche pas l'autre ; la prévision le dit feuille par feuille", async () => {
  const fichier = deuxFeuilles();
  const { prevision, vrai } = await comparer(fichier, () => null, (p) => ({ ...dix(), item_unit: p.unit }));
  assert.equal(prevision.raison, null, "plus de « rien n'est rempli » pour tout le fichier");
  assert.deepEqual(prevision.feuilles.map((x) => [x.nom, x.recevront, x.phrase]), [
    ["CFC 211", 4, null],
    ["CFC 281", 0, PHRASE_COLONNE_A_UNITES],
  ]);
  assert.deepEqual(vrai.mis.map((m) => `${m.feuille}!${m.case}`), ["CFC 211!E2", "CFC 211!E3", "CFC 211!E4", "CFC 211!E5"]);
  assert.ok(vrai.feuilles.some((x) => /^Feuille « CFC 281 » : la colonne choisie pour le prix contient une unité \(« m2 », case E3\)/.test(x)));
});

test("S-2 : la prévision suit les réponses déjà données, pour chaque combinaison (oui, non, sans réponse)", async () => {
  const fichier = deuxFeuilles();
  const valeurs: (Reponse | null)[] = ["oui", "non", null];
  for (const a of valeurs)
    for (const b of valeurs) {
      const { prevision } = await comparer(fichier, (r) => (r === 1 ? a : b), (p) => ({ ...dix(), item_unit: p.unit }));
      const [f211, f281] = prevision.feuilles;
      assert.equal(f211.reponse, a);
      assert.equal(f211.phrase, a === "non" ? PHRASE_FEUILLE_REFUSEE : null, `CFC 211 ${a}`);
      assert.equal(f211.recevront, a === "non" ? 0 : 4);
      assert.equal(f281.phrase, b === "non" ? PHRASE_FEUILLE_REFUSEE : PHRASE_COLONNE_A_UNITES, `CFC 281 ${b}`);
      if (a === "non") assert.ok(Object.values(f211.cases).every((c) => "vide" in c), "une feuille refusée n'annonce aucun prix");
    }
  // Les deux feuilles sans prix possible : la raison du fichier, la même que le remplissage.
  const tout = await comparer(fichier, (r) => (r === 1 ? "non" : null), (p) => ({ ...dix(), item_unit: p.unit }));
  assert.match(tout.prevision.raison ?? "", /contient une unité \(« m2 », feuille « CFC 281 », case E3\)/);
});

test("S-2 : les essais du relecteur (rel5 à rel8) : la prévision annonce exactement ce que le remplissage écrit", async () => {
  const cas: [string, Uint8Array][] = [];
  // rel5 A : en-têtes répétés, colonnes décalées au chapitre 2 ; A2 : décalé d'une colonne ; D : sous-totaux avec quantité.
  const ch1 = entete(1) + ligne(2, texte("A2", "271.1") + texte("B2", "[Essai] Chape") + nombre("C2", 10) + texte("D2", "m2"));
  cas.push(["rel5 A", F(feuilleXml(ch1 + ligne(4, ["Pos.", "Désignation", "Quantité", "Unité", "Remarque", "Prix unitaire", "Montant"].map((c, i) => texte(`${String.fromCharCode(65 + i)}4`, c)).join("")) + ligne(5, texte("A5", "272.1") + texte("B5", "[Essai] Faïence") + nombre("C5", 20) + texte("D5", "m2"))), "CFC 271")]);
  cas.push(["rel5 A2", F(feuilleXml(ch1 + ligne(4, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Montant"].map((c, i) => texte(`${String.fromCharCode(66 + i)}4`, c)).join("")) + ligne(5, texte("B5", "272.1") + texte("C5", "[Essai] Faïence") + nombre("D5", 20) + texte("E5", "m2"))), "CFC 271")]);
  cas.push(["rel5 D", F(feuilleXml(entete() + ligne(2, texte("A2", "281.1") + texte("B2", "[Essai] Chape") + nombre("C2", 10) + texte("D2", "m2")) + ligne(3, texte("B3", "Sous-total chapitre 281") + nombre("C3", 1) + texte("D3", "fft")) + ligne(4, texte("B4", "Total intermédiaire") + nombre("C4", 1))))]);
  // rel6 T1 : colonne insérée sans en-tête à partir de la ligne 8 ; T2 : « Prix unitaire » fusionné sur Fourniture + Pose ; T3 : tirets, zéros.
  let t1 = entete(1);
  for (let r = 2; r <= 13; r++) t1 += P(r, r >= 8 ? f(`G${r}`, `C${r}*F${r}`) : f(`F${r}`, `C${r}*E${r}`), `[Essai] Poste ${r}`);
  cas.push(["rel6 T1", F(feuilleXml(t1))]);
  let t2 = ligne(1, ["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire"].map((c, i) => texte(`${String.fromCharCode(65 + i)}1`, c)).join("") + `<c r="F1"/>` + texte("G1", "Montant")) + ligne(2, texte("E2", "Fourniture") + texte("F2", "Pose"));
  for (let r = 3; r <= 6; r++) t2 += P(r, f(`G${r}`, `C${r}*(E${r}+F${r})`));
  cas.push(["rel6 T2", F(feuilleXml(t2, '<mergeCells count="1"><mergeCell ref="E1:F1"/></mergeCells>'))]);
  let t3 = entete(1);
  for (let r = 2; r <= 6; r++) t3 += P(r, texte(`E${r}`, "–"));
  cas.push(["rel6 T3 tirets", F(feuilleXml(t3))]);
  let t3b = entete(1);
  for (let r = 2; r <= 6; r++) t3b += P(r, nombre(`E${r}`, 0));
  cas.push(["rel6 T3b zéros", F(feuilleXml(t3b))]);
  // rel7 : formule partagée ; titre de chapitre fusionné ; texte dans la colonne du prix ; numéros de colonne ; montants 0 fixes ; « Prix » fusionné.
  let a = entete(1) + P(2, `<c r="F2"><f t="shared" ref="F2:F6" si="0">C2*E2</f></c>`);
  for (let r = 3; r <= 6; r++) a += P(r, `<c r="F${r}"><f t="shared" si="0"/></c>`);
  cas.push(["rel7 formule partagée", F(feuilleXml(a))]);
  let b = entete(1) + ligne(2, texte("A2", "[Essai] 211 Maçonnerie"));
  for (let r = 3; r <= 6; r++) b += P(r, f(`F${r}`, `C${r}*E${r}`));
  cas.push(["rel7 titre fusionné", F(feuilleXml(b, '<mergeCells count="1"><mergeCell ref="A2:F2"/></mergeCells>'))]);
  let b2 = entete(1) + ligne(2, texte("B2", "[Essai] Maçonnerie") + texte("E2", "Chapitre 211"));
  for (let r = 3; r <= 6; r++) b2 += P(r, f(`F${r}`, `C${r}*E${r}`));
  cas.push(["rel7 texte sous l'en-tête", F(feuilleXml(b2))]);
  let c = entete(1) + ligne(2, ["1", "2", "3", "4", "5", "6"].map((v, i) => nombre(`${String.fromCharCode(65 + i)}2`, Number(v))).join(""));
  for (let r = 3; r <= 6; r++) c += P(r, f(`F${r}`, `C${r}*E${r}`));
  cas.push(["rel7 numéros de colonne", F(feuilleXml(c))]);
  let d = entete(1);
  for (let r = 2; r <= 8; r++) d += P(r, r <= 3 ? nombre(`F${r}`, 0) : f(`F${r}`, `C${r}*E${r}`));
  cas.push(["rel7 montants 0 fixes", F(feuilleXml(d))]);
  let e = ligne(1, texte("A1", "Pos.") + texte("B1", "Désignation") + texte("C1", "Quantité") + texte("D1", "Unité") + texte("E1", "Prix") + `<c r="F1"/>`) + ligne(2, texte("E2", "unitaire") + texte("F2", "total"));
  for (let r = 3; r <= 6; r++) e += P(r, f(`F${r}`, `C${r}*E${r}`));
  cas.push(["rel7 « Prix » fusionné", F(feuilleXml(e, '<mergeCells count="1"><mergeCell ref="E1:F1"/></mergeCells>'))]);
  let g = entete(1);
  for (let r = 2; r <= 13; r++) g += r < 8 ? P(r, "") : ligne(r, texte(`A${r}`, `2.${r}`) + texte(`B${r}`, `[Essai] Poste ${r}`) + nombre(`C${r}`, 3) + texte(`D${r}`, "m2"));
  cas.push(["rel7 sans montant", F(feuilleXml(g))]);
  // rel8 : « Pose » ou « MO » après le prix, sous-ligne plus bas, poste « 1 | 2 | 3 », rabais, titre dans la colonne du prix.
  const H7 = (cols: string[]) => entete(1, cols);
  let p1 = H7(["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Pose", "Montant"]);
  for (let r = 2; r <= 6; r++) p1 += P(r, "");
  cas.push(["rel8 PU | Pose | Montant vide", F(feuilleXml(p1))]);
  let p2 = H7(["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Pose", "Montant"]);
  for (let r = 2; r <= 6; r++) p2 += P(r, nombre(`G${r}`, 0));
  cas.push(["rel8 PU | Pose | Montant 0", F(feuilleXml(p2))]);
  let p3 = H7(["Pos.", "Désignation", "Quantité", "Unité", "P.U.", "MO", "Total"]);
  for (let r = 2; r <= 6; r++) p3 += P(r, f(`G${r}`, `C${r}*E${r}`));
  cas.push(["rel8 PU | MO | Total", F(feuilleXml(p3))]);
  let p4 = H7(["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "", "Montant"]) + ligne(5, texte("E5", "Fourniture") + texte("F5", "Pose"));
  for (let r = 6; r <= 9; r++) p4 += P(r, f(`G${r}`, `C${r}*(E${r}+F${r})`));
  cas.push(["rel8 sous-ligne plus bas", F(feuilleXml(p4))]);
  let p5 = entete(1) + ligne(2, nombre("A2", 1) + nombre("B2", 2) + nombre("C2", 3) + texte("D2", "m2"));
  for (let r = 3; r <= 5; r++) p5 += P(r, f(`F${r}`, `C${r}*E${r}`));
  cas.push(["rel8 poste 1 | 2 | 3", F(feuilleXml(p5))]);
  let p6 = H7(["Pos.", "Désignation", "Quantité", "Unité", "Prix unitaire", "Rabais", "Montant"]);
  for (let r = 2; r <= 5; r++) p6 += P(r, f(`G${r}`, `C${r}*E${r}*(1-F${r})`));
  cas.push(["rel8 rabais", F(feuilleXml(p6))]);
  let p7 = entete(1) + ligne(2, texte("E2", "Chapitre 211"));
  for (let r = 3; r <= 5; r++) p7 += P(r, f(`F${r}`, `C${r}*E${r}`));
  cas.push(["rel8 titre dans la colonne du prix", F(feuilleXml(p7))]);
  cas.push(["deux feuilles, une à unités", deuxFeuilles()]);

  for (const [nom, fichier] of cas) {
    // Toutes les combinaisons de réponses pour les feuilles qui en attendent une (au plus deux feuilles ici).
    const lu = await lireBordereau(fichier, "x.xlsx");
    const rangs = apercuBordereau(lu.lecture, lu.positions).feuilles.filter((x) => x.remplissable).map((x) => x.rang);
    const combinaisons: ((r: number) => Reponse | null)[] = [() => null];
    for (const premier of ["oui", "non"] as const) {
      for (const second of ["oui", "non", null] as const) combinaisons.push((r) => (r === rangs[0] ? premier : r === rangs[1] ? second : null));
    }
    for (const reponses of combinaisons) {
      try {
        await comparer(fichier, reponses);
      } catch (e) {
        (e as Error).message = `${nom} (${rangs.map((r) => reponses(r) ?? "—").join(", ")}) : ${(e as Error).message}`;
        throw e;
      }
    }
  }
  assert.equal(cas.length, 22);
});
