import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { raisonBloquee } from "./bloquee";

// Ménage des anciens écrans : l'écran de la lettre ne mène plus à l'ancien éditeur. Ce qui retient la lettre dit le geste de
// cet écran qui le règle.
const base = { missing_recipient: false, window_closed_on: null, common_message: false, empty_text: false };
const date = (iso: string) => `[Essai] ${iso}`;

test("lettre retenue : la phrase et le geste de l'écran qui la règle", () => {
  assert.equal(raisonBloquee(undefined, "email"), null);
  assert.equal(raisonBloquee(base, "email"), null);
  assert.deepEqual(raisonBloquee({ ...base, missing_recipient: true }, "email"), { texte: "Il manque l'adresse e-mail du destinataire.", geste: "destinataire" });
  assert.deepEqual(raisonBloquee({ ...base, missing_recipient: true }, "courrier"), { texte: "Il manque le nom ou l'adresse du destinataire.", geste: "destinataire" });
  assert.deepEqual(raisonBloquee({ ...base, missing_recipient: true }, "telephone"), { texte: "Il manque le numéro du destinataire.", geste: "destinataire" });
  assert.deepEqual(raisonBloquee({ ...base, empty_text: true, missing_recipient: true }, "email"), { texte: "La lettre est vide : écrivez-la.", geste: "texte" });
  // Aucun geste ne la ferait partir : pas de bouton.
  assert.deepEqual(raisonBloquee({ ...base, window_closed_on: "2026-11-10", missing_recipient: true }, "email", date), { texte: "L'enquête est close depuis le [Essai] 2026-11-10 : cette lettre ne peut plus partir.", geste: null });
  assert.equal(raisonBloquee({ ...base, common_message: true }, "email")?.geste, null);
});

test("l'écran de la lettre ne mène plus à l'ancien éditeur", () => {
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx", "utf8");
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/page.tsx", "utf8");
  for (const source of [ecran, page]) {
    assert.ok(!/\/projets\/[^"`]*\/offre\//.test(source), "aucune adresse de l'ancien éditeur");
    assert.ok(!source.includes("ancienHref"));
    assert.ok(!source.includes("L'éditeur complet") && !source.includes("l'éditeur complet"));
  }
  // Le bandeau « retenue » propose les gestes de l'écran, seulement quand la lettre se modifie.
  assert.match(ecran, /peutModifier && d\.bloquee\.geste === "destinataire" && \([\s\S]*?setModifier\("actuel"\)[\s\S]*?Modifier le destinataire/);
  assert.match(ecran, /peutModifier && d\.bloquee\.geste === "texte" && \([\s\S]*?setCorriger\(true\)[\s\S]*?Corriger le texte/);
});
