import assert from "node:assert/strict";
import { test } from "node:test";
import { gesteDejaDefait } from "@/triage/gestes";
import { defaireDecisions } from "./reprise-serveur";

// Un refus accentué de la base arrive sans code (« Something went wrong », refus-de-la-base.md) : les deux endroits qui
// annonçaient un échec à tort relisent l'état (passage au navigateur, point 6). Faux client, aucune base.

type Ligne = Record<string, unknown>;
const P = "a1a2b3c4-0000-4000-8000-000000000001";
const G = "b1a2b3c4-0000-4000-8000-000000000001";
const brouille = { data: null, error: { message: "Something went wrong" } };

function fauxClient(tables: Record<string, Ligne[]>, rpc: unknown = brouille) {
  return {
    rpc: async () => rpc,
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const lignes = () => (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        or: (expr: string) => {
          const [a, z] = expr.split(",").map((m) => m.split(".eq."));
          filtres.push((l) => l[a[0]] === a[1] || l[z[0]] === z[1]);
          return b;
        },
        maybeSingle: async () => ({ data: lignes()[0] ?? null, error: null }),
        then: (r: (x: unknown) => unknown) => Promise.resolve({ data: null, count: lignes().length, error: null }).then(r),
      };
      return b;
    },
  } as never;
}

test("passage au navigateur, point 6 : « Remettre à trier » — rien à reprendre (déjà retrié) n'est plus compté comme une erreur", async () => {
  const origine = console.error;
  console.error = () => undefined;
  try {
    // Plus aucune décision (quelqu'un a retrié) : retrie, sans erreur.
    assert.deepEqual(await defaireDecisions(fauxClient({ project_company_triage: [], project_triage: [] }), P, null), { n: 0, erreur: false, retrie: true });
    assert.deepEqual(await defaireDecisions(fauxClient({ project_company_triage: [{ project_id: P, company_id: "cB" }] }), P, "cA"), { n: 0, erreur: false, retrie: true });
    // Une décision reste (un vrai refus) : toujours une erreur.
    assert.deepEqual(await defaireDecisions(fauxClient({ project_company_triage: [{ project_id: P, company_id: "cA" }] }), P, "cA"), { n: 0, erreur: true });
    assert.deepEqual(await defaireDecisions(fauxClient({ project_company_triage: [], project_triage: [{ project_id: P, decision: "garder" }] }), P, null), { n: 0, erreur: true });
  } finally {
    console.error = origine;
  }
});

test("passage au navigateur, point 6 : annuler un geste du tri — déjà défait se relit (aucune ligne à ce geste), jamais l'échec générique", async () => {
  assert.equal(await gesteDejaDefait(fauxClient({ project_company_triage: [] }), G), true);
  assert.equal(await gesteDejaDefait(fauxClient({ project_company_triage: [{ geste: "autre", liasse: G }] }), G), false, "par sa liasse");
  assert.equal(await gesteDejaDefait(fauxClient({ project_company_triage: [{ geste: G, liasse: null }] }), G), false);
  assert.equal(await gesteDejaDefait(fauxClient({ project_company_triage: [] }), "pas-un-uuid"), false);
  const { readFileSync } = await import("node:fs");
  const action = readFileSync("src/app/(app)/_decisions/gestes-actions.ts", "utf8");
  assert.ok(action.includes('const deja = r.code === "P0002" || (!r.code && (await gesteDejaDefait(supabase, undo.geste)));'));
  assert.ok(action.includes("return { error: deja ? DEJA_ANNULE : r.error };"));
});
