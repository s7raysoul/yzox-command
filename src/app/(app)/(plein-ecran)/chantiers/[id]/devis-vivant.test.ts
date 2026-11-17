import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { lienDuDevisVivant } from "./devis-vivant";
import { SaReponse } from "./sa-reponse";

// « C'est signé » devant les devis de l'entreprise (finitions du lot 8) : refusé seulement devant un devis encore vivant (ni
// perdu ni abandonné) ; le lien mène à ce devis-là, jamais au premier devis venu.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (devisHref: string | null) =>
  renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(
        PathParamsContext.Provider,
        { value: { id: "p1" } },
        createElement(MessagesProvider, null, createElement(SaReponse, { draftId: "d1", nom: "Charpente", jour: "2026-11-17", relance: null, outcome: "en_attente", note: null, montant: null, devisHref })),
      ),
    ),
  ).replace(/&#x27;/g, "'");

const PHRASE = "Un devis existe pour ce chantier : c'est sur le devis qu'on note « Signé ».";

test("devis tous perdus (ou abandonnés, notés perdus) : « C'est signé » est proposé, sans la ligne du devis", () => {
  const devis = [
    { id: "q-perdu", company_id: "c1", outcome: "perdu" },
    { id: "q-autre", company_id: "c2", outcome: "devis" },
  ];
  const href = lienDuDevisVivant(devis, "c1");
  assert.equal(href, null);
  const page = rendre(href);
  assert.ok(page.includes("data-cest-signe"));
  assert.ok(!page.includes(PHRASE));
  assert.ok(!page.includes("/chantiers/devis/"));
});

test("un devis perdu d'abord, puis un devis vivant : le lien mène au devis vivant, et « C'est signé » n'est pas proposé", () => {
  const devis = [
    { id: "q-perdu", company_id: "c1", outcome: "perdu" },
    { id: "q-vivant", company_id: "c1", outcome: "devis" },
  ];
  const href = lienDuDevisVivant(devis, "c1");
  assert.equal(href, "/chantiers/devis/q-vivant");
  const page = rendre(href);
  assert.ok(!page.includes("data-cest-signe"));
  assert.ok(page.includes(PHRASE));
  assert.match(page, /href="\/chantiers\/devis\/q-vivant"/);
  assert.doesNotMatch(page, /q-perdu/);
});

test("un devis vivant : à finir (sans résultat), envoyé, signé ; seulement ceux de l'entreprise", () => {
  assert.equal(lienDuDevisVivant([{ id: "q1", company_id: "c1", outcome: null }], "c1"), "/chantiers/devis/q1");
  assert.equal(lienDuDevisVivant([{ id: "q1", company_id: "c1", outcome: "gagne" }], "c1"), "/chantiers/devis/q1");
  assert.equal(lienDuDevisVivant([{ id: "q1", company_id: "c2", outcome: "devis" }], "c1"), null);
  assert.equal(lienDuDevisVivant([], "c1"), null);
});

test("la page du chantier et la page de la lettre passent ce lien à « Sa réponse »", () => {
  const laLettre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/la-lettre.tsx", "utf8");
  assert.match(laLettre, /devisHref=\{lienDuDevisVivant\(fiche\.devis, cid\)\}/);
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx", "utf8");
  assert.match(ecran, /<SaReponse[\s\S]*?devisHref=\{e\.suivi\.devisHref\}[\s\S]*?\/>/);
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/page.tsx", "utf8");
  assert.match(page, /lienDuDevisVivant\(data \?\? \[\], companyId\)/);
});
