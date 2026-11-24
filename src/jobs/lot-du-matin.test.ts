import assert from "node:assert/strict";
import { test } from "node:test";
import { idDuLotDuMatin, lancerLeLotDuMatin } from "./lot-du-matin";
import { TacheDejaCreee, type startJob } from "./run";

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
  const premier = await lancerLeLotDuMatin(new Date("2026-11-23T05:01:08Z"), lancer);
  const second = await lancerLeLotDuMatin(new Date("2026-11-23T05:01:21Z"), lancer);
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

test("une autre erreur de création remonte (la fonction planifiée échoue, visible dans le journal de l'hébergeur)", async () => {
  const lancer = (async () => {
    throw new Error("Impossible de créer la tâche.");
  }) as unknown as typeof startJob;
  await assert.rejects(lancerLeLotDuMatin(new Date("2026-11-24T05:00:00Z"), lancer), /Impossible de créer la tâche/);
});
