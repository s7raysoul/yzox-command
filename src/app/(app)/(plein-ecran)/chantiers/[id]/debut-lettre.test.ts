import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { PathParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { lienPrevenirLeClient } from "@/quotes/prevenir-client";
import { SaReponse } from "./sa-reponse";

// « Début des travaux » d'une lettre signée sans devis, dans « Sa réponse », sous « Signé, CHF … HT » (le dernier manque de la
// nouvelle interface). Aucune écriture : les actions ne sont pas appelées.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const choix = [{ date: "2026-11-23", label: "Semaine prochaine (lundi 23 novembre)" }];
const rendre = (props: Partial<Parameters<typeof SaReponse>[0]>) =>
  renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(
        PathParamsContext.Provider,
        { value: { id: "p1" } },
        createElement(MessagesProvider, null, createElement(SaReponse, { draftId: "d1", nom: "Charpente", jour: "2026-11-17", relance: null, outcome: "gagne", note: null, montant: 24500, ...props })),
      ),
    ),
  ).replace(/&#x27;/g, "'");

test("lettre signée : « Début des travaux » sous « Signé, CHF … HT », pour cette lettre (sorte « envoi »)", () => {
  const page = rendre({ debut: { debut: null, prevenir: null, choix } });
  const signe = page.search(/Signé, CHF 24'500(\.00)? HT/);
  const debut = page.indexOf("Début des travaux");
  assert.ok(signe >= 0 && debut > signe, "sous la phrase de la signature");
  assert.match(page, /data-debut-travaux="envoi"/);
  assert.ok(page.includes(">Le fixer<"));
});

test("lettre signée, date fixée : la date, « Prévenir l'architecte » à l'adresse de la lettre, « Effacer »", () => {
  const prevenir = lienPrevenirLeClient("architecte@exemple.ch", { titre: "Villa", debut: "2026-11-30", aujourdhui: "2026-11-17", entreprise: { name: "MS Charpente SA", signatory_name: null } });
  const page = rendre({ debut: { debut: "2026-11-30", prevenir, choix, qui: "architecte" } });
  assert.ok(page.includes("30 novembre 2026"));
  assert.ok(page.includes('href="mailto:architecte@exemple.ch?'));
  assert.match(page, /Prévenir l'architecte<\/a>/);
  assert.ok(page.includes(">Effacer<"));
});

test("pas signée, ou sans lecture : pas de carte « Début des travaux »", () => {
  for (const outcome of ["en_attente", "reponse", "visite", "perdu"]) assert.ok(!rendre({ outcome, montant: null, debut: { debut: null, prevenir: null, choix } }).includes("data-debut-travaux"), outcome);
  assert.ok(!rendre({ debut: null }).includes("data-debut-travaux"));
  assert.ok(!rendre({}).includes("data-debut-travaux"));
});

test("la page du chantier et la page de la lettre lisent le début de la lettre signée (lireDebutDeLEnvoi) et le passent à « Sa réponse »", () => {
  const chantier = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/page.tsx", "utf8");
  // Une seule règle, celle de l'écriture et des Délais (porteLeDebutDesTravaux : partie ou déposée, gagnée, pas un membre).
  assert.match(chantier, /b\.kind === "prise_de_contact" && porteLeDebutDesTravaux\(b\)/);
  assert.match(chantier, /<LaLettre [^\n]*debuts=\{debuts\} \/>/);
  const laLettre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/la-lettre.tsx", "utf8");
  assert.equal((laLettre.match(/debut=\{debut\}/g) ?? []).length, 2, "les deux « Sa réponse » de la carte");
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/page.tsx", "utf8");
  assert.match(page, /draft\.outcome === "gagne" \? await lireDebutDeLEnvoi\(supabase, draft\.id, today\)/);
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx", "utf8");
  assert.match(ecran, /debut=\{e\.suivi\.debut\}/);
});
