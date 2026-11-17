import assert from "node:assert/strict";
import { test } from "node:test";
import { formulaireCorrection } from "./correction";

test("étape 14 (3) : corriger la lettre de l'offre sur place n'envoie que le texte, avec l'état lu", () => {
  const f = formulaireCorrection({ statut: "brouillon", envoyeLe: null, empreinte: "abc" }, { cover_letter: "Madame, Monsieur," });
  assert.equal(f.get("intent"), "save");
  assert.equal(f.get("statut_lu"), "brouillon");
  assert.equal(f.get("envoye_le"), "");
  assert.equal(f.get("contenu_lu"), "abc");
  assert.equal(f.get("cover_letter"), "Madame, Monsieur,");
  assert.equal(f.has("status"), false, "le statut ne change pas");
  assert.equal(f.has("recipient_email"), false, "le destinataire ne change pas");
});

// Relecture finale du lot 4 (point 3) : « Corriger le texte » de l'offre n'écrase jamais un texte changé ailleurs, et dit lequel.
test("lot 4 : l'offre changée ailleurs : quels textes, dits en clair", async () => {
  const { textesChangesAilleurs, texteOffreChangee } = await import("./correction");
  const ouverture = { cover_letter: "Madame, Monsieur,", approach: "", references_intro: "Nos chantiers", questions: "" };
  assert.deepEqual(textesChangesAilleurs(ouverture, { ...ouverture }), []);
  assert.deepEqual(textesChangesAilleurs(ouverture, { ...ouverture, cover_letter: "Madame Dupont," }), ["cover_letter"]);
  assert.deepEqual(textesChangesAilleurs(ouverture, { ...ouverture, approach: "Deux équipes.", questions: "Délai ?" }), ["approach", "questions"]);
  assert.equal(
    texteOffreChangee(["cover_letter"]),
    "La lettre d'accompagnement a changé entre-temps, sur un autre écran : vos corrections n'ont pas été enregistrées, pour ne pas l'écraser. Copiez-les, puis rouvrez la correction.",
  );
  assert.match(texteOffreChangee(["approach", "references_intro", "questions"]), /^L'organisation et la méthodologie, les références et les questions à l'adjudicateur ont changé entre-temps/);
  assert.match(texteOffreChangee([]), /^L'offre a changé entre-temps/);
  // Vu au navigateur : « Les références a changé ». Accordé au pluriel, le pronom aussi.
  assert.match(texteOffreChangee(["references_intro"]), /^Les références ont changé entre-temps, .* pour ne pas les écraser\./);
  assert.match(texteOffreChangee(["questions"]), /^Les questions à l'adjudicateur ont changé entre-temps/);
  assert.match(texteOffreChangee(["approach", "questions"]), /pour ne pas les écraser\./);
  assert.match(texteOffreChangee(["approach"]), /^L'organisation et la méthodologie ont changé entre-temps, .* pour ne pas les écraser\./);
  assert.match(texteOffreChangee(["cover_letter"]), /^La lettre d'accompagnement a changé entre-temps, .* pour ne pas l'écraser\./);
});
