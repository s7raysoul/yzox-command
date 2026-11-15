import assert from "node:assert/strict";
import { test } from "node:test";
import type { LigneChantier } from "@/chantiers/rail";
import { raisonDe } from "./raison";

// « Changer » : ce qu'il dit d'une entreprise ; jamais « Déjà contacté par elle » à côté d'un envoi non confirmé (A3).

const ligne = {
  projectId: "p1",
  entreprisesChantier: [{ id: "c1", score: 3, pertinence: "tres_pertinent", active: true, cochee: false, objet: true, nonCochee: "deja_envoye" }],
} as unknown as Pick<LigneChantier, "projectId" | "entreprisesChantier">;

test("« Changer » : une offre seulement réservée se dit « Envoi en cours… » ou « Envoi non confirmé », jamais « Déjà contacté » (A3)", () => {
  assert.deepEqual(raisonDe(ligne, "c1"), { texte: "Déjà contacté par elle", bloquee: true });
  assert.deepEqual(raisonDe(ligne, "c1", { "p1:c1": "en_cours" }), { texte: "Envoi en cours…", bloquee: true });
  assert.deepEqual(raisonDe(ligne, "c1", { "p1:c1": "non_confirme" }), { texte: "Envoi non confirmé : vérifiez la copie dans votre boîte", bloquee: true });
  assert.deepEqual(raisonDe(ligne, "c1", { "p2:c1": "non_confirme" }), { texte: "Déjà contacté par elle", bloquee: true }, "l'envoi d'un autre chantier ne compte pas");
});
