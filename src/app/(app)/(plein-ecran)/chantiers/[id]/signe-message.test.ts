import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { SaReponse } from "./sa-reponse";
import { messageSigne, PLUS_DE_RELANCE_ECARTE } from "./signe-message";

// Vu au navigateur (finitions du lot 8) : « C'est signé » dit, au moment du geste, que la relance proposée est retirée (la base
// la retire dans la même écriture) ; un chantier écarté pour l'entreprise ne propose plus de date de relance (« Prévoir »).

test("C'est signé : la relance proposée retirée est dite", () => {
  const m = "C'est signé : le chantier passe à « Signé » pour FS Carrelage.";
  assert.equal(messageSigne(m, { relancesProposees: 1 }), `${m} La relance qui était proposée est retirée.`);
  assert.equal(messageSigne(m, { relancesProposees: 2 }), `${m} Les relances qui étaient proposées sont retirées.`);
});

test("C'est signé : sans relance proposée, ou montant corrigé, rien de plus", () => {
  assert.equal(messageSigne("C'est signé : le chantier passe à « Signé » pour FS Carrelage.", { relancesProposees: 0 }), "C'est signé : le chantier passe à « Signé » pour FS Carrelage.");
  assert.equal(messageSigne("Montant corrigé.", undefined), "Montant corrigé.");
  assert.equal(messageSigne(undefined, undefined), "C'est signé.");
});

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (ecarte: boolean, relance: string | null = null) =>
  renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(
        PathParamsContext.Provider,
        { value: { id: "p1" } },
        createElement(MessagesProvider, null, createElement(SaReponse, { draftId: "d1", nom: "Charpente", jour: "2026-11-17", relance, outcome: "en_attente", note: null, montant: null, ecarte })),
      ),
    ),
  ).replace(/&#x27;/g, "'");

test("chantier écarté pour l'entreprise : la phrase de la base, sans « Prévoir » ni « Changer » la date", () => {
  for (const relance of [null, "2026-11-20"]) {
    const page = rendre(true, relance);
    assert.ok(page.includes(PLUS_DE_RELANCE_ECARTE));
    assert.ok(!page.includes(">Prévoir<"));
    assert.ok(!page.includes("Relancer le"));
    assert.ok(!page.includes("Pas de relance prévue"));
    // « Sa réponse ? » reste : une réponse peut encore arriver.
    assert.ok(page.includes("Sa réponse ?"));
  }
  const garde = rendre(false);
  assert.ok(garde.includes("Pas de relance prévue") && garde.includes(">Prévoir<"));
  assert.ok(!garde.includes(PLUS_DE_RELANCE_ECARTE));
});

test("la page du chantier et la page de la lettre disent l'écart à « Sa réponse »", () => {
  const laLettre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/la-lettre.tsx", "utf8");
  assert.match(laLettre, /ecarte=\{ecarteParLeTri\(/);
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx", "utf8");
  assert.match(ecran, /<SaReponse[\s\S]*?ecarte=\{e\.suivi\.ecarte\}[\s\S]*?\/>/);
});
