import assert from "node:assert/strict";
import { test } from "node:test";
import { delaiRelecture, etatRedactions, planRelectures } from "./redactions";

const MAINTENANT = Date.parse("2026-11-16T10:00:00Z");
const t = (companyId: string, status: string, minutes: number) => ({ payload: { projectId: "p1", companyId }, status, created_at: new Date(MAINTENANT - minutes * 60_000).toISOString(), started_at: null });

test("rédactions : la dernière tâche de chaque entreprise dit si sa lettre s'écrit ou si la rédaction n'a pas abouti", () => {
  const e = etatRedactions([t("a", "running", 1), t("b", "error", 2), t("c", "error", 9), t("c", "done", 3), t("d", "running", 25), t("e", "queued", 30), t("e", "error", 2)], MAINTENANT);
  assert.deepEqual([...e.enCours], ["a"]);
  assert.deepEqual([...e.echouees].sort(), ["b", "e"], "c a réussi depuis son échec ; d est une tâche coupée");
});

test("relectures pendant une rédaction : 5 s, 10 s, puis toutes les 30 s", () => {
  assert.deepEqual([0, 1, 2, 9].map(delaiRelecture), [5_000, 10_000, 30_000, 30_000]);
});

test("relectures : arrêtées après 20 minutes, avec une dernière juste après pour ne pas laisser « La lettre se rédige… »", () => {
  const plan = planRelectures();
  assert.deepEqual(plan.slice(0, 3), [5_000, 10_000, 30_000]);
  assert.equal(plan.reduce((t, d) => t + d, 0), 20 * 60_000 + 5_000);
  assert.ok(plan.length < 45, `${plan.length} relectures, pas 240`);
});

test("dernier passage : la raison d'une rédaction qui n'a pas abouti se lit dans la barre, au-dessus de « Réessayer la lettre »", async () => {
  const { readFileSync } = await import("node:fs");
  const barre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/barre.tsx", "utf8");
  const preparer = barre.split("function BarrePreparer(")[1].split("\nfunction ")[0];
  // Dans le bouton principal de la barre (fixée en bas), jamais posée dans la page avant elle.
  assert.match(preparer, /principal=\{\s*message \? \(\s*<div className="flex flex-col gap-2">\s*<p role="alert"/);
  assert.doesNotMatch(preparer, /mx-4 mb-2/);
});

test("dernier passage : un seul mot pour la rédaction en file ou en cours, « se rédige » (en-tête, carte, bouton, liste)", async () => {
  const { readFileSync } = await import("node:fs");
  const lire = (p: string) => readFileSync(p, "utf8");
  const page = lire("src/app/(app)/(plein-ecran)/chantiers/[id]/page.tsx");
  // L'en-tête suit le bouton du bas (les tâches lues par la page), jamais « lettre à préparer » pendant la rédaction.
  // Le mot même du bouton (relecture : pendant une réécriture, le bouton dit « La lettre se réécrit… », l'en-tête aussi).
  assert.match(page, /actionVue\?\.sorte === "redaction"\s*\? `Gardé\$\{nomsLigne \? ` pour \$\{nomsLigne\}` : ""\}, \$\{motDuBouton\(actionVue\.libelle\)\}`/);
  assert.ok(page.indexOf("const phraseLettre = enReecriture") > 0, "la réécriture d'une lettre garde sa phrase, avant la règle commune");
  const motDuBouton = (libelle: string) => `${libelle.charAt(0).toLowerCase()}${libelle.slice(1)}`.replace(/…$/, "");
  assert.match(page, /return `\$\{libelle\.charAt\(0\)\.toLowerCase\(\)\}\$\{libelle\.slice\(1\)\}`\.replace\(\/…\$\/, ""\);/);
  assert.equal(motDuBouton("La lettre se réécrit…"), "la lettre se réécrit");
  assert.equal(motDuBouton("L'offre se rédige…"), "l'offre se rédige");
  assert.match(lire("src/app/(app)/(plein-ecran)/chantiers/[id]/la-lettre.tsx"), /Elle se rédige…/);
  assert.match(lire("src/chantiers/chantiers.ts"), /return neutre\(`\$\{offre \? "L'offre" : "La lettre"\} se rédige`\);/);
  for (const p of [
    "src/app/(app)/(plein-ecran)/chantiers/[id]/la-lettre.tsx",
    "src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx",
    "src/app/(app)/_decisions/suite-garde.ts",
    "src/app/(app)/(coque)/_aujourdhui/lettres-qui-se-preparent.tsx",
    "src/chantiers/tour.ts",
  ]) {
    assert.doesNotMatch(lire(p), /Elle s&apos;écrit|lettres? (?:par entreprise )?se prépare|en rédaction"/, p);
  }
});

test("étape 8 : une réécriture au « Garder » en cours se reconnaît (payload.reecrire)", () => {
  const r = (companyId: string, status: string, reecrire: boolean) => ({ ...t(companyId, status, 1), payload: { projectId: "p1", companyId, reecrire } });
  const e = etatRedactions([r("a", "running", true), r("b", "queued", false), r("c", "done", true)], MAINTENANT);
  assert.deepEqual([...e.reecritures], ["a"]);
  assert.deepEqual([...e.enCours].sort(), ["a", "b"]);
});
