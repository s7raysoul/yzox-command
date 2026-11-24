import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { idDuLotDuMatin, lancerLeLotDuMatin, lotARelancer } from "./lot-du-matin";
import { executeJob, TacheDejaCreee, type startJob } from "./run";

// Une seule tâche du matin par jour : l'identifiant du lot vient du jour à Zurich, la base refuse le second. Faux lanceur, aucune
// base.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

test("l'identifiant du lot du matin : un UUID valide, le même toute la journée, un autre le lendemain", () => {
  const a = idDuLotDuMatin("2026-11-24");
  assert.match(a, UUID);
  assert.equal(idDuLotDuMatin("2026-11-24"), a);
  assert.notEqual(idDuLotDuMatin("2026-11-25"), a);
});

/** Un faux lanceur qui imite la clé primaire de jobs : un identifiant déjà pris lève TacheDejaCreee. */
function fauxLanceur() {
  const crees: { type: string; payload: unknown; id?: string }[] = [];
  const lancer = (async (type, payload, _u, options) => {
    if (crees.some((c) => c.id === options?.id)) throw new TacheDejaCreee(options!.id!);
    crees.push({ type, payload, id: options?.id });
    return options?.id ?? "au-hasard";
  }) as typeof startJob;
  return { crees, lancer };
}

test("deux déclenchements le même matin (23.11.2026, 9 secondes d'écart) : un seul lot", async () => {
  const { crees, lancer } = fauxLanceur();
  // Le lot créé par le premier, encore en file 13 secondes après (sa fonction d'arrière-plan démarre) : pas relancé.
  const admin = clientLot({ jobs: [{ id: idDuLotDuMatin("2026-11-23"), type: "daily", status: "queued", created_at: "2026-11-23T05:01:08Z", started_at: null, payload: { matin: true } }] });
  const premier = await lancerLeLotDuMatin(new Date("2026-11-23T05:01:08Z"), lancer);
  const second = await discret(() => lancerLeLotDuMatin(new Date("2026-11-23T05:01:21Z"), lancer, { admin: admin as never, declencher: async () => assert.fail("pas de relance") }));
  assert.equal(admin.ecritures.length, 0);
  assert.equal(premier, idDuLotDuMatin("2026-11-23"));
  assert.equal(second, null);
  assert.deepEqual(crees, [{ type: "daily", payload: { matin: true }, id: premier }]);
  // Le lendemain : un nouveau lot.
  assert.equal(await lancerLeLotDuMatin(new Date("2026-11-24T05:01:05Z"), lancer), idDuLotDuMatin("2026-11-24"));
});

test("le jour est celui de Zurich (été comme hiver)", async () => {
  const { lancer } = fauxLanceur();
  assert.equal(await lancerLeLotDuMatin(new Date("2026-07-01T05:00:00Z"), lancer), idDuLotDuMatin("2026-07-01"));
  // 23 h 30 UTC le 31 décembre : déjà le 1er janvier à Zurich.
  assert.equal(await lancerLeLotDuMatin(new Date("2026-12-31T23:30:00Z"), lancer), idDuLotDuMatin("2027-01-01"));
});

/**
 * Un lot du matin déjà créé (le lanceur lève toujours TacheDejaCreee) dans un faux client, et un faux déclencheur qui compte
 * ses appels : aucune fonction d'arrière-plan, aucune base.
 */
function lotExistant(lot: Record<string, unknown>) {
  const id = idDuLotDuMatin("2026-11-24");
  const c = clientLot({ jobs: [{ id, type: "daily", payload: { matin: true }, result: null, finished_at: null, ...lot }] });
  const declenches: string[] = [];
  const lancer = (async () => {
    throw new TacheDejaCreee(id);
  }) as unknown as typeof startJob;
  const deps = { admin: c as never, declencher: async (x: string) => void declenches.push(x) };
  return { id, c, declenches, lancer, deps, ligne: () => c.tables.jobs[0] };
}
const MATIN = new Date("2026-11-24T05:03:00Z");
const discret = async <T>(f: () => Promise<T>) => {
  const w = console.warn;
  console.warn = () => {};
  try {
    return await f();
  } finally {
    console.warn = w;
  }
};

test("second déclenchement, le lot tourne ou a fini (même en erreur pendant son exécution) : rien n'est relancé", async () => {
  for (const lot of [
    { status: "running", created_at: "2026-11-24T05:00:05Z", started_at: "2026-11-24T05:00:06Z" },
    { status: "done", created_at: "2026-11-24T05:00:05Z", started_at: "2026-11-24T05:00:06Z", finished_at: "2026-11-24T05:00:40Z" },
    { status: "error", created_at: "2026-11-24T05:00:05Z", started_at: "2026-11-24T05:00:06Z", error: "Impossible de lire les sources." },
  ]) {
    const t = lotExistant(lot);
    assert.equal(await discret(() => lancerLeLotDuMatin(MATIN, t.lancer, t.deps)), null);
    assert.deepEqual(t.declenches, []);
    assert.equal(t.c.ecritures.length, 0, `aucune écriture (${lot.status})`);
  }
});

test("second déclenchement, le lot est en erreur de déclenchement (réponse autre que 202) : relancé une fois", async () => {
  const t = lotExistant({ status: "error", created_at: "2026-11-24T05:00:05Z", started_at: null, finished_at: "2026-11-24T05:00:06Z", error: "Déclenchement impossible (HTTP 500)." });
  assert.equal(await discret(() => lancerLeLotDuMatin(MATIN, t.lancer, t.deps)), t.id);
  assert.deepEqual(t.declenches, [t.id]);
  const l = t.ligne();
  assert.equal(l.status, "queued");
  assert.equal(l.error, null);
  assert.equal(l.finished_at, null);
  assert.deepEqual(l.payload, { matin: true, relances: 1, relance_le: MATIN.toISOString() });
});

test("second déclenchement, le lot est resté en file sans début (appel perdu sur le réseau) : relancé après une minute, pas avant", async () => {
  const jeune = lotExistant({ status: "queued", created_at: "2026-11-24T05:02:30Z", started_at: null });
  assert.equal(await discret(() => lancerLeLotDuMatin(MATIN, jeune.lancer, jeune.deps)), null, "30 s : le déclenchement est peut-être en route");
  assert.deepEqual(jeune.declenches, []);
  const perdu = lotExistant({ status: "queued", created_at: "2026-11-24T05:00:05Z", started_at: null });
  assert.equal(await discret(() => lancerLeLotDuMatin(MATIN, perdu.lancer, perdu.deps)), perdu.id);
  assert.deepEqual(perdu.declenches, [perdu.id]);
  assert.equal((perdu.ligne().payload as Record<string, unknown>).relances, 1);
  // Un troisième déclenchement juste après la relance : la minute repart de la relance.
  assert.equal(await discret(() => lancerLeLotDuMatin(new Date(MATIN.getTime() + 20_000), perdu.lancer, perdu.deps)), null);
  assert.deepEqual(perdu.declenches, [perdu.id]);
});

test("deux déclenchements qui relancent ensemble : une seule relance gagne (écriture conditionnelle)", async () => {
  const t = lotExistant({ status: "error", created_at: "2026-11-24T05:00:05Z", started_at: null, error: "Déclenchement impossible (HTTP 502)." });
  const [a, b] = await discret(() => Promise.all([lancerLeLotDuMatin(MATIN, t.lancer, t.deps), lancerLeLotDuMatin(MATIN, t.lancer, t.deps)]));
  assert.deepEqual([a, b].filter(Boolean), [t.id]);
  assert.deepEqual(t.declenches, [t.id]);
  assert.equal((t.ligne().payload as Record<string, unknown>).relances, 1);
});

test("lotARelancer, module pur", () => {
  const m = MATIN.getTime();
  assert.equal(lotARelancer({ status: "queued", started_at: null, created_at: "2026-11-24T05:01:00Z", error: null, payload: {} }, m), true);
  assert.equal(lotARelancer({ status: "queued", started_at: "2026-11-24T05:01:01Z", created_at: "2026-11-24T05:01:00Z", error: null, payload: {} }, m), false);
  assert.equal(lotARelancer({ status: "error", started_at: null, created_at: "2026-11-24T05:01:00Z", error: "Déclenchement impossible (HTTP 404).", payload: {} }, m), true);
  assert.equal(lotARelancer({ status: "error", started_at: null, created_at: "2026-11-24T05:01:00Z", error: "autre chose", payload: {} }, m), false);
});

test("une tâche du lot prise une seule fois : un lot déjà pris par un autre déclenchement ne lance rien", async () => {
  const id = idDuLotDuMatin("2026-11-24");
  const c = clientLot({ jobs: [{ id, type: "daily", status: "queued", created_at: "2026-11-24T05:00:05Z", started_at: null, payload: { matin: true } }] });
  // Entre la lecture et la prise, l'autre exécution a pris le lot.
  const from = c.from.bind(c);
  let lu = false;
  (c as { from: typeof from }).from = (table: string) => {
    const b = from(table);
    const maybeSingle = b.maybeSingle;
    b.maybeSingle = async () => {
      const r = await maybeSingle();
      if (!lu && table === "jobs") {
        lu = true;
        c.tables.jobs[0].status = "running";
      }
      return r;
    };
    return b;
  };
  const lances: string[] = [];
  await executeJob(id, { supabase: c as never, startJob: (async (type: string) => (lances.push(type), "x")) as never });
  assert.deepEqual(lances, [], "aucune collecte lancée");
  assert.equal(c.tables.jobs[0].status, "running");
  assert.equal(c.tables.jobs[0].result, undefined, "rien d'écrit par la seconde exécution");
});

test("une autre erreur de création remonte (la fonction planifiée échoue, visible dans le journal de l'hébergeur)", async () => {
  const lancer = (async () => {
    throw new Error("Impossible de créer la tâche.");
  }) as unknown as typeof startJob;
  await assert.rejects(lancerLeLotDuMatin(new Date("2026-11-24T05:00:00Z"), lancer), /Impossible de créer la tâche/);
});
