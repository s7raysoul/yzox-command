import assert from "node:assert/strict";
import { test } from "node:test";
import type { readPlans } from "./read";
import { runQuote } from "./run";

// Lecture des plans joints à un devis existant : réponse enregistrée (aucun appel à l'IA), fausse base et faux stockage.

const C = "11111111-1111-4111-8111-111111111111";
const DOSSIER = `plans/${C}/22222222-2222-4222-8222-222222222222`;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]);
type Ligne = Record<string, unknown>;

function fausseBase(devis: Ligne, bibliotheque: Ligne[]) {
  const supprimes: string[] = [];
  const base = {
    supprimes,
    storage: {
      from: () => ({
        list: async () => ({ data: supprimes.length ? [] : [{ id: "f1", name: "01-plan.png", metadata: { size: PNG.length } }], error: null }),
        download: async () => ({ data: new Blob([PNG]), error: null }),
        remove: async (paths: string[]) => (supprimes.push(...paths), { data: null, error: null }),
      }),
    },
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const lignes = () => (table === "quotes" ? [devis] : table === "price_items" ? bibliotheque : []);
      const vises = () => lignes().filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        order: () => b,
        range: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        update: (v: Ligne) => ((valeurs = v), b),
        insert: () => assert.fail("aucune insertion"),
        maybeSingle: async () => ({ data: vises()[0] ? { ...vises()[0] } : null, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  };
  return base;
}

const poste = (designation: string) => ({ cfc: null, designation, quantity: 2, unit: "m", matched_item_id: null, item_label: null, unit_price: 10, total: 20, confidence: null, source: null, note: null, edited: true });

test("plans joints : les postes déjà là restent, les nouveaux s'ajoutent ; nouvelle version ; plans supprimés", async () => {
  const devis: Ligne = {
    id: "q1", status: "processing", description: "Faïence (Essai)", company_id: C, plans_folder: DOSSIER, version: 4, positions: [poste("Poste tapé (Essai)")], files: [{ name: "ancien.pdf" }],
    remarks: "Anciennes hypothèses (Essai)", discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null,
    companies: { name: "(Essai) SA", cfc_codes: ["282"], activity_description: null },
  };
  const base = fausseBase(devis, [{ id: "a1", company_id: C, cfc: "282", designation: "Faïence (Essai)", unit: "m2", unit_price: 50 }]);
  // Comme la vraie lecture : les plans sont parcourus un par un (ce qui les contrôle et les note), puis la réponse enregistrée.
  const lire = (async ({ plans }: { plans: AsyncIterable<unknown> }) => {
    for await (const plan of plans) void plan;
    return {
    positions: [{ ...poste("Faïence murale (Essai)"), unit_price: 50, total: 500, quantity: 10, unit: "m2", confidence: "haute" as const }],
    remarks: "Nouvelles hypothèses (Essai)",
    model: "enregistre",
    usage: { input: 1, output: 1 },
    plans: 1,
    libraryTruncated: false,
    };
  }) as unknown as typeof readPlans;
  await runQuote(base as never, { quoteId: "q1", ajout: true }, { lire });
  assert.equal(devis.status, "done");
  assert.deepEqual((devis.positions as { designation: string }[]).map((p) => p.designation), ["Poste tapé (Essai)", "Faïence murale (Essai)"]);
  assert.deepEqual([devis.version, devis.total, devis.remarks], [5, 520, "Anciennes hypothèses (Essai)\n\nNouvelles hypothèses (Essai)"]);
  assert.deepEqual((devis.files as { name: string }[]).map((f) => f.name), ["ancien.pdf", "01-plan.png"]);
  assert.deepEqual(base.supprimes, [`${DOSSIER}/01-plan.png`]);
});

test("plans joints : une lecture qui échoue laisse le devis prêt, avec l'erreur, ses postes intacts", async () => {
  const devis: Ligne = {
    id: "q1", status: "processing", description: "X (Essai)", company_id: C, plans_folder: DOSSIER, version: 4, positions: [poste("Poste tapé (Essai)")], files: [], remarks: null,
    companies: { name: "(Essai) SA", cfc_codes: [], activity_description: null },
  };
  const base = fausseBase(devis, [{ id: "a1", company_id: C, cfc: null, designation: "A", unit: null, unit_price: 1 }]);
  const lire = (async () => {
    throw new Error("Erreur du service d'IA (500) : réessayez.");
  }) as unknown as typeof readPlans;
  await assert.rejects(runQuote(base as never, { quoteId: "q1", ajout: true }, { lire }));
  assert.deepEqual([devis.status, devis.error, (devis.positions as unknown[]).length, devis.version], ["done", "Erreur du service d'IA (500) : réessayez.", 1, 4]);
});

test("première lecture des plans : la version change aussi à la fin (un écran ouvert pendant la lecture le saura)", async () => {
  const devis: Ligne = {
    id: "q1", status: "processing", description: "Faïence (Essai)", company_id: C, plans_folder: DOSSIER, version: 0, positions: [], files: [{ name: "01-plan.png" }],
    remarks: null, discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null,
    companies: { name: "(Essai) SA", cfc_codes: ["282"], activity_description: null },
  };
  const base = fausseBase(devis, [{ id: "a1", company_id: C, cfc: "282", designation: "Faïence (Essai)", unit: "m2", unit_price: 50 }]);
  const lire = (async ({ plans }: { plans: AsyncIterable<unknown> }) => {
    for await (const plan of plans) void plan;
    return { positions: [{ ...poste("Faïence murale (Essai)"), unit_price: 50, total: 500, quantity: 10, unit: "m2", confidence: "haute" as const }], remarks: null, model: "enregistre", usage: { input: 1, output: 1 }, plans: 1, libraryTruncated: false };
  }) as unknown as typeof readPlans;
  await runQuote(base as never, { quoteId: "q1" }, { lire });
  assert.deepEqual([devis.status, devis.version, (devis.positions as unknown[]).length], ["done", 1, 1]);
});

test("lecture arrêtée pendant que l'IA lit : la tâche n'écrit rien, même si une autre lecture a été relancée sur d'autres plans", async () => {
  const AUTRE = `plans/${C}/33333333-3333-4333-8333-333333333333`;
  const devis: Ligne = {
    id: "q1", status: "processing", description: "Faïence (Essai)", company_id: C, plans_folder: DOSSIER, version: 4, positions: [poste("Poste tapé (Essai)")], files: [],
    remarks: null, discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null,
    companies: { name: "(Essai) SA", cfc_codes: ["282"], activity_description: null },
  };
  const base = fausseBase(devis, [{ id: "a1", company_id: C, cfc: "282", designation: "Faïence (Essai)", unit: "m2", unit_price: 50 }]);
  // Pendant la lecture : « Arrêter la lecture », puis de nouveaux plans joints (autre dossier, de nouveau « en lecture »).
  const lire = (async ({ plans }: { plans: AsyncIterable<unknown> }) => {
    for await (const plan of plans) void plan;
    Object.assign(devis, { status: "processing", plans_folder: AUTRE, version: 5 });
    return { positions: [{ ...poste("Poste de l'ancienne lecture (Essai)") }], remarks: null, model: "enregistre", usage: { input: 1, output: 1 }, plans: 1, libraryTruncated: false };
  }) as unknown as typeof readPlans;
  const r = await runQuote(base as never, { quoteId: "q1", ajout: true }, { lire });
  assert.deepEqual(r, { skipped: "Devis supprimé pendant la lecture." });
  // Rien de l'ancienne lecture : les postes, la version et le dossier de la nouvelle lecture restent.
  assert.deepEqual([(devis.positions as { designation: string }[]).map((p) => p.designation), devis.version, devis.plans_folder, devis.status], [["Poste tapé (Essai)"], 5, AUTRE, "processing"]);
});
