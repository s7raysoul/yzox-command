import assert from "node:assert/strict";
import { test } from "node:test";
import { OFFRE_DEPOSEE_CHIFFRAGE } from "./run";
import { DEPOT_SANS_OFFRE } from "./reservation";

// « Ajouter une autre série » depuis l'offre (tour 14, point 3) : la série est gardée sans devenir le choix de l'entreprise ni
// lancer de chiffrage ; puis « Garder celle-ci » ou « Chiffrer celle-ci » (choisirEtChiffrer). Faux client, classeur fabriqué,
// prix inventés : aucune base, aucun appel à l'IA.

type Ligne = Record<string, unknown>;
const P = "a1a2b3c4-0000-4000-8000-000000000001";
const C = "c1a2b3c4-0000-4000-8000-000000000001";
const SANS_PRIX = "c1a2b3c4-0000-4000-8000-000000000002";
const depot = (n: number, nom = "rectificatif.xlsx") => `${P}/chiffrage/00000000-0000-4000-8000-00000000000${n}/${nom}`;

async function monde(plus: { offres?: Ligne[]; estimate?: Ligne } = {}) {
  const { bordereauDEssai } = await import("./bordereau-essai");
  const { clientEssai } = await import("./client-essai");
  const tables: Record<string, Ligne[]> = {
    dossier_series: [{ id: "s1", project_id: P, path: "dossier-series/p/u/serie.xlsx", name: "Série (Essai).xlsx", empreinte: "e".repeat(64), lisible: true, raison: null, deposee_le: "2026-11-16T08:00:00.000Z" }],
    dossier_series_choix: [
      { project_id: P, company_id: C, serie_id: "s1", choisie_le: "2026-11-16T08:30:00.000Z" },
      { project_id: P, company_id: SANS_PRIX, serie_id: "s1", choisie_le: "2026-11-16T08:30:00.000Z" },
    ],
    estimates: [{ id: "e1", project_id: P, company_id: C, status: "done", error: null, positions: [], total: 0, updated_at: "t0", serie_id: "s1", source_empreinte: "e".repeat(64), ...plus.estimate }],
    offer_drafts: plus.offres ?? [
      { id: "o1", project_id: P, company_id: C, kind: "offre", status: "brouillon", depose_le: null },
      { id: "o2", project_id: P, company_id: SANS_PRIX, kind: "offre", status: "brouillon", depose_le: null },
    ],
    price_items: [{ id: "i1", company_id: C, cfc: "281", designation: "[Essai] Chape", unit: "m2", unit_price: 38 }],
    projects: [{ id: P, offer_deadline: "2099-01-01T00:00:00.000Z" }],
    jobs: [],
  };
  const fichier = await bordereauDEssai();
  const client = clientEssai(tables, { [depot(1)]: fichier, [depot(2)]: fichier });
  return { client, tables, admin: client as never, fichier };
}

test("tour 14, point 3 : la série ajoutée est gardée, sans changer le choix ni lancer de chiffrage ; le même fichier une deuxième fois ne change rien", async () => {
  const { ajouterUneSerie, SERIE_AJOUTEE, SERIE_DEJA_GARDEE } = await import("./ajout-serie");
  const { client, tables, admin } = await monde();
  const r = await ajouterUneSerie(admin, { projectId: P, companyId: C, path: depot(1), par: "u1" });
  assert.ok("serieId" in r, JSON.stringify(r));
  assert.deepEqual([r.nouvelle, r.message], [true, SERIE_AJOUTEE]);
  assert.equal(tables.dossier_series.length, 2);
  assert.ok(tables.dossier_series.some((s) => s.id === r.serieId && s.lisible === true && s.deposee_par === "u1"));
  // Le choix de chaque entreprise ne bouge pas, aucune réservation, aucune tâche.
  assert.deepEqual(tables.dossier_series_choix.map((x) => x.serie_id), ["s1", "s1"]);
  assert.deepEqual(client.rpcs.filter((x) => x.nom === "chiffrage_reserver"), []);
  assert.deepEqual(tables.jobs, []);
  assert.equal(depot(1) in client.fichiers, false, "le dépôt est retiré");
  // Le même fichier déposé de nouveau : la même série, rien de plus.
  const encore = await ajouterUneSerie(admin, { projectId: P, companyId: C, path: depot(2), par: "u1" });
  assert.deepEqual(encore, { serieId: r.serieId, nouvelle: false, message: SERIE_DEJA_GARDEE });
  assert.equal(tables.dossier_series.length, 2);
  assert.equal(depot(2) in client.fichiers, false);
});

test("tour 14, point 3 : refusée pour une offre déposée, sans offre, un chemin d'un autre chantier ; un chiffrage en cours ne l'empêche pas", async () => {
  const { ajouterUneSerie, depotValide } = await import("./ajout-serie");
  const deposee = await monde({ offres: [{ project_id: P, company_id: C, kind: "offre", status: "envoye", depose_le: "2026-11-16T12:00:00.000Z" }] });
  assert.deepEqual(await ajouterUneSerie(deposee.admin, { projectId: P, companyId: C, path: depot(1), par: null }), { error: OFFRE_DEPOSEE_CHIFFRAGE });
  assert.equal(depot(1) in deposee.client.fichiers, false, "le dépôt refusé est retiré");
  assert.equal(deposee.tables.dossier_series.length, 1);
  const sansOffre = await monde({ offres: [] });
  assert.deepEqual(await ajouterUneSerie(sansOffre.admin, { projectId: P, companyId: C, path: depot(1), par: null }), { error: DEPOT_SANS_OFFRE });
  // Un chemin hors du dossier du chantier : refusé sans rien lire ni retirer.
  for (const chemin of [`autre/chiffrage/00000000-0000-4000-8000-000000000001/x.xlsx`, `${P}/plans/00000000-0000-4000-8000-000000000001/x.xlsx`, `${P}/chiffrage/pas-un-uuid/x.xlsx`, `${P}/chiffrage/00000000-0000-4000-8000-000000000001/..`]) {
    assert.equal(depotValide(P, chemin), false, chemin);
  }
  assert.deepEqual(await ajouterUneSerie(sansOffre.admin, { projectId: P, companyId: C, path: "x/../y", par: null }), { error: "Fichier invalide : déposez-le à nouveau." });
  // Un chiffrage en cours : la série est gardée quand même (le choix ne change pas).
  const enCours = await monde({ estimate: { status: "processing", reserve_le: new Date().toISOString(), updated_at: new Date().toISOString() } });
  const r = await ajouterUneSerie(enCours.admin, { projectId: P, companyId: C, path: depot(1), par: null });
  assert.ok("serieId" in r && r.nouvelle, JSON.stringify(r));
});

test("tour 14, point 3 : puis « Garder celle-ci » (la série déjà chiffrée, rien ne part) ou « Chiffrer celle-ci » (seulement cette entreprise)", async () => {
  const { ajouterUneSerie } = await import("./ajout-serie");
  const { choisirEtChiffrer, DEJA_CHIFFREE } = await import("./bordereau-serveur");
  const { tables, admin } = await monde();
  const r = await ajouterUneSerie(admin, { projectId: P, companyId: C, path: depot(1), par: "u1" });
  assert.ok("serieId" in r);
  const lances: Ligne[] = [];
  const lancer = async (p: unknown) => void lances.push(p as Ligne);
  // « Garder celle-ci » : choisir la série déjà chiffrée ; son chiffrage est fait, rien ne part.
  assert.deepEqual(await choisirEtChiffrer(admin, admin, { projectId: P, serieId: "s1", companyId: C, lancer }), { message: DEJA_CHIFFREE });
  assert.equal(lances.length, 0);
  // « Chiffrer celle-ci » : son chiffrage part, pour elle seule (relecture finale, point 7 : la série ajoutée depuis son offre
  // n'est qu'à elle) ; le choix de l'autre entreprise ne bouge pas.
  const m = await choisirEtChiffrer(admin, admin, { projectId: P, serieId: r.serieId, companyId: C, lancer });
  assert.deepEqual(m, { message: "Série choisie : le chiffrage est lancé." });
  assert.deepEqual(lances.map((x) => [x.companyId, x.serieId]), [[C, r.serieId]]);
  assert.deepEqual(tables.dossier_series_choix.map((x) => [x.company_id, x.serie_id]).sort(), [[C, r.serieId], [SANS_PRIX, "s1"]].sort());
});

test("relecture finale, point 7 : la série ajoutée depuis l'offre d'une entreprise ne vaut que pour elle", async () => {
  const { ajouterUneSerie } = await import("./ajout-serie");
  const { lireSerieRetenue, seriesPour, SERIE_D_UNE_AUTRE_ENTREPRISE } = await import("./series");
  const { client, tables, admin, fichier } = await monde();
  // Une troisième entreprise sans choix : avant l'ajout, la seule série lisible du dossier est la sienne.
  const AUTRE = "c1a2b3c4-0000-4000-8000-000000000003";
  const r = await ajouterUneSerie(admin, { projectId: P, companyId: C, path: depot(1), par: "u1" });
  assert.ok("serieId" in r && r.nouvelle);
  assert.equal(tables.dossier_series.find((s) => s.id === r.serieId)?.company_id, C, "gardée pour cette entreprise");
  // L'autre entreprise ne la voit pas : sa série retenue reste la seule du dossier (sans le filtre : « Deux séries… »).
  const retenue = await lireSerieRetenue(admin, P, AUTRE);
  assert.ok("serie" in retenue && retenue.serie.id === "s1", JSON.stringify(retenue));
  assert.deepEqual(seriesPour(tables.dossier_series as never[], AUTRE).map((s: { id: string }) => s.id), ["s1"]);
  assert.deepEqual(seriesPour(tables.dossier_series as never[], C).map((s: { id: string }) => s.id).sort(), ["s1", r.serieId].sort());
  // Le même fichier depuis l'offre d'une autre entreprise : dit en clair, rien de gardé de plus.
  client.fichiers[depot(3)] = fichier;
  assert.deepEqual(await ajouterUneSerie(admin, { projectId: P, companyId: SANS_PRIX, path: depot(3), par: "u1" }), { error: SERIE_D_UNE_AUTRE_ENTREPRISE });
  assert.equal(tables.dossier_series.length, 2);
});

test("passage au navigateur, point 3 : « Garder celle-ci » répond « Série gardée : vos prix restent. », rien ne part", async () => {
  const { ajouterUneSerie } = await import("./ajout-serie");
  const { choisirEtChiffrer, SERIE_GARDEE, DEJA_CHIFFREE } = await import("./bordereau-serveur");
  const { admin } = await monde();
  assert.ok("serieId" in (await ajouterUneSerie(admin, { projectId: P, companyId: C, path: depot(1), par: "u1" })));
  const lances: unknown[] = [];
  const lancer = async (p: unknown) => void lances.push(p);
  assert.deepEqual(await choisirEtChiffrer(admin, admin, { projectId: P, serieId: "s1", companyId: C, lancer, garder: true }), { message: SERIE_GARDEE });
  assert.equal(SERIE_GARDEE, "Série gardée : vos prix restent.");
  assert.equal(lances.length, 0);
  // Choisir la même série sans ce geste : la phrase d'avant.
  assert.deepEqual(await choisirEtChiffrer(admin, admin, { projectId: P, serieId: "s1", companyId: C, lancer }), { message: DEJA_CHIFFREE });
});

test("20261117340000 : une autre entreprise qui choisit la série ajoutée depuis l'offre de A : « Série introuvable », sans demander à la base", async () => {
  const { ajouterUneSerie } = await import("./ajout-serie");
  const { choisirLaSerie } = await import("./series");
  const { client, admin } = await monde();
  const r = await ajouterUneSerie(admin, { projectId: P, companyId: C, path: depot(1), par: "u1" });
  assert.ok("serieId" in r);
  const avant = client.rpcs.length;
  assert.deepEqual(await choisirLaSerie(admin, P, r.serieId, SANS_PRIX), { error: "Série introuvable : rechargez la page." });
  assert.equal(client.rpcs.length, avant, "serie_choisir n'est pas appelée");
  assert.deepEqual(await choisirLaSerie(admin, P, r.serieId, C), {});
});
