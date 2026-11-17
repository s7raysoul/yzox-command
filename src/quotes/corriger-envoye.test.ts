import assert from "node:assert/strict";
import { test } from "node:test";
import { avertissementCorrection, texteNouvelleVersion } from "./corriger-envoye";

const envoye = { version: 3, sent_at: "2026-11-16T10:00:00Z", sent_version: 3, sent_channel: "email", accepted_at: null };

test("corriger un devis envoyé : l'avertissement d'abord (lien ou main propre) ; pas pour un devis pas envoyé ou déjà corrigé", () => {
  assert.match(avertissementCorrection(envoye) ?? "", /^Ce devis est chez le client\. Si vous le corrigez, le lien qu'il a reçu ne vaudra plus/);
  assert.match(avertissementCorrection({ ...envoye, sent_channel: "lien" }) ?? "", /le lien qu'il a reçu/);
  assert.match(avertissementCorrection({ ...envoye, sent_channel: "main_propre" }) ?? "", /^Ce devis a été remis au client/);
  assert.equal(avertissementCorrection({ ...envoye, sent_at: null, sent_version: null }), null);
  assert.equal(avertissementCorrection({ ...envoye, version: 4 }), null);
  assert.equal(avertissementCorrection({ ...envoye, accepted_at: "2026-11-17T10:00:00Z" }), null);
});

test("l'ancien lien d'un devis renvoyé : une page sobre qui dit qu'une nouvelle version a été envoyée", () => {
  assert.deepEqual(texteNouvelleVersion("2026-001", "FS Carrelage (Essai)"), {
    titre: "Une nouvelle version vous a été envoyée",
    phrase: "Le devis n° 2026-001 a été corrigé et vous a été renvoyé : ouvrez le lien du dernier message reçu de FS Carrelage (Essai).",
    suite: "Vous ne le trouvez pas ? Demandez-le à FS Carrelage (Essai) : votre demande lui parvient aussitôt.",
  });
});

test("l'ancien lien d'un devis seulement renvoyé (même version, autre lien) : « Un nouveau lien vous a été envoyé », sans « corrigé »", () => {
  const texte = texteNouvelleVersion("2026-001", "FS Carrelage (Essai)", false);
  assert.equal(texte.titre, "Un nouveau lien vous a été envoyé");
  assert.equal(texte.phrase, "Le devis n° 2026-001 vous a été renvoyé avec un nouveau lien : ouvrez le lien du dernier message reçu de FS Carrelage (Essai).");
  assert.doesNotMatch(texte.phrase, /corrigé/);
});
