import assert from "node:assert/strict";
import { test } from "node:test";
import { blocDestinataire } from "./docx";

// Bloc du destinataire du Word (accord du 16.11.2026) : nom et adresse de la lettre quand ils sont connus, sinon exactement
// le bloc d'avant. Noms inventés, marqués « [Essai] ».

const projet = {
  contracting_authority: "[Essai] Commune",
  commune: "Fribourg",
  architect: "[Essai] Bureau",
  architect_contact: "[Essai] Rue 2, 1700 Fribourg",
  address: "[Essai] Chemin 3",
};

test("sans destinataire : le bloc d'avant (architecte de l'avis, ou « À l'attention de l'architecte du projet »)", () => {
  const avant = ["[Essai] Bureau", "[Essai] Rue 2", "1700 Fribourg"];
  assert.deepEqual(blocDestinataire("prise_de_contact", projet), avant);
  assert.deepEqual(blocDestinataire("prise_de_contact", projet, null), avant);
  assert.deepEqual(blocDestinataire("prise_de_contact", projet, []), avant);
  assert.deepEqual(blocDestinataire("prise_de_contact", { ...projet, architect: null }), [
    "À l'attention de l'architecte du projet",
    "[Essai] Chemin 3",
    "Fribourg",
  ]);
});

test("avec destinataire : son nom et son adresse ; une offre garde l'adjudicateur", () => {
  const lettre = ["[Essai] Requérant", "[Essai] Route 1", "1700 Fribourg"];
  assert.deepEqual(blocDestinataire("prise_de_contact", projet, lettre), lettre);
  assert.deepEqual(blocDestinataire("offre", projet, lettre), ["[Essai] Commune", "Fribourg"]);
});

test("le Word d'une lettre qui ne part pas par la poste : exactement le bloc d'avant ce lot (point 4)", async () => {
  const { destinataireDuWordSelonCanal } = await import("./canal");
  const avant = blocDestinataire("prise_de_contact", projet);
  const nomEtAdresse = { recipient_name: "[Essai] Requérant", recipient_address: "[Essai] Route 1\n1700 Fribourg" };
  for (const channel of ["email", "telephone", null, undefined]) {
    const d = destinataireDuWordSelonCanal({ kind: "prise_de_contact", channel, ...nomEtAdresse });
    assert.equal(d, null, String(channel));
    assert.deepEqual(blocDestinataire("prise_de_contact", projet, d), avant);
  }
  // Seule une lettre par la poste prend son nom et son adresse ; une offre jamais.
  assert.deepEqual(destinataireDuWordSelonCanal({ kind: "prise_de_contact", channel: "courrier", ...nomEtAdresse }), ["[Essai] Requérant", "[Essai] Route 1", "1700 Fribourg"]);
  assert.equal(destinataireDuWordSelonCanal({ kind: "offre", channel: "courrier", ...nomEtAdresse }), null);
});
