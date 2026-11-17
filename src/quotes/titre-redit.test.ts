import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { titreReditLeClient } from "./titre-redit";

test("un titre qui redit le client n'est pas un chantier ; un vrai titre en est un", () => {
  assert.equal(titreReditLeClient("[Essai] Marie Exemple", "[Essai] Marie Exemple"), true);
  assert.equal(titreReditLeClient("Marie Exemple -", "marie exemple"), true);
  assert.equal(titreReditLeClient("Hélène Dupré", "Helene Dupre"), true);
  assert.equal(titreReditLeClient("Salle de bains", "Marie Exemple"), false);
  assert.equal(titreReditLeClient("", "Marie Exemple"), false);
  assert.equal(titreReditLeClient("Marie Exemple", null), false);
});

test("le tableau des devis et la page d'un devis ne montrent pas le client deux fois", () => {
  const lire = (chemin: string) => readFileSync(fileURLToPath(new URL(chemin, import.meta.url)), "utf8");
  // Les listes : la colonne « Chantier » vient de la lecture (chantierDuDevis, qui écarte déjà un titre redisant le client).
  assert.match(lire("../app/(app)/(coque)/chantiers/listes.tsx"), /\{l\.client \? \(l\.chantier \?\? ""\) : ""\}/);
  // La page d'un devis : un titre qui redit le client se dit « Chantier au nom du client » (il existe : le PDF l'imprime).
  assert.match(lire("../app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/ecran-devis.tsx"), /titreReditLeClient\(titre, client\.nom\) \|\| titreReditLeClient\(titre, nomLu\) \? "Chantier au nom du client"/);
});
