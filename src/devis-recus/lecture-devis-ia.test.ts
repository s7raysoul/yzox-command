import assert from "node:assert/strict";
import { test } from "node:test";
import { DEVIS_RECU_MODEL, requeteDevis } from "./lecture-devis-ia";
import { SCHEMA_DEVIS } from "./lecture-devis";

// La requête seulement : aucun appel au service d'IA (rien de payé, aucune clé lue).

test("la requête : le fichier en base64 dans le message, la consigne, la sortie structurée ; Haiku par défaut", () => {
  const pdf = requeteDevis({ modele: DEVIS_RECU_MODEL, fichier: { mediaType: "application/pdf", data: new Uint8Array([37, 80, 68, 70]) }, groupe: ["Groupe Essai SA"], effort: "low" });
  assert.equal(pdf.model, process.env.DEVIS_RECU_MODEL || "claude-haiku-5-5");
  const bloc = pdf.messages[0].content[0];
  assert.equal(bloc.type, "document");
  assert.deepEqual((bloc as { source: unknown }).source, { type: "base64", media_type: "application/pdf", data: "JVBERg==" });
  assert.match(pdf.system[0].text, /Groupe Essai SA/);
  assert.equal(pdf.output_config.format.schema, SCHEMA_DEVIS);
  const photo = requeteDevis({ modele: "m", fichier: { mediaType: "image/webp", data: new Uint8Array([1]) }, groupe: [], effort: "medium" });
  assert.equal(photo.messages[0].content[0].type, "image");
  assert.equal(photo.output_config.effort, "medium");
});
