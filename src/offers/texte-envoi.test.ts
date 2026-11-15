import assert from "node:assert/strict";
import { test } from "node:test";
import { DELAI_CONFIRMATION_MS, ENVOI_EN_COURS, envoiEnSuspens, envoiNonConfirme, etatEnvoi, sansEnvoiEnSuspens, texteEnvoi, texteRenvoi } from "./texte-envoi";

const MAINTENANT = Date.parse("2026-11-15T10:00:00.000Z");
const il_y_a = (ms: number) => new Date(MAINTENANT - ms).toISOString();

test("envoi en suspens : en cours les cinq premières minutes, non confirmé ensuite ; seulement une offre « envoyée » marquée", () => {
  const marquee = (sent_at: string | null) => ({ status: "envoye", send_error: ENVOI_EN_COURS, sent_at });
  assert.equal(etatEnvoi(marquee(il_y_a(30_000)), MAINTENANT), "en_cours");
  assert.equal(etatEnvoi(marquee(il_y_a(DELAI_CONFIRMATION_MS - 1)), MAINTENANT), "en_cours");
  assert.equal(etatEnvoi(marquee(il_y_a(DELAI_CONFIRMATION_MS)), MAINTENANT), "non_confirme");
  assert.equal(etatEnvoi(marquee(null), MAINTENANT), "non_confirme", "sans date, on ne sait pas : non confirmé");
  assert.equal(envoiNonConfirme(marquee(il_y_a(30_000)), MAINTENANT), false, "pas de « Renvoyer » pendant un envoi normal");
  assert.equal(envoiEnSuspens(marquee(il_y_a(30_000))), true);
  assert.equal(etatEnvoi({ status: "envoye", send_error: null, sent_at: il_y_a(1) }, MAINTENANT), null);
  assert.equal(etatEnvoi({ status: "envoye", send_error: "boîte pleine", sent_at: il_y_a(1) }, MAINTENANT), null, "une erreur d'envoi n'est pas la marque");
  assert.equal(etatEnvoi({ status: "pret", send_error: ENVOI_EN_COURS, sent_at: null }, MAINTENANT), null);
  assert.deepEqual([texteEnvoi("en_cours"), texteEnvoi(null)], ["Envoi en cours…", null]);
  assert.equal(texteRenvoi("essai@example.invalid"), "Si le premier e-mail est en fait parti, essai@example.invalid le recevra deux fois.");
});

test("relances : sans les envois en suspens", () => {
  const envois = [
    { id: "a", send_error: null },
    { id: "b", send_error: ENVOI_EN_COURS },
    { id: "c", send_error: "ancienne erreur" },
  ];
  assert.deepEqual(
    sansEnvoiEnSuspens(envois).map((d) => d.id),
    ["a", "c"],
  );
});
