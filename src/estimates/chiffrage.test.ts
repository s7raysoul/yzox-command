import assert from "node:assert/strict";
import { test } from "node:test";
import { bordereauDEssai } from "./bordereau-essai";
import { clientEssai } from "./client-essai";
import type { matchPositions } from "./match";
import type { EstimatePosition } from "./positions";
import { CHIFFRAGE_EN_COURS, reserverChiffrage } from "./reservation";
import { reprendreLesPrixSaisis, runEstimate } from "./run";
import { MAX_CHIFFRAGES_TOUT_SEULS, chiffrerLesOffres, choisirLaSerie, garderSeries, lireSerie, nomDeSerie } from "./series";

// Le chiffrage (relecture du 16.11.2026, tour 8 : S-b, S-c, S-d, S-e, M-2) : un seul à la fois, réservé avant de partir ; les
// prix saisis à la main ne se perdent jamais ; le chiffrage tout seul est borné. Faux client, fausse rédaction : aucune base,
// aucun appel à l'IA.

type Ligne = Record<string, unknown>;
const P = "p1";
const C = "c1";
const prixSaisi = (row: number, plus: Partial<EstimatePosition> = {}): EstimatePosition => ({
  row,
  feuille: "CFC 281",
  feuille_rang: 2,
  position: "281.100",
  designation: "[Essai] Chape ciment 60 mm",
  context: null,
  quantity: 120,
  unit: "m2",
  matched_item_id: null,
  item_label: null,
  unit_price: 45,
  total: 5400,
  confidence: null,
  note: null,
  edited: true,
  ...plus,
});

/** Un monde d'essai : une série gardée (le bordereau d'essai), un ancien chiffrage avec un prix saisi, une bibliothèque. */
async function monde(plus: { estimates?: Ligne[]; offres?: Ligne[]; projet?: Ligne } = {}) {
  const fichier = await bordereauDEssai();
  const tables: Record<string, Ligne[]> = {
    dossier_series: [{ id: "s1", project_id: P, path: "dossier-series/p1/u/serie.xlsx", name: "Série (Essai).xlsx", empreinte: "e".repeat(64), lisible: true, raison: null, choisie: false }],
    estimates: plus.estimates ?? [{ id: "e1", project_id: P, company_id: C, status: "done", error: null, positions: [prixSaisi(5)], total: 5400, updated_at: "t0", source_empreinte: "ancienne" }],
    offer_drafts: plus.offres ?? [{ project_id: P, company_id: C, kind: "offre", status: "brouillon", depose_le: null }],
    price_items: [{ id: "i1", company_id: C, cfc: "281", designation: "[Essai] Chape", unit: "m2", unit_price: 38 }],
    projects: [{ id: P, offer_deadline: "2099-01-01T00:00:00.000Z", ...plus.projet }],
    jobs: [],
  };
  const client = clientEssai(tables, { "dossier-series/p1/u/serie.xlsx": fichier });
  return { client, tables, admin: client as never };
}
const enPanne = (async () => {
  throw new Error("Erreur du service d'IA (529) : réessayez.");
}) as unknown as typeof matchPositions;
const rapprochementEssai = (async (positions: EstimatePosition[]) => ({
  positions: positions.map((p) => ({ ...p, unit_price: 38, confidence: "haute", item_unit: p.unit })),
  usage: { input: 0, output: 0 },
  model: "essai",
  errors: [],
  chunks: 1,
  failed: 0,
  timedOut: 0,
  libraryTruncated: false,
})) as unknown as typeof matchPositions;

test("S-b : l'IA en panne ne fait perdre aucun prix saisi : l'ancien chiffrage reste entier, seuls l'état et son message changent", async () => {
  const { admin, tables } = await monde();
  const avant = structuredClone(tables.estimates[0].positions);
  await assert.rejects(runEstimate(admin, { projectId: P, companyId: C, serieId: "s1" }, null, { rapprocher: enPanne }), /529/);
  const e = tables.estimates[0];
  assert.deepEqual([e.status, e.error], ["error", "Erreur du service d'IA (529) : réessayez."]);
  assert.deepEqual(e.positions, avant, "les postes et le prix saisi sont là");
  assert.equal(e.total, 5400);
});

test("S-b : un seul chiffrage à la fois ; un chiffrage resté bloqué (plus de 20 minutes) peut être remplacé", async () => {
  const { admin, tables } = await monde();
  const r1 = await reserverChiffrage(admin, P, C, null, Date.parse("2026-11-16T10:00:30.000Z"));
  assert.ok("reserveLe" in r1);
  assert.deepEqual(await reserverChiffrage(admin, P, C, null, Date.parse("2026-11-16T10:05:00.000Z")), { error: CHIFFRAGE_EN_COURS });
  // La tâche d'un autre chiffrage, arrivée sans la réservation : elle ne touche à rien.
  const r = await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1", reserveLe: "autre" }, null, { rapprocher: rapprochementEssai });
  assert.deepEqual(r, { skipped: "Ce chiffrage a été remplacé par un autre : rien n'est changé." });
  assert.equal(tables.estimates[0].status, "processing");
  // Bloqué depuis plus de 20 minutes : une nouvelle réservation passe.
  assert.ok("reserveLe" in (await reserverChiffrage(admin, P, C, null, Date.parse("2026-11-16T10:30:00.000Z"))));
});

test("S-b / S-c : un chiffrage réussi remplace les postes à la fin seulement ; le prix saisi est repris sur le même poste et marqué", async () => {
  const { admin, tables } = await monde();
  const r = await reserverChiffrage(admin, P, C, null);
  assert.ok("reserveLe" in r);
  assert.equal((tables.estimates[0].positions as unknown[]).length, 1, "la réservation ne vide rien");
  const fin = await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1", reserveLe: r.reserveLe }, null, { rapprocher: rapprochementEssai });
  assert.equal((fin as { reprisALaMain?: number }).reprisALaMain, 1);
  const postes = tables.estimates[0].positions as EstimatePosition[];
  const chape = postes.find((p) => p.position === "281.100")!;
  assert.deepEqual([chape.unit_price, chape.edited, chape.prix_repris], [45, true, true]);
  assert.equal(tables.estimates[0].status, "done");
});

test("S-c (rel7 t4) : un prix saisi n'est pas repris sur un poste dont l'unité, le numéro ou la désignation a changé", () => {
  for (const autre of [{ unit: "m3", quantity: 6 }, { position: "281.101" }, { designation: "[Essai] Chape ciment 80 mm" }, { unit: null }]) {
    const r = reprendreLesPrixSaisis([prixSaisi(14)], [prixSaisi(14, { unit_price: 300, edited: false, ...autre })]);
    assert.deepEqual([r.repris, r.aRevoir, r.positions[0].unit_price], [0, 1, 300], JSON.stringify(autre));
  }
});

test("S-d (rel7 t4) : un CSV déposé à part se lit quel que soit son nom ; un .xlsx illisible garde son vrai message", async () => {
  const csv = new TextEncoder().encode("Pos.;Désignation;Quantité;Unité;Prix unitaire\n1.1;[Essai] Chape;120;m2;\n1.2;[Essai] Carrelage;80;m2;\n");
  assert.equal((await lireSerie("export.csv", csv, { depot: true }))?.postes, 2);
  await assert.rejects(lireSerie("serie.xlsx", new Uint8Array([1, 2, 3]), { depot: true }), /Fichier Excel illisible/);
  await assert.rejects(lireSerie("serie.xlsx", new TextEncoder().encode("x"), { depot: true }), /illisible/);
});

test("M-2 (rel7 t4) : dans un dossier, un PDF n'est une série que par un nom sans équivoque, et jamais s'il y a un tableur lisible", async () => {
  for (const n of ["Conditions de soumission.pdf", "Liste des soumissionnaires.pdf", "Plan CFC 211 façade.pdf", "Devis général architecte.pdf", "Descriptif CFC 281.pdf"]) {
    assert.equal(nomDeSerie(n), false, n);
    assert.equal(await lireSerie(n, new Uint8Array([37, 80, 68, 70])), null, n);
  }
  for (const n of ["Série de prix CFC 281.pdf", "Bordereau carrelage.pdf", "Soumission CFC 281.pdf", "03 Formulaire de soumission.pdf"]) assert.equal(nomDeSerie(n), true, n);
  // Un tableur lisible dans le même dossier : le PDF n'est pas gardé.
  const { admin, tables } = await monde();
  tables.dossier_series = [];
  const gardees = await garderSeries(admin, P, [{ name: "Série de prix CFC 281.pdf", data: new Uint8Array([37, 80, 68, 70]) }, { name: "serie.xlsx", data: await bordereauDEssai() }], null);
  assert.equal(gardees.length, 1);
  assert.deepEqual(tables.dossier_series.map((s) => s.format), ["xlsx"]);
});

test("S-e : chiffrage tout seul réservé avant de partir ; une fois par entreprise et par série ; jamais après le délai d'offre ; au plus cinq", async () => {
  const offres: Ligne[] = Array.from({ length: 7 }, (_, i) => ({ project_id: P, company_id: `c${i + 1}`, kind: "offre", status: "brouillon", depose_le: null }));
  offres.push({ project_id: P, company_id: "c8", kind: "offre", status: "pret", depose_le: "2026-11-16T08:00:00.000Z" });
  const { admin, tables } = await monde({ estimates: [], offres });
  tables.price_items = offres.map((o) => ({ id: `i-${o.company_id}`, company_id: o.company_id }));
  const lances: Ligne[] = [];
  const lancer = async (p: Ligne) => {
    lances.push(p);
    tables.jobs.push({ type: "estimate", payload: p });
  };
  const r = await chiffrerLesOffres(admin, P, lancer);
  assert.equal(r.lances, MAX_CHIFFRAGES_TOUT_SEULS);
  assert.deepEqual(r.aLaMain, ["c6", "c7"], "au-delà de cinq : à chiffrer à la main ; c8 déposée : jamais");
  assert.ok(lances.every((p) => typeof p.reserveLe === "string" && p.auto === true));
  assert.deepEqual(tables.estimates.map((e) => e.status), Array(5).fill("processing"), "réservés avant le départ");
  // Une deuxième lecture du dossier aussitôt après : rien de plus pour les cinq (réservés, et déjà lancés une fois).
  const encore = await chiffrerLesOffres(admin, P, lancer);
  assert.equal(encore.lances, 2, "seulement c6 et c7");
  // Même un échec ne relance pas tout seul la même série pour la même entreprise.
  for (const e of tables.estimates) Object.assign(e, { status: "error" });
  assert.equal((await chiffrerLesOffres(admin, P, lancer)).lances, 0);
  // Délai d'offre passé : rien.
  const passe = await monde({ estimates: [], projet: { offer_deadline: "2026-11-01T00:00:00.000Z" } });
  assert.equal((await chiffrerLesOffres(passe.admin, P, lancer)).lances, 0);
});

test("choisir la série : une seule choisie par chantier ; une série d'un autre chantier est refusée", async () => {
  const { admin, tables } = await monde();
  tables.dossier_series.push({ id: "s2", project_id: P, empreinte: "f".repeat(64), path: "y", name: "t.xlsx", lisible: true, choisie: false });
  assert.deepEqual(await choisirLaSerie(admin, P, "s2"), {});
  assert.deepEqual(tables.dossier_series.map((s) => s.choisie), [false, true]);
  assert.deepEqual(await choisirLaSerie(admin, "p2", "s2"), { error: "Série introuvable : rechargez la page." });
});
