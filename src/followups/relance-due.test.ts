import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { quoteNextAction } from "@/quotes/prochaine-relance";
import { relanceDue } from "./relance-due";
import { candidateIds, quoteCandidates } from "./run";

// Une seule date commande la relance (décision du 18.11.2026) : celle que l'écran montre. Horloge fixée : mercredi 18
// novembre 2026, 7 h à Zurich ; aucun test ne dépend du jour où il tourne. Faux client, aucune base, aucune rédaction.

const M = Date.parse("2026-11-18T06:00:00Z");
const AUJ = "2026-11-18";

test("la règle : date à venir, rien ; date arrivée, une relance ; sans date, l'ancienne règle (dix jours, quatre si le devis a été consulté)", () => {
  const envoi = "2026-11-03T09:00:00Z"; // il y a quinze jours
  assert.equal(relanceDue({ next_action_on: "2026-11-19", sent_at: envoi }, M), false, "à venir (demain) : rien, même quinze jours après l'envoi");
  assert.equal(relanceDue({ next_action_on: AUJ, sent_at: envoi }, M), true, "arrivée aujourd'hui");
  assert.equal(relanceDue({ next_action_on: "2026-11-10", sent_at: envoi }, M), true, "passée");
  assert.equal(relanceDue({ next_action_on: "2027-02-03", sent_at: envoi }, M), false, "choisie loin par le patron : rien avant elle");
  // Sans date (lignes anciennes) : dix jours après l'envoi.
  assert.equal(relanceDue({ next_action_on: null, sent_at: "2026-11-07T09:00:00Z" }, M), true, "onze jours");
  assert.equal(relanceDue({ next_action_on: null, sent_at: "2026-11-09T09:00:00Z" }, M), false, "neuf jours");
  // Un devis consulté en ligne depuis son envoi : quatre jours (sans date seulement).
  assert.equal(relanceDue({ next_action_on: null, sent_at: "2026-11-13T09:00:00Z" }, M, { consulteLe: "2026-11-14T10:00:00Z" }), true);
  assert.equal(relanceDue({ next_action_on: null, sent_at: "2026-11-15T09:00:00Z" }, M, { consulteLe: "2026-11-16T10:00:00Z" }), false, "trois jours");
  assert.equal(relanceDue({ next_action_on: null, sent_at: null }, M), false);
  // Juste avant minuit à Zurich (22 h 59 UTC) : la date de demain n'est pas encore arrivée.
  assert.equal(relanceDue({ next_action_on: "2026-11-19", sent_at: envoi }, Date.parse("2026-11-18T22:59:00Z")), false);
  assert.equal(relanceDue({ next_action_on: "2026-11-19", sent_at: envoi }, Date.parse("2026-11-18T23:01:00Z")), true);
});

test("la date posée à l'envoi d'un devis : dix jours après, ou deux jours avant la fin de validité si c'est plus tôt ; jamais un week-end", () => {
  // Envoyé le mercredi 18 novembre.
  assert.equal(quoteNextAction(AUJ, "2026-12-18"), "2026-11-30", "valable 30 jours : dix jours (samedi 28) → lundi 30, pas le 16 décembre");
  assert.equal(quoteNextAction(AUJ, "2026-11-25"), "2026-11-23", "valable 7 jours : deux jours avant la fin (lundi 23)");
  assert.equal(quoteNextAction(AUJ, "2026-11-30"), "2026-11-27", "deux jours avant la fin un samedi (28) : reculée au vendredi 27");
  assert.equal(quoteNextAction(AUJ, "2026-11-20"), "2026-11-19", "fin dans deux jours : demain, jamais dans le passé");
  assert.equal(quoteNextAction(AUJ, "2026-11-10"), "2026-11-19", "validité passée : demain");
  assert.equal(quoteNextAction(AUJ, null), "2026-11-23", "sans validité : cinq jours (lundi 23)");
  assert.equal(quoteNextAction("2026-11-16", null), "2026-11-23", "cinq jours un samedi (21) → lundi 23");
  // Remis en cours longtemps après l'envoi : jamais dans le passé.
  assert.equal(quoteNextAction(AUJ, "2026-12-18", "2026-10-01"), "2026-11-19");
});

const lettre = (id: string, plus: Record<string, unknown> = {}) => ({
  id, kind: "prise_de_contact", status: "envoye", group_member: false, recipient_email: "bureau@exemple.invalid", channel: "email", sent_via: "app",
  sent_at: "2026-11-03T09:00:00Z", send_error: null, outcome: "en_attente", project_id: `p-${id}`, company_id: "c1", next_action_on: null,
  projects: { id: `p-${id}`, source: "vd_camac", decision: null }, ...plus,
});
const devis = (id: string, plus: Record<string, unknown> = {}) => ({
  id, outcome: "devis", status: "done", sent_at: "2026-11-03T09:00:00Z", sent_to: "client@exemple.invalid", replied_at: null, last_viewed_at: null,
  version: 1, sent_version: 1, accepted_at: null, accepted_version: null, signed_on_paper_on: null, next_action_on: null, ...plus,
});

test("la tâche du matin, lettres et devis : seulement quand la date de relance est arrivée (ou, sans date, l'ancienne règle)", async () => {
  const tri = { rpc: () => ({ data: [], error: null }) };
  const lettres = clientLot(
    {
      offer_drafts: [
        lettre("a-venir", { next_action_on: "2026-11-25" }),
        lettre("arrivee", { next_action_on: AUJ }),
        lettre("sans-date"),
        lettre("loin", { next_action_on: "2027-02-03" }),
        lettre("recente-sans-date", { sent_at: "2026-11-15T09:00:00Z" }),
      ],
      follow_ups: [],
    },
    tri,
  );
  assert.deepEqual((await candidateIds(lettres as never, "sans_reponse", M)).map((c) => ("draftId" in c ? c.draftId : "")).sort(), ["arrivee", "sans-date"]);

  const lesDevis = clientLot(
    {
      quotes: [
        devis("a-venir", { next_action_on: "2026-11-30" }),
        devis("arrivee", { next_action_on: AUJ, sent_at: "2026-11-13T09:00:00Z" }), // valable 7 jours : due cinq jours après l'envoi
        devis("sans-date"),
        devis("loin", { next_action_on: "2027-02-03" }),
        devis("consulte-date-a-venir", { next_action_on: "2026-11-30", sent_at: "2026-11-12T09:00:00Z", last_viewed_at: "2026-11-13T09:00:00Z" }),
      ],
      follow_ups: [],
    },
    tri,
  );
  assert.deepEqual((await quoteCandidates(lesDevis as never, M)).map((c) => ("quoteId" in c ? c.quoteId : "")).sort(), ["arrivee", "sans-date"]);
});

test("après une relance partie : la date suivante (sept jours), et la tâche du matin ne prépare jamais une seconde relance « sans réponse »", async () => {
  const tri = { rpc: () => ({ data: [], error: null }) };
  // La relance est partie il y a sept jours : la date suivante (aujourd'hui) est arrivée, mais la relance « sans réponse »
  // existe déjà (une par devis) : rien de neuf ; le geste « Relancez … » de l'accueil la dit (la date arrivée).
  const c = clientLot({ quotes: [devis("q1", { next_action_on: AUJ })], follow_ups: [{ id: "f1", quote_id: "q1", draft_id: null, reason: "sans_reponse", status: "envoye", send_error: null }] }, tri);
  assert.deepEqual(await quoteCandidates(c as never, M), []);
  const l = clientLot({ offer_drafts: [lettre("d1", { next_action_on: AUJ })], follow_ups: [{ id: "f1", draft_id: "d1", quote_id: null, reason: "sans_reponse", status: "envoye", send_error: null }] }, tri);
  assert.deepEqual(await candidateIds(l as never, "sans_reponse", M), []);
  // La date suivante elle-même : sept jours après la relance partie (followups/send.ts, AFTER_FOLLOWUP_DAYS).
  const { readFileSync } = await import("node:fs");
  const send = readFileSync("src/followups/send.ts", "utf8");
  assert.match(send, /const AFTER_FOLLOWUP_DAYS = 7;/);
  assert.match(send, /const next_action_on = addDays\(todayZurich\(\), AFTER_FOLLOWUP_DAYS\);/);
});
