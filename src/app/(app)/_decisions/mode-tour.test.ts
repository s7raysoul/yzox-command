import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Le module des décisions en mode tour (lot 6, ergonome et relecteur) : lecture du code, sans navigateur.
const code = readFileSync("src/app/(app)/_decisions/decisions.tsx", "utf8");

test("mode tour : « Annuler » dit ce qui s'est passé, et le tour sait qu'elle n'est plus prise", () => {
  assert.match(code, /montrer\(`\$\{nomDe\(place\.ligne\)\} est de nouveau à trier\.`\)/);
  assert.match(code, /setAnnulees\(\(m\) => new Set\(m\)\.add\(cle\)\)/);
  assert.match(code, /annulees,\n\s*\}\),/);
});

test("mode tour : « Changer » dans le message ; « Non » : les raisons d'abord, « pour qui » derrière « Modifier »", () => {
  assert.match(code, /modeTour && decision === "garde" \? \{ texte: "Changer"/);
  assert.match(code, /Pas pour nous : pourquoi \?/);
  assert.match(code, /Modifier pour qui/);
});

test("un panneau « Changer » laissé ouvert se ferme au bout de dix minutes ; son « Annuler » expire", () => {
  assert.match(code, /export const CHANGER_MAX_MS = 10 \* 60_000;/);
  assert.match(code, /lacherChangement\(ouvert, false\);\s*setAChanger\(\(a\) => \(a === ouvert \? null : a\)\);\s*\}, CHANGER_MAX_MS\);/);
});

// Dernier passage à l'écran du tour : la question dit « vos 5 entreprises », le message d'un écart le dit aussi.
test("l'écart pour toutes les entreprises : « pour vos 5 entreprises », le mot de la question", () => {
  assert.equal((code.match(/pourMessage\(entrepriseChoisie \?\? \(ids\.length < connues\.size \? noms\(ids\) : null\), connues\.size\)/g) ?? []).length, 2);
});
