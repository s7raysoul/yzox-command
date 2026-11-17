import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { refusDeLaBase } from "./garde-envoi";
import { CODES_DES_DEVIS, PHRASES_DES_REFUS, phraseDuRefus } from "./refus-de-la-base";

test("chaque code YZ des devis a sa phrase, claire et complète", () => {
  for (const code of CODES_DES_DEVIS) {
    const phrase = PHRASES_DES_REFUS[code];
    assert.ok(typeof phrase === "string" && phrase.length > 20, code);
    assert.match(phrase, /^[A-ZÀ-Ý]/u, code);
    assert.match(phrase, /[.»]$/u, code);
    assert.doesNotMatch(phrase, /YZ0|errcode|exception/i, code);
  }
});

test("tout code YZ01x posé par les migrations des devis est dans la liste (sinon : ajouter sa phrase)", () => {
  const dossier = join(process.cwd(), "supabase/migrations");
  const codes = new Set<string>();
  for (const f of readdirSync(dossier).filter((n) => /^20261117(2[0-9])0000_/.test(n))) {
    for (const m of readFileSync(join(dossier, f), "utf8").matchAll(/errcode\s*=\s*'(YZ01\d)'/g)) codes.add(m[1]);
  }
  assert.ok(codes.size > 0);
  for (const code of codes) assert.ok((CODES_DES_DEVIS as readonly string[]).includes(code), `${code} sans phrase`);
});

test("une erreur reçue de la base : sa phrase, ou la phrase précise du geste ; null pour tout autre code", () => {
  assert.equal(phraseDuRefus({ code: "YZ016" }), "Cette entreprise a un devis signé : elle ne peut pas être supprimée.");
  assert.equal(phraseDuRefus({ code: "YZ017" }), "Cette réponse est partie chez le client : elle ne se modifie plus.");
  assert.equal(phraseDuRefus({ code: "YZ010" }, { YZ010: "Précis." }), "Précis.");
  assert.equal(phraseDuRefus({ code: "23505" }), null);
  assert.equal(phraseDuRefus({ code: "YZ001" }), null);
  assert.equal(phraseDuRefus(null), null);
  // L'ancien point d'entrée des devis passe par la même liste.
  assert.equal(refusDeLaBase({ code: "YZ011" }), PHRASES_DES_REFUS.YZ011);
  assert.equal(refusDeLaBase({ code: "YZ010" }, "Signé (Essai)."), "Signé (Essai).");
});

test("YZ019 (devis parti chez le client, 20261117250000) : la phrase de « Supprimer ce devis », la même que le refus du code", async () => {
  const { phraseDuRefus } = await import("./refus-de-la-base");
  const { DEVIS_ENVOYE_SUPPRESSION } = await import("./garde-envoi");
  assert.equal(phraseDuRefus({ code: "YZ019" }), DEVIS_ENVOYE_SUPPRESSION);
});
