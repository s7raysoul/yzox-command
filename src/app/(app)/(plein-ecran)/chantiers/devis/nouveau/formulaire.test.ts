import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Décision du patron (17.11.2026) : un nom tapé en créant un devis entre d'office au carnet ; la case est cochée d'avance,
// décochable. Rien à changer à l'écran : ce test le garde.

const formulaire = readFileSync(fileURLToPath(new URL("./formulaire.tsx", import.meta.url)), "utf8");

test("nouveau devis : « Le mettre dans mon carnet de clients » cochée d'avance, décochable, et une seule fiche pour tous les devis créés", () => {
  assert.match(formulaire, /const \[auCarnet, setAuCarnet\] = useState\(true\);/);
  assert.match(formulaire, /<input type="checkbox" checked=\{auCarnet\} onChange=\{\(e\) => setAuCarnet\(e\.target\.checked\)\}/);
  assert.match(formulaire, /if \(!clientId && auCarnet && nom\.trim\(\)\) \{/);
});
