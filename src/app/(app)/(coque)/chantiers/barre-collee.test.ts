import assert from "node:assert/strict";
import { test } from "node:test";
import { noteDuTitre } from "./barre-collee";

// La barre collée en haut de Nouveau dit à quelle note on en est, d'après le dernier titre de groupe passé.

test("« 443 avis notés 4 » se lit « notés 4 » ; « Pas encore notés » ; rien avant le premier titre", () => {
  assert.equal(noteDuTitre("443 avis notés 4"), "notés 4");
  assert.equal(noteDuTitre("1 avis noté 5"), "notés 5");
  assert.equal(noteDuTitre("Pas encore notés"), "pas encore notés");
  assert.equal(noteDuTitre(null), null);
});
