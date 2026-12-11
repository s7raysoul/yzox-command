import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sansCommentaires } from "@/outils-de-test/sans-commentaires";

// Les gardes des écrans « Devis à comparer » (relecture et vérificateur du 11.12.2026) : des règles lues dans le code, pour
// que les défauts trouvés au téléphone et au double appui ne reviennent pas.

function lister(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const f = join(dossier, n);
    return statSync(f).isDirectory() ? lister(f) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [f] : [];
  });
}
const ECRANS = [
  ...lister("src/app/(app)/(plein-ecran)/a-comparer"),
  ...lister("src/app/(app)/(coque)/a-comparer"),
  ...lister("src/app/(app)/_devis-a-comparer-ecrans"),
  "src/app/(app)/(coque)/parametres/plafond-devis-a-comparer.tsx",
];
const code = (f: string) => sansCommentaires(f, readFileSync(f, "utf8"));

test("écrans : un bandeau qui défile de côté est « relative » (un texte caché ne peut plus élargir la page au téléphone)", () => {
  const fautes = ECRANS.flatMap((f) => [...code(f).matchAll(/className="([^"]*\boverflow-x-auto\b[^"]*)"/g)].filter((m) => !/\brelative\b/.test(m[1])).map((m) => `${f} : ${m[1]}`));
  assert.deepEqual(fautes, []);
  assert.ok(ECRANS.some((f) => /overflow-x-auto/.test(code(f))), "le bandeau des filtres est bien trouvé");
});

test("écrans : la barre des entreprises qui défile (Filtres « defile », 16 px de débordement) a ses 4 px de plus que la page", () => {
  for (const f of ECRANS) {
    const lignes = code(f).split("\n").filter((l) => l.trim() && !l.trim().startsWith("//"));
    lignes.forEach((l, i) => {
      if (/<Filtres\b[^>]*\bdefile\b/.test(l)) assert.match(lignes[i - 1] ?? "", /className="px-1 lg:px-0"/, `${f} : la barre déborderait de la page`);
    });
  }
});

test("écrans : un seul appui à la fois sur un bouton qui écrit (verrou par référence, jamais l'état seul)", () => {
  const ecritures = /\b(faireUnGeste|relierAuChantier|relierAlArchitecte|retirerUneComparaison|effacerUnDevis|preparerMonDevis|changerDeCible|reglerLePlafond|lancerLaLecture|relancerLaLecture)\(/;
  for (const f of ECRANS.filter((x) => x.endsWith(".tsx"))) {
    const c = code(f);
    assert.doesNotMatch(c, /setEnCours\(true\)/, `${f} : un état seul ne garde pas d'un double appui`);
    // Un écran qui appelle une écriture prend le verrou (le geste central de la comparaison est appelé par des panneaux qui l'ont).
    if (ecritures.test(c)) assert.match(c, /useVerrou\(\)/, f);
  }
});

test("dépôt : une photo n'est jamais envoyée telle quelle (ses données de lieu et d'appareil) ; seul un PDF passe par la préparation des factures", () => {
  const f = "src/app/(app)/(plein-ecran)/a-comparer/nouveau/depot.tsx";
  const appels = [...code(f).matchAll(/preparerFichier\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(appels, ["pdf"]);
  assert.match(code(f), /photoRedessinee\(photos\[0\]\.fichier\)/);
});
