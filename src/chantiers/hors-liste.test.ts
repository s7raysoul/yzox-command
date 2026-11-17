import assert from "node:assert/strict";
import { test } from "node:test";
import { phraseHorsListe } from "./hors-liste";

// Relecture finale du lot 4 (point 11) : un chantier terminé sans décision le dit, avec ce qu'on peut encore faire.
const maintenant = new Date("2026-11-17T10:00:00Z");

test("lot 4 : une enquête terminée sans décision", () => {
  const r = phraseHorsListe({ kind: "mise_a_l_enquete", inquiry_end: "2026-10-16", offer_deadline: null }, maintenant);
  assert.equal(r.etat, "Enquête terminée le 16 octobre, sans décision.");
  assert.match(r.suite ?? "", /le garder pour écrire.*devis sur plans/);
});

test("lot 4 : un appel d'offres dont le délai est passé", () => {
  const r = phraseHorsListe({ kind: "appel_offres", inquiry_end: null, offer_deadline: "2026-10-16T10:00:00Z" }, maintenant);
  assert.equal(r.etat, "Délai d'offre passé le 16 octobre, sans décision.");
  assert.match(r.suite ?? "", /devis sur plans/);
});

test("lot 4 : un chantier en cours, simplement sur aucune liste", () => {
  const r = phraseHorsListe({ kind: "mise_a_l_enquete", inquiry_end: "2026-11-30", offer_deadline: null }, maintenant);
  assert.equal(r.suite, null);
  assert.match(r.etat, /aucune liste/);
});

test("lot 4 : une enquête terminée sans entreprise concernée ne promet pas « Préparer la lettre »", () => {
  const r = phraseHorsListe({ kind: "enquete", inquiry_end: "2026-10-16", offer_deadline: null }, maintenant, false);
  assert.equal(r.etat, "Enquête terminée le 16 octobre, sans décision.");
  assert.equal(r.suite, "Aucune de vos entreprises n'y est identifiée : vous pouvez encore faire un devis sur plans, plus bas.");
  assert.doesNotMatch(r.suite ?? "", /Préparer la lettre/);
});
