import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Nouveautes } from "@/app/(app)/(coque)/_aujourdhui/nouveautes";
import { sectionCollectePartielle } from "@/digest/build";
import { relativeDateTime } from "@/lib/format";
import { phraseCollectePartielle } from "@/today/collecte-vue";
import type { NombresDuMatin } from "@/today/nombres-du-matin";
import { groupSummary, sourceHealth } from "./etat-des-sources";
import { phraseDuPassagePartiel, sourcesPartiellesDuJour } from "./health";

// Une collecte partielle (lot « collecte-qui-deborde ») : enregistrée « success » avec sa phrase dans collector_runs.error. Le
// panneau Sources, l'accueil et le récapitulatif la disent « partielle » : jamais « tout va bien » sans nuance, jamais un échec.
// Module pur, aucune base.

const a = (iso: string) => Date.parse(iso);
const SOURCE = { authorized: true, ready: true };
const PARTIEL = "Collecte partielle : le service des communes ne répondait plus (12 communes à retrouver) ; la suite sera reprise à la prochaine collecte.";
// 24.11.2026, 6 h 04 à Zurich ; l'écran lu à 9 h.
const passage = (plus: Record<string, unknown> = {}) => ({ source: "vd_camac", status: "success", started_at: "2026-11-24T05:01:00Z", finished_at: "2026-11-24T05:04:00Z", error: null as string | null, ...plus });
const MAINTENANT = a("2026-11-24T08:00:00Z");
const JOUR = "2026-11-24";
/** « aujourd'hui à 6 h 04 », écrit comme l'écran l'écrit (relativeDateTime). */
const QUAND = relativeDateTime("2026-11-24T05:04:00Z", JOUR);

test("la phrase d'un passage partiel, sans « Collecte partielle : » ; aucun autre passage n'en a", () => {
  assert.equal(phraseDuPassagePartiel(passage({ error: PARTIEL })), "Le service des communes ne répondait plus (12 communes à retrouver) ; la suite sera reprise à la prochaine collecte.");
  assert.equal(phraseDuPassagePartiel(passage({ error: "Collecte partielle" })), "La suite sera reprise à la prochaine collecte.");
  assert.equal(phraseDuPassagePartiel(passage()), null);
  assert.equal(phraseDuPassagePartiel(passage({ status: "error", error: "HTTP 503 sur prestations.vd.ch" })), null);
  assert.equal(phraseDuPassagePartiel(passage({ status: "error", error: PARTIEL })), null, "un échec reste un échec");
});

test("panneau Sources : chaque état et ses mots", () => {
  const etat = (run: ReturnType<typeof passage> | undefined, arretee = false, maintenant = MAINTENANT) => sourceHealth(SOURCE, run, JOUR, arretee, maintenant);
  assert.deepEqual(etat(passage()), { state: "ok", label: `Collecté ${QUAND}`, at: "2026-11-24T05:04:00Z" });
  assert.deepEqual(etat(passage({ error: PARTIEL })), {
    state: "partielle",
    label: `Collecte partielle ${QUAND}`,
    at: "2026-11-24T05:04:00Z",
    detail: "Le service des communes ne répondait plus (12 communes à retrouver) ; la suite sera reprise à la prochaine collecte.",
  });
  assert.equal(etat(passage({ status: "error", error: "HTTP 503" })).state, "error");
  assert.equal(etat(passage({ status: "error", error: "HTTP 503" })).label, "Échec de la collecte");
  assert.equal(etat(passage({ status: "running", finished_at: null })).label, "Collecte en cours…");
  assert.deepEqual(etat(undefined), { state: "idle", label: "Jamais collectée" });
  assert.equal(sourceHealth({ authorized: false, ready: true }, passage(), JOUR).label, "Source désactivée");
  // Un passage partiel d'hier, lu après 8 h : « pas de collecte ce matin » d'abord (c'est ce qui compte ce jour-là).
  const hier = passage({ started_at: "2026-11-23T05:01:00Z", finished_at: "2026-11-23T05:04:00Z", error: PARTIEL });
  assert.equal(etat(hier).state, "old");
  assert.equal(etat(hier).label, "Pas de collecte ce matin");
  assert.equal(etat(hier, true).state, "arrete");
});

test("panneau Sources : le résumé d'un groupe partiel", () => {
  assert.equal(groupSummary("partielle", 2, 5, "2026-11-24T05:04:00Z", JOUR), `Collecte partielle pour 2 sources sur 5, la dernière ${QUAND} : la suite sera reprise à la prochaine collecte.`);
  assert.equal(groupSummary("ok", 5, 5, "2026-11-24T05:04:00Z", JOUR), `Collecte faite pour les 5 sources, la dernière ${QUAND}.`);
});

test("les sources partielles du jour : le dernier passage, commencé aujourd'hui à Zurich", () => {
  const derniers = [
    passage({ error: PARTIEL }),
    passage({ source: "ge_sitg" }),
    passage({ source: "fr_fo", status: "error", error: "HTTP 503" }),
    passage({ source: "simap", started_at: "2026-11-23T05:01:00Z", error: PARTIEL }),
  ];
  assert.deepEqual(sourcesPartiellesDuJour(derniers, MAINTENANT), ["vd_camac"]);
  assert.deepEqual(sourcesPartiellesDuJour([], MAINTENANT), []);
});

test("la phrase de l'accueil et du récapitulatif : les sources nommées, dans l'ordre des sources", () => {
  assert.equal(phraseCollectePartielle([]), null);
  assert.equal(phraseCollectePartielle(["vd_camac"]), "Collecte partielle pour Vaud : la suite sera reprise à la prochaine collecte.");
  assert.equal(phraseCollectePartielle(["fr_fo", "vd_camac", "simap"]), "Collecte partielle pour simap.ch, Vaud et Fribourg : la suite sera reprise à la prochaine collecte.");
});

const nombres = (plus: Partial<NombresDuMatin> = {}): NombresDuMatin => ({
  jour: JOUR, derniereCollecte: "2026-11-24T05:00:00Z", collecte: "faite", depuis: null, nouveau: 10, nouveauxDuMatin: 0,
  nouveauxDuMatinParNote: { "0": 0, "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 }, nouveauxDuMatinSansNote: 0, nouveauxDuMatinForts: 0, finProche: 0, finProcheADecider: 0, ...plus,
});
const rendu = (n: NombresDuMatin, partielles: string[]) =>
  renderToStaticMarkup(createElement(Nouveautes, { nombres: n, reglage: { active: true, derniereReussie: "2026-11-24T05:04:00Z", raisonEchec: null, partielles }, maintenant: MAINTENANT }));

test("l'accueil, collecte faite : un passage partiel se dit en gris sous les nouveautés, jamais comme un échec", () => {
  const sans = rendu(nombres(), ["vd_camac"]);
  assert.match(sans, /Aucun nouvel avis ce matin\./);
  assert.match(sans, /Collecte partielle pour Vaud : la suite sera reprise à la prochaine collecte\./);
  assert.match(sans, /href="\/parametres#collecte"/);
  assert.doesNotMatch(sans, /text-presse|échoué/, "ni le ton ni les mots d'un échec");
  const avec = rendu(nombres({ nouveauxDuMatin: 3, nouveauxDuMatinParNote: { "0": 0, "1": 0, "2": 1, "3": 2, "4": 0, "5": 0 } }), ["vd_camac"]);
  assert.match(avec, /Collecte partielle pour Vaud/);
  // Aucun passage partiel : comme avant.
  assert.doesNotMatch(rendu(nombres(), []), /partielle/);
});

test("le récapitulatif : une ligne « Collecte du matin » pour un passage partiel, rien sinon", () => {
  const lien = (p: string) => `https://exemple.invalid${p}`;
  assert.equal(sectionCollectePartielle([], lien), null);
  assert.deepEqual(sectionCollectePartielle(["vd_camac"], lien), {
    title: "Collecte du matin",
    groups: [{ lines: [{ text: "Collecte partielle pour Vaud : la suite sera reprise à la prochaine collecte.", href: "https://exemple.invalid/parametres#collecte" }] }],
  });
});
