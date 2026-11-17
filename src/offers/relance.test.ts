import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays } from "@/documents/status";
import { bornesRelance, dateEncorePrevue, finDeFenetre, jourDeLaSemaine, relanceChoisie, relanceDetaillee, relanceProposee } from "./relance";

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
  // Fin d'enquête demain : la veille serait aujourd'hui ; aucun jour ouvrable avant la fin, donc demain, le dernier jour utile.
  assert.equal(relanceProposee("app", enquete("2026-11-17"), AUJ), "2026-11-17");
  // Fin d'enquête passée (aujourd'hui) : dix jours.
  assert.equal(relanceProposee("app", enquete("2026-11-16"), AUJ), "2026-11-26");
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
  // Plus aucun jour ouvrable avant la fin : demain, même un samedi (vendredi 20, fin le lundi 23 ou le dimanche 22 → samedi 21).
  assert.deepEqual(relanceDetaillee("app", enquete("2026-11-23"), "2026-11-20"), { date: "2026-11-21", finLe: "2026-11-23" });
  assert.deepEqual(relanceDetaillee("app", enquete("2026-11-22"), "2026-11-20"), { date: "2026-11-21", finLe: "2026-11-22" });
  assert.deepEqual(relanceDetaillee("courrier", enquete("2026-11-21"), "2026-11-20"), { date: "2026-11-21", finLe: "2026-11-21" });
  // Samedi 21, fin le lundi 23 : dimanche 22.
  assert.deepEqual(relanceDetaillee("app", enquete("2026-11-23"), "2026-11-21"), { date: "2026-11-22", finLe: "2026-11-23" });
  // La fin borne la date : l'écran peut dire « l'enquête se termine le … » ; sans fin qui décide, rien.
  assert.deepEqual(relanceDetaillee("app", enquete("2026-11-23"), AUJ), { date: "2026-11-20", finLe: "2026-11-23" });
  assert.deepEqual(relanceDetaillee("app", enquete(null), AUJ), { date: "2026-11-26", finLe: null });
  // Jours fériés ignorés (dit au patron) : enquête finie le samedi 26 décembre, relance le vendredi 25.
  assert.equal(relanceProposee("app", enquete("2026-12-26"), "2026-12-15"), "2026-12-25");
  // Envoi le vendredi 20, fin lointaine : dix jours → lundi 30, un jour de semaine, inchangé.
  assert.equal(relanceProposee("app", enquete(null), "2026-11-20"), "2026-11-30");
  // Une date choisie à la main reste libre, même un samedi.
  assert.deepEqual(relanceChoisie("2026-11-21", AUJ), { date: "2026-11-21" });
  // Sur six mois de jours d'envoi et de fins d'enquête : jamais un week-end, jamais avant demain.
  for (let i = 0; i < 180; i++) {
    const auj = addDays(AUJ, i);
    for (const fin of [null, addDays(auj, 1), addDays(auj, 2), addDays(auj, 3), addDays(auj, 6), addDays(auj, 9)]) {
      for (const via of ["app", "courrier", "telephone"] as const) {
        const { date: d, finLe } = relanceDetaillee(via, enquete(fin), auj);
        // Un week-end seulement quand c'est demain et que la fin ne laisse aucun jour ouvrable avant elle.
        if ([0, 6].includes(jourDeLaSemaine(d))) assert.ok(d === addDays(auj, 1) && finLe !== null, `${via} ${auj} ${fin} → ${d}`);
        assert.ok(d > auj, `${via} ${auj} ${fin} → ${d}`);
        if (fin && fin > auj) assert.ok(d <= fin, `jamais après la fin : ${via} ${auj} ${fin} → ${d}`);
      }
    }
  }
});

test("une date déjà prévue ne compte que si elle est à partir de demain", () => {
  assert.equal(dateEncorePrevue("2026-11-17", AUJ), "2026-11-17");
  assert.equal(dateEncorePrevue("2026-11-16", AUJ), null);
  assert.equal(dateEncorePrevue("2026-11-01", AUJ), null);
  assert.equal(dateEncorePrevue(null, AUJ), null);
});

test("balayage du relecteur : jamais avant demain, jamais après la fin, jamais le jour de la fin quand il reste un jour avant", () => {
  // Le cas signalé : envoi le mercredi 11 novembre, fin le lundi 23 : les dix jours tombent le samedi 21 → vendredi 20.
  assert.deepEqual(relanceDetaillee("app", enquete("2026-11-23"), "2026-11-11"), { date: "2026-11-20", finLe: "2026-11-23" });
  const problemes: string[] = [];
  for (let a = 0; a < 60; a++) {
    const auj = addDays("2026-11-01", a);
    const demain = addDays(auj, 1);
    for (let f = -3; f < 20; f++) {
      const fin = addDays(auj, f);
      for (const via of ["app", "courrier", "telephone"] as const) {
        const { date, finLe } = relanceDetaillee(via, enquete(fin), auj);
        if (date < demain) problemes.push(`${via} ${auj} ${fin} → ${date} avant demain`);
        if (fin >= demain && date > fin) problemes.push(`${via} ${auj} ${fin} → ${date} après la fin`);
        if (fin > demain && date === fin) problemes.push(`${via} ${auj} ${fin} → ${date} le jour de la fin`);
        if (finLe && finLe !== fin) problemes.push(`${via} ${auj} ${fin} → finLe ${finLe}`);
      }
    }
  }
  assert.deepEqual(problemes, []);
});

test("balayage du relecteur (rel4, t4) : deux sortes, quatre façons de partir, 120 jours ; un week-end seulement quand rien d'ouvrable ne reste", () => {
  const pb: string[] = [];
  for (const kind of ["mise_a_l_enquete", "appel_offres"]) {
    for (let a = 0; a < 120; a++) {
      const auj = addDays("2026-11-01", a);
      const demain = addDays(auj, 1);
      for (let f = -3; f < 30; f++) {
        const fin = addDays(auj, f);
        const p = kind === "appel_offres" ? { kind, offer_deadline: `${fin}T10:00:00Z`, inquiry_end: null } : { kind, offer_deadline: null, inquiry_end: fin };
        for (const via of ["app", "messagerie", "courrier", "telephone"] as const) {
          const { date, finLe } = relanceDetaillee(via, p, auj);
          let ouvrable = false;
          for (let j = demain; j < fin; j = addDays(j, 1)) if (![0, 6].includes(jourDeLaSemaine(j))) ouvrable = true;
          const cas = `${kind} ${auj} ${fin} ${via} → ${date}`;
          if (date < demain) pb.push(`${cas} avant demain`);
          if (fin >= demain && date > fin) pb.push(`${cas} après la fin`);
          if (fin > demain && date === fin) pb.push(`${cas} le jour de la fin`);
          if ([0, 6].includes(jourDeLaSemaine(date)) && (fin < demain || ouvrable)) pb.push(`${cas} un week-end`);
          if (finLe && finLe !== fin) pb.push(`${cas} finLe ${finLe}`);
        }
      }
    }
  }
  assert.deepEqual(pb, []);
});

test("la fin de l'enquête chaque jour de la semaine (envoi le lundi 16 novembre) : la veille, ou le vendredi quand la veille tombe un week-end", () => {
  const fin = (inquiry_end: string) => relanceProposee("app", { kind: "enquete", offer_deadline: null, inquiry_end }, "2026-11-16");
  assert.deepEqual(
    ["2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24"].map((f) => [f, fin(f)]),
    [
      ["2026-11-18", "2026-11-17"], // fin un mercredi : mardi
      ["2026-11-19", "2026-11-18"], // jeudi : mercredi
      ["2026-11-20", "2026-11-19"], // vendredi : jeudi
      ["2026-11-21", "2026-11-20"], // samedi : vendredi (la veille)
      ["2026-11-22", "2026-11-20"], // dimanche : la veille est un samedi → vendredi
      ["2026-11-23", "2026-11-20"], // lundi : la veille est un dimanche → vendredi
      ["2026-11-24", "2026-11-23"], // mardi : lundi
    ],
  );
});
