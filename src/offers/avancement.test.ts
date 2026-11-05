import assert from "node:assert/strict";
import { test } from "node:test";
import { avancementDe } from "./avancement";

test("envoi : 5 cases, de « Envoyé » à « Gagné » ou « Perdu »", () => {
  assert.deepEqual(avancementDe(null, "envoi"), { cases: 5, franchies: 1, etat: "en_cours", label: "Envoyé" });
  assert.deepEqual(avancementDe("en_attente", "envoi"), { cases: 5, franchies: 1, etat: "en_cours", label: "Envoyé" });
  assert.deepEqual(avancementDe("reponse", "envoi"), { cases: 5, franchies: 2, etat: "en_cours", label: "Réponse reçue" });
  assert.deepEqual(avancementDe("visite", "envoi"), { cases: 5, franchies: 3, etat: "en_cours", label: "Visite" });
  assert.deepEqual(avancementDe("devis", "envoi"), { cases: 5, franchies: 4, etat: "en_cours", label: "Devis envoyé" });
  assert.deepEqual(avancementDe("gagne", "envoi"), { cases: 5, franchies: 5, etat: "signe", label: "Gagné" });
  assert.deepEqual(avancementDe("perdu", "envoi"), { cases: 5, franchies: 5, etat: "perdu", label: "Perdu" });
});

test("devis sur plans : 3 cases, « Devis envoyé » au départ, « Signé » à la fin", () => {
  assert.deepEqual(avancementDe(null, "devis"), { cases: 3, franchies: 1, etat: "en_cours", label: "Devis envoyé" });
  assert.deepEqual(avancementDe("en_attente", "devis"), { cases: 3, franchies: 1, etat: "en_cours", label: "Devis envoyé" });
  assert.deepEqual(avancementDe("reponse", "devis"), { cases: 3, franchies: 2, etat: "en_cours", label: "Réponse reçue" });
  assert.deepEqual(avancementDe("visite", "devis"), { cases: 3, franchies: 2, etat: "en_cours", label: "Visite" });
  assert.deepEqual(avancementDe("devis", "devis"), { cases: 3, franchies: 1, etat: "en_cours", label: "Devis envoyé" });
  assert.deepEqual(avancementDe("gagne", "devis"), { cases: 3, franchies: 3, etat: "signe", label: "Signé" });
  assert.deepEqual(avancementDe("perdu", "devis"), { cases: 3, franchies: 3, etat: "perdu", label: "Perdu" });
});

test("suite inconnue : la première étape, jamais plus de cases franchies que de cases", () => {
  assert.deepEqual(avancementDe("inconnue", "envoi"), { cases: 5, franchies: 1, etat: "en_cours", label: "Envoyé" });
  assert.deepEqual(avancementDe("inconnue", "devis"), { cases: 3, franchies: 1, etat: "en_cours", label: "Devis envoyé" });
  for (const kind of ["devis", "envoi"] as const) {
    for (const outcome of [null, "en_attente", "reponse", "visite", "devis", "gagne", "perdu"]) {
      const a = avancementDe(outcome, kind);
      assert.ok(a.franchies <= a.cases, `${kind} ${outcome}`);
    }
  }
});
