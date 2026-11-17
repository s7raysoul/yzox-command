import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanupQuotes } from "./cleanup";

// Rattrapage des lectures interrompues : devis par devis, fausse base en mémoire (rien n'est écrit nulle part).

type Ligne = Record<string, unknown>;
function fausseBase(devis: Ligne[]) {
  const journal: string[] = [];
  const b0 = {
    journal,
    storage: { from: () => ({ list: async () => ({ data: [], error: null }), remove: async () => ({ data: null, error: null }) }) },
    from() {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        lt: () => b,
        not: () => b,
        update: (v: Ligne) => ((valeurs = v), b),
        then: (r: (x: unknown) => unknown) => {
          const vises = devis.filter((l) => filtres.every((f) => f(l)));
          if (valeurs) {
            // Comme la base : un devis signé ne change plus de statut (YZ010).
            if (vises.some((l) => l.accepted_at || l.casse) && "status" in valeurs) return Promise.resolve({ data: null, error: { code: "YZ010", message: "signé" } }).then(r);
            for (const l of vises) Object.assign(l, valeurs);
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(r);
        },
      };
      return b;
    },
  };
  return b0;
}

test("rattrapage : devis par devis ; un devis signé pendant la lecture est laissé, les autres sont rattrapés quand même", async () => {
  const devis: Ligne[] = [
    { id: "signe", company_id: "c1", status: "processing", version: 3, plans_folder: null, accepted_at: "2026-11-17T10:00:00Z" },
    { id: "nouveau", company_id: "c1", status: "processing", version: 0, plans_folder: null, accepted_at: null },
    { id: "ajout", company_id: "c1", status: "processing", version: 4, plans_folder: null, accepted_at: null },
  ];
  const base = fausseBase(devis);
  const erreurs: unknown[] = [];
  const avant = console.error;
  console.error = (...m: unknown[]) => void erreurs.push(m.join(" "));
  try {
    const r = await cleanupQuotes(base as never);
    assert.deepEqual(r, { staleQuotes: 2, removedFolders: 0, errors: 0 });
  } finally {
    console.error = avant;
  }
  assert.deepEqual(devis.map((d) => [d.id, d.status]), [["signe", "processing"], ["nouveau", "error"], ["ajout", "done"]]);
  assert.ok(erreurs.some((m) => String(m).includes("devis signe signé pendant une lecture")));
});

test("rattrapage : une écriture refusée pour un devis est journalisée, les suivants sont rattrapés", async () => {
  const devis: Ligne[] = [
    { id: "casse", company_id: "c1", status: "processing", version: 0, plans_folder: null, accepted_at: null, casse: true },
    { id: "suivant", company_id: "c1", status: "processing", version: 0, plans_folder: null, accepted_at: null },
  ];
  const avant = console.error;
  console.error = () => undefined;
  try {
    assert.deepEqual(await cleanupQuotes(fausseBase(devis) as never), { staleQuotes: 1, removedFolders: 0, errors: 1 });
  } finally {
    console.error = avant;
  }
  assert.equal(devis[1].status, "error");
});
