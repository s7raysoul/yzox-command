import assert from "node:assert/strict";
import { test } from "node:test";
import { DUREE_MAX_RECHERCHE_MS } from "./coordonnees";
import { EN_FILE_RECENTE_MS, PHRASE_EN_COURS, SUIVI_MAX_MS, SUIVI_RATES_MAX, delaiDuSuivi, suiteDuSuivi, suivreLaTache, type EtatDeTache } from "./suivi";

// Le suivi d'une recherche par la fiche : il s'espace et s'arrête toujours.

test("le suivi abandonne après la durée maximale d'une recherche plus une marge", () => {
  assert.ok(SUIVI_MAX_MS >= DUREE_MAX_RECHERCHE_MS + EN_FILE_RECENTE_MS);
  assert.equal(suiteDuSuivi({ depuisMs: SUIVI_MAX_MS - 1, ratesDeSuite: 0 }), "continuer");
  assert.equal(suiteDuSuivi({ depuisMs: SUIVI_MAX_MS, ratesDeSuite: 0 }), "ne-repond-pas");
});

test("le suivi abandonne après quelques réponses vides ou en erreur de suite", () => {
  assert.equal(suiteDuSuivi({ depuisMs: 10_000, ratesDeSuite: SUIVI_RATES_MAX - 1 }), "continuer");
  assert.equal(suiteDuSuivi({ depuisMs: 10_000, ratesDeSuite: SUIVI_RATES_MAX }), "ne-repond-pas");
});

test("les interrogations s'espacent : 3 s au début, puis plus lentement ; au plus quelques dizaines en tout", () => {
  assert.equal(delaiDuSuivi(0), 3_000);
  assert.ok(delaiDuSuivi(10) > delaiDuSuivi(3));
  assert.ok(delaiDuSuivi(30) >= 20_000);
  let t = 0;
  let n = 0;
  while (t < SUIVI_MAX_MS) t += delaiDuSuivi(n++);
  assert.ok(n <= 45, `${n} interrogations`);
  assert.ok(!PHRASE_EN_COURS.includes("30 secondes"));
});

/** Une horloge simulée : attendre avance le temps, sans vraie attente. */
function horloge(debut = 0) {
  let t = debut;
  return { maintenant: () => t, attendre: async (ms: number) => void (t += ms) };
}

test("suivreLaTache : une tâche qui finit → « fini » avec son message", async () => {
  const h = horloge();
  const reponses: EtatDeTache[] = [{ status: "running" }, { status: "running" }, { status: "done", message: "Trouvé." }];
  assert.deepEqual(await suivreLaTache({ lire: async () => reponses.shift()!, ...h, debut: 0 }), { fin: "fini", message: "Trouvé." });
});

test("suivreLaTache : une tâche qui tourne sans fin → arrêt après la durée maximale, en peu d'interrogations", async () => {
  const h = horloge();
  let n = 0;
  const f = await suivreLaTache({ lire: async () => (n++, { status: "running" }), ...h, debut: 0 });
  assert.deepEqual(f, { fin: "ne-repond-pas" });
  assert.ok(h.maintenant() >= SUIVI_MAX_MS && n <= 45, `${n} interrogations`);
});

test("suivreLaTache : encore « en file » après deux minutes depuis sa création → arrêt (son déclenchement a échoué)", async () => {
  // La page ouverte 90 s après la création : l'arrêt vient 30 s plus tard environ, pas deux minutes après l'ouverture.
  const h = horloge(90_000);
  const f = await suivreLaTache({ lire: async () => ({ status: "queued" }), ...h, debut: 0 });
  assert.deepEqual(f, { fin: "ne-repond-pas" });
  assert.ok(h.maintenant() >= EN_FILE_RECENTE_MS && h.maintenant() < EN_FILE_RECENTE_MS + 15_000, String(h.maintenant()));
});

test("suivreLaTache : réponses vides, session expirée ou tâche introuvable → arrêt après trois de suite", async () => {
  const h = horloge();
  let n = 0;
  const f = await suivreLaTache({ lire: async () => (n++, n % 2 ? null : { status: "error", error: "Tâche introuvable." }), ...h, debut: 0 });
  assert.deepEqual(f, { fin: "ne-repond-pas" });
  assert.equal(n, SUIVI_RATES_MAX);
  const lance = await suivreLaTache({ lire: () => Promise.reject(new Error("réseau")), ...horloge(), debut: 0 });
  assert.deepEqual(lance, { fin: "ne-repond-pas" });
});

test("suivreLaTache : une vraie erreur de la tâche se dit ; la page quittée arrête tout", async () => {
  assert.deepEqual(await suivreLaTache({ lire: async () => ({ status: "error", error: "Le plafond est atteint." }), ...horloge(), debut: 0 }), { fin: "erreur", erreur: "Le plafond est atteint." });
  let lectures = 0;
  assert.deepEqual(await suivreLaTache({ lire: async () => (lectures++, { status: "running" }), ...horloge(), debut: 0, arrete: () => true }), { fin: "arrete" });
  assert.equal(lectures, 0);
});

test("suiteDuSuivi : « en file » compte seulement après deux minutes depuis la création", () => {
  assert.equal(suiteDuSuivi({ depuisMs: EN_FILE_RECENTE_MS - 1, ratesDeSuite: 0, enFile: true }), "continuer");
  assert.equal(suiteDuSuivi({ depuisMs: EN_FILE_RECENTE_MS, ratesDeSuite: 0, enFile: true }), "ne-repond-pas");
  assert.equal(suiteDuSuivi({ depuisMs: EN_FILE_RECENTE_MS, ratesDeSuite: 0, enFile: false }), "continuer");
});
