import assert from "node:assert/strict";
import { test } from "node:test";
import { ENVOI_DEJA, ENVOI_FORMAT, ENVOI_IMPOSSIBLE, ENVOI_RESEAU, ENVOI_SESSION, ENVOI_TROP_GROS, phraseDuStockage } from "./envoi-fichier";

test("relecture finale, point 9 : un envoi refusé par le stockage, une phrase par cas, jamais le message brut", () => {
  assert.equal(phraseDuStockage({ statusCode: "413", message: "The object exceeded the maximum allowed size" }), ENVOI_TROP_GROS);
  assert.equal(phraseDuStockage({ statusCode: "400", error: "invalid_mime_type", message: "mime type text/plain is not supported" }), ENVOI_FORMAT);
  assert.equal(phraseDuStockage({ statusCode: "403", message: "new row violates row-level security policy" }), ENVOI_SESSION);
  assert.equal(phraseDuStockage({ statusCode: "400", message: "jwt expired" }), ENVOI_SESSION);
  assert.equal(phraseDuStockage({ statusCode: "409", message: "The resource already exists" }), ENVOI_DEJA);
  assert.equal(phraseDuStockage({ message: "Failed to fetch", name: "StorageUnknownError" }), ENVOI_RESEAU);
  assert.equal(phraseDuStockage({ statusCode: "500", message: "Internal Server Error" }), ENVOI_IMPOSSIBLE);
  assert.equal(phraseDuStockage(null), ENVOI_IMPOSSIBLE);
  for (const p of [ENVOI_TROP_GROS, ENVOI_FORMAT, ENVOI_SESSION, ENVOI_DEJA, ENVOI_RESEAU, ENVOI_IMPOSSIBLE]) assert.match(p, /^[A-ZÉ][^]*\.$/);
});
