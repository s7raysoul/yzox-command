import assert from "node:assert/strict";
import { test } from "node:test";
import { creerFile, estUnAppelDeFonction, fetchParLaFile, fileDuServeur, LECTURES_LOURDES_A_LA_FOIS } from "./file-lectures";

// La file des lectures lourdes : une à la fois, dans l'ordre, et jamais bloquée.

/** Une tâche qu'on termine à la main : sa promesse, et de quoi la réussir ou la faire échouer. */
function tacheTenue<T = string>() {
  let reussir!: (v: T) => void;
  let echouer!: (e: unknown) => void;
  const promesse = new Promise<T>((res, rej) => {
    reussir = res;
    echouer = rej;
  });
  return { promesse, reussir, echouer };
}

/** Laisse passer les suites de promesses en attente. */
const souffler = () => new Promise<void>((r) => setImmediate(r));

test("une seule lecture lourde à la fois, par défaut", () => {
  assert.equal(LECTURES_LOURDES_A_LA_FOIS, 1);
});

test("les tâches partent une par une, dans l'ordre des demandes", async () => {
  const file = creerFile();
  const parties: string[] = [];
  let enMemeTemps = 0;
  let maximum = 0;
  const tenues = ["a", "b", "c", "d"].map((nom) => ({ nom, ...tacheTenue() }));
  const rendus = tenues.map((t) =>
    file.passer(async () => {
      parties.push(t.nom);
      enMemeTemps += 1;
      maximum = Math.max(maximum, enMemeTemps);
      try {
        return await t.promesse;
      } finally {
        enMemeTemps -= 1;
      }
    }),
  );
  await souffler();
  // Seule la première est partie ; les trois autres attendent.
  assert.deepEqual(parties, ["a"]);
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 3 });
  // On les termine dans le désordre : l'ordre de départ reste celui des demandes.
  tenues[2].reussir("C");
  tenues[3].reussir("D");
  await souffler();
  assert.deepEqual(parties, ["a"]);
  tenues[0].reussir("A");
  await souffler();
  assert.deepEqual(parties, ["a", "b"]);
  tenues[1].reussir("B");
  assert.deepEqual(await Promise.all(rendus), ["A", "B", "C", "D"]);
  assert.deepEqual(parties, ["a", "b", "c", "d"]);
  assert.equal(maximum, 1);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une tâche qui échoue rend sa place, et son erreur arrive à celui qui l'a demandée", async () => {
  const file = creerFile();
  const premiere = tacheTenue();
  const a = file.passer(() => premiere.promesse);
  const b = file.passer(async () => "suivante");
  premiere.echouer(new Error("coupée par la base"));
  await assert.rejects(a, /coupée par la base/);
  assert.equal(await b, "suivante");
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une tâche qui lève tout de suite (sans promesse) rend aussi sa place", async () => {
  const file = creerFile();
  const a = file.passer(() => {
    throw new Error("adresse illisible");
  });
  await assert.rejects(a, /adresse illisible/);
  assert.equal(await file.passer(async () => "suivante"), "suivante");
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une demande annulée pendant l'attente quitte la file sans jamais partir", async () => {
  const file = creerFile();
  const premiere = tacheTenue();
  const a = file.passer(() => premiere.promesse);
  const annulation = new AbortController();
  let partie = false;
  const b = file.passer(async () => {
    partie = true;
    return "b";
  }, annulation.signal);
  const c = file.passer(async () => "c");
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 2 });
  annulation.abort(new Error("page quittée"));
  await assert.rejects(b, /page quittée/);
  assert.deepEqual(file.etat(), { enCours: 1, enAttente: 1 });
  premiere.reussir("a");
  assert.equal(await a, "a");
  assert.equal(await c, "c");
  assert.equal(partie, false);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une demande déjà annulée ne prend pas de place", async () => {
  const file = creerFile();
  let partie = false;
  await assert.rejects(
    file.passer(async () => {
      partie = true;
    }, AbortSignal.abort(new Error("déjà annulée"))),
    /déjà annulée/,
  );
  assert.equal(partie, false);
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("une tâche annulée pendant son appel rend sa place quand l'appel lève", async () => {
  const file = creerFile();
  const annulation = new AbortController();
  const a = file.passer(
    () => new Promise<string>((_, rej) => annulation.signal.addEventListener("abort", () => rej(annulation.signal.reason))),
    annulation.signal,
  );
  const b = file.passer(async () => "b");
  annulation.abort(new Error("annulée en route"));
  await assert.rejects(a, /annulée en route/);
  assert.equal(await b, "b");
});

test("une réponse qui ne vient jamais ne bloque pas la file : la place est rendue d'office", async () => {
  const file = creerFile({ placeMaxMs: 20 });
  const jamais = tacheTenue();
  const a = file.passer(() => jamais.promesse);
  const debut = Date.now();
  assert.equal(await file.passer(async () => "suivante"), "suivante");
  assert.ok(Date.now() - debut >= 15, "la suivante attend la fin du délai de la place");
  // La tâche en retard finit quand même, sans rendre une place qu'elle n'a plus.
  jamais.reussir("en retard");
  assert.equal(await a, "en retard");
  assert.deepEqual(file.etat(), { enCours: 0, enAttente: 0 });
});

test("avec deux places, deux tâches au plus en même temps", async () => {
  const file = creerFile({ aLaFois: 2 });
  let enMemeTemps = 0;
  let maximum = 0;
  await Promise.all(
    Array.from({ length: 7 }, () =>
      file.passer(async () => {
        enMemeTemps += 1;
        maximum = Math.max(maximum, enMemeTemps);
        await souffler();
        enMemeTemps -= 1;
      }),
    ),
  );
  assert.equal(maximum, 2);
});

test("seuls les appels de fonctions de la base passent par la file", () => {
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/rest/v1/rpc/chantiers_page"), true);
  assert.equal(estUnAppelDeFonction(new URL("http://127.0.0.1:54321/rest/v1/rpc/day_counts?select=*")), true);
  assert.equal(estUnAppelDeFonction(new Request("https://x.supabase.co/rest/v1/rpc/tour_du_jour", { method: "POST" })), true);
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/rest/v1/companies?select=id"), false);
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/auth/v1/user"), false);
  assert.equal(estUnAppelDeFonction("https://x.supabase.co/storage/v1/object/plans/a.pdf"), false);
});

test("le fetch enveloppé : les fonctions une par une, les tables sans attendre, les mêmes arguments", async () => {
  const appels: { adresse: string; init?: RequestInit }[] = [];
  const tenues = new Map<string, ReturnType<typeof tacheTenue<Response>>>();
  const base: typeof fetch = (input, init) => {
    const adresse = String(input);
    appels.push({ adresse, init });
    const t = tacheTenue<Response>();
    tenues.set(adresse, t);
    return t.promesse;
  };
  const f = fetchParLaFile(creerFile(), base);
  const init = { method: "POST", body: "{}" };
  const chiffres = f("https://x/rest/v1/rpc/chantiers_chiffres", init);
  const page = f("https://x/rest/v1/rpc/chantiers_page", init);
  const table = f("https://x/rest/v1/companies?select=id");
  await souffler();
  // La seconde fonction attend la première ; la table est partie sans attendre.
  assert.deepEqual(appels.map((a) => a.adresse), ["https://x/rest/v1/rpc/chantiers_chiffres", "https://x/rest/v1/companies?select=id"]);
  assert.equal(appels[0].init, init);
  tenues.get("https://x/rest/v1/companies?select=id")!.reussir(new Response("[]"));
  assert.equal(await (await table).text(), "[]");
  // Une réponse d'erreur de la base (500, délai dépassé) rend la place comme une autre.
  tenues.get("https://x/rest/v1/rpc/chantiers_chiffres")!.reussir(new Response('{"code":"57014"}', { status: 500 }));
  assert.equal((await chiffres).status, 500);
  await souffler();
  assert.equal(appels.length, 3);
  tenues.get("https://x/rest/v1/rpc/chantiers_page")!.reussir(new Response("{}"));
  assert.equal((await page).status, 200);
});

test("le fetch enveloppé : un appel de fonction annulé pendant l'attente ne part pas", async () => {
  const parties: string[] = [];
  const premier = tacheTenue<Response>();
  const base: typeof fetch = (input) => {
    parties.push(String(input));
    return parties.length === 1 ? premier.promesse : Promise.resolve(new Response("{}"));
  };
  const f = fetchParLaFile(creerFile(), base);
  const a = f("https://x/rest/v1/rpc/a");
  const annulation = new AbortController();
  const b = f("https://x/rest/v1/rpc/b", { signal: annulation.signal });
  annulation.abort(new Error("annulé"));
  await assert.rejects(b, /annulé/);
  premier.reussir(new Response("{}"));
  await a;
  assert.deepEqual(parties, ["https://x/rest/v1/rpc/a"]);
});

test("la file du serveur est la même partout dans un processus", () => {
  assert.equal(fileDuServeur(), fileDuServeur());
});
