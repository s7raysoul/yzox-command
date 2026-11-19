import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { test } from "node:test";

// Les tâches de fond de Netlify (netlify/functions : collecte du matin, rédaction des lettres, relances, architectes,
// récapitulatif) tournent hors de Next. Un module de Next (« next/headers », « next/cache »…) importé en tête d'un fichier
// qu'elles chargent, même de très loin, les empêche de démarrer : « Cannot find module …/next/headers » au chargement, et plus
// aucune tâche ne part (panne du 19.11.2026, de la mise en ligne de la v4 à sa correction : ni collecte du matin, ni lettre
// après un « Garder »). Rien ne le montre en local, où les tâches tournent dans le serveur de Next.
//
// Règle : dans tout ce que chargent ces fonctions, un module de Next se charge au moment de s'en servir
// (`const { headers } = await import("next/headers")` dans la fonction), jamais par un import en tête de fichier.

const RACINE = process.cwd();
const FONCTIONS = join(RACINE, "netlify", "functions");

/** Imports et réexports statiques (hors `import type`), sur une ou plusieurs lignes. */
const IMPORT = /^\s*(?:import|export)\s+(type\s+)?(?:[^;'"]*?\sfrom\s+)?['"]([^'"]+)['"]/gm;

function importsStatiques(fichier: string): string[] {
  const source = readFileSync(fichier, "utf8");
  const trouves: string[] = [];
  for (const m of source.matchAll(IMPORT)) if (!m[1]) trouves.push(m[2]);
  return trouves;
}

/** Le fichier du dépôt derrière un import relatif ou « @/… » ; null pour un paquet. */
function fichierDe(depuis: string, nom: string): string | null {
  const base = nom.startsWith("@/") ? join(RACINE, "src", nom.slice(2)) : nom.startsWith(".") ? normalize(join(dirname(depuis), nom)) : null;
  if (!base) return null;
  for (const candidat of [base, `${base}.ts`, `${base}.tsx`, `${base}.mts`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (/\.(m?ts|tsx)$/.test(candidat) && existsSync(candidat)) return candidat;
  }
  return null;
}

const estDeNext = (nom: string) => nom === "next" || nom.startsWith("next/") || nom === "server-only";

/** Tout ce qu'une fonction charge au démarrage, avec pour chaque import de Next le chemin qui y mène. */
function importsDeNext(entree: string): string[] {
  const venuDe = new Map<string, string | null>([[entree, null]]);
  const file = [entree];
  const fautes: string[] = [];
  while (file.length > 0) {
    const fichier = file.shift()!;
    for (const nom of importsStatiques(fichier)) {
      if (estDeNext(nom)) {
        const chemin: string[] = [];
        for (let f: string | null = fichier; f; f = venuDe.get(f) ?? null) chemin.push(f.slice(RACINE.length + 1));
        fautes.push(`« ${nom} » importé par ${chemin.join(" ← ")}`);
        continue;
      }
      const suivant = fichierDe(fichier, nom);
      if (suivant && !venuDe.has(suivant)) {
        venuDe.set(suivant, fichier);
        file.push(suivant);
      }
    }
  }
  return fautes;
}

test("les tâches de fond de Netlify ne chargent aucun module de Next au démarrage", () => {
  const fonctions = readdirSync(FONCTIONS).filter((f) => /\.m?ts$/.test(f));
  assert.ok(fonctions.length >= 5, "les cinq fonctions de netlify/functions sont lues");
  for (const f of fonctions) {
    assert.deepEqual(importsDeNext(join(FONCTIONS, f)), [], `${f} : un module de Next est importé au chargement`);
  }
});

test("le contrôle voit bien un import de Next (il ne passe pas à vide)", () => {
  assert.equal(estDeNext("next/headers"), true);
  assert.equal(estDeNext("next/cache"), true);
  assert.equal(estDeNext("server-only"), true);
  assert.equal(estDeNext("@/lib/supabase/admin"), false);
  // Les quatre fichiers corrigés chargent toujours Next, mais au moment de s'en servir : le contrôle ne les compte pas.
  for (const f of ["src/lib/site-url.ts", "src/lib/supabase/server.ts", "src/quotes/adresse-des-devis.ts", "src/quotes/accept.ts"]) {
    const source = readFileSync(join(RACINE, f), "utf8");
    assert.match(source, /await import\("next\/(headers|cache)"\)/, `${f} charge Next au moment de s'en servir`);
    assert.deepEqual(importsStatiques(join(RACINE, f)).filter(estDeNext), [], `${f} n'importe plus Next en tête de fichier`);
  }
});
