import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Le module des décisions en mode tour (lot 6, ergonome et relecteur) : lecture du code, sans navigateur.
const code = readFileSync("src/app/(app)/_decisions/decisions.tsx", "utf8");

test("mode tour : « Annuler » dit ce qui s'est passé, et le tour sait qu'elle n'est plus prise", () => {
  // La phrase « … est de nouveau à trier. », avec ce qui reste (lettres, décision d'une autre entreprise) : messageApresAnnulation.
  assert.match(code, /montrer\(messageApresAnnulation\(nomDe\(place\.ligne\), r\)\);/);
  assert.match(code, /setAnnulees\(\(m\) => new Set\(m\)\.add\(cle\)\)/);
  assert.match(code, /annulees,\n\s*\}\),/);
});

test("mode tour : « Changer » dans le message ; « Non » : les raisons d'abord, « pour qui » derrière « Modifier »", () => {
  assert.match(code, /modeTour && decision === "garde" \? \{ texte: "Changer"/);
  assert.match(code, /Modifier pour qui/);
});

// Contrôle d'ensemble (G1) : le panneau « Écarter » du tour sert partout (liste, accueil, page d'un chantier) : les raisons
// d'abord, en deux colonnes, « pour qui » replié ; « Plus tard » après les raisons, jamais au-dessus.
test("écarter : un seul panneau partout, les raisons en deux colonnes d'abord, « pour qui » replié", () => {
  assert.match(code, /titre=\{l \? `Écarter \$\{nomDe\(l\)\} : pourquoi \?` : "Écarter : pourquoi \?"\}/);
  assert.doesNotMatch(code, /modeTour \? "grid grid-cols-2 gap-2"/);
  assert.match(code, /<div className="grid grid-cols-2 gap-2">\s*\{RAISONS/);
  assert.match(code, /\{!entrepriseChoisie && l && cochesOuvertes && <CochesEcart/);
  assert.ok(code.indexOf("{RAISONS.filter") < code.indexOf('vue: "plus_tard" } : a))}'), "« Plus tard » vient après les raisons");
});

// Contrôle d'ensemble (B1) : « Oui, le garder » a son « Modifier pour qui », comme « Écarter » : le panneau « Garder pour »
// avec les entreprises que « Garder » coche d'office (la règle de la page d'un chantier, cochees), jamais une autre règle.
test("tour : « Modifier pour qui » avant « Oui », le panneau « Garder pour » avec les cochées d'office", () => {
  const tour = readFileSync("src/app/(app)/(plein-ecran)/tour/ecran-tour.tsx", "utf8");
  assert.match(tour, /onClick=\{\(\) => permis\(\) && choisirPourQui\(ligne, index, liste\)\}[\s\S]{0,300}Modifier pour qui/);
  assert.match(tour, /const choixPourQui = !idChoisie && entreprises\.length > 1 && !ecrit && !sansGeste;/);
  assert.match(code, /setAChanger\(\{ mode: "garder", ligne, index, liste, coches: cochees\(ligne\), avant: null \}\);\s*\},\s*\[appuiPermis, cochees, decidable\]/);
});

test("un panneau « Changer » laissé ouvert se ferme au bout de dix minutes ; son « Annuler » expire", () => {
  assert.match(code, /export const CHANGER_MAX_MS = 10 \* 60_000;/);
  assert.match(code, /lacherChangement\(ouvert, false\);\s*setAChanger\(\(a\) => \(a === ouvert \? null : a\)\);\s*\}, CHANGER_MAX_MS\);/);
});

// Dernier passage à l'écran du tour : la question dit « vos 5 entreprises », le message d'un écart le dit aussi.
test("l'écart pour toutes les entreprises : « pour vos 5 entreprises », le mot de la question", () => {
  assert.equal((code.match(/pourMessage\(entrepriseChoisie \?\? \(ids\.length < connues\.size \? noms\(ids\) : null\), connues\.size\)/g) ?? []).length, 2);
});
