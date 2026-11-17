import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// La bibliothèque de prix depuis un devis (décision du patron du 17.11.2026) : seul le geste « L'ajouter à ma bibliothèque »
// / « Mettre à jour le prix », confirmé, l'écrit ; jamais un enregistrement du devis. Contrôle sur le code (aucune base).

const ACTIONS = "src/app/(app)/(coque)/entreprises/[id]/devis/actions.ts";
const source = readFileSync(join(process.cwd(), ACTIONS), "utf8");

/** Corps d'une fonction exportée du fichier, jusqu'à la suivante. */
function corps(nom: string) {
  const debut = source.indexOf(`export async function ${nom}(`);
  assert.ok(debut >= 0, nom);
  const suite = source.indexOf("export async function ", debut + 1);
  return source.slice(debut, suite < 0 ? undefined : suite);
}

test("bibliothèque : seule savePriceToLibrary écrit price_items, et seulement avec confirme === true", () => {
  const actions = [...source.matchAll(/export async function (\w+)\(/g)].map((m) => m[1]);
  const quiTouchent = actions.filter((nom) => corps(nom).includes('from("price_items")'));
  assert.deepEqual(quiTouchent, ["savePriceToLibrary"]);
  const garde = corps("savePriceToLibrary");
  const confirmation = garde.indexOf("if (input?.confirme !== true)");
  assert.ok(confirmation > 0 && confirmation < garde.indexOf('from("price_items")'), "la confirmation vient avant toute lecture ou écriture");
  for (const nom of ["saveQuote", "duplicateQuote", "deleteQuote", "sendQuoteAction"]) assert.equal(corps(nom).includes("price_items"), false, nom);
});

test("bibliothèque : les actions v4 du devis ne l'écrivent jamais (proposerDesPrix la lit seulement)", () => {
  const v4 = readFileSync(join(process.cwd(), "src/app/(app)/_devis/actions.ts"), "utf8");
  const prix = readFileSync(join(process.cwd(), "src/quotes/propositions-prix.ts"), "utf8");
  for (const texte of [v4, prix]) assert.equal(/price_items"\)\s*\.(insert|update|upsert|delete)/.test(texte), false);
  assert.equal(v4.includes("price_items"), false);
});

test("bibliothèque : l'enregistrement du devis ne fait que lire les articles choisis", () => {
  const coeur = readFileSync(join(process.cwd(), "src/quotes/enregistrer.ts"), "utf8");
  assert.equal(/price_items"\)\s*\.(insert|update|upsert|delete)/.test(coeur), false);
  assert.match(coeur, /from\("price_items"\)\.select\("id, designation"\)/);
});
