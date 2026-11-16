import assert from "node:assert/strict";
import { test } from "node:test";
import { bordereauDEssai } from "./bordereau-essai";
import type { EstimatePosition } from "./positions";
import { RAISONS } from "./remplir";
import { reprendreLesPrixSaisis } from "./run";
import { clientEssai } from "./client-essai";
import { chiffrerLesOffres, choisirLaSerie, lireSerie, nomDeSerie } from "./series";

type Ligne = Record<string, unknown>;

// Les séries de prix gardées et le chiffrage tout seul (lot 4, base 20261116170000). Classeurs fabriqués, faux client, fausse
// tâche : aucun fichier réel, aucune base, aucun appel à l'IA.

test("série : un .xlsx qui se lit comme un bordereau est une série remplissable ; un PDF seulement si son nom le dit, jamais remplissable", async () => {
  const s = await lireSerie("Dossier.zip › Série de prix CFC 281.xlsx", await bordereauDEssai());
  assert.ok(s);
  assert.deepEqual([s.format, s.lisible, s.remplissable, s.raison, s.postes], ["xlsx", true, true, null, 6]);
  assert.equal(s.empreinte.length, 64);
  assert.equal(await lireSerie("Plan rez.pdf", new Uint8Array([37, 80, 68, 70])), null, "un plan n'est pas une série");
  assert.deepEqual(
    (({ lisible, remplissable, raison }) => ({ lisible, remplissable, raison }))((await lireSerie("Série de prix CFC 281.pdf", new Uint8Array([37, 80, 68, 70])))!),
    { lisible: false, remplissable: false, raison: RAISONS.pdf },
  );
  assert.equal(await lireSerie("Notes.docx", new Uint8Array([1])), null);
});

test("chiffrage tout seul : une fois par série et par entreprise dont l'offre est en préparation ; jamais une offre déposée ni une entreprise sans bibliothèque de prix", async () => {
  const tables: Record<string, Ligne[]> = {
    dossier_series: [{ id: "s1", project_id: "p1", empreinte: "a".repeat(64), path: "x", name: "s.xlsx", lisible: true, choisie: false }],
    offer_drafts: [
      { project_id: "p1", kind: "offre", company_id: "c1", status: "brouillon", depose_le: null },
      { project_id: "p1", kind: "offre", company_id: "c2", status: "pret", depose_le: "2026-11-16T08:00:00.000Z" },
      { project_id: "p1", kind: "offre", company_id: "c3", status: "brouillon", depose_le: null },
      { project_id: "p1", kind: "offre", company_id: "c4", status: "brouillon", depose_le: null },
    ],
    estimates: [{ id: "e3", project_id: "p1", company_id: "c3", source_empreinte: "a".repeat(64), status: "done", error: null, updated_at: "t0" }],
    // c4 n'a aucun prix : aucune entreprise sans bibliothèque de prix n'est chiffrée.
    price_items: [{ id: "i1", company_id: "c1" }, { id: "i2", company_id: "c2" }, { id: "i3", company_id: "c3" }],
    projects: [{ id: "p1", offer_deadline: "2099-01-01T00:00:00.000Z" }],
    jobs: [],
  };
  const lances: Ligne[] = [];
  const r = await chiffrerLesOffres(clientEssai(tables) as never, "p1", async (p) => void lances.push(p));
  assert.equal(r.lances, 1);
  assert.deepEqual(
    lances.map((l) => [l.companyId, l.serieId]),
    [["c1", "s1"]],
    "c2 déposée, c3 déjà chiffrée sur cette série, c4 sans bibliothèque",
  );
  assert.deepEqual(tables.estimates.map((e) => e.company_id).sort(), ["c1", "c3"], "rien n'est réservé pour c4");
  // Deux séries lisibles, aucune choisie : rien n'est lancé tant que le patron n'a pas choisi.
  tables.dossier_series.push({ id: "s2", project_id: "p1", empreinte: "b".repeat(64), path: "y", name: "t.xlsx", lisible: true, choisie: false });
  assert.equal((await chiffrerLesOffres(clientEssai(tables) as never, "p1", async () => undefined)).lances, 0);
  assert.deepEqual(await choisirLaSerie(clientEssai(tables) as never, "p1", "s2"), {});
  assert.deepEqual(tables.dossier_series.map((s) => s.choisie), [false, true]);
});

test("« Liste des soumissionnaires » d'un dossier n'est jamais une série de prix (ni « Conditions de soumission »)", async () => {
  for (const n of ["Liste des soumissionnaires.pdf", "Liste des soumissionnaires.xlsx", "Conditions de soumission.pdf"]) assert.equal(nomDeSerie(n), false, n);
  assert.equal(await lireSerie("Liste des soumissionnaires.pdf", new Uint8Array([37, 80, 68, 70])), null);
});

const poste = (row: number, designation: string, plus: Partial<EstimatePosition> = {}): EstimatePosition => ({
  row,
  feuille_rang: 2,
  position: `1.${row}`,
  designation,
  context: null,
  quantity: 2,
  unit: "m2",
  matched_item_id: null,
  item_label: null,
  unit_price: null,
  total: null,
  confidence: null,
  note: null,
  ...plus,
});

test("M4 : relancer un chiffrage reprend les prix saisis à la main sur le même poste (clé et désignation) ; les autres sont à revoir", () => {
  const avant = [poste(5, "[Essai] Chape", { unit_price: 41, edited: true }), poste(6, "[Essai] Plinthe", { unit_price: 9, edited: true }), poste(7, "[Essai] Faïence", { unit_price: 60 })];
  const apres = [poste(5, "[Essai] Chape", { unit_price: 38, confidence: "haute" }), poste(6, "[Essai] Plinthe bois"), poste(7, "[Essai] Faïence", { unit_price: 58 })];
  const r = reprendreLesPrixSaisis(avant, apres);
  assert.deepEqual([r.repris, r.aRevoir], [1, 1]);
  assert.deepEqual(r.positions.map((p) => [p.unit_price, p.edited ?? false, p.total]), [[41, true, 82], [null, false, null], [58, false, null]]);
});
