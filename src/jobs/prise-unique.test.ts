import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { executeJob, partMalgreLeDoute, TACHE_NON_DEMARREE } from "./run";

// Une tâche de fond lancée deux fois (l'hébergeur rappelle la fonction de fond pour le même identifiant, ou deux appels
// arrivent ensemble) ne tourne qu'une fois. Faux client (aucune base) ; la collecte et le tri sont des doublures (aucune
// source, aucune IA).

type Deps = NonNullable<Parameters<typeof executeJob>[1]>;
const JOB = "7d2a9c10-0000-4000-8000-0000000000c1";
const M = Date.parse("2026-11-25T09:00:00Z");
const collecte = (plus: Record<string, unknown> = {}) => ({
  id: JOB,
  type: "collect",
  status: "queued",
  created_at: new Date(M - 1_000).toISOString(),
  started_at: null,
  created_by: null,
  payload: { sources: ["simap"] },
  ...plus,
});

function doublures() {
  const appels = { collecter: 0, trier: 0 };
  const deps: Partial<Deps> = {
    collecter: (async () => {
      appels.collecter += 1;
      return [];
    }) as unknown as Deps["collecter"],
    trier: (async () => {
      appels.trier += 1;
      return { analyzed: 0 };
    }) as unknown as Deps["trier"],
  };
  return { appels, deps };
}

/** La prise (« running ») qui échoue : l'écriture n'aboutit pas (appliquee false), ou passe malgré l'erreur rendue. */
function avecPriseEnEchec(c: ReturnType<typeof clientLot>, appliquee: boolean) {
  return {
    ...c,
    from(table: string) {
      const b = c.from(table);
      if (table !== "jobs") return b;
      const update = b.update;
      return {
        ...b,
        update: (v: Record<string, unknown>) => {
          if (v.status !== "running") return update(v);
          const chaine = {
            eq: () => chaine,
            select: () => chaine,
            then: (resoudre: (x: unknown) => unknown) => {
              if (appliquee) Object.assign(c.tables.jobs[0], v);
              return Promise.resolve({ data: null, error: { code: "08006", message: "coupure" } }).then(resoudre);
            },
          };
          return chaine;
        },
      };
    },
  };
}

const silence = async (f: () => Promise<unknown>) => {
  const avant = console.error;
  console.error = () => {};
  try {
    await f();
  } finally {
    console.error = avant;
  }
};

/** La première lecture de la tâche la voit encore en file : l'autre exécution l'a prise juste après (lecture d'avant la prise). */
function lecturePerimee(c: ReturnType<typeof clientLot>) {
  let lue = false;
  return {
    ...c,
    from(table: string) {
      const b = c.from(table);
      if (table !== "jobs" || lue) return b;
      return {
        ...b,
        select: () => ({
          eq: () => ({
            maybeSingle: async () => {
              lue = true;
              return { data: { ...c.tables.jobs[0], status: "queued", started_at: null }, error: null };
            },
          }),
        }),
      };
    },
  };
}

test("seconde exécution de la même tâche, déjà prise par la première : rien n'est lancé, son début n'est pas réécrit", async () => {
  const debut = new Date(M - 500).toISOString();
  const c = clientLot({ jobs: [collecte({ status: "running", started_at: debut })] });
  const { appels, deps } = doublures();
  await executeJob(JOB, { supabase: lecturePerimee(c) as never, ...deps });
  assert.deepEqual(appels, { collecter: 0, trier: 0 });
  assert.deepEqual([c.tables.jobs[0].status, c.tables.jobs[0].started_at], ["running", debut]);
});

test("deux exécutions de la même tâche lancées ensemble : une seule collecte et un seul tri", async () => {
  const c = clientLot({ jobs: [collecte()] });
  const { appels, deps } = doublures();
  await Promise.all([executeJob(JOB, { supabase: c as never, ...deps }), executeJob(JOB, { supabase: c as never, ...deps })]);
  assert.deepEqual(appels, { collecter: 1, trier: 1 });
  assert.equal(c.tables.jobs[0].status, "done");
});

test("prise en échec, écriture non passée : rien n'est lancé, la tâche est marquée en échec et se relance", async () => {
  const c = clientLot({ jobs: [collecte()] });
  const { appels, deps } = doublures();
  await silence(() => executeJob(JOB, { supabase: avecPriseEnEchec(c, false) as never, ...deps }));
  assert.deepEqual(appels, { collecter: 0, trier: 0 });
  assert.deepEqual([c.tables.jobs[0].status, c.tables.jobs[0].error], ["error", TACHE_NON_DEMARREE]);
});

test("prise en échec mais écriture passée : rien n'est lancé, la tâche n'est pas laissée « en cours »", async () => {
  const c = clientLot({ jobs: [collecte()] });
  const { appels, deps } = doublures();
  await silence(() => executeJob(JOB, { supabase: avecPriseEnEchec(c, true) as never, ...deps }));
  assert.deepEqual(appels, { collecter: 0, trier: 0 });
  assert.deepEqual([c.tables.jobs[0].status, c.tables.jobs[0].error], ["error", TACHE_NON_DEMARREE]);
});

test("le lot du matin et ses collectes partent malgré le doute ; toute autre tâche qui paie l'IA ou envoie un e-mail, non", () => {
  assert.equal(partMalgreLeDoute("daily"), true);
  // La collecte d'un lot part aussi dans le doute : sa source serait sinon perdue ce jour-là, avec l'alerte et le contrôle des notes.
  assert.equal(partMalgreLeDoute("collect", { daily: "lot", sources: ["vd_camac"] }), true);
  assert.equal(partMalgreLeDoute("collect", { sources: ["vd_camac"] }), false, "collecte sans lot");
  assert.equal(partMalgreLeDoute("collect"), false);
  for (const t of ["collect", "dossier", "draft", "drafts", "followups", "architects", "digest", "estimate", "quote", "contact"]) {
    assert.equal(partMalgreLeDoute(t), false, t);
  }
});
