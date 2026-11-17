import assert from "node:assert/strict";
import { test } from "node:test";
import type { PriceItem } from "@/estimates/library";
import { lireQuestions, nettoyerTexteIA } from "./read";
import type { QuotePosition } from "./positions";

// Questions de l'IA par poste : réponses ENREGISTRÉES (aucun appel à l'IA), vérifiées à la réception.

const items = [
  { id: "a19", cfc: "281.6", designation: "Plinthe pose seule (Essai)", unit: "m", unit_price: 12 },
  { id: "a20", cfc: "281.6", designation: "Plinthe fournie et posée (Essai)", unit: "m", unit_price: 17.1 },
  { id: "a21", cfc: "281.6", designation: "Carrelage (Essai)", unit: "m2", unit_price: 103.6 },
] as unknown as PriceItem[];
const poste = (designation: string, unit: string): QuotePosition => ({ cfc: "281.6", designation, quantity: 8, unit, matched_item_id: null, item_label: null, unit_price: null, total: null, confidence: "faible", source: null, note: null });
const postes = [poste("Carrelage de balcon (Essai)", "m2"), poste("Plinthe (Essai)", "m")];
// Les postes proposés 1 et 3 ont été gardés aux rangs 0 et 1 (le 2e, hors du métier, écarté).
const rangs = new Map([[0, 0], [2, 1]]);

/** Réponse enregistrée de l'IA (forme de la consigne d'après) : questions. */
const ENREGISTREE = [
  { poste: 3, question: "Les plinthes font-elles tout le tour du balcon ?", choix: [{ libelle: "Oui, tout le tour", quantite: 12.4, item: "" }, { libelle: "Seulement le long de la façade", quantite: 8, item: "" }] },
  { poste: 1, question: "Le carrelage est-il fourni par vous ?", choix: [{ libelle: "Fourni et posé", quantite: 0, item: "P3" }, { libelle: "Pose seule", quantite: 0, item: "P1" }] },
  { poste: 2, question: "Poste écarté : ignorée", choix: [{ libelle: "a", quantite: 1, item: "" }, { libelle: "b", quantite: 2, item: "" }] },
];

test("questions de l'IA : une par poste gardé, choix lus (quantité, ou article de la bibliothèque à la bonne unité)", () => {
  const r = lireQuestions(ENREGISTREE, postes, rangs, items);
  assert.deepEqual(r[1].question, {
    texte: "Les plinthes font-elles tout le tour du balcon ?",
    choix: [{ libelle: "Oui, tout le tour", quantite: 12.4 }, { libelle: "Seulement le long de la façade", quantite: 8 }],
  });
  // Poste en m2 : l'article au m (P1) ne vaut pas pour lui ; il ne reste qu'un choix, la question est laissée.
  assert.equal(r[0].question, undefined);
  assert.equal(postes[1].question, undefined, "les postes reçus ne sont pas modifiés");
});

test("questions de l'IA : forme absente ou illisible, aucune question (le devis reste lisible avec ses remarques)", () => {
  for (const illisible of [undefined, null, "texte", [{ poste: "1" }], [{ poste: 1, question: "", choix: [] }], [{ poste: 9, question: "Q ?", choix: [] }]]) {
    assert.deepEqual(lireQuestions(illisible, postes, rangs, items), postes);
  }
});

test("restes techniques de l'IA nettoyés à la réception (« ```Wait``` », accents graves)", () => {
  assert.equal(nettoyerTexteIA("Vérifier nb d'étages, format et gamme. ```Wait```", 300), "Vérifier nb d'étages, format et gamme.");
  assert.equal(nettoyerTexteIA("Surface `66.75 m2`", 300), "Surface 66.75 m2");
});

test("répondre à une question : la quantité ou l'article du choix s'applique, la question disparaît ; un choix périmé est refusé", async () => {
  const { avecReponse } = await import("./postes");
  const avec = lireQuestions(
    [{ poste: 3, question: "Fournie ou pose seule ?", choix: [{ libelle: "Fournie et posée", quantite: 12.4, item: "P2" }, { libelle: "Pose seule", quantite: 0, item: "P1" }] }],
    postes,
    rangs,
    items,
  );
  const r = avecReponse(avec, 1, 0);
  assert.ok("positions" in r);
  assert.deepEqual(
    [r.positions[1].quantity, r.positions[1].matched_item_id, r.positions[1].unit_price, r.positions[1].total, r.positions[1].question, r.positions[1].edited],
    [12.4, "a20", 17.1, 212.04, undefined, true],
  );
  assert.deepEqual(avecReponse(avec, 1, 5), { error: "Cette question n'existe plus : rechargez la page." });
  assert.deepEqual(avecReponse(postes, 0, 0), { error: "Cette question n'existe plus : rechargez la page." });
});

test("répondre à une question : l'article s'applique au prix d'aujourd'hui de la bibliothèque ; disparu, la quantité reste et le prix est à donner", async () => {
  const { avecReponse, articleDeLaReponse } = await import("./postes");
  const avec = lireQuestions(
    [{ poste: 3, question: "Fournie ou pose seule ?", choix: [{ libelle: "Fournie et posée", quantite: 12.4, item: "P2" }, { libelle: "Pose seule", quantite: 0, item: "P1" }] }],
    postes,
    rangs,
    items,
  );
  // Prix changé dans la bibliothèque depuis la lecture des plans (17.10 → 19.50).
  const aujourdhui = avecReponse(avec, 1, 0, { id: "a20", designation: "Article (Essai), nouveau nom", unit_price: 19.5 });
  assert.ok("positions" in aujourdhui);
  assert.deepEqual([aujourdhui.positions[1].unit_price, aujourdhui.positions[1].total, aujourdhui.positions[1].item_label], [19.5, 241.8, "Article (Essai), nouveau nom"]);
  // Article retiré de la bibliothèque : quantité gardée, prix à donner, rien de rattaché, et le message le dit.
  const disparu = avecReponse(avec, 1, 0, null);
  assert.ok("positions" in disparu);
  assert.deepEqual([disparu.positions[1].quantity, disparu.positions[1].unit_price, disparu.positions[1].total, disparu.positions[1].matched_item_id], [12.4, null, null, null]);
  assert.match(disparu.message, /n'est plus dans la bibliothèque : donnez le prix/);
  // La relecture : la bibliothèque de l'entreprise du devis, lue seulement.
  const lus: string[] = [];
  const base = (article: Record<string, unknown> | null, erreur = false) =>
    ({
      from(table: string) {
        lus.push(table);
        const b = {
          select: () => b,
          eq: () => b,
          insert: () => assert.fail("aucune écriture"),
          update: () => assert.fail("aucune écriture"),
          maybeSingle: async () =>
            table === "quotes" ? { data: { company_id: "c1", positions: avec }, error: null } : erreur ? { data: null, error: { message: "coupé" } } : { data: article, error: null },
        };
        return b;
      },
    }) as never;
  assert.deepEqual(await articleDeLaReponse(base({ id: "a20", designation: "Article (Essai)", unit_price: "19.50" }), "q1", 1, 0), { id: "a20", designation: "Article (Essai)", unit_price: 19.5 });
  assert.equal(await articleDeLaReponse(base(null), "q1", 1, 0), null);
  assert.equal(await articleDeLaReponse(base(null, true), "q1", 1, 0), "illisible");
  assert.deepEqual([...new Set(lus)], ["quotes", "price_items"]);
});

test("après une réponse, l'explication de la quantité suit la réponse choisie ; la même quantité garde la sienne", async () => {
  const { avecReponse } = await import("./postes");
  const question = { texte: "Ouvertures déduites ?", choix: [{ libelle: "Oui, déduites (38.5 m2)", quantite: 38.5 }, { libelle: "Non", quantite: 42 }] };
  const p = { cfc: null, designation: "Crépi (Essai)", quantity: 42, unit: "m2", matched_item_id: null, item_label: null, unit_price: 30, total: 1260, confidence: "faible" as const, source: "Façade nord, ouvertures non déduites", note: null, question };
  const change = avecReponse([p], 0, 0);
  assert.ok("positions" in change);
  assert.deepEqual([change.positions[0].quantity, change.positions[0].source], [38.5, "Réponse choisie : Oui, déduites (38.5 m2)"]);
  const meme = avecReponse([p], 0, 1);
  assert.ok("positions" in meme);
  assert.deepEqual([meme.positions[0].quantity, meme.positions[0].source], [42, "Façade nord, ouvertures non déduites"]);
});
