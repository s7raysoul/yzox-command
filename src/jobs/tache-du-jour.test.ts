import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { idDuLotDuMatin } from "./lot-du-matin";
import { TacheDejaCreee, type startJob } from "./run";
import { ARCHITECTES_DU_MATIN, RECAPITULATIF_DU_MATIN, RELANCES_DU_MATIN, idDeLaTacheDuJour, lancerLaTacheDuJour } from "./tache-du-jour";

// Le récapitulatif, les relances et les architectes du matin : une seule tâche par jour, comme le lot de la collecte. Faux
// lanceur qui imite la clé primaire de jobs, faux client : aucune base, aucun envoi, aucune IA.

const DU_MATIN = [RELANCES_DU_MATIN, ARCHITECTES_DU_MATIN, RECAPITULATIF_DU_MATIN];

function fauxLanceur() {
  const crees: { type: string; payload: unknown; id?: string }[] = [];
  const lancer = (async (type, payload, _u, options) => {
    if (crees.some((c) => c.id === options?.id)) throw new TacheDejaCreee(options!.id!);
    crees.push({ type, payload, id: options?.id });
    return options?.id ?? "au-hasard";
  }) as typeof startJob;
  return { crees, lancer };
}

const discret = async <T>(f: () => Promise<T>) => {
  const w = console.warn;
  console.warn = () => {};
  try {
    return await f();
  } finally {
    console.warn = w;
  }
};

test("l'identifiant du lot de la collecte ne change pas (celui déjà en base pour aujourd'hui)", () => {
  assert.equal(idDuLotDuMatin("2026-11-23"), "b78c487b-0790-8582-b11e-ba9b961024ca");
});

test("chaque tâche du matin a son identifiant du jour : un autre par sorte et par jour, jamais celui de la collecte", () => {
  const ids = DU_MATIN.map((t) => idDeLaTacheDuJour(t.nom, "2026-11-25"));
  assert.equal(new Set([...ids, idDuLotDuMatin("2026-11-25")]).size, 4);
  for (const t of DU_MATIN) assert.notEqual(idDeLaTacheDuJour(t.nom, "2026-11-25"), idDeLaTacheDuJour(t.nom, "2026-11-26"));
});

test("deux déclenchements le même matin : une seule tâche de chaque sorte, avec sa charge d'avant", async () => {
  for (const t of DU_MATIN) {
    const { crees, lancer } = fauxLanceur();
    const id = idDeLaTacheDuJour(t.nom, "2026-11-25");
    const admin = clientLot({ jobs: [{ id, type: t.type, status: "running", created_at: "2026-11-25T06:15:01Z", started_at: "2026-11-25T06:15:02Z", payload: t.payload }] });
    const premier = await lancerLaTacheDuJour(t, new Date("2026-11-25T06:15:01Z"), lancer);
    const second = await discret(() => lancerLaTacheDuJour(t, new Date("2026-11-25T06:15:10Z"), lancer, { admin: admin as never, declencher: async () => assert.fail("pas de relance") }));
    assert.equal(premier, id);
    assert.equal(second, null);
    assert.deepEqual(crees, [{ type: t.type, payload: t.payload, id }]);
    assert.equal(admin.ecritures.length, 0);
  }
  assert.deepEqual(RELANCES_DU_MATIN.payload, { matin: true });
  assert.deepEqual(ARCHITECTES_DU_MATIN.payload, { matin: true });
  assert.deepEqual(RECAPITULATIF_DU_MATIN.payload, {});
});

test("récapitulatif créé mais jamais lancé (déclenchement refusé) : le second déclenchement le relance, une fois", async () => {
  const id = idDeLaTacheDuJour(RECAPITULATIF_DU_MATIN.nom, "2026-11-25");
  const c = clientLot({ jobs: [{ id, type: "digest", status: "error", created_at: "2026-11-25T06:45:01Z", started_at: null, error: "Déclenchement impossible (HTTP 502).", payload: {} }] });
  const declenches: string[] = [];
  const lancer = (async () => {
    throw new TacheDejaCreee(id);
  }) as unknown as typeof startJob;
  const deps = { admin: c as never, declencher: async (x: string) => void declenches.push(x) };
  const [a, b] = await discret(() => Promise.all([lancerLaTacheDuJour(RECAPITULATIF_DU_MATIN, new Date("2026-11-25T06:46:00Z"), lancer, deps), lancerLaTacheDuJour(RECAPITULATIF_DU_MATIN, new Date("2026-11-25T06:46:00Z"), lancer, deps)]));
  assert.deepEqual([a, b].filter(Boolean), [id]);
  assert.deepEqual(declenches, [id]);
  assert.equal(c.tables.jobs[0].status, "queued");
});

test("les fonctions planifiées du matin passent toutes par la tâche du jour (jamais un identifiant au hasard)", () => {
  for (const f of ["daily-digest.mts", "daily-architects.mts", "daily-followups.mts"]) {
    const source = readFileSync(join(process.cwd(), "netlify", "functions", f), "utf8");
    assert.match(source, /lancerLaTacheDuJour\(/, f);
    assert.doesNotMatch(source, /startJob\(/, f);
  }
});
