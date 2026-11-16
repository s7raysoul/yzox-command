import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY_COUNT_KEYS } from "./types";
import {
  DEPUIS_LA_COLLECTE_DU_MATIN,
  detailDesNotes,
  lireNombresEtFinProche,
  nombresDeLaPage,
  pastilleDuJour,
  phraseNouveautes,
  PLAFOND_PASTILLE,
  textePastille,
} from "./nombres-du-matin";

// Les nombres du matin : une seule lecture pour la pastille, l'alerte, l'écran et le récapitulatif.

const zero = Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, 0])) as Record<(typeof DAY_COUNT_KEYS)[number], number>;
const ligne = (etape: string, note: number | null, nouveau_du_matin = false, sorte = "appel_offres") => ({ etape, note_tri: note, sorte, fin_proche: true, nouveau_du_matin });
const CHIFFRES = {
  etapes: { nouveau: 1317 },
  nouveaux_du_matin: 37,
  nouveaux_du_matin_par_note: { "0": 5, "1": 6, "2": 4, "3": 10, "4": 7, "5": 5 },
  nouveaux_du_matin_sans_note: 0,
  fin_proche: 6,
  derniere_collecte: "2026-11-16T04:00:00+00:00",
};
// Appels d'offres qui finissent dans 7 jours : forts et à décider (3, dont 1 arrivé ce matin), noté 3, déjà gardé, sans note.
const LIGNES = [ligne("nouveau", 5), ligne("nouveau", 4), ligne("nouveau", 5, true), ligne("nouveau", 3), ligne("garde", 5), ligne("nouveau", null)];
const PAGE = { jour: "2026-11-16", chiffres: CHIFFRES, total: 6 };

test("les nombres : arrivés du matin, dont notés 4 ou 5 ; appels d'offres forts sans décision, dont arrivés ce matin", () => {
  const n = nombresDeLaPage(PAGE, LIGNES);
  assert.deepEqual([n.nouveau, n.nouveauxDuMatin, n.nouveauxDuMatinForts, n.finProche, n.finProcheADecider, n.finProcheADeciderDuMatin], [1317, 37, 12, 6, 3, 1]);
  assert.throws(() => nombresDeLaPage({ ...PAGE, chiffres: null }, LIGNES), /nombres absents/);
  // Jamais un nombre tiré d'une liste lue en partie.
  assert.throws(() => nombresDeLaPage({ ...PAGE, total: 40 }, LIGNES), /lue en partie/);
});

test("la pastille : un chantier compte une fois (un appel d'offres fort arrivé ce matin n'est pas aussi une fin proche)", () => {
  const n = nombresDeLaPage(PAGE, LIGNES);
  // 12 nouveaux forts (l'appel d'offres du matin compris) + 2 fins proches fortes d'avant : 14, pas 15.
  assert.equal(pastilleDuJour(zero, n), 14);
  assert.equal(pastilleDuJour({ ...zero, drafts_letters_ready: 3, followups_to_validate: 2, g_signe: 1, triage_due: 176 }, n), 14 + 3);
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

test("« depuis » : aujourd'hui la collecte du matin ; un instant attend la migration 20261115240000", async () => {
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 3, nouveauxDuMatinForts: 1 }, { sorte: "instant", instant: "2026-11-16T14:00:00Z", libelle: "depuis la collecte de 15 h" }), "3 nouveaux avis depuis la collecte de 15 h, dont 1 noté 4 ou 5.");
  const client = { rpc: async () => ({ data: null, error: null }) } as never;
  await assert.rejects(lireNombresEtFinProche(client, null, { sorte: "instant", instant: "2026-11-16T14:00:00Z", libelle: "x" }), /20261115240000/);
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
