import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { CODE_BASE_OCCUPEE, digestBaseOccupee, erreurDeLecture, estBaseOccupee, TEXTE_BASE_OCCUPEE, texteDeLecture } from "./base-occupee";
import { enTacheDeFond, estEnTacheDeFond, fetchAvecUneReprise, reponseBaseOccupee } from "./base-occupee-reprise";
import { FILE_COMMUNE_HORS_LECTURES, FONCTIONS_DE_LA_FILE_COMMUNE, FONCTIONS_QUI_LISENT } from "./file-lectures";

// « La base est occupée » : la file commune de la base (migration 20261119300000) refuse une lecture qui a attendu son tour
// plus de 7 s (HTTP 503, YZ503). L'application le reconnaît, le dit en français, et une tâche de fond réessaie une fois.

/** Les erreurs telles que PostgREST les rend (corps de la réponse), relevées sur la base locale et en production. */
const OCCUPEE = { code: "YZ503", message: "Base occupee : la lecture n'a pas pu passer dans la file commune.", details: "chantiers_page attendait depuis 7004 ms.", hint: "Reessayer dans un instant." };
const CACHE = { code: "PGRST002", message: "Could not query the database for the schema cache. Retrying.", details: null, hint: null };
const COUPEE = { code: "57014", message: "canceling statement due to statement timeout", details: null, hint: null };

test("YZ503 se reconnaît : l'erreur de la base, l'erreur de l'application qui la recopie, sa cause ; jamais PGRST002 ni 57014", () => {
  assert.equal(CODE_BASE_OCCUPEE, "YZ503");
  assert.equal(estBaseOccupee(OCCUPEE), true);
  assert.equal(estBaseOccupee(new Error(`Lecture des chantiers impossible : ${OCCUPEE.message}`)), true, "message recopié sans le code");
  assert.equal(estBaseOccupee(Object.assign(new Error("Lecture impossible"), { code: "YZ503" })), true);
  assert.equal(estBaseOccupee(new Error("Lecture impossible", { cause: OCCUPEE })), true, "par la cause");
  for (const autre of [CACHE, COUPEE, new Error(`Lecture des chantiers impossible : ${COUPEE.message}`), new Error("réseau"), null, undefined, "texte"]) {
    assert.equal(estBaseOccupee(autre), false, JSON.stringify(autre) ?? String(autre));
  }
});

test("l'écran dit « La base est occupée. Réessayez dans un instant. » seulement pour YZ503 ; sinon son texte d'aujourd'hui", () => {
  assert.equal(TEXTE_BASE_OCCUPEE, "La base est occupée. Réessayez dans un instant.");
  const habituel = "Rien n'est perdu : vérifiez la connexion, puis réessayez.";
  assert.equal(texteDeLecture(OCCUPEE, habituel), TEXTE_BASE_OCCUPEE);
  assert.equal(texteDeLecture(CACHE, habituel), habituel);
  assert.equal(texteDeLecture(COUPEE, habituel), habituel);
  assert.equal(texteDeLecture(null, habituel), habituel);
});

test("erreurDeLecture : le même message qu'avant, le code de la base, la cause ; une référence YZ503- seulement pour la file", () => {
  const occupee = erreurDeLecture("Lecture des chantiers impossible", OCCUPEE, { cleRefusee: false }) as Error & { code: unknown; digest?: unknown; cleRefusee: unknown };
  assert.equal(occupee.message, `Lecture des chantiers impossible : ${OCCUPEE.message}`);
  assert.equal(occupee.code, "YZ503");
  assert.equal(occupee.cause, OCCUPEE);
  assert.equal(occupee.cleRefusee, false);
  assert.equal(digestBaseOccupee(occupee.digest), true, "l'écran d'erreur de la page (error.tsx) la reconnaît");
  // Deux erreurs : deux références (Next range les erreurs par référence).
  assert.notEqual((erreurDeLecture("x", OCCUPEE) as { digest?: string }).digest, occupee.digest);
  for (const autre of [CACHE, COUPEE]) {
    const e = erreurDeLecture("Lecture des chantiers impossible", autre) as Error & { code: unknown; digest?: unknown };
    assert.equal(e.message, `Lecture des chantiers impossible : ${autre.message}`, "message inchangé");
    assert.equal(e.code, autre.code);
    assert.equal("digest" in e, false, "Next lui donne sa référence habituelle");
  }
  assert.equal(digestBaseOccupee("1234567890"), false);
  assert.equal(digestBaseOccupee(null), false);
});

/** Une réponse de PostgREST. */
const reponse = (status: number, corps: unknown) => new Response(JSON.stringify(corps), { status, headers: { "content-type": "application/json" } });
const RPC = "http://127.0.0.1:54321/rest/v1/rpc/notes_verifier_tranche";

/** Un faux fetch qui rend les réponses données, une par appel, et compte les appels. */
function fauxFetch(...reponses: Response[]) {
  const appels: string[] = [];
  const f = (async (input: RequestInfo | URL) => {
    appels.push(String(input));
    return reponses[Math.min(appels.length - 1, reponses.length - 1)];
  }) as typeof fetch;
  return { f, appels };
}

test("tâche de fond : une lecture refusée par la file est relancée une fois, après la pause, et la seconde réponse est rendue", async () => {
  const pauses: number[] = [];
  const { f, appels } = fauxFetch(reponse(503, OCCUPEE), reponse(200, { ok: true }));
  const r = await fetchAvecUneReprise(f, { actif: () => true, pauseMs: 1500, attendre: async (ms) => void pauses.push(ms) })(RPC, { method: "POST", body: "{}" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(appels.length, 2);
  assert.deepEqual(pauses, [1500]);
});

test("tâche de fond : jamais plus d'une fois ; refusée de nouveau, l'appelant voit YZ503 (contrôle « impossible » comme aujourd'hui)", async () => {
  const { f, appels } = fauxFetch(reponse(503, OCCUPEE), reponse(503, OCCUPEE), reponse(200, {}));
  const r = await fetchAvecUneReprise(f, { actif: () => true, attendre: async () => {} })(RPC, { method: "POST", body: "{}" });
  assert.equal(r.status, 503);
  assert.equal((await r.json()).code, "YZ503");
  assert.equal(appels.length, 2);
});

test("rien n'est relancé : hors d'une tâche de fond, pour PGRST002 ou 57014, pour une table, pour un appel annulé", async () => {
  const sans = async (status: number, corps: unknown, { actif = true, adresse = RPC, signal }: { actif?: boolean; adresse?: string; signal?: AbortSignal } = {}) => {
    const { f, appels } = fauxFetch(reponse(status, corps), reponse(200, {}));
    const r = await fetchAvecUneReprise(f, { actif: () => actif, attendre: async () => {} })(adresse, { method: "POST", body: "{}", signal });
    return { status: r.status, appels: appels.length };
  };
  assert.deepEqual(await sans(503, OCCUPEE, { actif: false }), { status: 503, appels: 1 }, "un écran : il le dit, la personne réessaie");
  assert.deepEqual(await sans(503, CACHE), { status: 503, appels: 1 });
  assert.deepEqual(await sans(500, COUPEE), { status: 500, appels: 1 });
  assert.deepEqual(await sans(503, OCCUPEE, { adresse: "http://127.0.0.1:54321/rest/v1/projects?select=id" }), { status: 503, appels: 1 });
  const annule = new AbortController();
  annule.abort();
  assert.deepEqual(await sans(503, OCCUPEE, { signal: annule.signal }), { status: 503, appels: 1 });
  assert.equal(await reponseBaseOccupee(new Response("pas du JSON", { status: 503 })), false);
});

test("avec le vrai client (postgrest-js) : une tranche du contrôle des notes refusée une fois passe à la seconde chance ; hors tâche, l'erreur YZ503 arrive telle quelle", async () => {
  const corps: string[] = [];
  let n = 0;
  const base = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    corps.push(String(init?.body));
    n += 1;
    return n === 1 ? reponse(503, OCCUPEE) : reponse(200, { etat: "ok" });
  }) as typeof fetch;
  const client = createClient("http://127.0.0.1:54321", "cle-essai", { auth: { persistSession: false }, global: { fetch: fetchAvecUneReprise(base, { attendre: async () => {} }) } });
  // L'appel part quand on l'attend (postgrest-js ne lance rien avant) : attendu dans la tâche, comme dans notes-du-matin.ts.
  const lu = await enTacheDeFond(async () => await client.rpc("notes_verifier_tranche" as never, { p_tranche: 2, p_tranches: 23 } as never));
  assert.equal(lu.error, null);
  assert.deepEqual(lu.data, { etat: "ok" });
  assert.deepEqual(corps, [JSON.stringify({ p_tranche: 2, p_tranches: 23 }), JSON.stringify({ p_tranche: 2, p_tranches: 23 })], "le même appel, renvoyé entier");
  // Un écran : pas de seconde chance, l'erreur arrive avec son code.
  n = 0;
  const ecran = await client.rpc("notes_verifier_tranche" as never, { p_tranche: 2, p_tranches: 23 } as never);
  assert.equal(ecran.error?.code, "YZ503");
  assert.equal(estBaseOccupee(ecran.error), true);
  assert.equal(n, 1);
});

test("le drapeau « tâche de fond » suit le code lancé, à travers les attentes, et pas au-delà", async () => {
  assert.equal(estEnTacheDeFond(), false);
  const dedans = await enTacheDeFond(async () => {
    await new Promise((r) => setTimeout(r, 1));
    return estEnTacheDeFond();
  });
  assert.equal(dedans, true);
  assert.equal(estEnTacheDeFond(), false);
});

test("la seconde chance est posée sur le client à clé de service, et chaque tâche de fond en profite (executeJob)", () => {
  const admin = readFileSync(join(process.cwd(), "src/lib/supabase/admin.ts"), "utf8");
  assert.ok(admin.includes("fetchAvecUneReprise(fetchParLaFile(fileDuServeur()))"), "en dehors de la file du processus : la seconde chance reprend son tour");
  const run = readFileSync(join(process.cwd(), "src/jobs/run.ts"), "utf8");
  assert.match(run, /return enTacheDeFond\(\(\) => enDernier\(\(\) => executerLaTache\(jobId, deps\)\)\);/);
  // Le module lu par les écrans d'erreur (navigateur) n'importe rien de Node.
  assert.doesNotMatch(readFileSync(join(process.cwd(), "src/lib/supabase/base-occupee.ts"), "utf8"), /from "node:/);
});

/** La liste de la plus récente migration qui définit public.file_commune() (create function ou create or replace). */
function listeDeLaMigration(): { fichier: string; noms: string[] } {
  const dossier = join(process.cwd(), "supabase/migrations");
  const fichiers = readdirSync(dossier)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .filter((f) => /create (or replace )?function public\.file_commune\(\)/.test(readFileSync(join(dossier, f), "utf8")));
  const fichier = fichiers.at(-1);
  assert.ok(fichier, "une migration définit public.file_commune()");
  const sql = readFileSync(join(dossier, fichier), "utf8");
  const corps = /create (?:or replace )?function public\.file_commune\(\)[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(sql)?.[1] ?? "";
  const tableau = /= any \(array\[([\s\S]*?)\]\)/.exec(corps)?.[1];
  assert.ok(tableau, `${fichier} : la liste des fonctions de la file`);
  return { fichier, noms: [...tableau.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]).sort() };
}

test("la file commune de la base et celle de l'application ont la même liste de fonctions", () => {
  const { fichier, noms } = listeDeLaMigration();
  assert.deepEqual([...FONCTIONS_DE_LA_FILE_COMMUNE].sort(), noms, `FONCTIONS_DE_LA_FILE_COMMUNE (file-lectures.ts) et ${fichier}`);
  // Chaque fonction de la file commune est connue de l'application : une lecture, ou un écart voulu et écrit.
  for (const nom of noms) {
    assert.ok(FONCTIONS_QUI_LISENT.has(nom) !== FILE_COMMUNE_HORS_LECTURES.has(nom), `${nom} : une lecture (FONCTIONS_QUI_LISENT) ou un écart voulu (FILE_COMMUNE_HORS_LECTURES), pas les deux`);
  }
  for (const nom of FILE_COMMUNE_HORS_LECTURES) assert.ok(FONCTIONS_DE_LA_FILE_COMMUNE.has(nom), `${nom} : écart d'une fonction qui n'est plus dans la file`);
});
