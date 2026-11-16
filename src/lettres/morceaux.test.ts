import assert from "node:assert/strict";
import { test } from "node:test";
import { decouper, decouperBloc, nombreATrouer, paragraphes, texteACompleter } from "./morceaux";

test("un texte se découpe en texte et passages à compléter, rang 1 pour le premier", () => {
  const m = decouper("Nous sommes [à compléter : raison sociale], basée à [à compléter : localité].");
  assert.deepEqual(
    m.map((x) => (x.sorte === "trou" ? `#${x.rang}` : x.texte)),
    ["Nous sommes ", "#1", ", basée à ", "#2", "."],
  );
});

test("un paragraphe affiché à part garde le rang qu'il a dans le texte complet", () => {
  const complet = "Objet : [à compléter : objet]\n\nMadame, Monsieur,\n\nAu [à compléter : téléphone] ou à [à compléter : e-mail].";
  const [, , p3] = paragraphes(complet);
  const { morceaux } = decouperBloc(complet, p3, 0);
  assert.deepEqual(
    morceaux.flatMap((x) => (x.sorte === "trou" ? [x.rang] : [])),
    [2, 3],
  );
});

test("un bloc introuvable ne propose aucun passage à compléter (jamais un rang deviné)", () => {
  const { morceaux } = decouperBloc("Bonjour", "Ailleurs [à compléter]", 0);
  assert.equal(morceaux.some((x) => x.sorte === "trou"), false);
});

test("le compte et la phrase du bouton", () => {
  assert.equal(nombreATrouer("[à compléter] et [à compléter : x]"), 2);
  assert.equal(nombreATrouer(null), 0);
  assert.equal(texteACompleter(1), "1 chose à compléter");
  assert.equal(texteACompleter(3), "3 choses à compléter");
});
