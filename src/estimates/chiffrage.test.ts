import assert from "node:assert/strict";
import { test } from "node:test";
import { bordereauDEssai } from "./bordereau-essai";
import { clientEssai } from "./client-essai";
import type { matchPositions } from "./match";
import type { EstimatePosition } from "./positions";
import { CHIFFRAGE_EN_COURS, TEXTE_ETAT, etatDuChiffrage, intervalleEnMs, lireDelaiDuChiffrage, rendreLaReservation, reserverChiffrage } from "./reservation";
import { reprendreLesPrixSaisis, runEstimate } from "./run";
import { relancerUnChiffrage } from "./bordereau-serveur";
import { MAX_CHIFFRAGES_TOUT_SEULS, chiffrerLesOffres, choisirLaSerie, garderSeries, lireSerie, nettoyerSeries, nomDeSerie } from "./series";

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
    dossier_series: [{ id: "s1", project_id: P, path: "dossier-series/p1/u/serie.xlsx", name: "Série (Essai).xlsx", empreinte: "e".repeat(64), lisible: true, raison: null, deposee_le: "2026-11-16T08:00:00.000Z" }],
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

test("S-b / S4 : l'IA en panne ne fait perdre aucun prix saisi : l'ancien chiffrage reste entier et utilisable, le message de l'échec à part", async () => {
  const { admin, tables } = await monde();
  const avant = structuredClone(tables.estimates[0].positions);
  await assert.rejects(runEstimate(admin, { projectId: P, companyId: C, serieId: "s1" }, null, { rapprocher: enPanne }), /529/);
  const e = tables.estimates[0];
  // Point 14 : la raison seule (la base et l'écran ajoutent « Le dernier chiffrage a échoué : », une seule fois).
  assert.deepEqual([e.status, e.error], ["done", "Erreur du service d'IA (529) : réessayez."]);
  assert.equal(etatDuChiffrage(e as { status: string; error: string; updated_at: string }, 15 * 60_000), "termine_dernier_echec");
  assert.deepEqual(e.positions, avant, "les postes et le prix saisi sont là");
  assert.deepEqual([e.total, e.source_empreinte], [5400, "ancienne"]);
  // Sans chiffrage d'avant : « erreur », le message tel quel.
  const vide = await monde({ estimates: [] });
  await assert.rejects(runEstimate(vide.admin, { projectId: P, companyId: C, serieId: "s1" }, null, { rapprocher: enPanne }), /529/);
  assert.deepEqual([vide.tables.estimates[0].status, vide.tables.estimates[0].error], ["error", "Erreur du service d'IA (529) : réessayez."]);
});

test("S-b : un seul chiffrage à la fois, réservé par la base (chiffrage_reserver) ; un chiffrage resté bloqué plus de 15 minutes peut être remplacé", async () => {
  const { client, admin, tables } = await monde();
  const r1 = await reserverChiffrage(admin, P, C);
  assert.ok("reserveLe" in r1);
  assert.deepEqual(client.rpcs.at(-1), { nom: "chiffrage_reserver", args: { p_project: P, p_company: C } }, "sans empreinte : celle du chiffrage d'avant reste");
  assert.equal(tables.estimates[0].source_empreinte, "ancienne");
  assert.deepEqual(r1.avant, { status: "done", error: null });
  assert.deepEqual(await reserverChiffrage(admin, P, C), { error: CHIFFRAGE_EN_COURS });
  // La tâche d'un autre chiffrage, arrivée sans la réservation : elle ne touche à rien.
  const r = await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1", reserveLe: "autre" }, null, { rapprocher: rapprochementEssai });
  assert.deepEqual(r, { skipped: "Ce chiffrage a été remplacé par un autre : rien n'est changé." });
  assert.equal(tables.estimates[0].status, "processing");
  // L'écran : en cours, puis bloqué au-delà du délai lu dans la base (chiffrage_delai), compté depuis la réservation.
  const delai = await lireDelaiDuChiffrage(admin);
  assert.equal(delai, 15 * 60_000);
  const e = tables.estimates[0] as { status: string; updated_at: string; reserve_le: string };
  assert.equal(e.reserve_le, r1.reserveLe, "la marque de la réservation");
  assert.equal(etatDuChiffrage(e, delai, Date.parse(e.reserve_le) + 14 * 60_000), "en_cours");
  assert.equal(etatDuChiffrage(e, delai, Date.parse(e.reserve_le) + delai!), "bloque");
  assert.equal(etatDuChiffrage(e, null, Date.parse(e.reserve_le) + 99 * 60_000), "en_cours", "délai inconnu : jamais « bloqué »");
  assert.deepEqual(["00:15:00", "1 day 02:00:00", "00:00:30.5", "15 minutes"].map(intervalleEnMs), [900_000, 93_600_000, 30_500, null]);
  assert.equal(TEXTE_ETAT.bloque, "Chiffrage bloqué : relancez-le.");
  // Bloqué depuis plus de 15 minutes : une nouvelle réservation passe, et l'ancienne tâche n'écrit plus rien.
  client.maintenantEssai += 20 * 60_000;
  const r2 = await reserverChiffrage(admin, P, C);
  assert.ok("reserveLe" in r2 && r2.reserveLe !== r1.reserveLe);
  assert.deepEqual(await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1", reserveLe: r1.reserveLe }, null, { rapprocher: rapprochementEssai }), {
    skipped: "Ce chiffrage a été remplacé par un autre : rien n'est changé.",
  });
});

test("réservation refusée par la base : offre déposée, délai d'offre passé, chacun dit en clair", async () => {
  const deposee = await monde({ offres: [{ project_id: P, company_id: C, kind: "offre", status: "pret", depose_le: "2026-11-16T08:00:00.000Z" }] });
  assert.deepEqual(await reserverChiffrage(deposee.admin, P, C), { error: "L'offre est déposée : son chiffrage ne se modifie plus." });
  const passe = await monde({ projet: { offer_deadline: "2026-11-01T00:00:00.000Z" } });
  assert.deepEqual(await reserverChiffrage(passe.admin, P, C), { error: "Le délai d'offre est passé : le chiffrage ne se relance plus." });
  assert.deepEqual([deposee.tables.estimates[0].status, passe.tables.estimates[0].status], ["done", "done"], "rien n'est réservé");
});

test("rendre la réservation : l'ancien chiffrage reprend son état, sans rien d'autre écrit (ni confirmation, ni empreinte, ni lecture)", async () => {
  const { client, admin, tables } = await monde();
  Object.assign(tables.estimates[0], { confirmation: { version: 1 }, lecture: { version: 2 } });
  const r = await reserverChiffrage(admin, P, C);
  assert.ok("reserveLe" in r);
  const avant = client.ecritures.length;
  await rendreLaReservation(admin, r, "La tâche n'a pas pu partir : réessayez.");
  assert.deepEqual(client.ecritures.slice(avant).map((x) => Object.keys(x.valeurs).sort()), [["error", "status"]]);
  const e = tables.estimates[0];
  assert.deepEqual([e.status, e.error, e.source_empreinte, e.confirmation, e.lecture], ["done", null, "ancienne", { version: 1 }, { version: 2 }]);
  // Une ligne née de la réservation dit l'échec.
  const vide = await monde({ estimates: [] });
  const r2 = await reserverChiffrage(vide.admin, P, C);
  assert.ok("reserveLe" in r2 && r2.avant === null);
  await rendreLaReservation(vide.admin, r2, "La tâche n'a pas pu partir : réessayez.");
  assert.deepEqual([vide.tables.estimates[0].status, vide.tables.estimates[0].error], ["error", "La tâche n'a pas pu partir : réessayez."]);
});

test("S-b / S-c : un chiffrage réussi remplace les postes à la fin seulement ; le prix saisi est repris sur le même poste et marqué", async () => {
  const { admin, tables } = await monde();
  const r = await reserverChiffrage(admin, P, C);
  assert.ok("reserveLe" in r);
  assert.equal((tables.estimates[0].positions as unknown[]).length, 1, "la réservation ne vide rien");
  const fin = await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1", reserveLe: r.reserveLe }, null, { rapprocher: rapprochementEssai });
  assert.equal((fin as { reprisALaMain?: number }).reprisALaMain, 1);
  const postes = tables.estimates[0].positions as EstimatePosition[];
  const chape = postes.find((p) => p.position === "281.100")!;
  assert.deepEqual([chape.unit_price, chape.edited, chape.prix_repris], [45, true, true]);
  assert.equal(tables.estimates[0].status, "done");
});

test("M3 : un prix saisi repris pour une autre quantité garde la quantité d'avant (dite dans « à vérifier »)", () => {
  const r = reprendreLesPrixSaisis([prixSaisi(14, { quantity: 100 })], [prixSaisi(14, { unit_price: 38, edited: false })]);
  assert.deepEqual([r.repris, r.positions[0].unit_price, r.positions[0].quantite_avant, r.positions[0].total], [1, 45, 100, 5400]);
  const meme = reprendreLesPrixSaisis([prixSaisi(14)], [prixSaisi(14, { unit_price: 38, edited: false })]);
  assert.equal("quantite_avant" in meme.positions[0], false);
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

test("choisir la série : un choix par chantier et par entreprise (serie_choisir) ; une série d'un autre chantier est refusée ; retirer", async () => {
  const { admin, tables } = await monde();
  tables.dossier_series.push({ id: "s2", project_id: P, empreinte: "f".repeat(64), path: "y", name: "t.xlsx", lisible: true, deposee_le: "2026-11-16T09:00:00.000Z" });
  tables.offer_drafts.push({ project_id: P, company_id: "c2", kind: "offre", status: "brouillon", depose_le: null });
  assert.deepEqual(await choisirLaSerie(admin, P, "s2", C), {});
  assert.deepEqual(await choisirLaSerie(admin, P, "s1", "c2"), {});
  assert.deepEqual(
    (tables.dossier_series_choix ?? []).map((x) => [x.company_id, x.serie_id]),
    [
      [C, "s2"],
      ["c2", "s1"],
    ],
    "deux entreprises, deux séries",
  );
  assert.deepEqual(await choisirLaSerie(admin, "p2", "s2", C), { error: "Série introuvable : rechargez la page." });
  assert.deepEqual(await choisirLaSerie(admin, P, null, C), {});
  assert.deepEqual((tables.dossier_series_choix ?? []).map((x) => x.company_id), ["c2"], "le choix de C retiré, celui de c2 reste");
  assert.ok(!tables.dossier_series.some((x) => "choisie" in x), "plus rien n'est écrit sur dossier_series");
});

test("S4 : après un échec, « Relancer le chiffrage » (un geste du patron) relance vraiment, même une série déjà tentée", async () => {
  const { admin, tables } = await monde();
  const lances: Ligne[] = [];
  const lancer = async (p: Ligne) => {
    lances.push(p);
    tables.jobs.push({ type: "estimate", payload: p });
  };
  // Tout seul : une fois, puis l'échec (l'ancien chiffrage reste utilisable).
  assert.equal((await chiffrerLesOffres(admin, P, lancer)).lances, 1);
  Object.assign(tables.estimates[0], { status: "done", error: "Le dernier chiffrage a échoué : Erreur du service d'IA (529) : réessayez.", updated_at: "t1" });
  assert.equal((await chiffrerLesOffres(admin, P, lancer)).lances, 0, "tout seul : une fois par série");
  assert.deepEqual(await relancerUnChiffrage(admin, admin, { projectId: P, companyId: C, lancer }), { message: "Le chiffrage est relancé." });
  assert.equal(lances.length, 2);
  assert.equal(tables.estimates[0].status, "processing");
  // Une deuxième fois tout de suite : la base refuse (un chiffrage en cours), dit en clair.
  assert.deepEqual(await relancerUnChiffrage(admin, admin, { projectId: P, companyId: C, lancer }), { error: CHIFFRAGE_EN_COURS });
  // « Choisir la série » relance aussi une série déjà tentée qui a échoué, pas un chiffrage abouti sans échec sur elle.
  Object.assign(tables.estimates[0], { status: "error", error: "Échec.", updated_at: "t2", source_empreinte: "e".repeat(64) });
  assert.equal((await chiffrerLesOffres(admin, P, lancer, Date.now(), { geste: true })).lances, 1);
  Object.assign(tables.estimates[0], { status: "done", error: null, updated_at: "t3" });
  assert.equal((await chiffrerLesOffres(admin, P, lancer, Date.now(), { geste: true })).lances, 0);
});

test("tour 13, 1 : sans liste de prix, le chiffrage lit le fichier sans aucun appel à l'IA ; tous les postes sans prix ; l'aperçu, la confirmation et le remplissage suivent", async () => {
  const { SANS_LISTE_DE_PRIX } = await import("./reservation");
  const { applyPrices } = await import("./positions");
  const { apercuBordereau, previsionDe } = await import("./apercu");
  const { remplirBordereau } = await import("./remplir");
  const { confirmerTout } = await import("./bordereau-essai");
  const { client, admin, tables } = await monde({ estimates: [] });
  tables.price_items = [];
  let appels = 0;
  const jamais = (async () => {
    appels++;
    throw new Error("l'IA ne doit jamais être appelée");
  }) as unknown as typeof matchPositions;
  const r = await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1" }, null, { rapprocher: jamais });
  assert.equal(appels, 0, "aucun appel à l'IA");
  assert.equal((r as { sansListeDePrix?: boolean }).sansListeDePrix, true);
  const e = tables.estimates[0] as { status: string; error: string | null; model: string | null; positions: EstimatePosition[]; lecture: never };
  assert.deepEqual([e.status, e.error, e.model], ["done", null, null]);
  assert.ok(e.positions.length > 0 && e.positions.every((p) => p.unit_price === null && p.confidence === null), "tous sans prix");
  assert.equal((tables.price_items ?? []).length, 0, "price_items jamais écrit");
  // La phrase de l'écran.
  assert.equal(SANS_LISTE_DE_PRIX, "Aucune liste de prix pour cette entreprise : tapez vos prix dans l'offre.");
  // La suite : l'aperçu, puis les prix tapés par le patron, la confirmation et le remplissage, comme d'habitude.
  const fichier = client.fichiers["dossier-series/p1/u/serie.xlsx"];
  const apercu = apercuBordereau(e.lecture, e.positions);
  const blanc = remplirBordereau({ fichier, nom: "s.xlsx", postes: e.positions, lecture: e.lecture, confirmation: null, aBlanc: true });
  assert.ok(previsionDe(apercu, blanc).feuilles.every((f) => f.recevront === 0), "avant les prix tapés : rien ne sera écrit");
  const tapes = applyPrices(e.positions, new Map(e.positions.map((_, i) => [i, 40 + i] as [number, number]))).positions;
  const rempli = remplirBordereau({ fichier, nom: "s.xlsx", postes: tapes, lecture: e.lecture, confirmation: confirmerTout(apercuBordereau(e.lecture, tapes), e.lecture) });
  assert.ok(rempli.fichier && rempli.mis.length > 0, "les prix tapés sont écrits dans le bordereau");
  // Relancer le chiffrage passe aussi (aucun refus « bibliothèque vide »).
  const lances: Ligne[] = [];
  Object.assign(tables.estimates[0], { error: "Échec." });
  assert.deepEqual(await relancerUnChiffrage(admin, admin, { projectId: P, companyId: C, lancer: async (p: Ligne) => void lances.push(p) }), { message: "Le chiffrage est relancé." });
});

test("nettoyage du matin : les fichiers de séries qu'aucune ligne ne nomme sont retirés du stockage, les autres restent", async () => {
  const { client, admin } = await monde();
  client.fichiers["dossier-series/p-supprime/u/serie.xlsx"] = new Uint8Array([1]);
  const r = await nettoyerSeries(admin);
  assert.deepEqual(r, { supprimees: 0, orphelins: 1, fichiersRestes: 0 });
  assert.deepEqual(Object.keys(client.fichiers), ["dossier-series/p1/u/serie.xlsx"]);
});

test("S-1 / point 6 : un échec après un chiffrage réussi se dit en tête, dans la phrase de la base ; la date du tableau montré, à part, est celle du chiffrage réussi", async () => {
  const { texteDuDernierEchec, texteDuChiffrage, dateDuChiffrageReussi } = await import("./reservation");
  const { admin, tables } = await monde({ estimates: [] });
  await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1" }, null, { rapprocher: rapprochementEssai });
  const e = tables.estimates[0] as Record<string, unknown> & { status: string; error: string | null; updated_at: string; file_name: string; lecture: { lue_le: string } };
  assert.deepEqual([e.status, texteDuDernierEchec(e)], ["done", null]);
  const lueLe = e.lecture.lue_le;
  const avant = e.updated_at;
  // Le nouveau chiffrage échoue : le tableau reste celui du chiffrage réussi, et la page le dit.
  await assert.rejects(runEstimate(admin, { projectId: P, companyId: C, serieId: "s1" }, null, { rapprocher: enPanne }), /529/);
  assert.notEqual(e.updated_at, avant, "la date d'enregistrement a bougé avec l'échec : ce n'est pas celle du tableau");
  assert.equal(dateDuChiffrageReussi(e), lueLe, "la date du chiffrage réussi, dite à part");
  // La phrase de la base (lettres_et_offres.bordereau_raison, 20261116230000), mot pour mot : une seule phrase pour un échec.
  const attendu = "Le dernier chiffrage a échoué : Erreur du service d'IA (529) : réessayez. Le chiffrage affiché est celui de « Série (Essai).xlsx ».";
  assert.equal(texteDuDernierEchec(e), attendu);
  assert.equal(texteDuChiffrage(e, 15 * 60_000), attendu, "la même phrase pour les nouveaux écrans");
  assert.equal(attendu.split("Le dernier chiffrage a échoué").length, 2, "le début n'est jamais doublé");
  // Une ligne d'avant (le début déjà gardé dans error) : dit une seule fois aussi ; le nom de la série passe avant le fichier.
  assert.equal(texteDuDernierEchec({ ...e, error: `Le dernier chiffrage a échoué : ${e.error}` }), attendu);
  assert.equal(texteDuDernierEchec({ ...e, serie: "Série du dossier (Essai)" }), attendu.replace("« Série (Essai).xlsx ».", "« Série du dossier (Essai) »."));
  assert.equal(texteDuDernierEchec({ ...e, error: `le dernier chiffrage a ÉCHOUÉ: ${e.error}` }), attendu.replace("le dernier chiffrage a ÉCHOUÉ: ", ""), "comme la base, sans tenir compte des majuscules");
  assert.equal(texteDuDernierEchec({ status: "done", error: "Bibliothèque de prix vide. " }), "Le dernier chiffrage a échoué : Bibliothèque de prix vide. Le chiffrage affiché est celui de la série d'avant.");
  // Un nouveau chiffrage réussi vide le message (lettres_et_offres éteint « dernier_echec », 20261116230000).
  await runEstimate(admin, { projectId: P, companyId: C, serieId: "s1" }, null, { rapprocher: rapprochementEssai });
  assert.deepEqual([e.status, e.error, texteDuDernierEchec(e)], ["done", null, null], "réussi → échec → réussi : plus de message");
});

test("M-3 : deux séries sans choix se disent ; une lecture ratée n'est jamais déguisée ; une exception du lancement est notée au journal", async () => {
  const { LECTURE_IMPOSSIBLE } = await import("./series");
  const deux = await monde();
  deux.tables.dossier_series.push({ id: "s2", project_id: P, path: "x", name: "b.xlsx", empreinte: "f".repeat(64), lisible: true, deposee_le: "2026-11-16T09:00:00.000Z" });
  const lancer = async () => undefined;
  assert.deepEqual(await relancerUnChiffrage(deux.admin, deux.admin, { projectId: P, companyId: C, lancer }), {
    error: "Deux séries de prix dans le dossier : choisissez d'abord laquelle chiffrer.",
  });
  // Les offres du chantier ne se lisent pas : « lecture impossible », pas « plus en préparation ».
  const offres = await monde();
  const de2 = offres.client.from.bind(offres.client);
  Object.assign(offres.client, {
    from: (t: string) => (t === "offer_drafts" ? { select: () => ({ eq: () => ({ eq: () => Promise.resolve({ data: null, error: { code: "57014" } }) }) }) } : de2(t)),
  });
  const r = await chiffrerLesOffres(offres.admin, P, lancer);
  assert.deepEqual([r.lances, r.refus], [0, LECTURE_IMPOSSIBLE]);
  // Une exception : notée au journal (classe et code), jamais avalée en silence.
  const journal: unknown[] = [];
  const avant = console.error;
  console.error = (...a: unknown[]) => void journal.push(a);
  try {
    const casse = await monde();
    Object.assign(casse.client, { rpc: async () => Promise.reject(Object.assign(new TypeError("réseau"), { code: "ECONNRESET" })) });
    assert.deepEqual(await relancerUnChiffrage(casse.admin, casse.admin, { projectId: P, companyId: C, lancer }), { error: "Le chiffrage n'a pas pu partir : réessayez." });
  } finally {
    console.error = avant;
  }
  assert.deepEqual(journal, [["Chiffrage non lancé", { geste: "Relancer le chiffrage", classe: "TypeError", code: "ECONNRESET" }]]);
});

test("tour 12, point 1 : chaque réservation porte l'empreinte de la série ; la base refuse une autre série que la choisie, et c'est dit en clair", async () => {
  const { AUTRE_SERIE_CHOISIE } = await import("./reservation");
  const { client, admin, tables } = await monde({ estimates: [] });
  tables.dossier_series.push({ id: "s2", project_id: P, path: "y", name: "Autre (Essai).xlsx", empreinte: "f".repeat(64), lisible: true, deposee_le: "2026-11-16T09:00:00.000Z" });
  (tables as Record<string, Ligne[]>).dossier_series_choix = [{ project_id: P, company_id: C, serie_id: "s1", choisie_le: "2026-11-16T09:30:00.000Z" }];
  // Le chiffrage tout seul : sur la série choisie, avec son empreinte.
  const lances: Ligne[] = [];
  assert.equal((await chiffrerLesOffres(admin, P, async (p) => void lances.push(p))).lances, 1);
  assert.deepEqual(client.rpcs.filter((x) => x.nom === "chiffrage_reserver").map((x) => x.args), [{ p_project: P, p_company: C, p_serie_empreinte: "e".repeat(64) }]);
  // Une réservation pour une autre série que la choisie : refusée par la base, dite en clair, rien de réservé.
  tables.estimates = [];
  assert.deepEqual(await reserverChiffrage(admin, P, C, "f".repeat(64)), { error: AUTRE_SERIE_CHOISIE });
  assert.equal(tables.estimates.length, 0);
  assert.ok("reserveLe" in (await reserverChiffrage(admin, P, C, "e".repeat(64))));
});

test("tour 12, point 1 : le dépôt à part est lu, gardé et devient le choix de l'entreprise ; sa réservation porte son empreinte", async () => {
  const { garderEtChoisirLeDepot } = await import("./series");
  const { client, admin, tables } = await monde({ estimates: [] });
  const depot = `${P}/chiffrage/00000000-0000-4000-8000-000000000001/depot.xlsx`;
  client.fichiers[depot] = await bordereauDEssai();
  // Une autre entreprise du chantier a choisi la série du dossier : son choix ne bouge pas.
  (tables as Record<string, Ligne[]>).dossier_series_choix = [{ project_id: P, company_id: "c2", serie_id: "s1", choisie_le: "2026-11-16T09:00:00.000Z" }];
  const r = await garderEtChoisirLeDepot(admin, P, C, depot, "u1");
  assert.ok("serieId" in r, JSON.stringify(r));
  // Gardé dans dossier_series, avec l'empreinte du fichier déposé.
  const gardee = tables.dossier_series.find((s) => s.id === r.serieId);
  assert.ok(gardee && gardee.lisible === true && gardee.empreinte === r.empreinte && /^[0-9a-f]{64}$/.test(r.empreinte));
  assert.deepEqual(
    (tables.dossier_series_choix ?? []).map((x) => [x.company_id, x.serie_id]).sort(),
    [
      [C, r.serieId],
      ["c2", "s1"],
    ].sort(),
  );
  assert.equal(depot in client.fichiers, false, "le dépôt est retiré");
  assert.ok("reserveLe" in (await reserverChiffrage(admin, P, C, r.empreinte)));
  // Un fichier qui ne se lit pas : le vrai message, rien de choisi.
  const illisible = `${P}/chiffrage/00000000-0000-4000-8000-000000000002/x.xlsx`;
  client.fichiers[illisible] = new Uint8Array([1, 2, 3]);
  const refus = await garderEtChoisirLeDepot(admin, P, "c3", illisible, "u1");
  assert.ok("error" in refus && /illisible/i.test(refus.error), JSON.stringify(refus));
  assert.ok(!(tables.dossier_series_choix ?? []).some((x) => x.company_id === "c3"));
});

test("M1 : un chiffrage en cours (ou un délai passé) refuse le dépôt à part avant que le choix change ; arrêté en route, il passe", async () => {
  const { refusAvantLeDepot, DEPOT_CHIFFRAGE_EN_COURS, apresLeDepot } = await import("./reservation");
  const { admin, tables } = await monde({ estimates: [] });
  assert.equal(await refusAvantLeDepot(admin, P, C), null, "rien en cours : le dépôt passe");
  const r = await reserverChiffrage(admin, P, C);
  assert.ok("reserveLe" in r);
  const en = Date.parse(r.reserveLe);
  assert.equal(await refusAvantLeDepot(admin, P, C, en + 5 * 60_000), DEPOT_CHIFFRAGE_EN_COURS);
  assert.equal((tables.dossier_series_choix ?? []).length, 0, "rien n'a été choisi");
  // Arrêté en route (au-delà du délai de la base) : le dépôt relance pour de bon.
  assert.equal(await refusAvantLeDepot(admin, P, C, en + 20 * 60_000), null);
  // Le délai d'offre passé : refusé aussi, avant tout changement.
  const passe = await monde({ estimates: [], projet: { offer_deadline: "2026-11-01T00:00:00.000Z" } });
  assert.match((await refusAvantLeDepot(passe.admin, P, C)) ?? "", /^Le délai d'offre est passé : le chiffrage ne se relance plus\. Rien n'a été changé\.$/);
  // Refusé après coup (deux gestes en même temps) : la série gardée et choisie, c'est dit.
  assert.match(apresLeDepot(CHIFFRAGE_EN_COURS), /La série déposée est gardée et choisie pour cette entreprise/);
  // Point 4 : seulement pour le refus « chiffrage en cours » ; tout autre refus rendu tel quel.
  for (const autre of ["L'offre est déposée : son chiffrage ne se modifie plus.", "Le délai d'offre est passé : le chiffrage ne se relance plus.", "Enregistrement impossible : réessayez."]) {
    assert.equal(apresLeDepot(autre), autre);
  }
});

test("point 1 : un dépôt pour une entreprise sans offre est refusé avant d'être gardé ; refusé après coup, la série gardée par ce geste est retirée ; les refus de la base dits en clair", async () => {
  const { refusAvantLeDepot, DEPOT_SANS_OFFRE } = await import("./reservation");
  const { garderEtChoisirLeDepot, OFFRE_ABSENTE_POUR_LA_SERIE } = await import("./series");
  // Avant le dépôt : pas d'offre pour c9 (la tâche de « Garder » ne l'a pas encore écrite) : refus, rien de gardé.
  const { client, admin, tables } = await monde({ estimates: [] });
  assert.equal(await refusAvantLeDepot(admin, P, "c9"), DEPOT_SANS_OFFRE);
  assert.equal(tables.dossier_series.length, 1);
  // Une course (refusAvantLeDepot passé, l'offre disparue entre-temps) : le choix refusé, la série gardée par CE geste retirée.
  const depot = `${P}/chiffrage/00000000-0000-4000-8000-000000000003/depot.xlsx`;
  client.fichiers[depot] = await bordereauDEssai();
  const r = await garderEtChoisirLeDepot(admin, P, "c9", depot, "u1");
  assert.deepEqual(r, { error: OFFRE_ABSENTE_POUR_LA_SERIE });
  assert.deepEqual(tables.dossier_series.map((x) => x.id), ["s1"], "la série gardée par ce geste est retirée (ligne)");
  assert.deepEqual(Object.keys(client.fichiers).filter((f) => f.startsWith("dossier-series/")), ["dossier-series/p1/u/serie.xlsx"], "et son fichier");
  assert.equal((tables.dossier_series_choix ?? []).length, 0);
  // Les refus de la base : « offre introuvable » et 22023 (illisible) dits en clair ; le retrait d'un choix passe toujours.
  const { choisirLaSerie } = await import("./series");
  assert.deepEqual(await choisirLaSerie(admin, P, "s1", "c9"), { error: OFFRE_ABSENTE_POUR_LA_SERIE });
  // La série devenue illisible entre la lecture et le choix : le 22023 de la base, en clair.
  const rpc = client.rpc;
  Object.assign(client, { rpc: async (nom: string, args: Ligne) => (nom === "serie_choisir" ? { data: null, error: { code: "22023", message: "cette série ne se lit pas : elle ne peut pas être chiffrée" } } : rpc(nom, args)) });
  assert.deepEqual(await choisirLaSerie(admin, P, "s1", C), { error: "Cette série ne se lit pas : elle ne peut pas être chiffrée." });
  Object.assign(client, { rpc });
  assert.deepEqual(await choisirLaSerie(admin, P, null, "c9"), {}, "retirer passe toujours, même sans offre");
});

test("tour 13, 2 : l'échec dit une fois, sans double point, et s'il peut réussir à la relance ; sinon ce qu'il faut faire", async () => {
  const { echecDuChiffrage } = await import("./reservation");
  // Une relance peut réussir : le service d'IA, l'enregistrement, le départ de la tâche.
  for (const error of ["Erreur du service d'IA (529) : réessayez.", "Enregistrement du chiffrage impossible.", "Le chiffrage n'a pas pu démarrer : réessayez.", "Échec du rapprochement."]) {
    const r = echecDuChiffrage({ status: "error", error });
    assert.equal(r?.relancable, true, error);
    assert.ok(!/\.\./.test(r!.phrase) && r!.phrase.split("échoué").length === 2, r!.phrase);
  }
  // Une relance échouerait encore : la phrase de ce qu'il faut faire.
  for (const [error, aFaire] of [
    ["Aucune position avec une quantité dans ce fichier : vérifiez les colonnes « Désignation » et « Quantité ».", "Déposez une série de prix qui a les colonnes « Désignation » et « Quantité »."],
    ["Le fichier dépasse 20 Mo.", "Déposez un fichier plus léger (20 Mo au plus)."],
    ["Fichier introuvable : déposez-le à nouveau.", "Déposez de nouveau la série de prix."],
    ["Série de prix introuvable : déposez-la à nouveau.", "Déposez de nouveau la série de prix."],
    ["Fichier Excel illisible : enregistrez-le de nouveau.", "Déposez la série de prix au format Excel (.xlsx), lisible."],
    ["L'offre est déposée : son chiffrage ne se modifie plus.", "L'offre est déposée : son chiffrage ne se change plus."],
  ] as const) {
    const r = echecDuChiffrage({ status: "error", error });
    assert.deepEqual([r?.relancable, r?.aFaire], [false, aFaire], error);
    assert.equal(r?.phrase, `Le chiffrage a échoué : ${error.replace(/[ .]+$/, "")}.`, "une seule phrase, un seul point");
  }
  // Un chiffrage resté « terminé » : la phrase de la base, une fois.
  assert.deepEqual(echecDuChiffrage({ status: "done", error: "Le fichier dépasse 20 Mo.", serie: "S (Essai).xlsx" }), {
    phrase: "Le dernier chiffrage a échoué : Le fichier dépasse 20 Mo. Le chiffrage affiché est celui de « S (Essai).xlsx ».",
    relancable: false,
    aFaire: "Déposez un fichier plus léger (20 Mo au plus).",
  });
  assert.equal(echecDuChiffrage({ status: "done", error: null }), null);
});
