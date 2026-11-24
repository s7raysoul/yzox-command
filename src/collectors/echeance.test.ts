import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { TempsEcoule, fetchText, sousEcheance } from "./http";
import { collectePartielle, ECHECS_COMMUNES_MAX, fillCommunes } from "./run";
import type { ProjectRecord } from "./types";

// L'échéance d'une collecte (lot « collecte-qui-deborde ») : aucune requête réelle, fetch est remplacé par une doublure.

const fetchDOrigine = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = fetchDOrigine;
});

/** Une doublure de fetch qui compte les appels ; `repondre` dit quoi rendre (ou attend l'interruption). */
function doublure(repondre: (signal: AbortSignal | undefined) => Promise<Response>) {
  const appels: string[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    appels.push(String(url));
    return repondre(init?.signal ?? undefined);
  }) as typeof fetch;
  return appels;
}

const attendreLInterruption = (signal: AbortSignal | undefined) =>
  new Promise<Response>((_, rejeter) => signal?.addEventListener("abort", () => rejeter(signal.reason), { once: true }));

test("hors d'une collecte bornée : la requête part comme avant", async () => {
  const appels = doublure(async () => new Response("ok"));
  assert.equal(await fetchText("https://exemple.invalid/a"), "ok");
  assert.equal(appels.length, 1);
});

test("échéance passée : aucune requête ne part, TempsEcoule", async () => {
  const appels = doublure(async () => new Response("ok"));
  await assert.rejects(sousEcheance(Date.now() - 1, () => fetchText("https://exemple.invalid/a")), TempsEcoule);
  assert.equal(appels.length, 0);
});

test("une source qui ne répond pas : la requête est coupée à l'échéance (pas au bout de 3 × 30 s), sans nouvelle tentative", async () => {
  const appels = doublure(attendreLInterruption);
  const debut = Date.now();
  await assert.rejects(sousEcheance(Date.now() + 150, () => fetchText("https://exemple.invalid/lente")), TempsEcoule);
  assert.ok(Date.now() - debut < 2_000, "coupée tout de suite après l'échéance");
  assert.equal(appels.length, 1);
});

test("une erreur passagère trop près de l'échéance : pas de nouvelle tentative (la pause dépasserait l'échéance)", async () => {
  const appels = doublure(async () => new Response("", { status: 503 }));
  await assert.rejects(sousEcheance(Date.now() + 1_000, () => fetchText("https://exemple.invalid/b")), TempsEcoule);
  assert.equal(appels.length, 1);
});

test("une erreur définitive (404) reste une erreur de la source, même sous échéance", async () => {
  doublure(async () => new Response("", { status: 404 }));
  await assert.rejects(sousEcheance(Date.now() + 60_000, () => fetchText("https://exemple.invalid/c")), /HTTP 404/);
});

const avis = (n: number, commune: string | null = null): ProjectRecord[] =>
  Array.from({ length: n }, (_, i) => ({ source: "vd_camac", source_ref: String(i), commune, lv95_east: 2_538_000 + i, lv95_north: 1_152_000 }) as ProjectRecord);

const sansPause = { pause: async () => {} };

test("communes : toutes trouvées, collecte complète", async () => {
  const r = avis(3);
  const c = await fillCommunes(r, () => {}, { ...sansPause, chercher: async () => "Moudon" });
  assert.deepEqual(c, { trouvees: 3, manquantes: 0, arret: null });
  assert.equal(collectePartielle(false, c), null);
});

test("communes : le temps passe en route (24.11.2026, service lent) — arrêt, les autres attendent le passage suivant", async () => {
  const r = avis(42);
  let n = 0;
  const c = await fillCommunes(r, () => {}, {
    ...sansPause,
    chercher: async () => {
      if (++n > 23) throw new TempsEcoule("api3.geo.admin.ch");
      return "Lausanne";
    },
  });
  assert.deepEqual(c, { trouvees: 23, manquantes: 19, arret: "temps" });
  assert.equal(n, 24, "aucune requête après la première refusée");
  const p = collectePartielle(true, c)!;
  assert.equal(p.raison, "temps");
  assert.equal(p.communes, 19);
  assert.equal(p.detail, "Collecte partielle : le temps de la collecte est passé avant la fin des compléments (19 communes à retrouver) ; la suite sera reprise à la prochaine collecte.");
});

test("communes : le service tombe — on cesse de l'interroger après quelques échecs de suite", async () => {
  const r = avis(40);
  let n = 0;
  const c = await fillCommunes(r, () => {}, {
    ...sansPause,
    chercher: async () => {
      n++;
      throw new Error("api3.geo.admin.ch injoignable");
    },
  });
  assert.equal(n, ECHECS_COMMUNES_MAX);
  assert.deepEqual(c, { trouvees: 0, manquantes: 40, arret: "service" });
  assert.equal(collectePartielle(false, c)?.raison, "communes");
});

test("communes : un échec isolé ne coupe rien, et une commune déjà connue n'est pas recherchée", async () => {
  const r = [...avis(2, "Nyon"), ...avis(4)];
  let n = 0;
  const c = await fillCommunes(r, () => {}, {
    ...sansPause,
    chercher: async () => {
      if (++n === 2) throw new Error("passager");
      return "Morges";
    },
  });
  assert.equal(n, 4);
  assert.deepEqual(c, { trouvees: 3, manquantes: 1, arret: null });
  assert.equal(collectePartielle(false, c), null, "une commune sans réponse reste à chercher, comme avant, sans rendre la collecte partielle");
});
