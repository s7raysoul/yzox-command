import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { sansCommentaires } from "@/outils-de-test/sans-commentaires";

// Les devis reçus (« Devis à comparer ») restent aux administrateurs : rien de ce que voit un client ne les charge, et
// « Préparer mon devis » ne lit ni le prix d'achat ni le module des achats. La garde de proche en proche depuis les pièces du
// client (PDF, e-mails, Excel, page du client, envois) est dans src/achats/prix-achat.test.ts, qui suit aussi src/devis-recus/.

function lister(dossier: string): string[] {
  return readdirSync(dossier).flatMap((n) => {
    const f = join(dossier, n);
    return statSync(f).isDirectory() ? lister(f) : /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n) ? [f] : [];
  });
}

/**
 * Les seuls fichiers hors du module qui pourront le charger : ses écrans, ses actions, sa tâche de fond (à remplir quand ils
 * existeront, un par un, en connaissance de cause). Rien sous src/app/devis, src/app/apercu, src/quotes, src/mail.
 */
const PERMIS: readonly RegExp[] = [
  /^src\/app\/\(app\)\/\((plein-ecran|coque)\)\/a-comparer\//,
  /^src\/app\/\(app\)\/_devis-a-comparer(-ecrans)?\//,
  /^src\/jobs\/run\.ts$/,
  /^scripts\//,
];
const JAMAIS = /^src\/(app\/devis|app\/apercu|app\/api\/devis|quotes|mail|offers|contacts)\//;

test("devis reçus : seuls leurs écrans, leurs actions et leur tâche de fond pourront les charger ; jamais une pièce du client", () => {
  // Un chargement : un import du module, une lecture d'une table, un appel d'une fonction. Les types générés de la base et la
  // liste des fonctions de la file des lectures ne font que les nommer.
  const importeurs = [...lister("src"), ...lister("scripts")]
    .filter((f) => !f.startsWith("src/devis-recus/") && f !== "src/lib/database.types.ts")
    .filter((f) => /@\/devis-recus|\.from\(\s*["']devis_recus|\.rpc\(\s*["']devis_recus?_/.test(sansCommentaires(f, readFileSync(f, "utf8"))));
  assert.deepEqual(importeurs.filter((f) => !PERMIS.some((p) => p.test(f))), [], "un fichier hors des écrans permis charge les devis reçus");
  assert.deepEqual(importeurs.filter((f) => JAMAIS.test(f)), []);
  // Aujourd'hui : les actions des écrans (pas encore d'écran), la tâche de fond par run.ts, le script de l'essai payant. Un
  // nouvel importeur fait échouer l'essai : à décider en connaissance de cause.
  assert.deepEqual(importeurs.sort(), [
    "scripts/essai-chaine-devis-recus.ts",
    "scripts/essai-lecture-devis-recus-ecrans.ts",
    "scripts/essai-lecture-devis-recus.ts",
    "src/app/(app)/(plein-ecran)/a-comparer/nouveau/depot.tsx",
    "src/app/(app)/_devis-a-comparer/actions.ts",
    "src/app/(app)/_devis-a-comparer/lire.ts",
    "src/jobs/run.ts",
  ]);
});

test("préparer mon devis : ni le module des achats, ni le champ du prix d'achat", () => {
  const code = sansCommentaires("src/devis-recus/brouillon.ts", readFileSync("src/devis-recus/brouillon.ts", "utf8"));
  assert.doesNotMatch(code, /@\/achats|prix_achat|coutsMateriel|CoutMateriel|\.interne\b/);
});

/** Les fichiers du lot : son module, ses actions, ses écrans, son réglage du plafond. */
function fichiersDuLot(): string[] {
  const app = lister("src/app");
  return [
    ...lister("src/devis-recus"),
    ...app.filter((f) => /^src\/app\/\(app\)\/(_devis-a-comparer(-ecrans)?|\((plein-ecran|coque)\)\/a-comparer)\//.test(f)),
    "src/app/(app)/(coque)/parametres/plafond-devis-a-comparer.tsx",
  ];
}

test("devis à comparer : aucune adresse interne ne commence par « /devis » (le proxy la range dans l'espace du client)", () => {
  // Une adresse écrite en texte : "/devis…", '/devis…', `/devis…` (lien, redirection, revalidatePath, adresse rendue).
  // « /chantiers/devis/<id> » (l'éditeur de ses devis) reste permis : elle ne commence pas par « /devis ».
  const fautifs = fichiersDuLot().flatMap((f) => {
    const code = sansCommentaires(f, readFileSync(f, "utf8"));
    return [...code.matchAll(/["'`]\/devis(?=[/"'`?#$-]|[a-z])/g)].map((m) => `${f} : ${code.slice(m.index, m.index + 40)}`);
  });
  assert.deepEqual(fautifs, []);
  assert.ok(fichiersDuLot().length > 20, "les écrans du lot sont bien trouvés");
});
