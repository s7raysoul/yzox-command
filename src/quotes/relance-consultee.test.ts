import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { quoteNextAction } from "./prochaine-relance";
import { avancerLaRelanceConsultee, dateAvanceeParLaConsultation, relanceAvanceeParLaConsultation } from "./relance-consultee";

// Un devis consulté en ligne avance sa date de relance à quatre jours après l'envoi (décision du 18.11.2026), seulement la date
// posée à l'envoi. Dates fixes ; aucun test ne dépend du jour où il tourne. Faux client, aucune base.

// Envoyé le lundi 16 novembre, valable jusqu'au 16 décembre : l'application a posé la relance au jeudi 26 (dix jours).
const devis = (plus: Record<string, unknown> = {}) => ({
  id: "q1", sent_at: "2026-11-16T09:00:00Z", accept_until: "2026-12-16", next_action_on: "2026-11-26", outcome: "devis",
  accepted_at: null, accepted_version: null, sent_version: 1, signed_on_paper_on: null, last_viewed_at: null, ...plus,
});

test("la date posée à l'envoi de ce devis d'essai : le jeudi 26 novembre (dix jours)", () => {
  assert.equal(quoteNextAction("2026-11-16", "2026-12-16", "2026-11-16"), "2026-11-26");
});

test("consulté avant quatre jours : la relance avance à quatre jours après l'envoi ; après : au prochain jour ouvrable", () => {
  assert.equal(dateAvanceeParLaConsultation(devis(), "2026-11-17"), "2026-11-20", "vu le mardi 17 : vendredi 20");
  assert.equal(dateAvanceeParLaConsultation(devis(), "2026-11-23"), "2026-11-24", "vu le lundi 23 (plus de quatre jours) : demain, mardi 24");
  assert.equal(dateAvanceeParLaConsultation(devis(), "2026-11-25"), null, "vu la veille de la date : rien à avancer");
  assert.equal(dateAvanceeParLaConsultation(devis({ next_action_on: "2026-11-20" }), "2026-11-18"), null, "déjà avancée : rien de plus");
});

test("jamais un week-end, jamais dans le passé", () => {
  // Envoyé le mardi 17 : quatre jours tombent le samedi 21 → lundi 23 (la date de l'envoi : vendredi 27).
  const mardi = devis({ sent_at: "2026-11-17T09:00:00Z", next_action_on: quoteNextAction("2026-11-17", "2026-12-17", "2026-11-17") });
  assert.equal(mardi.next_action_on, "2026-11-27");
  assert.equal(dateAvanceeParLaConsultation(mardi, "2026-11-18"), "2026-11-23");
  // Vu un vendredi, plus de quatre jours après l'envoi : demain serait un samedi → lundi.
  assert.equal(dateAvanceeParLaConsultation(devis(), "2026-11-20"), "2026-11-23", "vu le vendredi 20 : lundi 23, jamais le samedi");
});

test("jamais touchée : date changée par le patron, après un écart (plus de date), devis signé, gagné ou perdu", () => {
  assert.equal(dateAvanceeParLaConsultation(devis({ next_action_on: "2026-12-01" }), "2026-11-17"), null, "le patron a posé le 1er décembre");
  assert.equal(dateAvanceeParLaConsultation(devis({ next_action_on: null }), "2026-11-17"), null, "« Ne pas relancer » a effacé la date");
  assert.equal(dateAvanceeParLaConsultation(devis({ accepted_at: "2026-11-17T08:00:00Z", accepted_version: 1 }), "2026-11-17"), null, "signé en ligne");
  assert.equal(dateAvanceeParLaConsultation(devis({ signed_on_paper_on: "2026-11-17" }), "2026-11-17"), null, "signé sur papier");
  for (const outcome of ["gagne", "perdu"]) assert.equal(dateAvanceeParLaConsultation(devis({ outcome }), "2026-11-17"), null, outcome);
  // Signé en v1, renvoyé en v2 qui attend sa signature : en attente, donc avancée.
  assert.equal(dateAvanceeParLaConsultation(devis({ accepted_at: "2026-11-10T08:00:00Z", accepted_version: 1, sent_version: 2 }), "2026-11-17"), "2026-11-20");
});

test("l'écriture à la consultation : seulement la date lue, jamais après une relance partie", async () => {
  const M = Date.parse("2026-11-17T10:00:00Z");
  const c = clientLot({ quotes: [devis()], follow_ups: [] });
  assert.equal(await avancerLaRelanceConsultee(c as never, "q1", M), "2026-11-20");
  assert.equal(c.tables.quotes[0].next_action_on, "2026-11-20");
  // Une seconde consultation : rien de plus.
  assert.equal(await avancerLaRelanceConsultee(c as never, "q1", M), null);
  // Une relance déjà partie : la date d'après la relance n'est pas celle de l'envoi, et la relance partie arrête tout.
  const partie = clientLot({ quotes: [devis()], follow_ups: [{ id: "f1", quote_id: "q1", status: "envoye" }] });
  assert.equal(await avancerLaRelanceConsultee(partie as never, "q1", M), null);
  assert.equal(partie.tables.quotes[0].next_action_on, "2026-11-26");
  // Le patron a changé la date entre la lecture et l'écriture : l'écriture vise la date lue, rien n'est écrasé.
  const change = clientLot({ quotes: [devis()], follow_ups: [] });
  const lire = change.from.bind(change);
  let n = 0;
  const entreDeux = { ...change, from: (t: string) => (t === "quotes" && n++ === 1 && (change.tables.quotes[0].next_action_on = "2026-12-01"), lire(t as never)) };
  assert.equal(await avancerLaRelanceConsultee(entreDeux as never, "q1", M), null);
  assert.equal(change.tables.quotes[0].next_action_on, "2026-12-01");
});

test("la page du devis dit pourquoi la date a avancé, seulement quand c'est une consultation", async () => {
  assert.equal(relanceAvanceeParLaConsultation(devis({ next_action_on: "2026-11-20", last_viewed_at: "2026-11-17T10:00:00Z" })), true);
  assert.equal(relanceAvanceeParLaConsultation(devis({ next_action_on: "2026-11-24", last_viewed_at: "2026-11-23T10:00:00Z" })), true);
  assert.equal(relanceAvanceeParLaConsultation(devis({ next_action_on: "2026-11-26", last_viewed_at: "2026-11-17T10:00:00Z" })), false, "la date de l'envoi");
  assert.equal(relanceAvanceeParLaConsultation(devis({ next_action_on: "2026-11-19", last_viewed_at: "2026-11-17T10:00:00Z" })), false, "plus tôt, posée par le patron");
  assert.equal(relanceAvanceeParLaConsultation(devis({ next_action_on: "2026-11-20", last_viewed_at: null })), false, "jamais ouvert");
  const { readFileSync } = await import("node:fs");
  const envoi = readFileSync("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/envoi.tsx", "utf8");
  // Dernier passage : la raison en gris sous la date (une seule phrase faisait trois lignes au téléphone).
  assert.match(envoi, /\{devis\.relanceAvancee && <span className="block text-second text-encre-2">Avancée parce que le client l&apos;a ouvert<\/span>\}/);
  // L'écriture se fait à la consultation de la page (pas au téléchargement du PDF), sans rien changer pour le client.
  const signaux = readFileSync("src/quotes/signals.ts", "utf8");
  assert.match(signaux, /if \(kind === "page"\) await avancerLaRelanceConsultee\(admin, found\.quote\.id\)\.catch\(/);
});
