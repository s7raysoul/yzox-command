import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Nouveautes } from "@/app/(app)/(coque)/_aujourdhui/nouveautes";
import { collecteAttendueLe, collecteEnPanne, derniereReussie, etatVuDeLaCollecte, phraseCollecteEnPanne, raisonDeLEchec } from "./collecte-vue";
import type { NombresDuMatin } from "./nombres-du-matin";

// B2 : une collecte en panne ne se lit plus comme une collecte en retard. Horloge fixée, aucune base.

const a = (iso: string) => Date.parse(iso);

test("l'heure prévue : 5 h UTC (6 h à Zurich en hiver, 7 h en été) plus une heure, chaque jour, week-end compris", () => {
  assert.equal(new Date(collecteAttendueLe("2026-11-18")).toISOString(), "2026-11-18T06:00:00.000Z");
  assert.equal(new Date(collecteAttendueLe("2027-06-20")).toISOString(), "2027-06-20T06:00:00.000Z");
});

test("en panne : aucune tâche du matin et l'heure passée, ou rien depuis avant hier ; avant l'heure, un simple retard", () => {
  // Mercredi 18 novembre, dernière collecte réussie hier matin.
  const hier = "2026-11-17T05:03:00Z";
  assert.equal(collecteEnPanne(hier, a("2026-11-18T05:30:00Z")), false, "6 h 30 à Zurich : l'heure n'est pas passée");
  assert.equal(collecteEnPanne(hier, a("2026-11-18T06:00:00Z")), true, "7 h à Zurich : passée");
  // La dernière le 6 novembre : en panne même à 1 h du matin (rien hier non plus).
  assert.equal(collecteEnPanne("2026-11-06T18:17:00Z", a("2026-11-18T00:30:00Z")), true);
  // Le week-end ne change rien : la tâche tourne aussi le samedi et le dimanche.
  assert.equal(collecteEnPanne("2026-11-21T05:02:00Z", a("2026-11-22T07:00:00Z")), true, "dimanche à 8 h, rien depuis samedi");
  assert.equal(collecteEnPanne("2026-11-21T05:02:00Z", a("2026-11-22T05:20:00Z")), false, "dimanche à 6 h 20 : pas encore l'heure");
  // Juste après minuit à Zurich (23 h 30 UTC la veille) : jamais « passée » à cause du jour UTC.
  assert.equal(collecteEnPanne("2026-11-17T05:03:00Z", a("2026-11-17T23:30:00Z")), false);
  // Aucune collecte réussie jamais : en panne passé l'heure.
  assert.equal(collecteEnPanne(null, a("2026-11-18T05:00:00Z")), false);
  assert.equal(collecteEnPanne(null, a("2026-11-18T08:00:00Z")), true);
});

test("l'état dit à l'accueil : la base, l'interrupteur, la panne ; une collecte faite, en cours ou en erreur reste telle quelle", () => {
  const vu = (etat: Parameters<typeof etatVuDeLaCollecte>[0], active = true) => etatVuDeLaCollecte(etat, { active, derniereReussie: "2026-11-06T18:17:00Z", maintenant: a("2026-11-18T09:00:00Z") });
  assert.equal(vu("pas_encore"), "en_panne");
  assert.equal(vu("pas_encore", false), "arretee", "arrêtée par le patron : dit autrement");
  assert.equal(vu("arretee"), "arretee");
  for (const e of ["faite", "en_cours", "en_erreur"] as const) assert.equal(vu(e), e);
  assert.equal(vu(null), null);
  assert.equal(etatVuDeLaCollecte("pas_encore", { active: true, derniereReussie: "2026-11-17T05:03:00Z", maintenant: a("2026-11-18T05:10:00Z") }), "pas_encore");
});

test("les mots : depuis quand, et où voir ; la collecte automatique seule manque quand une collecte à la main a réussi aujourd'hui", () => {
  const m = a("2026-11-18T09:00:00Z");
  assert.equal(phraseCollecteEnPanne("2026-11-06T18:17:00Z", m), "Aucune collecte depuis le 6 novembre : voyez Réglages.");
  assert.equal(phraseCollecteEnPanne("2026-11-01T05:00:00Z", m), "Aucune collecte depuis le 1er novembre : voyez Réglages.");
  assert.equal(phraseCollecteEnPanne("2026-11-18T08:00:00Z", m), "La collecte automatique de ce matin n'a pas eu lieu : voyez Réglages.");
  assert.equal(phraseCollecteEnPanne(null, m), "Aucune collecte n'a encore eu lieu : voyez Réglages.");
  assert.equal(derniereReussie("2026-11-06T05:00:00Z", "2026-11-06T18:17:00Z", null, "abîmé"), "2026-11-06T18:17:00Z");
  assert.equal(derniereReussie(null, undefined), null);
});

test("la raison d'un échec de ce matin, quand on l'a (une collecte par source d'aujourd'hui en erreur), courte", () => {
  const m = a("2026-11-18T09:00:00Z");
  assert.equal(raisonDeLEchec([{ status: "error", started_at: "2026-11-18T05:01:00Z", error: "Délai dépassé\n chez simap.ch" }], m), "Délai dépassé chez simap.ch");
  assert.equal(raisonDeLEchec([{ status: "error", started_at: "2026-11-17T05:01:00Z", error: "hier" }], m), null, "l'échec d'hier n'est pas celui de ce matin");
  assert.equal(raisonDeLEchec([{ status: "success", started_at: "2026-11-18T05:01:00Z", error: null }], m), null);
  assert.equal(raisonDeLEchec([{ status: "error", started_at: "2026-11-18T05:01:00Z", error: "x".repeat(300) }], m)!.length, 120);
});

const n = (plus: Partial<NombresDuMatin>): NombresDuMatin => ({
  jour: "2026-11-18", derniereCollecte: "2026-11-06T05:00:00Z", collecte: "pas_encore", depuis: null, nouveau: 1317, nouveauxDuMatin: 0,
  nouveauxDuMatinParNote: { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 }, nouveauxDuMatinSansNote: 0, nouveauxDuMatinForts: 0, finProche: 0, finProcheADecider: 0, ...plus,
});
const rendu = (nombres: NombresDuMatin, reglage?: { active: boolean; derniereReussie: string | null; raisonEchec: string | null }, maintenant = a("2026-11-18T09:00:00Z")) =>
  renderToStaticMarkup(createElement(Nouveautes, { nombres, reglage, maintenant }));

test("l'accueil : une collecte en panne se dit comme une alerte, avec le lien des Réglages ; jamais « pas encore eu lieu »", () => {
  const reglage = { active: true, derniereReussie: "2026-11-06T18:17:00Z", raisonEchec: null };
  const panne = rendu(n({}), reglage);
  assert.match(panne, /Aucune collecte depuis le 6 novembre : voyez Réglages\./);
  assert.match(panne, /href="\/parametres#collecte"/);
  assert.match(panne, /text-presse/, "le ton d'alerte d'un échec");
  assert.doesNotMatch(panne, /pas encore eu lieu|Dernière collecte/);
  // Arrêtée par le patron (sans tâche ce matin) : rien ici, la ligne du haut le dit.
  assert.equal(rendu(n({}), { ...reglage, active: false }), "");
  // Avant l'heure, avec une collecte hier : « pas encore eu lieu », comme avant.
  assert.match(rendu(n({ derniereCollecte: "2026-11-17T05:03:00Z" }), { ...reglage, derniereReussie: "2026-11-17T05:03:00Z" }, a("2026-11-18T05:10:00Z")), /pas encore eu lieu/);
  // Échec de ce matin : la raison quand on l'a.
  assert.match(rendu(n({ collecte: "en_erreur" }), { ...reglage, raisonEchec: "Délai dépassé chez simap.ch" }), /Pas de collecte ce matin : elle a échoué\. Cause : Délai dépassé chez simap\.ch\./);
  // Sans le réglage (lecture absente) : l'état de la base tel quel.
  assert.match(rendu(n({})), /pas encore eu lieu/);
});

test("interrupteur remis en marche après l'heure prévue : pas une panne ; la collecte reprendra demain matin, ou se lance à la main", async () => {
  const { COLLECTE_REPREND_DEMAIN, premierMatinApres } = await import("./collecte-vue");
  const vieille = "2026-11-06T18:17:00Z";
  const vu = (changeeLe: string | null, maintenant: string, active = true) => etatVuDeLaCollecte("pas_encore", { active, derniereReussie: vieille, maintenant: a(maintenant), changeeLe });
  // Arrêtée depuis des jours, remise en marche à 15 h (14 h UTC) : rien n'est en panne, elle reprend demain matin.
  assert.equal(vu("2026-11-18T14:00:00Z", "2026-11-18T16:00:00Z"), "reprend_demain");
  // Le lendemain, avant l'heure : pas encore ; après l'heure sans collecte : en panne.
  assert.equal(vu("2026-11-18T14:00:00Z", "2026-11-19T05:30:00Z"), "pas_encore");
  assert.equal(vu("2026-11-18T14:00:00Z", "2026-11-19T06:00:00Z"), "en_panne");
  // Remise en marche ce matin avant l'heure prévue (5 h 30 à Zurich) : la collecte de ce matin était attendue, la panne se dit.
  assert.equal(vu("2026-11-18T04:30:00Z", "2026-11-18T09:00:00Z"), "en_panne");
  // Juste après minuit à Zurich (23 h 30 UTC la veille) : la prochaine est ce matin même.
  assert.equal(new Date(premierMatinApres(a("2026-11-17T23:30:00Z"))).toISOString(), "2026-11-18T05:00:00.000Z");
  assert.equal(vu("2026-11-17T23:30:00Z", "2026-11-18T05:20:00Z"), "pas_encore");
  // Le dernier changement est un arrêt (l'interrupteur arrêté) : arrêtée, jamais « reprend demain ».
  assert.equal(vu("2026-11-18T14:00:00Z", "2026-11-18T16:00:00Z", false), "arretee");
  // Sans date de changement connue : la règle d'avant.
  assert.equal(vu(null, "2026-11-18T16:00:00Z"), "en_panne");
  // Les mots, sans l'alerte ni la date de la dernière collecte.
  const html = renderToStaticMarkup(createElement(Nouveautes, { nombres: n({}), reglage: { active: true, derniereReussie: vieille, raisonEchec: null, changeeLe: "2026-11-18T14:00:00Z" }, maintenant: a("2026-11-18T16:00:00Z") }));
  // Espaces insécables dans les guillemets : « ». » ne reste jamais seul en fin de phrase (dernier passage).
  assert.match(html, /La collecte a été remise en marche : elle reprendra demain matin\. Pour la lancer dès maintenant : Réglages, « Lancer la collecte »\./);
  assert.doesNotMatch(html, /Aucune collecte depuis|text-presse|Dernière collecte/);
  assert.ok(COLLECTE_REPREND_DEMAIN.includes("Lancer la collecte"));
  // Dernier passage : la phrase qui nomme Réglages y mène.
  const lien = /<a [^>]*>/.exec(html)?.[0] ?? "";
  assert.match(lien, /href="\/parametres#collecte"/);
  assert.match(lien, /text-encre-2/);
});
