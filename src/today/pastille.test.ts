import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import type { Json } from "@/lib/database.types";
import { lireNombresDeLaPastille, lirePastille, pastilleAbsente, pastilleDeLaReponse, pastilleDuJour, viderCacheDeLaPastille } from "./nombres-du-matin";
import { calculerPastille } from "./pastille";
import { computeDayCounts } from "./plan";
import { DAY_COUNT_KEYS, type DayCounts } from "./types";

// La pastille en une lecture (fonction pastille, 20261125100000) : le même nombre que les lectures d'avant (day_counts, puis
// chantiers_chiffres, puis parfois chantiers_page), dans tous les cas ; une lecture lourde au plus ; le repli sur les lectures
// d'avant si la base ne connaît pas la fonction ; rien n'est relu derrière une autre panne.

afterEach(() => viderCacheDeLaPastille());

const MAINTENANT = new Date("2026-11-16T10:00:00Z");
const JOUR = "2026-11-16";
const MINUIT = "2026-11-15T23:00:00.000Z";
const ENTREPRISE = "11111111-1111-4111-8111-111111111111";

const decomptes = (valeurs: Partial<Record<(typeof DAY_COUNT_KEYS)[number] | "lettres_a_relancer", number | null>> = {}) =>
  ({ ...Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, 0])), lettres_a_relancer: 0, ...valeurs }) as Record<string, Json>;

/** Une base simulée : ce que rendent les fonctions d'avant et la fonction pastille, pour les mêmes avis et décomptes. */
type Base = {
  /** day_counts(jour, nul) : les décomptes de toutes les entreprises. */
  toutes: Record<string, Json>;
  /** day_counts(jour, entreprise) sans « toutes » : ceux de l'entreprise choisie. */
  delEntreprise: Record<string, Json>;
  nouveauxForts: { "4": number; "5": number };
  finProcheForts: { "4": number; "5": number };
  /** Les lignes de chantiers_page « nouveaux_du_matin » notées 4 ou plus (la troisième lecture). */
  duJour: Record<string, Json>[];
};

const ligne = (note: number, sorte = "appel_offres", fin_proche = true, etape = "nouveau") => ({ etape, sorte, note_tri: note, fin_proche, nouveau_du_matin: true });

const CAS: Record<string, Base> = {
  "aucun avis": { toutes: decomptes(), delEntreprise: decomptes(), nouveauxForts: { "4": 0, "5": 0 }, finProcheForts: { "4": 0, "5": 0 }, duJour: [] },
  "avis forts du jour, dont un appel d'offres qui finit bientôt": {
    toutes: decomptes({ drafts_letters_ready: 3, lettres_a_relancer: 2, g_signe: 1 }),
    delEntreprise: decomptes({ g_signe: 1 }),
    nouveauxForts: { "4": 7, "5": 5 },
    finProcheForts: { "4": 1, "5": 2 },
    duJour: [ligne(5), ligne(4, "enquete"), ligne(4, "appel_offres", false), ligne(5, "appel_offres", true, "garde")],
  },
  "appels d'offres qui finissent bientôt, sans avis du jour": {
    toutes: decomptes({ g_client: 2, contacts_ready_clean: 4 }),
    delEntreprise: decomptes(),
    nouveauxForts: { "4": 0, "5": 0 },
    finProcheForts: { "4": 3, "5": 1 },
    duJour: [],
  },
  "lettres à relancer illisibles": {
    toutes: decomptes({ lettres_a_relancer: null, g_relu: 2 }),
    delEntreprise: decomptes({ lettres_a_relancer: null }),
    nouveauxForts: { "4": 1, "5": 0 },
    finProcheForts: { "4": 0, "5": 0 },
    duJour: [ligne(4)],
  },
};

const forte = (l: Record<string, Json>) => l.etape === "nouveau" && l.sorte === "appel_offres" && l.fin_proche === true && typeof l.note_tri === "number" && l.note_tri >= 4;

type Appel = { nom: string; args: Record<string, unknown> };

/** Le client simulé : avec la fonction pastille, ou sans (erreur : le code que la base rend pour elle). */
function client(base: Base, { pastille = { ok: true } as { ok: true } | { code: string; message?: string } } = {}) {
  const appels: Appel[] = [];
  const c = {
    rpc: async (nom: string, args: Record<string, unknown> = {}) => {
      appels.push({ nom, args });
      if (nom === "pastille") {
        if (!("ok" in pastille)) return { data: null, error: { message: pastille.message ?? "absente", code: pastille.code } };
        const nf = base.nouveauxForts["4"] + base.nouveauxForts["5"];
        const fpf = base.finProcheForts["4"] + base.finProcheForts["5"];
        return {
          data: {
            jour: args.p_jour,
            depuis: MINUIT,
            nouveaux_forts: nf,
            fin_proche_forts: fpf,
            fin_proche_forts_du_jour: nf > 0 && fpf > 0 ? base.duJour.filter(forte).length : 0,
            day_counts: args.p_decomptes ? base.toutes : null,
          },
          error: null,
        };
      }
      if (nom === "day_counts") return { data: args.p_company ? { ...base.delEntreprise, toutes: base.toutes } : base.toutes, error: null };
      if (nom === "chantiers_chiffres") {
        return { data: { etapes: { nouveau: 1317 }, nouveaux_du_matin_par_note: base.nouveauxForts, fin_proche_a_decider_par_note: base.finProcheForts }, error: null };
      }
      if (nom === "chantiers_page") return { data: { total: base.duJour.length, suite: false, lignes: base.duJour }, error: null };
      throw new Error(`appel inattendu : ${nom}`);
    },
  };
  return { client: c as never, appels };
}

/** getDayCounts hors de l'écran Aujourd'hui : day_counts sur l'entreprise de l'appareil (null : toutes). */
const decomptesDeLaPage = (c: never, entreprise: string | null) => () => computeDayCounts(c, MAINTENANT, entreprise);

/** Les appels de fonctions lourdes (toutes celles de ces essais le sont). */
const noms = (appels: Appel[]) => appels.map((a) => a.nom);

/** Le journal du serveur pendant f. */
async function avecJournal<T>(f: () => Promise<T>): Promise<{ valeur: T; journal: string[] }> {
  const journal: string[] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void journal.push(a.map(String).join(" "));
  try {
    return { valeur: await f(), journal };
  } finally {
    console.error = avant;
  }
}

/** Le calcul d'avant, tel quel (getPastille jusqu'au commit c079f65d) : les décomptes de la page, puis les nombres des avis. */
async function calculDAvant(c: never, decomptesDeLaRequete: () => Promise<DayCounts>) {
  const counts = await decomptesDeLaRequete();
  const nombres = await lireNombresDeLaPastille(c, MAINTENANT);
  return pastilleDuJour(counts.toutes ?? counts, nombres);
}

for (const [nom, base] of Object.entries(CAS)) {
  const troisieme = base.nouveauxForts["4"] + base.nouveauxForts["5"] > 0 && base.finProcheForts["4"] + base.finProcheForts["5"] > 0;
  for (const entreprise of [null, ENTREPRISE]) {
    for (const membre of [true, false]) {
      const qui = `${nom}, ${entreprise ? "une entreprise choisie" : "toutes"}, ${membre ? "membre" : "hors équipe"}`;

      test(`même nombre qu'avant, ailleurs qu'Aujourd'hui : ${qui}`, async () => {
        const ancien = client(base);
        const attendu = await calculDAvant(ancien.client, decomptesDeLaPage(ancien.client, entreprise));
        // Les lectures d'avant : day_counts, chantiers_chiffres depuis minuit, et la liste seulement s'il y a des deux.
        assert.deepEqual(noms(ancien.appels), ["day_counts", "chantiers_chiffres", ...(troisieme ? ["chantiers_page"] : [])]);
        assert.equal(ancien.appels.find((a) => a.nom === "chantiers_chiffres")?.args.p_depuis, MINUIT);

        const nouveau = client(base);
        const obtenu = await calculerPastille({ client: nouveau.client, membre, surLAccueil: false, decomptes: decomptesDeLaPage(nouveau.client, entreprise), maintenant: MAINTENANT });
        assert.equal(obtenu, attendu);
        // Une seule lecture lourde : pastille(jour de Zurich, avec les décomptes).
        assert.deepEqual(nouveau.appels, [{ nom: "pastille", args: { p_jour: JOUR, p_decomptes: true } }]);

        // Le repli (la base sans la fonction) : le même nombre, par les lectures d'avant.
        viderCacheDeLaPastille();
        const sans = client(base, { pastille: { code: "PGRST202" } });
        const { valeur } = await avecJournal(() => calculerPastille({ client: sans.client, membre, surLAccueil: false, decomptes: decomptesDeLaPage(sans.client, entreprise), maintenant: MAINTENANT }));
        assert.equal(valeur, attendu);
      });

      test(`même nombre qu'avant, sur l'écran Aujourd'hui : ${qui}`, async () => {
        // Les décomptes de la lecture de l'accueil (getDayCounts) : ceux de l'entreprise choisie, avec « toutes ».
        const accueil = async () => (entreprise ? computeDayCountsDe(base.delEntreprise, base.toutes, entreprise) : computeDayCountsDe(base.toutes, null, null));
        const ancien = client(base);
        const attendu = await calculDAvant(ancien.client, accueil);

        const nouveau = client(base);
        assert.equal(await calculerPastille({ client: nouveau.client, membre, surLAccueil: true, decomptes: accueil, maintenant: MAINTENANT }), attendu);
        // Une lecture lourde : pastille sans les décomptes (l'accueil les a).
        assert.deepEqual(nouveau.appels, [{ nom: "pastille", args: { p_jour: JOUR, p_decomptes: false } }]);

        viderCacheDeLaPastille();
        const sans = client(base, { pastille: { code: "42883", message: "function public.pastille(date, boolean) does not exist" } });
        const { valeur, journal } = await avecJournal(() => calculerPastille({ client: sans.client, membre, surLAccueil: true, decomptes: accueil, maintenant: MAINTENANT }));
        assert.equal(valeur, attendu);
        assert.equal(journal.length, 1, "le repli est dit une fois au journal");
        assert.deepEqual(noms(sans.appels), ["pastille", "chantiers_chiffres", ...(troisieme ? ["chantiers_page"] : [])]);
      });
    }
  }
}

/** Les décomptes tels que dayCountsDe les rend d'une réponse de day_counts (celle de l'accueil). */
function computeDayCountsDe(portee: Record<string, Json>, toutes: Record<string, Json> | null, entreprise: string | null) {
  const lire = (r: Record<string, Json>) => ({
    ...(Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, Number(r[k] ?? 0)])) as Record<(typeof DAY_COUNT_KEYS)[number], number>),
    lettres_a_relancer: typeof r.lettres_a_relancer === "number" ? r.lettres_a_relancer : null,
  });
  return { ...lire(portee), entreprise, toutes: toutes ? lire(toutes) : null };
}

test("le nombre : nouveaux forts + fins proches fortes d'avant + choses hors tri (14 + 3)", async () => {
  const { client: c } = client(CAS["avis forts du jour, dont un appel d'offres qui finit bientôt"]);
  // 12 nouveaux forts, 3 fins proches fortes dont 1 du jour ; 3 lettres à valider + 2 à relancer + 1 signé : 3 choses hors tri.
  assert.equal(await calculerPastille({ client: c, membre: true, surLAccueil: false, decomptes: async () => assert.fail("pas de day_counts"), maintenant: MAINTENANT }), 14 + 3);
});

test("Aujourd'hui : les nombres des avis gardés une minute (aucune lecture lourde au second passage) ; hors équipe, jamais gardés", async () => {
  const base = CAS["avis forts du jour, dont un appel d'offres qui finit bientôt"];
  const accueil = async () => computeDayCountsDe(base.toutes, null, null);
  const { client: c, appels } = client(base);
  const t = (ms: number) => new Date(MAINTENANT.getTime() + ms);
  await calculerPastille({ client: c, membre: true, surLAccueil: true, decomptes: accueil, maintenant: t(0) });
  await calculerPastille({ client: c, membre: true, surLAccueil: true, decomptes: accueil, maintenant: t(30_000) });
  assert.equal(appels.length, 1, "une lecture dans la minute");
  await calculerPastille({ client: c, membre: true, surLAccueil: true, decomptes: accueil, maintenant: t(61_000) });
  assert.equal(appels.length, 2, "relue après une minute");
  await calculerPastille({ client: c, membre: false, surLAccueil: true, decomptes: accueil, maintenant: t(62_000) });
  assert.equal(appels.length, 3, "hors équipe : jamais servi depuis le cache");
});

test("ailleurs : toujours relue (les décomptes ne sont pas gardés), et elle remplit le cache que l'écran Aujourd'hui sert", async () => {
  const base = CAS["avis forts du jour, dont un appel d'offres qui finit bientôt"];
  const { client: c, appels } = client(base);
  const sansDecomptes = async () => assert.fail("pas de day_counts à part");
  await calculerPastille({ client: c, membre: true, surLAccueil: false, decomptes: sansDecomptes, maintenant: MAINTENANT });
  await calculerPastille({ client: c, membre: true, surLAccueil: false, decomptes: sansDecomptes, maintenant: MAINTENANT });
  assert.equal(appels.length, 2, "une lecture à chaque rendu, toujours fraîche");
  await calculerPastille({ client: c, membre: true, surLAccueil: true, decomptes: async () => computeDayCountsDe(base.toutes, null, null), maintenant: MAINTENANT });
  assert.equal(appels.length, 2, "Aujourd'hui juste après : les nombres gardés, aucune lecture lourde");
  // Hors équipe : sa lecture ne remplit pas le cache.
  viderCacheDeLaPastille();
  await calculerPastille({ client: c, membre: false, surLAccueil: false, decomptes: sansDecomptes, maintenant: MAINTENANT });
  await calculerPastille({ client: c, membre: true, surLAccueil: true, decomptes: async () => computeDayCountsDe(base.toutes, null, null), maintenant: MAINTENANT });
  assert.equal(appels.length, 4);
});

test("repli : la base sans la fonction (PGRST202 ou 42883), les lectures d'avant une fois, une ligne au journal", async () => {
  for (const code of ["PGRST202", "42883"]) {
    const base = CAS["avis forts du jour, dont un appel d'offres qui finit bientôt"];
    const { client: c, appels } = client(base, { pastille: { code, message: code === "42883" ? "function public.pastille(date, boolean) does not exist" : "Could not find the function public.pastille in the schema cache" } });
    const { valeur, journal } = await avecJournal(() => calculerPastille({ client: c, membre: true, surLAccueil: false, decomptes: decomptesDeLaPage(c, null), maintenant: MAINTENANT }));
    assert.equal(valeur, 17);
    assert.deepEqual(noms(appels), ["pastille", "day_counts", "chantiers_chiffres", "chantiers_page"], `${code} : pastille une fois, puis les lectures d'avant`);
    assert.equal(journal.length, 1, `${code} : une ligne au journal`);
    assert.match(journal[0], /ne connaît pas la fonction pastille/);
    viderCacheDeLaPastille();
  }
});

test("une autre panne (base occupée, coupure à 8 s) : lève, sans rien relire derrière, et rien n'est gardé", async () => {
  for (const code of ["YZ503", "57014"]) {
    const base = CAS["avis forts du jour, dont un appel d'offres qui finit bientôt"];
    const panne = client(base, { pastille: { code, message: "Base occupee" } });
    let decomptesLus = 0;
    await assert.rejects(
      calculerPastille({ client: panne.client, membre: true, surLAccueil: false, decomptes: async () => (decomptesLus++, computeDayCountsDe(base.toutes, null, null)), maintenant: MAINTENANT }),
      (e: unknown) => (e as { code?: unknown }).code === code,
    );
    assert.deepEqual(noms(panne.appels), ["pastille"]);
    assert.equal(decomptesLus, 0);
    // Aujourd'hui : la lecture manquée n'est pas gardée, la suivante relit.
    await assert.rejects(calculerPastille({ client: panne.client, membre: true, surLAccueil: true, decomptes: async () => computeDayCountsDe(base.toutes, null, null), maintenant: MAINTENANT }));
    const bonne = client(base);
    await calculerPastille({ client: bonne.client, membre: true, surLAccueil: true, decomptes: async () => computeDayCountsDe(base.toutes, null, null), maintenant: MAINTENANT });
    assert.equal(bonne.appels.length, 1, "rien de gardé de la panne");
    viderCacheDeLaPastille();
  }
});

test("Aujourd'hui : si les décomptes de l'accueil manquent, les nombres des avis ne sont pas lus", async () => {
  const { client: c, appels } = client(CAS["aucun avis"]);
  await assert.rejects(
    calculerPastille({ client: c, membre: true, surLAccueil: true, decomptes: async () => Promise.reject(new Error("accueil échoué")), maintenant: MAINTENANT }),
    /accueil échoué/,
  );
  assert.equal(appels.length, 0);
});

test("le jour de Zurich autour de minuit : le jour de la requête est passé à la base", async () => {
  // 23 h 30 à Zurich le 16 (22 h 30 UTC) : le 16, pas le 17 ; 0 h 30 le 17 (23 h 30 UTC le 16) : le 17.
  for (const [instant, jour] of [["2026-11-16T22:30:00Z", "2026-11-16"], ["2026-11-16T23:30:00Z", "2026-11-17"]] as const) {
    const { client: c, appels } = client(CAS["aucun avis"]);
    await calculerPastille({ client: c, membre: false, surLAccueil: false, decomptes: async () => assert.fail(), maintenant: new Date(instant) });
    assert.equal(appels[0].args.p_jour, jour);
  }
});

test("la réponse de pastille : un champ absent ou illisible lève, jamais un zéro inventé", async () => {
  const bonne = { jour: JOUR, depuis: MINUIT, nouveaux_forts: 1, fin_proche_forts: 2, fin_proche_forts_du_jour: 0, day_counts: decomptes() };
  assert.deepEqual(pastilleDeLaReponse(bonne, { jour: JOUR, decomptes: true }).nombres, { nouveauxForts: 1, finProcheForts: 2, finProcheFortsDuJour: 0 });
  assert.equal(pastilleDeLaReponse({ ...bonne, day_counts: null }, { jour: JOUR, decomptes: false }).dayCounts, null);
  assert.throws(() => pastilleDeLaReponse(null, { jour: JOUR, decomptes: true }), /réponse vide/);
  assert.throws(() => pastilleDeLaReponse({ ...bonne, nouveaux_forts: null }, { jour: JOUR, decomptes: true }), /nouveaux_forts/);
  assert.throws(() => pastilleDeLaReponse({ ...bonne, fin_proche_forts: "2" }, { jour: JOUR, decomptes: true }), /fin_proche_forts/);
  assert.throws(() => pastilleDeLaReponse({ ...bonne, fin_proche_forts_du_jour: undefined }, { jour: JOUR, decomptes: true }), /fin_proche_forts_du_jour/);
  assert.throws(() => pastilleDeLaReponse({ ...bonne, day_counts: null }, { jour: JOUR, decomptes: true }), /décomptes absents/);
  assert.throws(() => pastilleDeLaReponse({ ...bonne, jour: "2026-11-17" }, { jour: JOUR, decomptes: true }), /jour/);
  // L'erreur de la base garde son code (le repli et « base occupée » le lisent).
  const panne = { rpc: async () => ({ data: null, error: { message: "Could not find the function", code: "PGRST202" } }) } as never;
  await assert.rejects(lirePastille(panne, { jour: JOUR, decomptes: true }), (e: unknown) => pastilleAbsente(e));
  assert.equal(pastilleAbsente({ code: "YZ503" }), false);
  // 42883 : seulement quand c'est pastille qui manque, jamais pour une fonction qu'elle appelle.
  assert.equal(pastilleAbsente({ code: "42883", message: "function public.pastille(date, boolean) does not exist" }), true);
  assert.equal(pastilleAbsente({ code: "42883", message: "function public.jour_limite(timestamp with time zone) does not exist" }), false);
  assert.equal(pastilleAbsente({ code: "42883" }), false);
  assert.equal(pastilleAbsente(null), false);
});
