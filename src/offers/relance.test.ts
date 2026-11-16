import assert from "node:assert/strict";
import { test } from "node:test";
import { bornesRelance, finDeFenetre, relanceChoisie, relanceProposee } from "./relance";

// La relance avec une vraie date (lot 4) : dix jours, trois de plus pour la poste, la veille de la fin de l'enquête si elle
// tombe avant ; jamais avant demain ; une date choisie de demain à six mois.

const AUJ = "2026-11-16";
const enquete = (fin: string | null) => ({ kind: "enquete", offer_deadline: null, inquiry_end: fin });

test("la date proposée : dix jours par e-mail, treize par la poste, la veille de la fin de l'enquête si elle tombe avant", () => {
  assert.equal(relanceProposee("app", enquete(null), AUJ), "2026-11-26");
  assert.equal(relanceProposee("messagerie", enquete("2026-12-31"), AUJ), "2026-11-26");
  assert.equal(relanceProposee("courrier", enquete(null), AUJ), "2026-11-29");
  // Fin d'enquête le 22 : la veille, le 21, avant les dix jours.
  assert.equal(relanceProposee("app", enquete("2026-11-22"), AUJ), "2026-11-21");
  assert.equal(relanceProposee("courrier", enquete("2026-11-22"), AUJ), "2026-11-21");
  // Fin d'enquête demain : la veille serait aujourd'hui, donc dix jours (jamais avant demain).
  assert.equal(relanceProposee("app", enquete("2026-11-17"), AUJ), "2026-11-26");
  // Appel d'offres : le jour du délai d'offre à Zurich.
  const ao = { kind: "appel_offres", offer_deadline: "2026-11-20T11:00:00Z", inquiry_end: null };
  assert.equal(finDeFenetre(ao), "2026-11-20");
  assert.equal(relanceProposee("app", ao, AUJ), "2026-11-19");
});

test("une date choisie : absente → la proposée ; sinon de demain à six mois", () => {
  assert.deepEqual(relanceChoisie(undefined, AUJ), { date: null });
  assert.deepEqual(relanceChoisie("", AUJ), { date: null });
  assert.deepEqual(relanceChoisie("2026-11-17", AUJ), { date: "2026-11-17" });
  assert.deepEqual(bornesRelance(AUJ), { min: "2026-11-17", max: "2027-05-15" });
  for (const v of ["2026-11-16", "2027-05-16", "16.11.2026", 42]) {
    assert.deepEqual(relanceChoisie(v, AUJ), { error: "Choisissez une date de relance entre demain et dans 180 jours." }, String(v));
  }
});
