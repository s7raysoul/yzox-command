import assert from "node:assert/strict";
import { test } from "node:test";
import { lireResultat, resultatAEffacer } from "@/app/(app)/_offre/resultat";
import { clientLot } from "./client-lot-essai";
import { OFFRE_CHANGEE, noterResultatSur } from "./resultat-serveur";

// Le résultat d'une offre (relecture du lot « ce qui manque »), sur un faux client : aucune base.

type Ligne = Record<string, unknown>;
const offre = (plus: Ligne = {}): Ligne => ({
  id: "o1",
  project_id: "p1",
  company_id: "c1",
  kind: "offre",
  status: "brouillon",
  depose_le: "2026-11-10T09:00:00.000Z",
  outcome: "en_attente",
  next_action_on: "2026-11-15",
  replied_at: null,
  quoted_at: null,
  group_member: false,
  companies: { name: "(Essai) Charpente SA", short_name: "Charpente" },
  ...plus,
});
const monde = (o: Ligne = offre()) => clientLot({ offer_drafts: [o], follow_ups: [{ id: "f1", draft_id: "o1", status: "a_valider" }] });

test("« Gagnée » : la date de relance effacée, les relances proposées écartées ; « Effacer le résultat » ne remet pas l'ancienne date", async () => {
  const c = monde();
  assert.deepEqual(await noterResultatSur(c as never, "o1", { outcome: "gagne", outcome_amount: 85000, outcome_note: null }), { projectId: "p1", companyId: "c1", entreprise: "Charpente" });
  const o = c.tables.offer_drafts[0];
  assert.deepEqual([o.outcome, o.outcome_amount, o.next_action_on, typeof o.replied_at, typeof o.quoted_at], ["gagne", 85000, null, "string", "string"]);
  assert.equal(c.tables.follow_ups[0].status, "ignore");
  await noterResultatSur(c as never, "o1", { outcome: "en_attente", outcome_amount: null, outcome_note: null });
  assert.deepEqual([o.outcome, o.next_action_on], ["en_attente", null], "l'ancienne date ne revient pas");
});

test("le résultat ne s'écrit jamais sur une offre dont le dépôt vient d'être annulé (course), et rien n'est annoncé", async () => {
  const c = monde();
  const from = c.from.bind(c);
  let lue = false;
  (c as { from: unknown }).from = (t: string) => {
    // Entre la lecture et l'écriture, « Annuler le dépôt ».
    if (t === "offer_drafts" && lue) c.tables.offer_drafts[0].depose_le = null;
    if (t === "offer_drafts") lue = true;
    return from(t);
  };
  assert.deepEqual(await noterResultatSur(c as never, "o1", { outcome: "gagne", outcome_amount: null, outcome_note: null }), { error: OFFRE_CHANGEE });
  assert.equal(c.tables.offer_drafts[0].outcome, "en_attente");
  assert.equal(c.tables.follow_ups[0].status, "a_valider");
  // Pas déposée : refusé à la lecture ; une lettre commune aussi.
  assert.match((await noterResultatSur(monde(offre({ depose_le: null })) as never, "o1", { outcome: "perdu", outcome_amount: null, outcome_note: null })).error ?? "", /Offre déposée/);
  assert.match((await noterResultatSur(monde(offre({ group_member: true })) as never, "o1", { outcome: "perdu", outcome_amount: null, outcome_note: null })).error ?? "", /lettre commune/);
});

test("« Effacer le résultat » se propose pour tout résultat noté ; le montant a la borne du devis, dite en clair", () => {
  assert.deepEqual(["reponse", "visite", "devis", "gagne", "perdu", "en_attente", null].map(resultatAEffacer), [true, true, true, true, true, false, false]);
  const f = (montant: string) => {
    const d = new FormData();
    d.set("outcome", "gagne");
    d.set("outcome_amount", montant);
    return lireResultat(d);
  };
  assert.deepEqual(f("10'000'000.01"), { error: "Montant trop élevé : 10'000'000 CHF au plus." });
  assert.deepEqual(f("1".repeat(400)), { error: "Montant trop élevé : 10'000'000 CHF au plus." });
  assert.deepEqual(f("85'000.123"), { error: "Montant : deux décimales au plus (par exemple 85'000.50)." });
  assert.ok("fields" in f("85'000.50"));
});
