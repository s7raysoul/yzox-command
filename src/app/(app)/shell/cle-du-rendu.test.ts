import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cleDuRendu } from "./cle-du-rendu";

// La pastille de l'icône ne retient jamais la page (22.11.2026). Après une action qui redessine la page (choix d'entreprise,
// décision), React gardait l'écran d'avant jusqu'à la fin des lectures de la pastille : un Suspense déjà affiché ne revient pas
// à son attente pendant une transition. Mesuré en local aux conditions de la production (choix d'entreprise, pastille à lire) :
// Délais 2,0 s → 0,8 s, Chantiers 2,7 s → 1,2 s.

test("chaque rendu du serveur donne à la pastille une clé neuve", () => {
  const cles = new Set(Array.from({ length: 50 }, () => cleDuRendu()));
  assert.equal(cles.size, 50);
  for (const cle of cles) assert.match(cle, /^[0-9a-f-]{36}$/);
});

test("la mise en page pose la pastille dans un Suspense à clé neuve, son attente ne montre rien", () => {
  const mise = readFileSync("src/app/(app)/layout.tsx", "utf8");
  assert.match(mise, /<Suspense key=\{cleDuRendu\(\)\} fallback=\{<AppBadge count=\{null\} \/>\}>\s*<Pastille \/>\s*<\/Suspense>/);
  // Une seule pastille, un seul appel par rendu.
  assert.equal(mise.match(/cleDuRendu\(\)/g)?.length, 1);
  assert.equal(mise.match(/<Pastille \/>/g)?.length, 1);
  // L'attente (AppBadge sans nombre) n'affiche rien et ne touche pas au nombre d'avant sur l'icône.
  const badge = readFileSync("src/app/(app)/shell/app-badge.tsx", "utf8");
  assert.match(badge, /if \(count === null\) return;/);
  assert.match(badge, /\n  return null;\n\}/);
});
