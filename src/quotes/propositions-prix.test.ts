import assert from "node:assert/strict";
import { test } from "node:test";
import { meilleursPrix, type PrixPropose } from "./propositions-prix";

const article = (id: string, designation: string, cfc: string | null = null): PrixPropose => ({ id, cfc, designation, unit: "m2", unitPrice: 10 });
const items = [
  article("1", "Pose de faïence murale, format moyen", "282.4"),
  article("2", "Faïence murale fournie et posée", "282.4"),
  article("3", "Carrelage extérieur en grès cérame", "281.6"),
  article("4", "Plinthe carrelée h env. 8 cm", "281.6"),
];

test("prix proposés : sans accents ni majuscules, tous les mots tapés, ceux qui commencent par le texte d'abord", () => {
  assert.deepEqual(meilleursPrix(items, "faience mur").map((p) => p.id), ["2", "1"]);
  assert.deepEqual(meilleursPrix(items, "GRES").map((p) => p.id), ["3"]);
  assert.deepEqual(meilleursPrix(items, "281.6").map((p) => p.id).sort(), ["3", "4"]);
  assert.deepEqual(meilleursPrix(items, "parquet"), []);
});

test("prix proposés : au moins 2 caractères, limite bornée", () => {
  assert.deepEqual(meilleursPrix(items, "f"), []);
  assert.equal(meilleursPrix(items, "e", 1).length, 0);
  assert.equal(meilleursPrix(items, "en", 1).length, 1);
  assert.equal(meilleursPrix(items, "en", 99).length, 4);
});

test("prix proposés : la bibliothèque est lue par pages, jamais écrite", async () => {
  const { lirePrixDeLEntreprise } = await import("./propositions-prix");
  const lignes = Array.from({ length: 1500 }, (_, i) => ({ id: `p${i}`, cfc: null, designation: `Article ${i}`, unit: "pce", unit_price: "12.5" }));
  const ecritures: string[] = [];
  const client = {
    from(table: string) {
      assert.equal(table, "price_items");
      let de = 0;
      let a = 0;
      const b = {
        select: () => b,
        eq: () => b,
        order: () => b,
        range: (x: number, y: number) => ((de = x), (a = y), b),
        insert: () => (ecritures.push("insert"), b),
        update: () => (ecritures.push("update"), b),
        delete: () => (ecritures.push("delete"), b),
        upsert: () => (ecritures.push("upsert"), b),
        then: (r: (x: unknown) => unknown) => Promise.resolve({ data: lignes.slice(de, a + 1), error: null }).then(r),
      };
      return b;
    },
  } as never;
  const lus = await lirePrixDeLEntreprise(client, "c1");
  assert.equal(lus.length, 1500);
  assert.deepEqual(lus[0], { id: "p0", cfc: null, designation: "Article 0", unit: "pce", unitPrice: 12.5 });
  assert.deepEqual(ecritures, []);
});
