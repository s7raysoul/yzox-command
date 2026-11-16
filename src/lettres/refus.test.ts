import assert from "node:assert/strict";
import { test } from "node:test";
import { ADRESSE_REFUSEE } from "@/mail/send";
import { estAdresseRefusee } from "./refus";

test("l'adresse refusée du serveur d'envoi est reconnue, et rien d'autre", () => {
  assert.equal(estAdresseRefusee(ADRESSE_REFUSEE), true);
  assert.equal(estAdresseRefusee("La réponse n'est pas arrivée : regardez dans « Envoyés »."), false);
  assert.equal(estAdresseRefusee(null), false);
});
