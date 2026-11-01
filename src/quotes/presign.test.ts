import assert from "node:assert/strict";
import { test } from "node:test";
import { pngDataUrl, signerMatches } from "./presign";

test("signature d'avance : même signataire malgré la casse et les espaces en trop", () => {
  assert.equal(signerMatches("Marc Sousa", "Marc Sousa"), true);
  assert.equal(signerMatches("marc sousa", "MARC SOUSA"), true);
  assert.equal(signerMatches("Marc  Sousa ", " Marc Sousa"), true);
  assert.equal(signerMatches("Hélène Favre", "HÉLÈNE FAVRE"), true);
});

test("signature d'avance : un autre signataire, des accents différents ou aucun signataire ne correspondent pas", () => {
  assert.equal(signerMatches("Rene Favre", "René Favre"), false);
  assert.equal(signerMatches("Marc Sousa", "Fabrice Sousa"), false);
  assert.equal(signerMatches("Marc Sousa", null), false);
  assert.equal(signerMatches("Marc Sousa", "  "), false);
});

test("signature d'avance : image en data URL PNG", () => {
  assert.equal(pngDataUrl(Buffer.from([0x89, 0x50])), "data:image/png;base64,iVA=");
});
