import assert from "node:assert/strict";
import { test } from "node:test";
import { triageAViser } from "@/triage/liasses";

test("triageAViser : valeurs du 2 novembre, 2 visas et 20 cartes", () => {
  assert.deepEqual(triageAViser({ triage_due: 176, triage_en_liasse: 78, triage_liasses: 2, triage_decided_cards_today: 0 }), {
    liasses: 2,
    pile: 98,
    target: 20,
    done: 0,
    cartes: 20,
    total: 22,
  });
});

test("triageAViser : tout décidé, 25 décisions carte par carte, et pile jamais négative", () => {
  // Les liasses visées sortent de triage_due et de triage_en_liasse ; plus rien à trier.
  assert.deepEqual(triageAViser({ triage_due: 0, triage_en_liasse: 0, triage_liasses: 0, triage_decided_cards_today: 20 }), {
    liasses: 0,
    pile: 0,
    target: 20,
    done: 20,
    cartes: 0,
    total: 0,
  });
  // Tout est en liasse : aucune carte.
  assert.deepEqual(triageAViser({ triage_due: 78, triage_en_liasse: 78, triage_liasses: 2, triage_decided_cards_today: 0 }), {
    liasses: 2,
    pile: 0,
    target: 0,
    done: 0,
    cartes: 0,
    total: 2,
  });
  const vingtCinq = triageAViser({ triage_due: 73, triage_en_liasse: 0, triage_liasses: 0, triage_decided_cards_today: 25 });
  assert.equal(vingtCinq.target, 20);
  assert.equal(vingtCinq.cartes, 0);
  assert.equal(vingtCinq.total, 0);
  // triage_due < triage_en_liasse ne devrait pas arriver : la pile reste à 0.
  const borne = triageAViser({ triage_due: 3, triage_en_liasse: 5, triage_liasses: 1, triage_decided_cards_today: 0 });
  assert.equal(borne.pile, 0);
  assert.equal(borne.total, 1);
  // Lot réglable.
  assert.equal(triageAViser({ triage_due: 50, triage_en_liasse: 0, triage_liasses: 0, triage_decided_cards_today: 3 }, 10).cartes, 7);
});

test("triageAViser : valeurs du 6 novembre, Tri filtré sur MS et sur APS", () => {
  // day_counts(today, X) du 6 nov. : le lot de 20 est plein pour MS (22 comme toutes), APS n'a que 19 cartes (21).
  const ms = triageAViser({ triage_due: 184, triage_en_liasse: 95, triage_liasses: 2, triage_decided_cards_today: 0 });
  assert.equal(ms.total, 22);
  assert.equal(ms.pile, 89);
  const aps = triageAViser({ triage_due: 58, triage_en_liasse: 39, triage_liasses: 2, triage_decided_cards_today: 0 });
  assert.equal(aps.total, 21);
  assert.equal(aps.pile, 19);
  assert.equal(aps.cartes, 19);
});
