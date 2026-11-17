import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { creerLesDevisSurPlans, type AccesSurPlans } from "./sur-plans";

// « Nouveau devis » sur plans pour plusieurs entreprises : un faux stockage (dossier → plans) et une fausse lecture qui
// efface son dossier en finissant, comme runQuote. Aucune base, aucune IA.

const DEPOSE = "plans/c1/d0";

function acces({ premiereEchoue = false, creationRatee = [] as string[] } = {}) {
  const stockage = new Map<string, string[]>([[DEPOSE, ["01-plan.pdf", "02-coupe.pdf"]]]);
  const gestes: string[] = [];
  const lus = new Map<string, string[]>();
  let n = 0;
  const a: AccesSurPlans = {
    copier: async (companyId) => {
      gestes.push(`copier ${companyId}`);
      const plans = stockage.get(DEPOSE);
      if (!plans?.length) return { error: "Les plans ne sont plus là : déposez-les à nouveau." };
      const folder = `plans/${companyId}/d${++n}`;
      stockage.set(folder, [...plans]);
      return { folder };
    },
    creer: async (companyId) => (gestes.push(`créer ${companyId}`), creationRatee.includes(companyId) ? { error: "Création impossible (Essai)." } : { quoteId: `q-${companyId}`, companyId }),
    relire: async () => ({ version: 0, clientId: "k1" }),
    joindre: async (quoteId, _v, folder) => {
      gestes.push(`lire ${quoteId}`);
      // La lecture reçoit les plans de son dossier, puis l'efface (fin ou échec, comme runQuote).
      lus.set(quoteId, stockage.get(folder) ?? []);
      if (premiereEchoue && quoteId === "q-c1") stockage.delete(folder);
      return {};
    },
    retirer: async (_c, folder) => void (gestes.push(`retirer ${folder}`), stockage.delete(folder)),
  };
  return { a, gestes, lus, stockage };
}

test("plusieurs entreprises, la première lecture échoue aussitôt (dossier effacé) : les autres devis ont bien leurs plans", async () => {
  const { a, gestes, lus } = acces({ premiereEchoue: true });
  const r = await creerLesDevisSurPlans(["c1", "c2", "c3"], DEPOSE, undefined, a);
  assert.deepEqual(r, { quoteIds: ["q-c1", "q-c2", "q-c3"], erreurs: [] });
  // Toutes les copies avant la moindre lecture.
  assert.deepEqual(gestes.slice(0, 2), ["copier c2", "copier c3"]);
  assert.ok(gestes.indexOf("lire q-c1") > gestes.indexOf("copier c3"));
  for (const q of ["q-c1", "q-c2", "q-c3"]) assert.deepEqual(lus.get(q), ["01-plan.pdf", "02-coupe.pdf"]);
});

test("la première création ratée : aucun devis, aucun dossier lu, les copies retirées aussi ; une suivante ratée : seule sa copie part", async () => {
  const premier = acces({ creationRatee: ["c1"] });
  assert.deepEqual(await creerLesDevisSurPlans(["c1", "c2"], DEPOSE, undefined, premier.a), { error: "Création impossible (Essai)." });
  assert.equal(premier.gestes.some((g) => g.startsWith("lire")), false);
  assert.deepEqual([...premier.stockage.keys()], []);
  const second = acces({ creationRatee: ["c2"] });
  const r = await creerLesDevisSurPlans(["c1", "c2", "c3"], DEPOSE, undefined, second.a);
  assert.deepEqual(r, { quoteIds: ["q-c1", "q-c3"], erreurs: ["Création impossible (Essai)."] });
  assert.ok(second.gestes.includes("retirer plans/c2/d1"));
  assert.deepEqual(second.lus.get("q-c3"), ["01-plan.pdf", "02-coupe.pdf"]);
});

test("creerUnDevisSurPlans passe par creerLesDevisSurPlans : plus de lecture lancée dans la boucle des copies", () => {
  const actions = readFileSync(join(process.cwd(), "src/app/(app)/_devis/actions.ts"), "utf8");
  const action = actions.slice(actions.indexOf("export async function creerUnDevisSurPlans("), actions.indexOf("export async function suivreLaLecture("));
  assert.match(action, /await creerLesDevisSurPlans\(ids, folder, input\.clientId, \{/);
  assert.doesNotMatch(action, /for \(const \[i, companyId\] of ids\.entries\(\)\)/);
});
