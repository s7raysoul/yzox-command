import assert from "node:assert/strict";
import { test } from "node:test";
import { DAY_COUNT_KEYS } from "./types";
import { lireNombresDuMatin, nombresDeLaPage, pastilleDuJour, phraseNouveautes } from "./nombres-du-matin";

// Les nombres du matin : une seule lecture pour la pastille, l'alerte et l'écran Aujourd'hui.

const zero = Object.fromEntries(DAY_COUNT_KEYS.map((k) => [k, 0])) as Record<(typeof DAY_COUNT_KEYS)[number], number>;
const ligne = (etape: string, note: number | null, sorte = "appel_offres") => ({ etape, note_tri: note, sorte, fin_proche: true });
const PAGE = {
  jour: "2026-11-16",
  chiffres: {
    etapes: { nouveau: 1317 },
    nouveaux_du_matin: 37,
    nouveaux_du_matin_par_note: { "0": 5, "1": 6, "2": 4, "3": 10, "4": 7, "5": 5 },
    nouveaux_du_matin_sans_note: 0,
    derniere_collecte: "2026-11-16T04:00:00+00:00",
  },
  // Appels d'offres qui finissent dans 7 jours : à décider et notés 4 ou 5 (2), notés 3 (1), déjà gardé (1), sans note (1).
  lignes: [ligne("nouveau", 5), ligne("nouveau", 4), ligne("nouveau", 3), ligne("garde", 5), ligne("nouveau", null)],
};

test("les nombres de la page : arrivés du matin, dont notés 4 ou 5, et appels d'offres forts sans décision qui finissent", () => {
  const n = nombresDeLaPage(PAGE);
  assert.equal(n.nouveau, 1317);
  assert.equal(n.nouveauxDuMatin, 37);
  assert.equal(n.nouveauxDuMatinForts, 12);
  assert.equal(n.finProcheADecider, 2);
  assert.equal(n.derniereCollecte, "2026-11-16T04:00:00+00:00");
  assert.throws(() => nombresDeLaPage({ lignes: [] }), /nombres absents/);
});

test("la pastille : ce qui demande son attention aujourd'hui, jamais le total de Nouveau", () => {
  const n = nombresDeLaPage(PAGE);
  assert.equal(pastilleDuJour(zero, n), 14);
  // Les lettres à valider et les rappels comptent comme avant ; l'ancienne file du Tri (triage_due) ne compte plus.
  assert.equal(pastilleDuJour({ ...zero, drafts_letters_ready: 3, followups_to_validate: 2, g_signe: 1, triage_due: 176 }, n), 14 + 1 + 1 + 1);
  assert.notEqual(pastilleDuJour(zero, n), 1317);
});

test("la phrase de l'alerte : « 37 nouveaux avis ce matin, dont 12 notés 4 ou 5. » ; aucun avis, aucune phrase", () => {
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 37, nouveauxDuMatinForts: 12 }), "37 nouveaux avis ce matin, dont 12 notés 4 ou 5.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 5, nouveauxDuMatinForts: 1 }), "5 nouveaux avis ce matin, dont 1 noté 4 ou 5.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 4, nouveauxDuMatinForts: 0 }), "4 nouveaux avis ce matin, aucun noté 4 ou 5.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 1, nouveauxDuMatinForts: 1 }), "1 nouvel avis ce matin, noté 4 ou 5.");
  assert.equal(phraseNouveautes({ nouveauxDuMatin: 0, nouveauxDuMatinForts: 0 }), null);
});

test("une seule lecture : chantiers_page, liste fin_proche, avec ses nombres ; une erreur lève", async () => {
  const appels: unknown[] = [];
  const client = (r: { data: unknown; error: { message: string } | null }) => ({ rpc: async (...a: unknown[]) => (appels.push(a), r) }) as never;
  await lireNombresDuMatin(client({ data: PAGE, error: null }), null);
  assert.deepEqual(appels[0], ["chantiers_page", { p_liste: "fin_proche", p_limite: 300, p_chiffres: true }]);
  await lireNombresDuMatin(client({ data: PAGE, error: null }), ["a"]);
  assert.deepEqual(appels[1], ["chantiers_page", { p_companies: ["a"], p_liste: "fin_proche", p_limite: 300, p_chiffres: true }]);
  await assert.rejects(lireNombresDuMatin(client({ data: null, error: { message: "panne" } }), null), /nombres du matin impossible/);
});
