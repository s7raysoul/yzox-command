import assert from "node:assert/strict";
import { test } from "node:test";
import { supprimerDuStockage } from "./stockage";

// Le résultat d'une suppression dans le stockage, lu (passage au navigateur, point 4). Faux stockage qui imite l'API : la liste
// des fichiers vraiment supprimés, sans erreur quand il n'en supprime aucun.

function seau(supprimables: Set<string>, panne = false) {
  const appels: string[][] = [];
  return {
    appels,
    remove: async (chemins: string[]) => {
      appels.push(chemins);
      if (panne) throw new TypeError("réseau");
      return { data: chemins.filter((c) => supprimables.has(c)).map((name) => ({ name })), error: null };
    },
  };
}

test("passage au navigateur, point 4 : une liste vide rendue = rien supprimé ; les restes sont rendus et notés (le nombre, jamais un nom)", async () => {
  const journal: unknown[][] = [];
  const origine = console.error;
  console.error = (...x: unknown[]) => void journal.push(x);
  try {
    // Tout part.
    assert.deepEqual(await supprimerDuStockage(seau(new Set(["a/1.xlsx", "a/2.xlsx"])), ["a/1.xlsx", "a/2.xlsx"], "essai"), { supprimes: 2, restes: [] });
    assert.equal(journal.length, 0);
    // Rien ne part (la règle d'accès ne le permet pas) : sans erreur de l'API, mais dit.
    assert.deepEqual(await supprimerDuStockage(seau(new Set()), ["a/1.xlsx"], "retirer une série"), { supprimes: 0, restes: ["a/1.xlsx"] });
    assert.deepEqual(journal.at(-1), ["Fichiers non supprimés du stockage", { geste: "retirer une série", demandes: 1, restes: 1 }]);
    // Une partie seulement ; les doublons et les vides ne comptent pas ; une panne laisse tout dans restes.
    assert.deepEqual(await supprimerDuStockage(seau(new Set(["a/1.xlsx"])), ["a/1.xlsx", "a/2.xlsx", "a/1.xlsx", ""], "essai"), { supprimes: 1, restes: ["a/2.xlsx"] });
    assert.deepEqual(await supprimerDuStockage(seau(new Set(["a/1.xlsx"]), true), ["a/1.xlsx"], "essai"), { supprimes: 0, restes: ["a/1.xlsx"] });
  } finally {
    console.error = origine;
  }
  // Par paquets de mille (la limite de l'API).
  const s = seau(new Set(Array.from({ length: 2500 }, (_, i) => `b/${i}`)));
  assert.equal((await supprimerDuStockage(s, Array.from({ length: 2500 }, (_, i) => `b/${i}`), "essai")).supprimes, 2500);
  assert.deepEqual(s.appels.map((p) => p.length), [1000, 1000, 500]);
});

test("passage au navigateur, point 4 : plus aucun appel direct à remove() du stockage dans l'application, tous lisent le résultat", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const fichiers = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? fichiers(join(d, e.name)) : /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
  const directs = fichiers("src")
    .filter((f) => f !== join("src", "lib", "stockage.ts"))
    .flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, n) => [f, n + 1, l] as const))
    .filter(([, , l]) => /\.remove\([^)]/.test(l) && !/classList|searchParams|\.delete\(/.test(l));
  assert.deepEqual(directs.map(([f, n]) => `${f}:${n}`), []);
});
