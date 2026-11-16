import assert from "node:assert/strict";
import { test } from "node:test";
import { marquer, retourDe } from "./ouverture";

test("panneau rouvert : l'erreur de l'ouverture précédente ne s'affiche plus", () => {
  // Prix A : enregistré avec une erreur, pendant l'ouverture 1.
  const etat = marquer({ error: "Le prix doit être un nombre." }, 1);
  assert.equal(retourDe(etat, 1)?.error, "Le prix doit être un nombre.");
  // On ferme, on ouvre le prix B (ouverture 2) : rien.
  assert.equal(retourDe(etat, 2), null);
  assert.equal(marquer(null, 3), null);
  assert.equal(retourDe(null, 1), null);
});

test("les trois panneaux (modifier un prix, ajouter un prix, inviter) ne montrent que le retour de l'ouverture en cours", async () => {
  const { readFileSync } = await import("node:fs");
  for (const fichier of [
    "src/app/(app)/(plein-ecran)/entreprises/[id]/prix/liste-prix.tsx",
    "src/app/(app)/(plein-ecran)/entreprises/[id]/prix/outils-prix.tsx",
    "src/app/(app)/(coque)/equipe/invite-form.tsx",
  ]) {
    const source = readFileSync(fichier, "utf8");
    assert.match(source, /return marquer\(rendu, cle\);/, fichier);
    assert.match(source, /= retourDe\(etatMarque, cle\);/, fichier);
  }
});
