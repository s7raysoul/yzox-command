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

test("chiffrage tout seul : une fois par série et par entreprise dont l'offre est en préparation ; jamais une offre déposée ; une entreprise sans liste de prix aussi (lue sans IA)", async () => {
  const tables: Record<string, Ligne[]> = {
    dossier_series: [{ id: "s1", project_id: "p1", empreinte: "a".repeat(64), path: "x", name: "s.xlsx", lisible: true, deposee_le: "2026-11-16T08:00:00.000Z" }],
    offer_drafts: [
      { project_id: "p1", kind: "offre", company_id: "c1", status: "brouillon", depose_le: null },
      { project_id: "p1", kind: "offre", company_id: "c2", status: "pret", depose_le: "2026-11-16T08:00:00.000Z" },
      { project_id: "p1", kind: "offre", company_id: "c3", status: "brouillon", depose_le: null },
      { project_id: "p1", kind: "offre", company_id: "c4", status: "brouillon", depose_le: null },
    ],
    estimates: [{ id: "e3", project_id: "p1", company_id: "c3", source_empreinte: "a".repeat(64), status: "done", error: null, updated_at: "t0" }],
    // c4 n'a aucun prix : elle est chiffrée quand même (tour 13 : le fichier lu, sans appel à l'IA, tous ses postes sans prix).
    price_items: [{ id: "i1", company_id: "c1" }, { id: "i2", company_id: "c2" }, { id: "i3", company_id: "c3" }],
    projects: [{ id: "p1", offer_deadline: "2099-01-01T00:00:00.000Z" }],
    jobs: [],
  };
  const lances: Ligne[] = [];
  const r = await chiffrerLesOffres(clientEssai(tables) as never, "p1", async (p) => void lances.push(p));
  assert.equal(r.lances, 2);
  assert.deepEqual(
    lances.map((l) => [l.companyId, l.serieId]),
    [
      ["c1", "s1"],
      ["c4", "s1"],
    ],
    "c2 déposée, c3 déjà chiffrée sur cette série ; c4 sans liste de prix : lue sans IA",
  );
  assert.deepEqual(tables.estimates.map((e) => e.company_id).sort(), ["c1", "c3", "c4"]);
  tables.estimates = tables.estimates.filter((e) => e.company_id !== "c4");
  // Deux séries lisibles, aucune choisie : rien n'est lancé tant que l'entreprise n'a pas choisi.
  tables.dossier_series.push({ id: "s2", project_id: "p1", empreinte: "b".repeat(64), path: "y", name: "t.xlsx", lisible: true, deposee_le: "2026-11-16T09:00:00.000Z" });
  tables.estimates = tables.estimates.filter((e) => e.company_id !== "c1");
  tables.jobs = [];
  assert.equal((await chiffrerLesOffres(clientEssai(tables) as never, "p1", async () => undefined)).lances, 0);
  assert.deepEqual(await choisirLaSerie(clientEssai(tables) as never, "p1", "s2", "c1"), {});
  assert.deepEqual((tables.dossier_series_choix ?? []).map((x) => [x.company_id, x.serie_id]), [["c1", "s2"]]);
  // c1 a choisi : elle part toute seule sur SA série ; c3 (sans choix, deux séries) : non.
  const apres: Ligne[] = [];
  assert.equal((await chiffrerLesOffres(clientEssai(tables) as never, "p1", async (p) => void apres.push(p))).lances, 1);
  assert.deepEqual(apres.map((l) => [l.companyId, l.serieId]), [["c1", "s2"]]);
});

test("S3 : chaque entreprise sa série — choisir pour B ne relance pas A (son dépôt à part reste le sien) ; deux lots, deux séries", async () => {
  const { choisirEtChiffrer } = await import("./bordereau-serveur");
  const tables: Record<string, Ligne[]> = {
    dossier_series: [
      { id: "depotA", project_id: "p1", empreinte: "a".repeat(64), path: "x", name: "Dépôt A (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T08:00:00.000Z" },
      { id: "lot2", project_id: "p1", empreinte: "b".repeat(64), path: "y", name: "Lot 2 (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T09:00:00.000Z" },
    ],
    offer_drafts: [
      { project_id: "p1", kind: "offre", company_id: "A", status: "brouillon", depose_le: null },
      { project_id: "p1", kind: "offre", company_id: "B", status: "brouillon", depose_le: null },
    ],
    // A a chiffré son dépôt à part.
    estimates: [{ id: "eA", project_id: "p1", company_id: "A", source_empreinte: "a".repeat(64), status: "done", error: null, updated_at: "t0", serie_id: "depotA", source: "depot" }],
    price_items: [{ id: "i1", company_id: "A" }, { id: "i2", company_id: "B" }],
    projects: [{ id: "p1", offer_deadline: "2099-01-01T00:00:00.000Z" }],
    jobs: [],
  };
  const c = clientEssai(tables) as never;
  const lances: Ligne[] = [];
  const r = await choisirEtChiffrer(c, c, { projectId: "p1", serieId: "lot2", companyId: "B", lancer: async (p) => void lances.push(p) });
  assert.deepEqual(r, { message: "Série choisie : le chiffrage est lancé." });
  assert.deepEqual(lances.map((l) => [l.companyId, l.serieId]), [["B", "lot2"]], "seulement B ; A n'est pas relancée");
  assert.deepEqual(tables.estimates.find((e) => e.company_id === "A")?.status, "done");
  // A choisit son dépôt : deux lots, deux séries choisies.
  // M7 : déjà chiffrée sans échec sur cette série : rien à refaire, et c'est dit.
  assert.deepEqual(await choisirEtChiffrer(c, c, { projectId: "p1", serieId: "depotA", companyId: "A", lancer: async (p) => void lances.push(p) }), {
    message: "Série choisie : son chiffrage est déjà fait.",
  });
  assert.equal(lances.length, 1, "rien de relancé pour A");
  assert.deepEqual((tables.dossier_series_choix ?? []).map((x) => [x.company_id, x.serie_id]).sort(), [["A", "depotA"], ["B", "lot2"]]);
  // Une offre d'une autre entreprise que celle visée : refusée.
  assert.deepEqual(await choisirEtChiffrer(c, c, { projectId: "p1", serieId: "lot2", companyId: "Z", lancer: async () => undefined }), { error: "Offre introuvable : rechargez la page." });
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

test("M7 : « Garder celle-ci » : déjà chiffrée sans échec, « son chiffrage est déjà fait » ; après un échec, relancée ; sans offre en préparation, l'ancien texte", async () => {
  const { choisirEtChiffrer, DEJA_CHIFFREE } = await import("./bordereau-serveur");
  const monde = (estimate: Ligne, status = "brouillon") => {
    const tables: Record<string, Ligne[]> = {
      dossier_series: [{ id: "s1", project_id: "p1", empreinte: "a".repeat(64), path: "x", name: "S (Essai).xlsx", lisible: true, deposee_le: "2026-11-16T08:00:00.000Z" }],
      offer_drafts: [{ project_id: "p1", kind: "offre", company_id: "A", status, depose_le: null }],
      estimates: [{ id: "e1", project_id: "p1", company_id: "A", source_empreinte: "a".repeat(64), status: "done", error: null, updated_at: "t0", serie_id: "s1", ...estimate }],
      price_items: [{ id: "i1", company_id: "A" }],
      projects: [{ id: "p1", offer_deadline: "2099-01-01T00:00:00.000Z" }],
      jobs: [],
    };
    return clientEssai(tables) as never;
  };
  const lancer = async () => undefined;
  const fait = monde({});
  assert.deepEqual(await choisirEtChiffrer(fait, fait, { projectId: "p1", serieId: "s1", companyId: "A", lancer }), { message: DEJA_CHIFFREE });
  const echec = monde({ error: "Erreur du service d'IA (529) : réessayez." });
  assert.deepEqual(await choisirEtChiffrer(echec, echec, { projectId: "p1", serieId: "s1", companyId: "A", lancer }), { message: "Série choisie : le chiffrage est lancé." });
  const ecartee = monde({ source_empreinte: "b".repeat(64) }, "ignore");
  assert.deepEqual(await choisirEtChiffrer(ecartee, ecartee, { projectId: "p1", serieId: "s1", companyId: "A", lancer }), { message: "Série choisie. Aucune offre en préparation n'est à chiffrer pour l'instant." });
});
