import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { demandeDeLaConsigne, demanderParLaDoublure, doublureActive, doublureDemandee, reponsePour, VARIABLE_DOUBLURE } from "./consigne-doublure";
import { demanderALIA } from "./consigne-ia";

// La doublure de l'IA (développement seulement) : permise sur le poste de développement, refusée chez l'hébergeur, et jamais
// une requête vers l'extérieur. Aucun appel réel.

const LOCAL = { NODE_ENV: "development", NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", [VARIABLE_DOUBLURE]: "/tmp/reponses.json" };

test("doublure : permise seulement en développement, contre la base locale ; refusée chez l'hébergeur", () => {
  assert.equal(doublureDemandee({ NODE_ENV: "development" }), null, "pas demandée");
  assert.deepEqual(doublureDemandee(LOCAL), { fichier: "/tmp/reponses.json" });
  assert.deepEqual(doublureDemandee({ ...LOCAL, NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321/" }), { fichier: "/tmp/reponses.json" });
  assert.equal(doublureActive(LOCAL), true);
  // Chez l'hébergeur : la construction de production, les variables de Netlify et d'AWS Lambda, l'adresse du site, le secret
  // des tâches, ou une base qui n'est pas locale. Chaque fois l'IA normale reste.
  for (const [nom, env] of [
    ["production", { ...LOCAL, NODE_ENV: "production" }],
    ["Netlify", { ...LOCAL, NETLIFY: "true" }],
    ["contexte Netlify", { ...LOCAL, CONTEXT: "production" }],
    ["site Netlify", { ...LOCAL, SITE_ID: "x" }],
    ["fonction Lambda", { ...LOCAL, AWS_LAMBDA_FUNCTION_NAME: "jobs-background" }],
    ["Lambda", { ...LOCAL, LAMBDA_TASK_ROOT: "/var/task" }],
    ["adresse du site", { ...LOCAL, APP_URL: "https://exemple.netlify.app" }],
    ["secret des tâches", { ...LOCAL, JOB_SECRET: "s" }],
    ["base en ligne", { ...LOCAL, NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co" }],
    ["base sans adresse", { ...LOCAL, NEXT_PUBLIC_SUPABASE_URL: undefined }],
    ["adresse trompeuse", { ...LOCAL, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1.exemple.com" }],
  ] as const) {
    const d = doublureDemandee(env);
    assert.ok(d && "refus" in d, nom);
    assert.equal(doublureActive(env), false, nom);
    assert.equal(demandeDeLaConsigne(env), demanderALIA, nom);
  }
  assert.equal(demandeDeLaConsigne({ NODE_ENV: "development" }), demanderALIA);
  assert.notEqual(demandeDeLaConsigne(LOCAL), demanderALIA);
});

test("doublure : la première réponse qui convient (morceau de la consigne sans casse ni accents, portée), relue à chaque appel", async () => {
  const reponses = [
    { si: "plafond", portee: "poste" as const, brut: { n: 1 } },
    { si: "MACHINS", brut: { n: 2 } },
    { erreur: "Erreur du service d'IA (500) : réessayez.", si: "panne" },
    { brut: { n: 3 } },
  ];
  assert.deepEqual(reponsePour(reponses, { consigne: "Le plafond en EI 60", portee: { sorte: "poste", rang: 2 } })?.brut, { n: 1 });
  assert.deepEqual(reponsePour(reponses, { consigne: "Le plafond en EI 60", portee: { sorte: "devis" } })?.brut, { n: 3 });
  assert.deepEqual(reponsePour(reponses, { consigne: "euh les machins là en haut" })?.brut, { n: 2 });
  assert.equal(reponsePour([{ si: "zinc", brut: {} }], { consigne: "Du cuivre" }), null);

  const dossier = mkdtempSync(join(tmpdir(), "doublure-"));
  const fichier = join(dossier, "reponses.json");
  writeFileSync(fichier, JSON.stringify({ reponses }));
  const demander = demanderParLaDoublure(fichier);
  const base = { entreprise: { name: "x", cfc_codes: [], activity_description: null }, positions: [], articles: [], deadline: Date.now() + 60_000 };
  const r = await demander({ ...base, consigne: "Mets les machins" });
  assert.deepEqual(r, { brut: { n: 2 }, model: "doublure", stopReason: "end_turn", usage: { input: 0, output: 0, cacheLu: 0, cacheEcrit: 0 } });
  await assert.rejects(demander({ ...base, consigne: "Une panne" }), { message: "Erreur du service d'IA (500) : réessayez." });
  // Le fichier relu à chaque appel : on peut le changer sans relancer le serveur.
  writeFileSync(fichier, JSON.stringify({ reponses: [{ si: "zinc", brut: { n: 9 } }] }));
  assert.deepEqual((await demander({ ...base, consigne: "Du zinc" })).brut, { n: 9 });
  await assert.rejects(demander({ ...base, consigne: "Du cuivre" }), /aucune réponse enregistrée/);
  writeFileSync(fichier, "pas du JSON");
  await assert.rejects(demander({ ...base, consigne: "Du zinc" }), /fichier des réponses illisible/);
});

test("doublure : aucun client de l'IA, aucune requête ; la tâche s'en sert seulement par défaut, jamais quand on lui passe l'IA", () => {
  const source = readFileSync(fileURLToPath(new URL("./consigne-doublure.ts", import.meta.url)), "utf8");
  const corps = source.slice(source.indexOf("export function demanderParLaDoublure"), source.indexOf("let refusDit"));
  assert.doesNotMatch(corps, /new Anthropic|fetch\(|demanderALIA\(/);
  const tache = readFileSync(fileURLToPath(new URL("./consigne-tache.ts", import.meta.url)), "utf8");
  assert.match(tache, /demander = demandeDeLaConsigne\(\)/);
  // L'action « Donner la consigne » se passe de la clé seulement quand la doublure est permise.
  const actions = readFileSync(fileURLToPath(new URL("../app/(app)/_devis/consigne-actions.ts", import.meta.url)), "utf8");
  assert.match(actions, /if \(!process\.env\.ANTHROPIC_API_KEY && !doublureActive\(\)\) return \{ error: IA_PAS_BRANCHEE \};/);
});
