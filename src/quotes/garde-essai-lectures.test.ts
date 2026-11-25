import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { COLONNES_D_ESSAI_DU_DEVIS, DEVIS_D_ESSAI, refusEssaiDuDevis } from "./garde-envoi";

// La garde [Essai] d'un devis lit des colonnes que chaque lecture d'un départ doit relire : sinon un devis d'essai marqué
// seulement dans sa description ou ses remarques part quand même. Contrôle du texte des trois lectures, sans base.

const COLONNES = COLONNES_D_ESSAI_DU_DEVIS.split(",").map((c) => c.trim());

/** Le texte du premier `.select(…)` qui suit `debut` dans le fichier, la constante remplacée par ses colonnes. */
function colonnesLues(fichier: string, debut: string): string[] {
  const source = readFileSync(join(process.cwd(), fichier), "utf8");
  const i = source.indexOf(debut);
  assert.ok(i >= 0, `${debut} dans ${fichier}`);
  const j = source.indexOf(".select(", i);
  let profondeur = 0;
  let k = j + ".select".length;
  for (; k < source.length; k++) {
    if (source[k] === "(") profondeur++;
    if (source[k] === ")" && --profondeur === 0) break;
  }
  const texte = source
    .slice(j + ".select(".length, k)
    .replace(/\/\/[^\n]*/g, "")
    .replaceAll("${COLONNES_D_ESSAI_DU_DEVIS}", COLONNES_D_ESSAI_DU_DEVIS);
  // Les colonnes du devis lui-même, pas celles des tables jointes (« companies(…) »).
  let sansJointures = texte;
  while (/\([^()]*\)/.test(sansJointures)) sansJointures = sansJointures.replace(/\([^()]*\)/g, "");
  return sansJointures
    .replace(/[`"']/g, "")
    .split(",")
    .map((c) => c.trim())
    .filter(Boolean);
}

const LECTURES: [string, string][] = [
  ["src/app/api/devis/[quoteId]/load.ts", "export async function readQuoteDocument"],
  ["src/quotes/send.ts", "export async function markQuoteSent"],
  ["src/quotes/proposition-envoi.ts", "export async function proposerEnvoi"],
];

test("chaque lecture d'un départ relit toutes les colonnes de la garde d'essai", () => {
  for (const [fichier, debut] of LECTURES) {
    const lues = colonnesLues(fichier, debut);
    for (const c of COLONNES) assert.ok(lues.includes(c), `${fichier} (${debut}) : ${c} manque`);
  }
});

test("la garde d'essai refuse un devis marqué dans une seule de ses colonnes, description et remarques comprises", () => {
  assert.ok(COLONNES.includes("description") && COLONNES.includes("remarks"));
  for (const c of COLONNES) {
    const devis = c === "positions" ? { positions: [{ designation: "[Essai] Carrelage", quantity: 1, unit: "m2", unit_price: 1 }] } : { [c]: "[Essai] chantier" };
    assert.equal(refusEssaiDuDevis(devis), DEVIS_D_ESSAI, c);
  }
});
