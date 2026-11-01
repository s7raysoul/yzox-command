import assert from "node:assert/strict";
import { test } from "node:test";
import { triageAlert } from "./send";

test("alerte du tri : titre, phrase, adresse, regroupement et pastille", () => {
  assert.deepEqual(triageAlert({ toTriage: 12, closingSoon: 3, reachable: 5 }), {
    title: "12 chantiers à trier",
    body: "Dont 3 qui ferment cette semaine et 5 joignables tout de suite.",
    url: "/tri",
    tag: "tri",
    badge: 12,
  });
});

test("alerte du tri : un seul chantier, au singulier", () => {
  const message = triageAlert({ toTriage: 1, closingSoon: 1, reachable: 1 });
  assert.equal(message.title, "1 chantier à trier");
  assert.equal(message.body, "Il ferme cette semaine et il est joignable tout de suite.");
  assert.equal(message.badge, 1);
  assert.equal(triageAlert({ toTriage: 1, closingSoon: 0, reachable: 1 }).body, "Il est joignable tout de suite.");
});

test("alerte du tri : un nombre nul n'est pas écrit", () => {
  assert.equal(triageAlert({ toTriage: 4, closingSoon: 0, reachable: 2 }).body, "Dont 2 joignables tout de suite.");
  assert.equal(triageAlert({ toTriage: 4, closingSoon: 1, reachable: 0 }).body, "Dont 1 qui ferme cette semaine.");
  assert.equal(triageAlert({ toTriage: 3, closingSoon: 0, reachable: 0 }).body, "Un geste par chantier : on y va, écarter ou plus tard.");
});
