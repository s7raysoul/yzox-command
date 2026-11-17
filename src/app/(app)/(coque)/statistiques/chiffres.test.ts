import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseStats, anneesProposees, titreGains, gainsDe, ligneEntreprise, parEntreprise, phraseGains, taux, totalGains, totauxEnvoi, type Gain, type LigneEnvoi } from "./chiffres";

// Statistiques (lot 7a) : chaque nombre vient d'une seule lecture (outcome_stats, won_wall), filtrée pour l'entreprise choisie.

const l = (dimension: string, key: string, n: Partial<LigneEnvoi> = {}): LigneEnvoi => ({
  dimension,
  key,
  prepared: 0,
  sent: 0,
  replies: 0,
  quotes: 0,
  won: 0,
  lost: 0,
  won_amount: 0,
  ...n,
});

test("toutes les entreprises : la somme par source ; une entreprise : sa ligne, ou des zéros sans ligne", () => {
  const lignes = [
    l("source", "fao_vd", { prepared: 10, sent: 8, replies: 3, won: 1, lost: 1 }),
    l("source", "devis_plans", { prepared: 2, sent: 2, replies: 1 }),
    l("company", "e1", { prepared: 9, sent: 7, replies: 2, won: 1 }),
    l("canton", "VD", { prepared: 10, sent: 8 }),
  ];
  assert.deepEqual(totauxEnvoi(lignes, null), { prepares: 12, envoyes: 10, reponses: 4, gagnes: 1, perdus: 1 });
  assert.deepEqual(totauxEnvoi(lignes, "e1"), { prepares: 9, envoyes: 7, reponses: 2, gagnes: 1, perdus: 0 });
  assert.deepEqual(totauxEnvoi(lignes, "e2"), { prepares: 0, envoyes: 0, reponses: 0, gagnes: 0, perdus: 0 });
});

test("un taux sans rien à rapporter s'écrit « — »", () => {
  assert.equal(taux(1, 4), "25 %");
  assert.equal(taux(0, 0), "—");
});

const g = (id: string, companyId: string, amount: number, wonAt: string): Gain => ({ kind: "devis", id, companyId, amount, signed: true, wonAt, title: id });

test("les gains de l'entreprise choisie, les plus récents d'abord ; leur total", () => {
  const gains = [g("a", "e1", 1000, "2026-03-01"), g("b", "e2", 500, "2026-05-01"), g("c", "e1", 250, "2026-06-01")];
  assert.deepEqual(gainsDe(gains, null).map((x) => x.id), ["c", "b", "a"]);
  assert.deepEqual(gainsDe(gains, "e1").map((x) => x.id), ["c", "a"]);
  assert.deepEqual(totalGains(gainsDe(gains, "e1")), { nombre: 2, montant: 1250 });
});

test("la phrase des gains", () => {
  assert.equal(phraseGains(0, 0, 2026, true), "Rien encore cette année : vos signatures viendront ici.");
  assert.equal(phraseGains(0, 0, 2025, false), "Aucune affaire gagnée en 2025.");
  assert.match(phraseGains(2, 12400, 2026, true), /^2 affaires gagnées, CHF 12.400 hors taxes\.$/);
});

test("par entreprise : les actives et une inactive qui a gagné, la plus grosse d'abord, barres en proportion", () => {
  const lignes = parEntreprise(
    [g("a", "e1", 1000, "2026-01-01"), g("b", "e3", 500, "2026-01-02")],
    [
      { id: "e1", nom: "Charpente", active: true },
      { id: "e2", nom: "Carrelage", active: true },
      { id: "e3", nom: "Ancienne", active: false },
      { id: "e4", nom: "Autre ancienne", active: false },
    ],
  );
  assert.deepEqual(
    lignes.map((x) => [x.nom, x.nombre, x.part]),
    [
      ["Charpente", 1, 1],
      ["Ancienne", 1, 0.5],
      ["Carrelage", 0, 0],
    ],
  );
  assert.equal(ligneEntreprise(0, 0), "Rien encore");
});

test("l'adresse garde l'année et la période, sans les valeurs par défaut", () => {
  assert.equal(adresseStats(2026, 90, 2026), "/statistiques");
  assert.equal(adresseStats(2025, 30, 2026), "/statistiques?annee=2025&periode=30");
});

test("les années proposées suivent l'entreprise choisie ; l'année de la page reste", () => {
  const parAnnee = new Map([
    [2025, ["e2"]],
    [2024, []],
  ]);
  assert.deepEqual(anneesProposees(parAnnee, null, 2026, 2026), [2026, 2025]);
  // Charpente (e1) n'a rien gagné en 2025 : l'année n'est pas proposée.
  assert.deepEqual(anneesProposees(parAnnee, "e1", 2026, 2026), [2026]);
  assert.deepEqual(anneesProposees(parAnnee, "e2", 2026, 2026), [2026, 2025]);
  // Arrivé sur 2024 par l'adresse : on voit où l'on est.
  assert.deepEqual(anneesProposees(parAnnee, "e1", 2026, 2024), [2026, 2024]);
});

test("chaque nombre « gagné » dit sa période", () => {
  assert.equal(titreGains(2026, 2026), "Gagné depuis le 1er janvier 2026");
  assert.equal(titreGains(2025, 2026), "Gagné en 2025");
});
