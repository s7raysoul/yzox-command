import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { ecarterRelancesAValider, ecarterUneRelance, remettreRelancesAValider, sansRelanceApresDepot } from "./ecarter";

// Les relances écartées (relecture du lot « ce qui manque ») : faux client, aucune base.

test("« Ne pas relancer » : la relance écartée, et la date de relance arrivée de la lettre effacée ; une date à venir reste", async () => {
  const c = clientLot({
    follow_ups: [{ id: "f1", draft_id: "d1", status: "a_valider" }, { id: "f2", draft_id: "d2", status: "a_valider" }],
    offer_drafts: [{ id: "d1", next_action_on: "2026-11-15" }, { id: "d2", next_action_on: "2026-11-30" }],
  });
  assert.deepEqual(await ecarterUneRelance(c as never, "f1", "2026-11-17"), { message: "Écartée." });
  assert.deepEqual([c.tables.follow_ups[0].status, c.tables.offer_drafts[0].next_action_on], ["ignore", null]);
  assert.deepEqual(await ecarterUneRelance(c as never, "f2", "2026-11-17"), { message: "Écartée." });
  assert.equal(c.tables.offer_drafts[1].next_action_on, "2026-11-30", "posée par le patron, à venir : gardée");
  // Plus proposée : dit, rien ne change.
  assert.deepEqual(await ecarterUneRelance(c as never, "f1", "2026-11-17"), { error: "Cette relance n'est plus proposée : rechargez la page." });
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
