import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY_COUNT_KEYS } from "./types";
import {
  DEPUIS_LA_COLLECTE_DU_MATIN,
  depuisLaCollecteDe,
  detailDesNotes,
  heureDite,
  lireChiffres,
  lireNombresDeLaPastille,
  lireNombresDuMatin,
  lireNombresEtFinProche,
  minuitAZurich,
  phraseCollecteDuMatin,
  nombresDeLaPage,
  nombresDesChiffres,
  pastilleDuJour,
  phraseNouveautes,
  PLAFOND_PASTILLE,
  textePastille,
} from "./nombres-du-matin";

// Les nombres du matin : une seule lecture pour la pastille, l'alerte, l'écran et le récapitulatif.

const nombresAZero = Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, 0])) as Record<(typeof DAY_COUNT_KEYS)[number], number>;
const zero = { ...nombresAZero, lettres_a_relancer: 0 as number | null };
const ligne = (etape: string, note: number | null, nouveau_du_matin = false, sorte = "appel_offres") => ({ etape, note_tri: note, sorte, fin_proche: true, nouveau_du_matin });
const CHIFFRES = {
  etapes: { nouveau: 1317 },
  nouveaux_du_matin: 37,
  nouveaux_du_matin_par_note: { "0": 5, "1": 6, "2": 4, "3": 10, "4": 7, "5": 5 },
  nouveaux_du_matin_sans_note: 0,
  fin_proche: 6,
  fin_proche_a_decider_par_note: { "0": 0, "1": 0, "2": 0, "3": 1, "4": 1, "5": 2 },
  derniere_collecte: "2026-11-16T04:00:00+00:00",
  collecte_du_matin: "faite",
  depuis: null,
};
// Appels d'offres qui finissent dans 7 jours : forts et à décider (3, dont 1 arrivé ce matin), noté 3, déjà gardé, sans note.
const LIGNES = [ligne("nouveau", 5), ligne("nouveau", 4), ligne("nouveau", 5, true), ligne("nouveau", 3), ligne("garde", 5), ligne("nouveau", null)];
const PAGE = { jour: "2026-11-16", chiffres: CHIFFRES, total: 6 };

test("les nombres : arrivés du matin, dont notés 4 ou 5 ; appels d'offres forts sans décision (compte de la base)", () => {
  const n = nombresDeLaPage(PAGE, LIGNES);
  assert.deepEqual([n.nouveau, n.nouveauxDuMatin, n.nouveauxDuMatinForts, n.finProche, n.finProcheADecider, n.collecte], [1317, 37, 12, 6, 3, "faite"]);
  assert.throws(() => nombresDeLaPage({ ...PAGE, chiffres: null }, LIGNES), /nombres absents/);
  // Jamais un nombre tiré d'une liste lue en partie.
  assert.throws(() => nombresDeLaPage({ ...PAGE, total: 40 }, LIGNES), /lue en partie/);
});

test("la pastille : un chantier compte une fois (un appel d'offres fort arrivé aujourd'hui n'est pas aussi une fin proche)", () => {
  const n = { nouveauxForts: 12, finProcheForts: 3, finProcheFortsDuJour: 1 };
  // 12 nouveaux forts (l'appel d'offres du matin compris) + 2 fins proches fortes d'avant : 14, pas 15.
  assert.equal(pastilleDuJour(zero, n), 14);
  assert.equal(pastilleDuJour({ ...zero, drafts_letters_ready: 3, lettres_a_relancer: 2, g_signe: 1 }, n), 14 + 3);
  assert.notEqual(pastilleDuJour(zero, n), 1317);
});

test("avis pas encore notés : jamais « aucun noté 4 ou 5 » ni « noté 3 ou moins » pour un avis que l'IA n'a pas lu", () => {
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 37, nouveauxDuMatinForts: 12 }), "37 nouveaux avis ce matin, dont 12 notés 4 ou 5.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 37, nouveauxDuMatinForts: 12, nouveauxDuMatinSansNote: 8 }), "37 nouveaux avis ce matin, dont 12 notés 4 ou 5 et 8 pas encore notés.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 45, nouveauxDuMatinForts: 0, nouveauxDuMatinSansNote: 45 }), "45 nouveaux avis ce matin, pas encore notés.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 4, nouveauxDuMatinForts: 0 }), "4 nouveaux avis ce matin, aucun noté 4 ou 5.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 1, nouveauxDuMatinForts: 1 }), "1 nouvel avis ce matin, noté 4 ou 5.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 0, nouveauxDuMatinForts: 0 }), null);
  assert.equal(detailDesNotes(9, 0, 3), "aucun noté 4 ou 5, 3 pas encore notés");
  assert.equal(detailDesNotes(5, 1, 0), "dont 1 noté 4 ou 5");
});

test("toute la liste « fin_proche » est lue, page après page, les nombres une seule fois ; une erreur lève", async () => {
  const appels: Record<string, unknown>[] = [];
  const pages = [
    { jour: "2026-11-16", chiffres: CHIFFRES, total: 6, suite: true, lignes: LIGNES.slice(0, 4) },
    { jour: "2026-11-16", chiffres: null, total: 6, suite: false, lignes: LIGNES.slice(4) },
  ];
  const client = { rpc: async (_: string, args: Record<string, unknown>) => (appels.push(args), { data: pages[appels.length - 1], error: null }) } as never;
  const r = await lireNombresEtFinProche(client, ["a"], DEPUIS_LA_COLLECTE_DU_MATIN);
  assert.equal(r.finProche.length, 6);
  assert.equal(r.nombres.finProcheADecider, 3);
  assert.deepEqual(appels.map((a) => [a.p_apres, a.p_chiffres, a.p_companies]), [
    [0, true, ["a"]],
    [4, false, ["a"]],
  ]);
  const panne = { rpc: async () => ({ data: null, error: { message: "panne" } }) } as never;
  await assert.rejects(lireNombresEtFinProche(panne, null), /nombres du matin impossible/);
});

test("pastille à 99+ : au-delà de 99 (constante facile à retirer), le vrai nombre reste dit aux lecteurs d'écran", () => {
  assert.equal(PLAFOND_PASTILLE, 99);
  assert.deepEqual(textePastille(368), { texte: "99+", lu: "368 choses demandent votre attention aujourd'hui" });
  assert.equal(textePastille(99).texte, "99");
  assert.equal(textePastille(368, null).texte, "368");
});

// ——— Migration 20261115240000 : « du matin » seulement pour une collecte faite aujourd'hui, et « depuis » un instant ———

test("les quatre états de la collecte : « du matin » ne compte que pour une collecte faite ; sinon 0, et l'état dit pourquoi", () => {
  // La base rend 0 partout quand la collecte de ce matin n'est pas faite ; l'état vient avec les nombres.
  const zeroDuMatin = { ...CHIFFRES, nouveaux_du_matin: 0, nouveaux_du_matin_par_note: {}, nouveaux_du_matin_sans_note: 0 };
  for (const etat of ["arretee", "en_erreur", "pas_encore"] as const) {
    const n = lireChiffres({ ...zeroDuMatin, collecte_du_matin: etat });
    assert.deepEqual([n.collecte, n.nouveauxDuMatin, n.nouveauxDuMatinForts], [etat, 0, 0]);
    // Plus jamais les avis de la veille annoncés « ce matin » : aucune phrase de nouveautés, la phrase de l'état à la place.
    assert.equal(phraseNouveautes(n), null);
    assert.match(phraseCollecteDuMatin(etat)!, /^Pas de collecte ce matin/);
  }
  assert.equal(lireChiffres(CHIFFRES).collecte, "faite");
  assert.equal(phraseCollecteDuMatin("faite"), null);
  assert.equal(phraseCollecteDuMatin("arretee"), "Pas de collecte ce matin : la collecte automatique est arrêtée.");
  assert.equal(phraseCollecteDuMatin("en_erreur"), "Pas de collecte ce matin : elle a échoué.");
  // Un état inconnu (réponse abîmée) : null, jamais « faite ».
  assert.equal(lireChiffres({ ...CHIFFRES, collecte_du_matin: "autre" }).collecte, null);
});

test("collecte lancée à la main : « depuis la collecte de 15 h », l'heure de Zurich (hiver et été)", () => {
  assert.equal(heureDite("2026-11-16T14:00:00Z"), "15 h");
  assert.equal(heureDite("2026-11-16T08:30:00Z"), "9 h 30");
  assert.equal(heureDite("2026-07-01T13:05:00Z"), "15 h 05");
  const d = depuisLaCollecteDe("2026-11-16T14:00:00Z");
  assert.deepEqual(d, { sorte: "instant", instant: "2026-11-16T14:00:00Z", libelle: "depuis la collecte de 15 h" });
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 3, nouveauxDuMatinForts: 1 }, d), "3 nouveaux avis depuis la collecte de 15 h, dont 1 noté 4 ou 5.");
  // Rien si N = 0.
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 0, nouveauxDuMatinForts: 0 }, d), null);
});

test("minuit à Zurich : 23 h UTC la veille en hiver, 22 h en été, même juste après minuit", () => {
  assert.equal(minuitAZurich(new Date("2026-11-16T10:00:00Z")), "2026-11-15T23:00:00.000Z");
  assert.equal(minuitAZurich(new Date("2026-11-15T23:30:00Z")), "2026-11-15T23:00:00.000Z");
  assert.equal(minuitAZurich(new Date("2026-07-01T10:00:00Z")), "2026-06-30T22:00:00.000Z");
});

test("chaque lecteur passe son « depuis » : rien pour la collecte du matin, p_depuis pour un instant", async () => {
  const appels: Record<string, unknown>[] = [];
  const client = { rpc: async (nom: string, args: Record<string, unknown>) => (appels.push({ nom, ...args }), { data: CHIFFRES, error: null }) } as never;
  await lireNombresDuMatin(client, null);
  await lireNombresDuMatin(client, ["a"], depuisLaCollecteDe("2026-11-16T14:00:00Z"));
  assert.deepEqual(appels, [{ nom: "chantiers_chiffres" }, { nom: "chantiers_chiffres", p_companies: ["a"], p_depuis: "2026-11-16T14:00:00Z" }]);
  const panne = { rpc: async () => ({ data: null, error: { message: "panne" } }) } as never;
  await assert.rejects(lireNombresDuMatin(panne, null), /nombres du matin impossible/);
});

test("les nombres du matin d'une page déjà lue : les mêmes que ceux de la lecture des nombres seuls, sans lecture de plus", async () => {
  const client = { rpc: async () => ({ data: CHIFFRES, error: null }) } as never;
  assert.deepEqual(nombresDesChiffres(CHIFFRES), await lireNombresDuMatin(client, null));
  assert.equal(nombresDesChiffres(CHIFFRES).nouveauxDuMatinForts, 12);
  // Des nombres absents ne deviennent jamais des zéros.
  assert.throws(() => nombresDesChiffres(null), /nombres absents/);
});

test("pastille : depuis minuit, fin_proche_a_decider_par_note 4 et 5 ; les nouveaux forts du jour lus pour ne rien compter deux fois", async () => {
  const appels: Record<string, unknown>[] = [];
  // Depuis minuit : 12 nouveaux forts ; 3 appels d'offres forts à décider qui finissent dans 7 jours, dont 1 arrivé aujourd'hui.
  const jour = [ligne("nouveau", 5, true), ligne("nouveau", 4, true, "enquete"), ligne("nouveau", null, true)];
  const client = {
    rpc: async (nom: string, args: Record<string, unknown>) => {
      appels.push({ nom, ...args });
      if (nom === "chantiers_chiffres") return { data: CHIFFRES, error: null };
      return { data: { total: jour.length, suite: false, lignes: jour }, error: null };
    },
  } as never;
  const n = await lireNombresDeLaPastille(client, new Date("2026-11-16T10:00:00Z"));
  assert.deepEqual(n, { nouveauxForts: 12, finProcheForts: 3, finProcheFortsDuJour: 1 });
  assert.equal(pastilleDuJour(zero, n), 14);
  assert.deepEqual(
    appels.map((a) => [a.nom, a.p_depuis, a.p_liste ?? null, a.p_note_min ?? null]),
    [
      ["chantiers_chiffres", "2026-11-15T23:00:00.000Z", null, null],
      ["chantiers_page", "2026-11-15T23:00:00.000Z", "nouveaux_du_matin", 4],
    ],
  );
  // Aucun appel d'offres fort à décider : la liste n'est pas lue.
  appels.length = 0;
  const sansFin = { rpc: async (nom: string) => (appels.push({ nom }), { data: { ...CHIFFRES, fin_proche_a_decider_par_note: {} }, error: null }) } as never;
  assert.deepEqual(await lireNombresDeLaPastille(sansFin), { nouveauxForts: 12, finProcheForts: 0, finProcheFortsDuJour: 0 });
  assert.deepEqual(appels, [{ nom: "chantiers_chiffres" }]);
});

// ——— États de la collecte : en_cours, et un état inconnu jamais traité comme « faite » ———

test("collecte en cours, et un état inconnu : jamais « faite », dit sobrement, écrit dans le journal", () => {
  assert.equal(lireChiffres({ ...CHIFFRES, collecte_du_matin: "en_cours" }).collecte, "en_cours");
  assert.equal(phraseCollecteDuMatin("en_cours"), "Collecte de ce matin en cours : les nouveaux avis arrivent.");
  const journal: unknown[] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void journal.push(a);
  try {
    const n = lireChiffres({ ...CHIFFRES, collecte_du_matin: "relancee" });
    assert.equal(n.collecte, null);
    assert.equal(phraseCollecteDuMatin(n.collecte), "Collecte de ce matin en cours : les nouveaux avis arrivent.");
    assert.equal(journal.length, 1, "l'état inconnu est tracé");
    // Absent : null aussi, sans trace.
    assert.equal(lireChiffres({ ...CHIFFRES, collecte_du_matin: undefined }).collecte, null);
    assert.equal(journal.length, 1);
  } finally {
    console.error = avant;
  }
});

test("pastille : gardée une minute, relue après, et jamais gardée sur une lecture manquée", async () => {
  const { lireNombresDeLaPastilleEnCache, viderCacheDeLaPastille, PASTILLE_CACHE_MS } = await import("./nombres-du-matin");
  viderCacheDeLaPastille();
  let lectures = 0;
  const client = { rpc: async (nom: string) => (nom === "chantiers_chiffres" && lectures++, { data: { ...CHIFFRES, fin_proche_a_decider_par_note: {} }, error: null }) } as never;
  const t0 = new Date("2026-11-16T10:00:00Z");
  await lireNombresDeLaPastilleEnCache(client, { membre: true, maintenant: t0 });
  await lireNombresDeLaPastilleEnCache(client, { membre: true, maintenant: new Date(t0.getTime() + 30_000) });
  assert.equal(lectures, 1, "une seule lecture dans la minute");
  await lireNombresDeLaPastilleEnCache(client, { membre: true, maintenant: new Date(t0.getTime() + PASTILLE_CACHE_MS + 1) });
  assert.equal(lectures, 2, "relue après une minute");
  viderCacheDeLaPastille();
  const panne = { rpc: async () => ({ data: null, error: { message: "panne" } }) } as never;
  await assert.rejects(lireNombresDeLaPastilleEnCache(panne, { membre: true, maintenant: t0 }));
  await lireNombresDeLaPastilleEnCache(client, { membre: true, maintenant: new Date(t0.getTime() + 1000) });
  assert.equal(lectures, 3, "la lecture manquée n'est pas gardée");
  // Un compte connecté qui n'est pas de l'équipe : ni servi depuis le cache, ni gardé.
  const vide = { rpc: async () => ({ data: { ...CHIFFRES, nouveaux_du_matin_par_note: {}, fin_proche_a_decider_par_note: {} }, error: null }) } as never;
  assert.deepEqual(await lireNombresDeLaPastilleEnCache(vide, { membre: false, maintenant: new Date(t0.getTime() + 2000) }), { nouveauxForts: 0, finProcheForts: 0, finProcheFortsDuJour: 0 });
  assert.equal((await lireNombresDeLaPastilleEnCache(client, { membre: true, maintenant: new Date(t0.getTime() + 3000) })).nouveauxForts, 12, "le cache de l'équipe n'a pas changé");
  assert.equal(lectures, 3);
  viderCacheDeLaPastille();
});
