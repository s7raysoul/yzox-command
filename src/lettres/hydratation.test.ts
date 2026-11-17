import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Dernier tour du lot 4 (point 8) : le message d'hydratation de React venait du champ de fichier caché du dépôt de dossier, à
// qui le navigateur pose un « caret-color » avant React. Le champ n'a aucun style à lui ; l'avertissement est retenu pour lui seul.
test("lot 4 : le champ de fichier caché du dépôt de dossier ne fait plus d'avertissement d'hydratation", () => {
  const source = readFileSync("src/app/(app)/(coque)/projets/[id]/dossier-upload.tsx", "utf8");
  const champ = source.split("\n").find((l) => l.includes("<input") && l.includes(`type="file"`)) ?? "";
  assert.match(champ, /className="hidden"/);
  assert.match(champ, /suppressHydrationWarning/);
  assert.doesNotMatch(champ, /style=/);
});
