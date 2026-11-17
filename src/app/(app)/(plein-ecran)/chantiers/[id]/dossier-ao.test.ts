import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { entreprisesPourLeChiffrage } from "./chiffrage-pour";
import { DossierAppelOffres, phraseDossier } from "./dossier-ao";

// Le dossier d'appel d'offres sur la page du chantier (lot 8, point 5) : rien n'est déposé ni lu dans ces tests.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };

test("aide au chiffrage : les entreprises gardées d'abord, puis les concernées actives ; sinon toutes les actives", () => {
  const toutes = [
    { id: "a", is_active: true },
    { id: "b", is_active: true },
    { id: "c", is_active: false },
  ];
  assert.deepEqual(entreprisesPourLeChiffrage(["b"], [{ id: "a", active: true }, { id: "b", active: true }, { id: "c", active: false }], toutes), ["b", "a"]);
  assert.deepEqual(entreprisesPourLeChiffrage([], [], toutes), ["a", "b"]);
  // Une entreprise inactive n'est jamais proposée, même gardée.
  assert.deepEqual(entreprisesPourLeChiffrage(["c"], [], toutes), ["a", "b"]);
});

test("dossier d'appel d'offres : la phrase dit où il en est", () => {
  assert.match(phraseDossier(null, "2026-11-17"), /Pas encore déposé/);
  assert.match(phraseDossier({ status: "running", updated_at: "2026-11-17T08:00:00Z", error: null, extraction: null, files: null }, "2026-11-17"), /en cours/);
  assert.match(phraseDossier({ status: "error", updated_at: "2026-11-17T08:00:00Z", error: "Fichier illisible", extraction: null, files: null }, "2026-11-17"), /Fichier illisible/);
});

test("dossier d'appel d'offres : le dépôt sur place et le choix de l'entreprise, sans l'ancienne fiche", () => {
  const page = renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(DossierAppelOffres, {
        projectId: "p1",
        dossier: null,
        jour: "2026-11-17",
        entreprises: ["a", "b"],
        noms: new Map([
          ["a", "Charpente"],
          ["b", "Plâtrerie"],
        ]),
        lienOffre: (c: string) => `/chantiers/p1/offre/${c}`,
      }),
    ),
  ).replace(/&#x27;/g, "'");
  assert.ok(page.includes("Le dossier d'appel d'offres"));
  assert.ok(page.includes("L'aide au chiffrage, pour quelle entreprise ?"));
  assert.match(page, /href="\/chantiers\/p1\/offre\/a"/);
  assert.match(page, /href="\/chantiers\/p1\/offre\/b"/);
  const chantier = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/page.tsx", "utf8");
  assert.ok(!chantier.includes("fiche=complete"));
  assert.match(chantier, /<DossierAppelOffres/);
});

test("aide au chiffrage, délai passé (plus de ligne du rail) : l'entreprise qui a son offre d'abord, puis les concernées, jamais cachées", () => {
  const toutes = [
    { id: "a", is_active: true },
    { id: "b", is_active: true },
    { id: "c", is_active: true },
  ];
  // Pas de ligne : la page passe l'offre existante en tête, puis les concernées de l'analyse (project_matches).
  const matches = [{ id: "c", active: true }, { id: "b", active: true }];
  assert.deepEqual(entreprisesPourLeChiffrage(["a"], matches, toutes), ["a", "c", "b"]);
});
