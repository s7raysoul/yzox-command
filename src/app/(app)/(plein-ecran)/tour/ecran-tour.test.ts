import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { annonceDeReprise } from "@/chantiers/tour";

// Petites gênes (7), vues au navigateur dans « Faire le tour ». Rien en base : le code de l'écran est relu.

const code = readFileSync("src/app/(app)/(plein-ecran)/tour/ecran-tour.tsx", "utf8");

test("7a : un tour recomposé (« Continuer », « Revoir les chantiers passés ») n'annonce plus une reprise d'avant", () => {
  // L'annonce se lit tant que la carte reprise est montrée : gardée après « Revoir », elle revenait sur la même carte.
  assert.equal(annonceDeReprise({ texte: "Vous reprenez à la carte 3 sur 12.", cle: "c3" }, "c3"), "Vous reprenez à la carte 3 sur 12.");
  assert.equal(annonceDeReprise(null, "c3"), null);
  // Les trois façons de composer le tour posent l'annonce : celle de la reprise, ou rien.
  const compose = code.slice(code.indexOf("if (aComposer && !besoinSuite) {"), code.indexOf("const etat = tour?.etat ?? debutTour([]);"));
  assert.match(compose, /if \(repris\) \{[\s\S]*?setReprise\(texte \? \{ texte, cle: repris\.cles\[repris\.position\] \} : null\);/);
  assert.match(compose, /else if \(aLaGroupee\) \{\s*setTour\(\{ decisions: \[\], etat: aLaGroupee \}\);\s*setReprise\(null\);/);
  assert.match(compose, /\} else \{\s*const decisions = composerTour\(lignesDuTour, passesDuJour\);\s*setTour\([^;]*\);[\s\S]*?setReprise\(null\);\s*\}/);
  // « Continuer » et « Revoir » recomposent par ce chemin (setTour(null)), jamais à côté.
  assert.match(code, /continuer=\{fin\.continuer \? \{ texte: fin\.continuer, faire: \(\) => setTour\(null\) \} : null\}/);
  assert.match(code, /revoirPassees=\{passesDuJour\.size > 0 \? \(\) => \(oublier\(\), setTour\(null\)\) : null\}/);
});

test("7b : la question et sa ligne « … Rien n'est envoyé. » remontent ensemble au-dessus du message du geste", () => {
  // « Modifier pour qui » (contrôle d'ensemble, B1) est dans le même bloc : il remonte avec la question et sa ligne.
  assert.match(code, /<div ref=\{blocQuestion\} className="scroll-mt-28">\s*<h2\s+ref=\{question\}[\s\S]*?<\/h2>\s*\{lettres && !ecrit && <p[^>]*>\{lettres\}<\/p>\}[\s\S]*?Modifier pour qui\s*<\/button>\s*\)\}\s*<\/div>/);
  assert.match(code, /setTimeout\(\(\) => \(blocQuestion\.current \?\? q\)\.scrollIntoView\(\{ block: "nearest" \}\), 80\)/);
  // La place du message est réservée en bas de la page plein écran (le bloc peut toujours remonter au-dessus de lui).
  const coque = readFileSync("src/app/(app)/(plein-ecran)/layout.tsx", "utf8");
  assert.match(coque, /var\(--message-reserve,0px\)/);
});
