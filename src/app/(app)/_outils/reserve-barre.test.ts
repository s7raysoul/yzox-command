import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { hauteurAReserver } from "./reserve-barre";

test("barre de la fiche : sa hauteur est réservée, sans compter deux fois la zone de sécurité du bas", () => {
  assert.equal(hauteurAReserver(76, 12), 76);
  // iPhone : 34 px de zone de sécurité ajoutés à la marge du bas ; déjà réservés par --zone-bas.
  assert.equal(hauteurAReserver(110, 46), 76);
  assert.equal(hauteurAReserver(75.4, 12), 76);
});

test("la barre « Annuler / Enregistrer » de la fiche réserve sa place pour que le message se pose au-dessus", () => {
  const source = readFileSync("src/app/(app)/(coque)/entreprises/company-form.tsx", "utf8");
  assert.match(source, /const barre = useReserveBarre<HTMLDivElement>\(\);/);
  assert.match(source, /<div ref=\{barre\} data-barre-fiche className="sticky bottom-0/);
  const outil = readFileSync("src/app/(app)/_outils/reserve-barre.ts", "utf8");
  assert.match(outil, /setProperty\("--barre-actions-reserve"/);
  assert.match(outil, /removeProperty\("--barre-actions-reserve"\)/);
});
