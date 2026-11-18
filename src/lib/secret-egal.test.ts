import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { test } from "node:test";
import { secretsEgaux } from "./secret-egal";

// Relecture du 18.11.2026 : un secret reçu (JOB_SECRET des tâches, jeton de l'agenda, signature d'un domaine) se compare en
// temps constant, à un seul endroit (secretsEgaux). Les jetons des devis ne se comparent jamais en clair : la base cherche leur
// empreinte (hashAcceptToken), et les égalités qui restent comparent deux empreintes lues en base.

test("secretsEgaux : vrai pour le même secret ; faux pour un autre, une autre longueur (sans lever), un vide ou une absence", () => {
  assert.equal(secretsEgaux("s3cret-essai", "s3cret-essai"), true);
  assert.equal(secretsEgaux("s3cret-essaj", "s3cret-essai"), false);
  assert.equal(secretsEgaux("court", "beaucoup-plus-long-que-le-secret-recu"), false);
  assert.equal(secretsEgaux("", ""), false);
  assert.equal(secretsEgaux(null, "x"), false);
  assert.equal(secretsEgaux("x", undefined), false);
});

const ROOT = join(import.meta.dirname, "..", "..");
function fichiers(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name);
    if (d.isDirectory()) return d.name === "node_modules" ? [] : fichiers(p);
    return /\.(ts|tsx|mts)$/.test(d.name) && !/\.test\./.test(d.name) ? [relative(ROOT, join(ROOT, p)).split(sep).join("/")] : [];
  });
}

test("garde-fou : aucun secret comparé par === ou !== ; timingSafeEqual seulement dans secretsEgaux ; la fonction des tâches l'emploie", () => {
  const code = [...fichiers("src"), ...fichiers("netlify")].map((f) => [f, readFileSync(join(ROOT, f), "utf8")] as const);
  const fautes = code.flatMap(([f, s]) =>
    s.split("\n").flatMap((l, i) =>
      /process\.env\.[A-Z_]*(SECRET|TOKEN|KEY)[A-Z_]*\s*[!=]==|[!=]==\s*process\.env\.[A-Z_]*(SECRET|TOKEN|KEY)|x-job-secret"\)\s*[!=]==/.test(l) ? [`${f}:${i + 1}`] : [],
    ),
  );
  assert.deepEqual(fautes, []);
  assert.deepEqual(code.filter(([, s]) => /timingSafeEqual\(/.test(s)).map(([f]) => f), ["src/lib/secret-egal.ts"]);
  assert.match(readFileSync(join(ROOT, "netlify/functions/jobs-background.mts"), "utf8"), /secretsEgaux\(req\.headers\.get\("x-job-secret"\), process\.env\.JOB_SECRET\)/);
  // Les jetons des devis : cherchés par leur empreinte, jamais comparés en clair.
  const accept = readFileSync(join(ROOT, "src/quotes/accept.ts"), "utf8");
  assert.match(accept, /\.eq\("accept_token_hash", hashAcceptToken\(token\)\)/);
  assert.deepEqual(code.filter(([, s]) => /\btoken\s*[!=]==\s*[a-z]/i.test(s.replace(/\/\/.*$/gm, ""))).map(([f]) => f), []);
});
