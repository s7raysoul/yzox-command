import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "@/documents/status";
import { bornesRelance, finDeFenetre, jourDeLaSemaine, relanceChoisie, relanceProposee } from "./relance";

// La relance avec une vraie date (lot 4) : dix jours, trois de plus pour la poste, la veille de la fin de l'enquête si elle
// tombe avant ; jamais avant demain ; une date choisie de demain à six mois.

const AUJ = "2026-11-16";
const enquete = (fin: string | null) => ({ kind: "enquete", offer_deadline: null, inquiry_end: fin });

test("la date proposée : dix jours par e-mail, treize par la poste, la veille de la fin de l'enquête si elle tombe avant", () => {
  assert.equal(relanceProposee("app", enquete(null), AUJ), "2026-11-26");
  assert.equal(relanceProposee("messagerie", enquete("2026-12-31"), AUJ), "2026-11-26");
  // Treize jours : le dimanche 29, donc le lundi 30.
  assert.equal(relanceProposee("courrier", enquete(null), AUJ), "2026-11-30");
  // Fin d'enquête le jeudi 20 : la veille, le mercredi 19, avant les dix jours.
  assert.equal(relanceProposee("app", enquete("2026-11-20"), AUJ), "2026-11-19");
  assert.equal(relanceProposee("courrier", enquete("2026-11-20"), AUJ), "2026-11-19");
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

test("jamais un samedi ni un dimanche : au vendredi d'avant quand la fin la borne, au lundi sinon ; jamais avant demain", () => {
  // Les jours (calendrier de Zurich) : le lundi 16 novembre 2026.
  assert.deepEqual(["2026-11-16", "2026-11-21", "2026-11-22", "2026-11-23"].map(jourDeLaSemaine), [1, 6, 0, 1]);
  // Le cas vu par le designer : enquête finie le lundi 23, la veille est le dimanche 22 → le vendredi 20.
  assert.equal(relanceProposee("app", enquete("2026-11-23"), AUJ), "2026-11-20");
  // Fin le dimanche 22 : la veille, samedi 21 → vendredi 20.
  assert.equal(relanceProposee("courrier", enquete("2026-11-22"), AUJ), "2026-11-20");
  // Sans fin qui borne : dix jours depuis le jeudi 19 → dimanche 29 → lundi 30 ; depuis le mercredi 18 → samedi 28 → lundi 30.
  assert.equal(relanceProposee("app", enquete(null), "2026-11-19"), "2026-11-30");
  assert.equal(relanceProposee("app", enquete("2027-01-31"), "2026-11-18"), "2026-11-30");
  // Appel d'offres : délai le lundi 23 à 11 h (Zurich) → la veille dimanche → vendredi 20.
  assert.equal(relanceProposee("app", { kind: "appel_offres", offer_deadline: "2026-11-23T10:00:00Z", inquiry_end: null }, AUJ), "2026-11-20");
  // Délai juste après minuit à Zurich (23 h UTC la veille) : le jour du délai est bien le lundi 23 à Zurich.
  assert.equal(relanceProposee("app", { kind: "appel_offres", offer_deadline: "2026-11-22T23:30:00Z", inquiry_end: null }, AUJ), "2026-11-20");
  // Jamais avant demain : vendredi 20, fin le lundi 23 → la veille dimanche, le vendredi serait aujourd'hui : demain samedi → lundi 23.
  assert.equal(relanceProposee("app", enquete("2026-11-23"), "2026-11-20"), "2026-11-23");
  // Envoi le vendredi 20, fin lointaine : dix jours → lundi 30, un jour de semaine, inchangé.
  assert.equal(relanceProposee("app", enquete(null), "2026-11-20"), "2026-11-30");
  // Une date choisie à la main reste libre, même un samedi.
  assert.deepEqual(relanceChoisie("2026-11-21", AUJ), { date: "2026-11-21" });
  // Sur six mois de jours d'envoi et de fins d'enquête : jamais un week-end, jamais avant demain.
  for (let i = 0; i < 180; i++) {
    const auj = addDays(AUJ, i);
    for (const fin of [null, addDays(auj, 1), addDays(auj, 2), addDays(auj, 3), addDays(auj, 6), addDays(auj, 9)]) {
      for (const via of ["app", "courrier", "telephone"] as const) {
        const d = relanceProposee(via, enquete(fin), auj);
        assert.ok(![0, 6].includes(jourDeLaSemaine(d)), `${via} ${auj} ${fin} → ${d}`);
        assert.ok(d > auj, `${via} ${auj} ${fin} → ${d}`);
      }
    }
  }
});
