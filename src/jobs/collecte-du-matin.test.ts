import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { digestSubject, sectionCollecteArretee } from "@/digest/build";
import {
  COLLECTE_ARRETEE,
  REGLAGE_ILLISIBLE,
  REGLAGE_IMPOSSIBLE,
  REGLAGE_RESERVE,
  collecteArreteePourLeRecap,
  collecteDuMatinPourLeRecap,
  decisionDuMatin,
  lireCollecteDuMatin,
  obeitALInterrupteur,
  reglerCollecteDuMatin,
  texteArretee,
  type CollecteDuMatin,
} from "./collecte-du-matin";

type Admin = Parameters<typeof lireCollecteDuMatin>[0];

const AUTEUR = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

type Reponse = { data: unknown; error: { message: string } | null };

/**
 * Faux client admin : la lecture de app_settings rend `lecture`, celle de jobs rend `taches` (et note ses filtres), l'appel
 * de la fonction rend `rpc` et note ses paramètres.
 */
function faux({ lecture, taches, rpc }: { lecture?: () => Reponse; taches?: () => Reponse; rpc?: Reponse }) {
  const appels: { fn: string; args: unknown }[] = [];
  const filtres: unknown[][] = [];
  const lues: string[] = [];
  const requete = (reponse: () => Reponse) => {
    const r = {
      select: () => r,
      eq: (...args: unknown[]) => (filtres.push(["eq", ...args]), r),
      gte: (...args: unknown[]) => (filtres.push(["gte", ...args]), r),
      order: () => r,
      limit: () => r,
      maybeSingle: async () => reponse(),
    };
    return r;
  };
  const admin = {
    from: (table: string) => {
      lues.push(table);
      if (table === "jobs") return requete(taches ?? (() => ({ data: null, error: null })));
      assert.equal(table, "app_settings");
      return requete(lecture ?? (() => ({ data: null, error: null })));
    },
    rpc: async (fn: string, args: unknown) => {
      appels.push({ fn, args });
      return rpc ?? { data: null, error: null };
    },
  } as unknown as Admin;
  return { admin, appels, filtres, lues };
}

// La console d'erreur est coupée pendant les cas d'échec (ils écrivent dans le journal, c'est voulu).
async function sansConsole<T>(fn: () => Promise<T>) {
  const avant = console.error;
  const ecrits: unknown[][] = [];
  console.error = (...args: unknown[]) => void ecrits.push(args);
  try {
    return { rendu: await fn(), ecrits };
  } finally {
    console.error = avant;
  }
}

test("lecture : ligne absente, la collecte est en marche", async () => {
  const { admin } = faux({ lecture: () => ({ data: null, error: null }) });
  assert.deepEqual(await lireCollecteDuMatin(admin), { active: true, changeeLe: null, changeePar: null, lu: true });
});

test("lecture : arrêtée, avec la date et l'auteur", async () => {
  const { admin } = faux({
    lecture: () => ({
      data: { daily_collect_enabled: false, daily_collect_changed_at: "2026-11-15T09:30:00Z", daily_collect_changed_by: AUTEUR },
      error: null,
    }),
  });
  assert.deepEqual(await lireCollecteDuMatin(admin), { active: false, changeeLe: "2026-11-15T09:30:00Z", changeePar: AUTEUR, lu: true });
});

test("lecture : en marche", async () => {
  const { admin } = faux({
    lecture: () => ({ data: { daily_collect_enabled: true, daily_collect_changed_at: null, daily_collect_changed_by: null }, error: null }),
  });
  assert.equal((await lireCollecteDuMatin(admin)).active, true);
});

test("lecture impossible (erreur rendue) : dans le doute la collecte part, et c'est écrit dans le journal", async () => {
  const { admin } = faux({ lecture: () => ({ data: null, error: { message: "connexion perdue" } }) });
  const { rendu, ecrits } = await sansConsole(() => lireCollecteDuMatin(admin));
  assert.deepEqual(rendu, { active: true, changeeLe: null, changeePar: null, lu: false });
  assert.equal(ecrits.length, 1);
  assert.match(String(ecrits[0].join(" ")), /connexion perdue/);
});

test("lecture impossible (exception) : la collecte part quand même", async () => {
  const { admin } = faux({
    lecture: () => {
      throw new Error("réseau");
    },
  });
  const { rendu, ecrits } = await sansConsole(() => lireCollecteDuMatin(admin));
  assert.equal(rendu.active, true);
  assert.equal(rendu.lu, false);
  assert.equal(ecrits.length, 1);
});

test("réglage : la fonction de la base reçoit la position et l'auteur, le nouvel état est rendu", async () => {
  const { admin, appels } = faux({ rpc: { data: { active: false, changed_at: "2026-11-15T09:30:00Z", changed_by: AUTEUR }, error: null } });
  const rendu = await reglerCollecteDuMatin(admin, { active: false, auteur: AUTEUR, administrateur: true });
  assert.deepEqual(appels, [{ fn: "regler_collecte_du_matin", args: { p_active: false, p_auteur: AUTEUR } }]);
  assert.deepEqual(rendu, { etat: { active: false, changeeLe: "2026-11-15T09:30:00Z", changeePar: AUTEUR, lu: true } });
});

test("réglage : remise en route", async () => {
  const { admin, appels } = faux({ rpc: { data: { active: true, changed_at: "2026-11-16T07:00:00Z", changed_by: AUTEUR }, error: null } });
  const rendu = await reglerCollecteDuMatin(admin, { active: true, auteur: AUTEUR, administrateur: true });
  assert.equal((appels[0].args as { p_active: boolean }).p_active, true);
  assert.ok("etat" in rendu && rendu.etat.active);
});

test("réglage : échec de la base, message clair et rien d'autre", async () => {
  const { admin } = faux({ rpc: { data: null, error: { message: "auteur introuvable" } } });
  const { rendu, ecrits } = await sansConsole(() => reglerCollecteDuMatin(admin, { active: false, auteur: AUTEUR, administrateur: true }));
  assert.deepEqual(rendu, { error: REGLAGE_IMPOSSIBLE });
  assert.equal(ecrits.length, 1);
});

test("réglage : une position qui n'est pas oui ou non est refusée sans appeler la base", async () => {
  for (const active of ["false", null, undefined, 0]) {
    const { admin, appels } = faux({});
    const rendu = await reglerCollecteDuMatin(admin, { active, auteur: AUTEUR, administrateur: true });
    assert.ok("error" in rendu);
    assert.equal(appels.length, 0);
  }
});

test("réglage : un membre qui n'est pas administrateur est refusé, sans appeler la base", async () => {
  for (const active of [true, false]) {
    const { admin, appels } = faux({ rpc: { data: { active }, error: null } });
    const rendu = await reglerCollecteDuMatin(admin, { active, auteur: AUTEUR, administrateur: false });
    assert.deepEqual(rendu, { error: REGLAGE_RESERVE });
    assert.equal(appels.length, 0);
  }
});

// ——— Que fait cette tâche ? ———

const EN_MARCHE: CollecteDuMatin = { active: true, changeeLe: null, changeePar: null, lu: true };
const ARRETEE: CollecteDuMatin = { active: false, changeeLe: "2026-11-14T18:00:00Z", changeePar: AUTEUR, lu: true };
const ILLISIBLE: CollecteDuMatin = { ...EN_MARCHE, lu: false };

test("décision : collecte du matin arrêtée, elle ne part pas et le dit", () => {
  const tache = { type: "daily", payload: { matin: true } };
  assert.equal(obeitALInterrupteur(tache), true);
  assert.deepEqual(decisionDuMatin(tache, ARRETEE), { part: false, skipped: COLLECTE_ARRETEE });
  assert.deepEqual(decisionDuMatin(tache, EN_MARCHE), { part: true });
});

test("décision : réglage illisible, la tâche du matin part et le dit", () => {
  for (const type of ["daily", "architects"]) {
    assert.deepEqual(decisionDuMatin({ type, payload: { matin: true } }, ILLISIBLE), { part: true, reglage: REGLAGE_ILLISIBLE });
  }
});

test("décision : carnet des architectes du matin, arrêté avec la collecte", () => {
  const tache = { type: "architects", payload: { matin: true } };
  assert.equal(obeitALInterrupteur(tache), true);
  assert.deepEqual(decisionDuMatin(tache, ARRETEE), { part: false, skipped: COLLECTE_ARRETEE });
});

test("décision : un bouton part toujours, même collecte arrêtée", () => {
  // « Lancer la collecte », « Chercher les e-mails », « Chercher l'e-mail » d'un bureau (même marqué matin par erreur).
  for (const tache of [
    { type: "daily", payload: {} },
    { type: "daily", payload: null },
    { type: "daily", payload: { matin: "true" } },
    { type: "architects", payload: {} },
    { type: "architects", payload: { matin: true, architectId: AUTEUR } },
  ]) {
    assert.equal(obeitALInterrupteur(tache), false, JSON.stringify(tache));
    assert.deepEqual(decisionDuMatin(tache, ARRETEE), { part: true });
  }
});

test("décision : relances et récapitulatif n'obéissent jamais à l'interrupteur", () => {
  for (const type of ["followups", "digest", "drafts", "collect"]) {
    assert.equal(obeitALInterrupteur({ type, payload: { matin: true } }), false, type);
    assert.deepEqual(decisionDuMatin({ type, payload: { matin: true } }, ARRETEE), { part: true });
  }
});

// ——— Le récapitulatif dit ce qui s'est passé à 5 h ———

test("récapitulatif : la tâche du matin a collecté (même si l'interrupteur est arrêté depuis)", () => {
  assert.equal(collecteArreteePourLeRecap({ result: { started: ["a", "b"] } }, ARRETEE), false);
  // Tâche encore en cours ou en échec (pas de résultat) : elle a essayé, ce n'est pas un arrêt.
  assert.equal(collecteArreteePourLeRecap({ result: null }, ARRETEE), false);
});

test("récapitulatif : la tâche du matin n'a pas collecté (même si l'interrupteur est remis en route depuis)", () => {
  assert.equal(collecteArreteePourLeRecap({ result: { skipped: COLLECTE_ARRETEE, started: [] } }, EN_MARCHE), true);
});

test("récapitulatif : pas de tâche du matin, l'interrupteur décide", () => {
  assert.equal(collecteArreteePourLeRecap(null, EN_MARCHE), false);
  assert.equal(collecteArreteePourLeRecap(null, ARRETEE), true);
});

test("récapitulatif : la tâche est cherchée depuis le récapitulatif précédent, parmi celles du matin", async () => {
  const since = new Date("2026-11-14T05:45:00Z");
  const { admin, filtres, lues } = faux({ taches: () => ({ data: { result: { skipped: COLLECTE_ARRETEE } }, error: null }) });
  assert.deepEqual(await collecteDuMatinPourLeRecap(admin, since), { arretee: true, trace: null });
  assert.deepEqual(filtres, [
    ["eq", "type", "daily"],
    ["eq", "payload->>matin", "true"],
    ["gte", "created_at", since.toISOString()],
  ]);
  // Tâche trouvée : le réglage n'est pas lu.
  assert.deepEqual(lues, ["jobs"]);
});

test("récapitulatif : sans tâche, le réglage décide ; illisible, collectée et tracé", async () => {
  const since = new Date("2026-11-14T05:45:00Z");
  const arretee = faux({
    lecture: () => ({ data: { daily_collect_enabled: false, daily_collect_changed_at: null, daily_collect_changed_by: null }, error: null }),
  });
  assert.deepEqual(await collecteDuMatinPourLeRecap(arretee.admin, since), { arretee: true, trace: null });
  const illisible = faux({
    taches: () => ({ data: null, error: { message: "délai dépassé" } }),
    lecture: () => ({ data: null, error: { message: "délai dépassé" } }),
  });
  const { rendu } = await sansConsole(() => collecteDuMatinPourLeRecap(illisible.admin, since));
  assert.equal(rendu.arretee, false);
  assert.ok(rendu.trace);
});

test("« Arrêtée le … par … »", () => {
  const arretee: Pick<CollecteDuMatin, "active" | "changeeLe"> = { active: false, changeeLe: "2026-11-15T22:30:00Z" };
  // Date suisse : 23 h 30 le 15 à Zurich.
  assert.equal(texteArretee(arretee, "Marc Sousa"), "Arrêtée le 15.11.2026 par Marc Sousa.");
  assert.equal(texteArretee(arretee, null), "Arrêtée le 15.11.2026.");
  assert.equal(texteArretee({ active: false, changeeLe: null }, "Marc Sousa"), "Arrêtée.");
  assert.equal(texteArretee({ active: true, changeeLe: "2026-11-15T09:30:00Z" }, "Marc Sousa"), null);
});

test("récapitulatif : collecte arrêtée et aucun nouveau projet, l'objet le dit au lieu de « aucun nouveau projet »", () => {
  assert.match(digestSubject({ date: "15.11.2026", projects: 0, collecteArretee: true }), /: collecte automatique arrêtée$/);
  assert.match(digestSubject({ date: "15.11.2026", projects: 0 }), /: aucun nouvel avis$/);
  // Une collecte lancée à la main a trouvé des projets : on les annonce.
  assert.match(digestSubject({ date: "15.11.2026", projects: 3, forts: 1, collecteArretee: true }), /: 3 nouveaux avis pour le groupe, dont 1 noté 4 ou 5$/);
  const section = sectionCollecteArretee((path) => `https://exemple.invalid${path}`);
  assert.equal(section.title, "Collecte automatique arrêtée");
  assert.equal(section.groups[0].lines[0].href, "https://exemple.invalid/parametres#collecte-du-matin");
  assert.doesNotMatch(section.groups[0].lines[0].text, /Aucun nouveau projet pertinent/);
});

// ——— Tâches planifiées du matin ———

const FONCTIONS = join(process.cwd(), "netlify/functions");
const lire = (nom: string) => readFileSync(join(FONCTIONS, nom), "utf8");

test("plus aucune tâche planifiée ne rédige de brouillons d'office", () => {
  const fichiers = readdirSync(FONCTIONS);
  assert.ok(!fichiers.includes("daily-drafts.mts"), "daily-drafts.mts retirée");
  for (const nom of fichiers) {
    assert.doesNotMatch(lire(nom), /startJob\(\s*"drafts?"/, `${nom} ne lance pas de brouillons`);
  }
});

test("collecte, architectes et relances du matin sont marqués « matin » ; le récapitulatif lit l'interrupteur lui-même", () => {
  assert.match(lire("daily.mts"), /startJob\("daily", \{ matin: true \}/);
  assert.match(lire("daily-architects.mts"), /startJob\("architects", \{ matin: true \}/);
  assert.match(lire("daily-followups.mts"), /startJob\("followups", \{ matin: true \}/);
  assert.match(lire("daily-digest.mts"), /startJob\("digest", \{\}/);
  const run = readFileSync(join(process.cwd(), "src/jobs/run.ts"), "utf8");
  // Les relances ne lisent pas l'interrupteur : elles continuent quand la collecte est arrêtée.
  const relances = run.slice(run.indexOf('case "followups"'), run.indexOf('case "architects"'));
  assert.doesNotMatch(relances, /lireCollecteDuMatin/);
  assert.match(run.slice(run.indexOf('case "daily"'), run.indexOf('case "followups"')), /lireCollecteDuMatin/);
  assert.match(run.slice(run.indexOf('case "architects"'), run.indexOf('case "digest"')), /lireCollecteDuMatin/);
  assert.ok(COLLECTE_ARRETEE.length > 0);
});
