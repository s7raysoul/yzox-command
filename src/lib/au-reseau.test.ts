import assert from "node:assert/strict";
import { test } from "node:test";
import { auReseau, SANS_RESEAU, SANS_RESEAU_ENVOI } from "./au-reseau";

test("réseau coupé pendant un geste (copier, supprimer, relancer, abandonner, créer la fiche) : un message, pas la page d'erreur", async () => {
  const coupe = async (): Promise<{ error?: string; message?: string }> => {
    throw new TypeError("Failed to fetch");
  };
  assert.deepEqual(await auReseau(coupe), { error: SANS_RESEAU });
  assert.deepEqual(await auReseau(coupe, SANS_RESEAU_ENVOI), { error: SANS_RESEAU_ENVOI });
  assert.deepEqual(await auReseau(async (): Promise<{ error?: string; message?: string }> => ({ message: "Copié." })), { message: "Copié." });
  assert.deepEqual(await auReseau(async (): Promise<{ error?: string }> => ({ error: "Refusé." })), { error: "Refusé." });
});
