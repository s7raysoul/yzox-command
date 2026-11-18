import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { PAS_DE_RELANCE } from "./pas-de-relance";
import { quoteCandidates } from "./run";
import { ecarterRelancesAValider, ecarterUneRelance, remettreRelancesAValider, sansRelanceApresDepot } from "./ecarter";

// Les relances écartées (relecture du lot « ce qui manque ») : faux client, aucune base.

test("« Ne pas relancer » : la relance écartée, et la date de relance de la lettre effacée, arrivée ou à venir (18.11.2026)", async () => {
  const c = clientLot({
    follow_ups: [{ id: "f1", draft_id: "d1", status: "a_valider" }, { id: "f2", draft_id: "d2", status: "a_valider" }],
    offer_drafts: [{ id: "d1", next_action_on: "2026-11-15" }, { id: "d2", next_action_on: "2026-11-30" }],
  });
  assert.deepEqual(await ecarterUneRelance(c as never, "f1", "2026-11-17"), { message: PAS_DE_RELANCE });
  assert.deepEqual([c.tables.follow_ups[0].status, c.tables.offer_drafts[0].next_action_on], ["ignore", null]);
  assert.deepEqual(await ecarterUneRelance(c as never, "f2", "2026-11-17"), { message: PAS_DE_RELANCE });
  assert.equal(c.tables.offer_drafts[1].next_action_on, null, "à venir (posée à l'envoi, ou avant l'écart) : effacée aussi");
  // Plus proposée : dit, rien ne change.
  assert.deepEqual(await ecarterUneRelance(c as never, "f1", "2026-11-17"), { error: "Cette relance a été écartée : rechargez la page." });
});

test("une offre déposée n'a plus de date de relance (aucune relance ne se propose pour une offre) ; une offre pas déposée la garde", async () => {
  const c = clientLot({ offer_drafts: [{ id: "o1", kind: "offre", depose_le: "2026-11-17T09:00:00Z", next_action_on: "2026-11-10" }, { id: "o2", kind: "offre", depose_le: null, next_action_on: "2026-11-10" }] });
  await sansRelanceApresDepot(c as never, "o1");
  await sansRelanceApresDepot(c as never, "o2");
  assert.deepEqual(c.tables.offer_drafts.map((o) => o.next_action_on), [null, "2026-11-10"]);
});

test("résultat noté : les relances à valider de cette lettre seulement sont écartées ; « Annuler » les remet, seulement si elles le sont encore", async () => {
  const c = clientLot({ follow_ups: [{ id: "f1", draft_id: "d1", status: "a_valider" }, { id: "f2", draft_id: "d1", status: "envoye" }, { id: "f3", draft_id: "d2", status: "a_valider" }] });
  assert.deepEqual(await ecarterRelancesAValider(c as never, "d1"), ["f1"]);
  assert.deepEqual(c.tables.follow_ups.map((f) => f.status), ["ignore", "envoye", "a_valider"]);
  await remettreRelancesAValider(c as never, "d1", ["f1", "f2"]);
  assert.deepEqual(c.tables.follow_ups.map((f) => f.status), ["a_valider", "envoye", "a_valider"], "une relance partie ne redevient jamais à valider");
  // Un identifiant d'une autre lettre (venu du navigateur) : jamais remis.
  const autre = clientLot({ follow_ups: [{ id: "f9", draft_id: "d2", status: "ignore" }] });
  assert.equal(await remettreRelancesAValider(autre as never, "d1", ["f9"]), 0);
  assert.equal(autre.tables.follow_ups[0].status, "ignore");
});

const DEVIS = "d1d2d3d4-0000-4000-8000-0000000000d1";
const devis = (plus: Record<string, unknown> = {}) => ({
  id: DEVIS, outcome: "devis", next_action_on: "2026-11-17", accepted_at: null, accepted_version: null, sent_version: 1, signed_on_paper_on: null, ...plus,
});

test("« Ne pas relancer » sur la relance d'un devis : la date est effacée, arrivée ou à venir ; la phrase est la même que pour une lettre", async () => {
  for (const [date, attendu] of [["2026-11-17", null], ["2026-11-10", null], ["2026-11-30", null]] as const) {
    const c = clientLot({ follow_ups: [{ id: "f1", quote_id: DEVIS, draft_id: null, status: "a_valider" }], quotes: [devis({ next_action_on: date })] });
    assert.deepEqual(await ecarterUneRelance(c as never, "f1", "2026-11-17"), { message: PAS_DE_RELANCE });
    assert.equal(c.tables.follow_ups[0].status, "ignore");
    assert.equal(c.tables.quotes[0].next_action_on, attendu, `date du ${date}`);
    assert.equal(c.tables.quotes[0].outcome, "devis", "le devis reste envoyé, en attente de la réponse du client");
  }
  assert.equal(PAS_DE_RELANCE, "Pas de relance : rien ne part.");
});

test("« Ne pas relancer » : un devis signé (en ligne, sur papier), gagné ou perdu garde sa date ; une v2 qui attend sa signature la perd", async () => {
  for (const plus of [{ outcome: "gagne" }, { outcome: "perdu" }, { signed_on_paper_on: "2026-11-15" }, { accepted_at: "2026-11-12T10:00:00Z", accepted_version: 1, sent_version: 1 }]) {
    const c = clientLot({ follow_ups: [{ id: "f1", quote_id: DEVIS, draft_id: null, status: "a_valider" }], quotes: [devis(plus)] });
    assert.deepEqual(await ecarterUneRelance(c as never, "f1", "2026-11-17"), { message: PAS_DE_RELANCE });
    assert.equal(c.tables.quotes[0].next_action_on, "2026-11-17", JSON.stringify(plus));
  }
  // Signé en v1, renvoyé en v2 qui attend sa signature : encore en attente, la date arrivée part.
  const v2 = clientLot({ follow_ups: [{ id: "f1", quote_id: DEVIS, draft_id: null, status: "a_valider" }], quotes: [devis({ accepted_at: "2026-11-12T10:00:00Z", accepted_version: 1, sent_version: 2 })] });
  await ecarterUneRelance(v2 as never, "f1", "2026-11-17");
  assert.equal(v2.tables.quotes[0].next_action_on, null);
  // Signé en ligne entre la lecture et l'écriture : la condition de l'écriture le garde.
  const c = clientLot({ follow_ups: [{ id: "f1", quote_id: DEVIS, draft_id: null, status: "a_valider" }], quotes: [devis()] });
  const lire = c.from.bind(c);
  let lectures = 0;
  const signeEntreDeux = { ...c, from: (t: string) => (t === "quotes" && lectures++ === 1 && Object.assign(c.tables.quotes[0], { accepted_at: "2026-11-17T09:00:00Z", accepted_version: 1 }), lire(t as never)) };
  await ecarterUneRelance(signeEntreDeux as never, "f1", "2026-11-17");
  assert.equal(c.tables.quotes[0].next_action_on, "2026-11-17");
});

test("« Ne pas relancer » sur une lettre : inchangé, le devis n'est pas lu", async () => {
  const c = clientLot({ follow_ups: [{ id: "f1", draft_id: "d1", quote_id: null, status: "a_valider" }], offer_drafts: [{ id: "d1", next_action_on: "2026-11-15" }], quotes: [devis()] });
  assert.deepEqual(await ecarterUneRelance(c as never, "f1", "2026-11-17"), { message: PAS_DE_RELANCE });
  assert.equal(c.tables.offer_drafts[0].next_action_on, null);
  assert.equal(c.tables.quotes[0].next_action_on, "2026-11-17", "aucun devis touché");
});

test("la tâche du matin ne repropose pas la relance écartée d'un devis, ni une autre (même écartée à la demande)", async () => {
  const vieux = { outcome: "devis", sent_at: "2026-10-01T10:00:00Z", last_viewed_at: null, replied_at: null, sent_to: "client@exemple.invalid", version: 1, sent_version: 1, accepted_at: null, accepted_version: null, signed_on_paper_on: null };
  const c = clientLot({
    quotes: [{ id: "q-ecarte-matin", ...vieux }, { id: "q-ecarte-demande", ...vieux }, { id: "q-libre", ...vieux }],
    follow_ups: [
      { id: "f1", quote_id: "q-ecarte-matin", reason: "sans_reponse", status: "ignore" },
      { id: "f2", quote_id: "q-ecarte-demande", reason: "a_la_demande", status: "ignore" },
    ],
  });
  assert.deepEqual(await quoteCandidates(c as never), [{ reason: "sans_reponse", quoteId: "q-libre" }]);
});

test("l'écart d'office (le résultat noté) est dit « office » ; « Ne pas relancer » laisse le déclencheur dire « patron » (seul lui lance le rappel)", async () => {
  const c = clientLot({ follow_ups: [{ id: "f1", draft_id: "d1", status: "a_valider" }] });
  await ecarterRelancesAValider(c as never, "d1");
  assert.deepEqual(c.tables.follow_ups[0], { id: "f1", draft_id: "d1", status: "ignore", ecartee_par: "office" });
  const patron = clientLot({ follow_ups: [{ id: "f1", draft_id: "d1", quote_id: null, status: "a_valider" }], offer_drafts: [{ id: "d1", next_action_on: null }] });
  await ecarterUneRelance(patron as never, "f1");
  assert.equal(patron.tables.follow_ups[0].status, "ignore");
  assert.equal(patron.tables.follow_ups[0].ecartee_par, undefined, "le déclencheur de la base pose « patron »");
  // Aucune autre écriture du code ne passe une relance à « ignore » sans le dire.
  const { readFileSync } = await import("node:fs");
  const { execSync } = await import("node:child_process");
  const fichiers = execSync("git ls-files 'src/**/*.ts' 'src/**/*.tsx'", { encoding: "utf8" }).split("\n").filter((f) => f && !f.includes(".test."));
  const ecritures = fichiers.flatMap((f) => (readFileSync(f, "utf8").match(/from\("follow_ups"\)[^;]*?update\(\{ status: "ignore"[^}]*\}/g) ?? []).map((m) => `${f}: ${m.slice(m.indexOf("update("))}`));
  assert.deepEqual(ecritures.sort(), [
    'src/followups/ecarter.ts: update({ status: "ignore" }',
    'src/followups/ecarter.ts: update({ status: "ignore", ecartee_par: "office" }',
  ].sort());
});
