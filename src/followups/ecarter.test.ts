import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { PAS_DE_RELANCE } from "./pas-de-relance";
import { quoteCandidates } from "./run";
import { ecarterLaRelance, ecarterRelancesAValider, refusDeLEcart, remettreRelancesAValider, sansRelanceApresDepot } from "./ecarter";
import { APRES_COUP } from "./apres-coup";
import { imiterRelanceEcarter } from "./relance-ecarter-essai";

// Les relances écartées (relecture du lot « ce qui manque ») : faux client, aucune base.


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


const C = "c1c1c1c1-0000-4000-8000-0000000000c1";

test("« Ne pas relancer » : une seule écriture, par la base (relance_ecarter), pour l'entreprise de la relance ; « Pas de relance : rien ne part. »", async () => {
  const tables = {
    follow_ups: [{ id: "f1", draft_id: "d1", quote_id: null, status: "a_valider" }, { id: "f2", draft_id: null, quote_id: DEVIS, status: "a_valider" }],
    offer_drafts: [{ id: "d1", company_id: C, outcome: "en_attente", next_action_on: "2026-12-01" }],
    quotes: [devis({ company_id: C, next_action_on: "2026-12-01" })],
  };
  const c = clientLot(tables, { rpc: imiterRelanceEcarter(tables) });
  assert.deepEqual(await ecarterLaRelance(c as never, "f1"), { message: PAS_DE_RELANCE });
  assert.deepEqual(await ecarterLaRelance(c as never, "f2"), { message: PAS_DE_RELANCE });
  assert.deepEqual(c.rpcs, [
    { nom: "relance_ecarter", args: { p_relance: "f1", p_entreprise: C } },
    { nom: "relance_ecarter", args: { p_relance: "f2", p_entreprise: C } },
  ]);
  // Aucune écriture directe : la relance et la date ne changent que par la fonction de la base.
  assert.deepEqual(c.ecritures, []);
  assert.deepEqual([tables.follow_ups[0].status, tables.offer_drafts[0].next_action_on, tables.quotes[0].next_action_on], ["ignore", null, null]);
  assert.equal(PAS_DE_RELANCE, "Pas de relance : rien ne part.");
});

test("« Ne pas relancer » : les refus de la base passent tels quels (reconnus par relancePlusAValider), jamais un message brut", async () => {
  const tables = {
    follow_ups: [
      { id: "partie", draft_id: "d1", quote_id: null, status: "envoye" },
      { id: "ecartee", draft_id: "d1", quote_id: null, status: "ignore" },
      { id: "autre", draft_id: "d1", quote_id: null, status: "brouillon" },
    ],
    offer_drafts: [{ id: "d1", company_id: C, outcome: "en_attente", next_action_on: null }],
  };
  const c = clientLot(tables, { rpc: imiterRelanceEcarter(tables) });
  assert.deepEqual(await ecarterLaRelance(c as never, "partie"), { error: APRES_COUP.ecarterDejaParti });
  assert.deepEqual(await ecarterLaRelance(c as never, "ecartee"), { error: APRES_COUP.ecartee });
  assert.deepEqual(await ecarterLaRelance(c as never, "autre"), { error: APRES_COUP.changee });
  assert.deepEqual(await ecarterLaRelance(c as never, "inconnue"), { error: APRES_COUP.introuvable });
  // L'entreprise lue n'est pas celle de la base : la base refuse « Relance introuvable. ».
  const autreEntreprise = clientLot(tables, { rpc: (n, a) => imiterRelanceEcarter(tables)(n, { ...a, p_entreprise: "e0e0e0e0-0000-4000-8000-0000000000e0" }) });
  assert.deepEqual(await ecarterLaRelance(autreEntreprise as never, "partie"), { error: APRES_COUP.introuvable });
  // Les autres refus : un mot sûr.
  assert.equal(refusDeLEcart({ code: "42501", message: "relance_ecarter : réservé à l'équipe" }), "Réservé aux membres de l'équipe.");
  assert.equal(refusDeLEcart({ code: "55000", message: "une phrase que le code ne connaît pas." }), "Impossible d'écarter cette relance : réessayez.");
  assert.equal(refusDeLEcart({ code: "PGRST202", message: "absente" }), "La base n'est pas encore à jour pour ce geste : réessayez plus tard.");
  assert.equal(refusDeLEcart({ message: "Something went wrong" }), "Impossible d'écarter cette relance : réessayez.");
});

test("seule relance_ecarter signe « patron » : l'écart d'office (le résultat noté) n'écrit que le statut, la base le signe « office »", async () => {
  const c = clientLot({ follow_ups: [{ id: "f1", draft_id: "d1", status: "a_valider" }] });
  await ecarterRelancesAValider(c as never, "d1");
  assert.deepEqual(c.tables.follow_ups[0], { id: "f1", draft_id: "d1", status: "ignore" });
  // Aucune écriture du code ne passe une relance à « ignore » pour le compte du patron : la seule écriture directe qui reste est
  // l'écart d'office d'ecarterRelancesAValider.
  const { readFileSync } = await import("node:fs");
  const { execSync } = await import("node:child_process");
  const fichiers = execSync("git ls-files 'src/**/*.ts' 'src/**/*.tsx'", { encoding: "utf8" }).split("\n").filter((f) => f && !f.includes(".test.") && !f.endsWith("-essai.ts"));
  const ecritures = fichiers.flatMap((f) => (readFileSync(f, "utf8").match(/from\("follow_ups"\)[^;]*?update\(\{ status: "ignore"[^}]*\}/g) ?? []).map((m) => `${f}: ${m.slice(m.indexOf("update("))}`));
  assert.deepEqual(ecritures, ['src/followups/ecarter.ts: update({ status: "ignore" }']);
  assert.doesNotMatch(readFileSync("src/followups/ecarter.ts", "utf8"), /ecartee_par/);
});
