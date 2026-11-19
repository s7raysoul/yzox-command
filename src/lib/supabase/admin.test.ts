import assert from "node:assert/strict";
import { test } from "node:test";
import { createAdminClient } from "./admin";
import { fetchParLaFile, fileDuServeur, RANG, rangDeLAppel } from "./file-lectures";

// Le client à clé de service passe par la file des lectures lourdes du processus (rafale du 19.11.2026 : quatre lectures
// lourdes de l'alerte du matin parties ensemble). Aucun appel réseau : fetch est remplacé le temps du test, l'adresse et la
// clé sont factices.

/** Laisse passer les suites de promesses en attente. */
const souffler = () => new Promise<void>((r) => setImmediate(r));

test("clé de service : ses lectures lourdes passent une par une, avec celles d'une session, et les tables sans attendre", async () => {
  const env = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, cle: process.env.SUPABASE_SECRET_KEY };
  const fetchAvant = globalThis.fetch;
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://base.invalid";
  process.env.SUPABASE_SECRET_KEY = "cle-factice";
  const parties: string[] = [];
  const enAttente = new Map<string, () => void>();
  let lourdesEnCours = 0;
  let lourdesAuPlus = 0;
  globalThis.fetch = ((input: RequestInfo | URL) => {
    const adresse = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const chemin = new URL(adresse).pathname;
    const lourde = chemin.startsWith("/rest/v1/rpc/");
    parties.push(chemin);
    if (lourde) lourdesAuPlus = Math.max(lourdesAuPlus, ++lourdesEnCours);
    return new Promise<Response>((res) => {
      enAttente.set(chemin, () => {
        if (lourde) lourdesEnCours -= 1;
        res(new Response("[]", { status: 200, headers: { "content-type": "application/json" } }));
      });
    });
  }) as typeof fetch;
  const laisserPartir = async () => {
    for (let i = 0; i < 10; i++) await souffler();
  };
  const lourdes = () => parties.filter((p) => p.startsWith("/rest/v1/rpc/"));
  try {
    const admin = createAdminClient();
      // Comme l'alerte du matin (day_counts, day_gestures, day_stakes, chantiers_chiffres ; d'autres noms ici, garde-fous.test.ts
    // veut ceux-là appelés seulement dans src/today/plan.ts) : plusieurs lectures lourdes demandées ensemble, plus une lecture de table, plus une lecture
    // d'une session (le client de l'utilisateur, même file).
    const session = fetchParLaFile(fileDuServeur());
    const appels = [
      Promise.resolve(admin.rpc("outcome_stats", { p_since: "2026-11-19" })),
      Promise.resolve(admin.rpc("won_wall", { p_year: 2026 })),
      Promise.resolve(admin.rpc("chantiers_chiffres", {})),
      session("http://base.invalid/rest/v1/rpc/chantiers_page", { method: "POST", body: "{}" }),
      Promise.resolve(admin.from("jobs").select("id").limit(1)),
    ];
    await laisserPartir();
    assert.equal(lourdes().length, 1, "une seule lecture lourde partie");
    assert.ok(parties.includes("/rest/v1/jobs"), "la lecture de table part sans attendre");
    enAttente.get("/rest/v1/jobs")!();
    for (let i = 2; i <= 4; i++) {
      enAttente.get(lourdes().at(-1)!)!();
      await laisserPartir();
      assert.equal(lourdes().length, i, "la suivante part quand la précédente a répondu");
    }
    enAttente.get(lourdes().at(-1)!)!();
    await Promise.all(appels);
    assert.deepEqual(new Set(lourdes()), new Set(["/rest/v1/rpc/outcome_stats", "/rest/v1/rpc/won_wall","/rest/v1/rpc/chantiers_chiffres", "/rest/v1/rpc/chantiers_page"]));
    assert.equal(lourdesAuPlus, 1, "jamais deux lectures lourdes en même temps");
    assert.deepEqual(fileDuServeur().etat(), { enCours: 0, enAttente: 0 });
  } finally {
    globalThis.fetch = fetchAvant;
    if (env.url === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = env.url;
    if (env.cle === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = env.cle;
  }
});

test("une tâche de fond lit « en dernier » ; ses gestes restent des gestes", async () => {
  const { executeJob } = await import("@/jobs/run");
  const vus: Array<[number, number]> = [];
  // Une fausse base : la tâche n'existe pas, executeJob s'arrête après sa première lecture ; on note le rang à ce moment-là.
  const supabase = {
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => {
          vus.push([rangDeLAppel("day_counts"), rangDeLAppel("tri_decider")]);
          return { data: null, error: null };
        },
      };
      return b;
    },
  } as never;
  await executeJob("44444444-4444-4444-8444-444444444444", { supabase });
  assert.deepEqual(vus, [[RANG.enDernier, RANG.geste]]);
  assert.equal(rangDeLAppel("day_counts"), RANG.lecture, "hors de la tâche, le rang ordinaire");
});
