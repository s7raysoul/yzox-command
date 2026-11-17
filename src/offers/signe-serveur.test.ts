import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "./client-lot-essai";
import { SIGNE_SUR_LE_DEVIS, lireMontantSigne } from "./signe";
import { DEUXIEME_RESTE_ANNULEE, LETTRE_CHANGEE, annulerSigneSur, noterSigneSur } from "./signe-serveur";

// « C'est signé » et « Annuler » (relecture du lot « ce qui manque »), sur un faux client : aucune base.

type Ligne = Record<string, unknown>;
const lettre = (plus: Ligne = {}): Ligne => ({
  id: "d1",
  project_id: "p1",
  company_id: "c1",
  kind: "prise_de_contact",
  status: "envoye",
  group_member: false,
  outcome: "en_attente",
  outcome_amount: null,
  next_action_on: "2026-11-20",
  outcome_updated_at: "2026-11-05T09:00:00.000Z",
  replied_at: null,
  quoted_at: null,
  companies: { name: "(Essai) Charpente SA", short_name: "Charpente" },
  ...plus,
});
const monde = (plus: Record<string, Ligne[]> = {}) =>
  clientLot({
    offer_drafts: [lettre()],
    quotes: [],
    relances_postales: [],
    follow_ups: [{ id: "f1a2b3c4-0000-4000-8000-000000000001", draft_id: "d1", status: "a_valider" }, { id: "f2", draft_id: "autre", status: "a_valider" }],
    ...plus,
  });

test("« C'est signé » : gagnée, plus de relance (date effacée, relances proposées écartées), jalons posés ; « Annuler » remet tout", async () => {
  const c = monde();
  const r = await noterSigneSur(c as never, "d1", "24'500");
  assert.equal(r.message, "C'est signé : le chantier passe à « Signé » pour Charpente.");
  const d = c.tables.offer_drafts[0];
  assert.deepEqual([d.outcome, d.outcome_amount, d.next_action_on], ["gagne", 24500, null]);
  assert.equal(typeof d.replied_at, "string", "C'est signé pose la réponse…");
  assert.equal(typeof d.quoted_at, "string", "… et le devis des statistiques");
  assert.deepEqual(c.tables.follow_ups.map((f) => f.status), ["ignore", "a_valider"], "seulement les relances de cette lettre");
  // « Annuler » : tout revient, les jalons compris, et la relance proposée.
  const a = await annulerSigneSur(c as never, "d1", JSON.parse(JSON.stringify(r.avant)));
  assert.equal(a.message, "Signature annulée.");
  assert.deepEqual(
    [d.outcome, d.outcome_amount, d.next_action_on, d.outcome_updated_at, d.replied_at, d.quoted_at],
    ["en_attente", null, "2026-11-20", "2026-11-05T09:00:00.000Z", null, null],
  );
  assert.deepEqual(c.tables.follow_ups.map((f) => f.status), ["a_valider", "a_valider"]);
  // Deux fois : plus signée, rien ne change.
  assert.deepEqual(await annulerSigneSur(c as never, "d1", r.avant), { error: "Elle n'est plus notée signée : rien n'a changé." });
});

test("« C'est signé » : refusé quand l'entreprise a un devis sur ce chantier (un seul gain) ; une lettre commune, une lettre pas partie", async () => {
  const avecDevis = monde({ quotes: [{ id: "q1", project_id: "p1", company_id: "c1" }] });
  assert.deepEqual(await noterSigneSur(avecDevis as never, "d1", ""), { error: SIGNE_SUR_LE_DEVIS });
  assert.equal(avecDevis.tables.offer_drafts[0].outcome, "en_attente");
  // Le devis d'une autre entreprise du chantier ne compte pas.
  const autre = monde({ quotes: [{ id: "q1", project_id: "p1", company_id: "c2" }] });
  assert.equal((await noterSigneSur(autre as never, "d1", "")).message, "C'est signé : le chantier passe à « Signé » pour Charpente.");
  assert.match((await noterSigneSur(monde({ offer_drafts: [lettre({ group_member: true })] }) as never, "d1", "")).error ?? "", /lettre commune/);
  assert.match((await noterSigneSur(monde({ offer_drafts: [lettre({ status: "pret" })] }) as never, "d1", "")).error ?? "", /pas encore partie/);
});

test("« C'est signé » : rien écrit, rien annoncé quand la lettre a changé entre la lecture et l'écriture", async () => {
  const c = monde();
  const from = c.from.bind(c);
  let lue = false;
  (c as { from: unknown }).from = (t: string) => {
    const b = from(t);
    // Juste après la lecture de la lettre, un autre geste la note « perdue ».
    if (t === "offer_drafts" && lue) c.tables.offer_drafts[0].outcome = "perdu";
    if (t === "offer_drafts") lue = true;
    return b;
  };
  assert.deepEqual(await noterSigneSur(c as never, "d1", ""), { error: LETTRE_CHANGEE });
  assert.equal(c.tables.offer_drafts[0].outcome, "perdu");
  assert.deepEqual(c.tables.follow_ups.map((f) => f.status), ["a_valider", "a_valider"], "aucune relance écartée");
});

test("« Annuler » : une deuxième lettre annulée par la signature ne revient pas, et c'est dit", async () => {
  const c = monde({ relances_postales: [{ id: "r1", draft_id: "d1", statut: "preparation" }] });
  const r = await noterSigneSur(c as never, "d1", "");
  assert.equal(r.avant?.deuxiemeAnnulee, true);
  assert.deepEqual(await annulerSigneSur(c as never, "d1", r.avant), { message: `Signature annulée. ${DEUXIEME_RESTE_ANNULEE}`, projectId: "p1" });
});

test("« C'est signé », montant : la borne du devis (10 000 000), entier ou deux décimales, chaque refus dit en clair", () => {
  assert.deepEqual(lireMontantSigne("10'000'000"), { montant: 10_000_000 });
  assert.deepEqual(lireMontantSigne("24'500.50"), { montant: 24500.5 });
  assert.deepEqual(lireMontantSigne("10'000'000.01"), { error: "Montant trop élevé : 10'000'000 CHF au plus." });
  assert.deepEqual(lireMontantSigne("9".repeat(400)), { error: "Montant trop élevé : 10'000'000 CHF au plus." });
  assert.match((lireMontantSigne("1e23") as { error: string }).error, /^Montant illisible/);
  assert.deepEqual(lireMontantSigne("24'500.505"), { error: "Montant : deux décimales au plus (par exemple 24'500.50)." });
});

/** La base 20261117460000 : le passage à « gagne » ou « perdu » retire les relances par e-mail proposées de la lettre. */
const base460000 = (table: string, valeurs: Record<string, unknown>, touchees: Record<string, unknown>[], tables: Record<string, Record<string, unknown>[]>) => {
  if (table !== "offer_drafts" || (valeurs.outcome !== "gagne" && valeurs.outcome !== "perdu")) return;
  const ids = touchees.map((l) => l.id);
  tables.follow_ups = (tables.follow_ups ?? []).filter((f) => !(ids.includes(f.draft_id) && f.status === "a_valider"));
};

test("460000 : la base retire la relance proposée avec la signature — « Annuler » le dit (elle ne revient pas)", async () => {
  const { RELANCE_RETIREE } = await import("./signe-serveur");
  const c = clientLot(
    { offer_drafts: [lettre()], quotes: [], relances_postales: [], follow_ups: [{ id: "f1a2b3c4-0000-4000-8000-000000000001", draft_id: "d1", status: "a_valider" }] },
    { apresModification: base460000 },
  );
  const r = await noterSigneSur(c as never, "d1", "");
  assert.equal(c.tables.follow_ups.length, 0, "retirée par la base");
  assert.deepEqual([r.avant?.relancesProposees, r.avant?.relancesEcartees], [1, []]);
  assert.deepEqual(await annulerSigneSur(c as never, "d1", JSON.parse(JSON.stringify(r.avant))), { message: `Signature annulée. ${RELANCE_RETIREE}`, projectId: "p1" });
  assert.equal(RELANCE_RETIREE, "La relance qui était proposée a été retirée avec la signature : elle sera reproposée si elle est encore due.");
  // Avec une deuxième lettre aussi : les deux phrases.
  const c2 = clientLot(
    { offer_drafts: [lettre()], quotes: [], relances_postales: [{ id: "r1", draft_id: "d1", statut: "preparation" }], follow_ups: [{ id: "f1a2b3c4-0000-4000-8000-000000000001", draft_id: "d1", status: "a_valider" }] },
    { apresModification: base460000 },
  );
  const r2 = await noterSigneSur(c2 as never, "d1", "");
  assert.equal((await annulerSigneSur(c2 as never, "d1", r2.avant)).message, `Signature annulée. ${RELANCE_RETIREE} ${DEUXIEME_RESTE_ANNULEE}`);
  // Sans relance proposée : rien à dire.
  const c3 = clientLot({ offer_drafts: [lettre()], quotes: [], relances_postales: [], follow_ups: [] }, { apresModification: base460000 });
  const r3 = await noterSigneSur(c3 as never, "d1", "");
  assert.equal((await annulerSigneSur(c3 as never, "d1", r3.avant)).message, "Signature annulée.");
});

test("« C'est signé » refusé seulement devant un devis encore vivant ; des devis tous perdus ou abandonnés le laissent noter", async () => {
  const { aUnDevisSurCeChantier, devisVivantDeLEntreprise } = await import("./signe");
  for (const [outcome, refuse] of [
    [null, true],
    ["devis", true],
    ["gagne", true],
    ["en_attente", true],
    ["perdu", false],
  ] as const) {
    const quotes = [{ id: "q1", project_id: "p1", company_id: "c1", outcome }];
    const r = await noterSigneSur(monde({ quotes }) as never, "d1", "");
    assert.equal(r.error === SIGNE_SUR_LE_DEVIS, refuse, String(outcome));
    assert.equal(aUnDevisSurCeChantier(quotes, "c1"), refuse, "la même règle pour l'écran");
  }
  // Un devis perdu et un devis vivant : le vivant compte, et c'est lui que l'écran ouvre.
  const deux = [{ id: "q1", company_id: "c1", outcome: "perdu" }, { id: "q2", company_id: "c1", outcome: "devis" }];
  assert.equal(devisVivantDeLEntreprise(deux, "c1")?.id, "q2");
});
