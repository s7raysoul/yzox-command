import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { RELANCE_PRETE, SaReponse } from "./sa-reponse";

// Petites gênes (3), vu au navigateur : une lettre partie disait « Pas de relance prévue » juste au-dessus de « La relance
// proposée ». Les deux ne se contredisent plus.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (relance: string | null, relancePrete: boolean) =>
  renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(
        PathParamsContext.Provider,
        { value: { id: "p1" } },
        createElement(
          MessagesProvider,
          null,
          createElement(SaReponse, { draftId: "d1", nom: "Charpente", jour: "2026-11-17", relance, outcome: "en_attente", note: null, montant: null, relancePrete }),
        ),
      ),
    ),
  ).replace(/&#x27;/g, "'");

test("une relance proposée dessous : la ligne de la date le dit, sans « Pas de relance prévue » ni « Prévoir »", () => {
  const prete = rendre(null, true);
  assert.ok(prete.includes(RELANCE_PRETE));
  assert.ok(!prete.includes("Pas de relance prévue"));
  assert.ok(!prete.includes(">Prévoir<"));
  assert.ok(prete.includes("Sa réponse ?"));
  // Une date déjà prévue : elle se dit et se change comme avant.
  const datee = rendre("2026-11-20", true);
  assert.ok(datee.includes("Relancer le vendredi 20 novembre") && datee.includes(">Changer<"));
  assert.ok(!datee.includes(RELANCE_PRETE));
  // Aucune relance proposée : rien ne change.
  const sans = rendre(null, false);
  assert.ok(sans.includes("Pas de relance prévue") && sans.includes(">Prévoir<"));
  assert.ok(!sans.includes(RELANCE_PRETE));
});

test("l'écran de la lettre dit à « Sa réponse » qu'une relance est proposée ou en cours d'envoi", () => {
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx", "utf8");
  assert.match(ecran, /<SaReponse[\s\S]*?relancePrete=\{Boolean\(d\.relance \|\| d\.relanceSuspens\)\}[\s\S]*?\/>/);
});
