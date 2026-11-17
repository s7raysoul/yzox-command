import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { lienPrevenirLeClient } from "@/quotes/prevenir-client";
import { CarteResultat } from "./resultat-offre";

// « Début des travaux » d'une offre gagnée, sur la carte « Le résultat » (le dernier manque de la nouvelle interface). Aucune
// écriture : les actions ne sont pas appelées.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const choix = [{ date: "2026-11-23", label: "Semaine prochaine (lundi 23 novembre)" }];
const rendre = (props: Partial<Parameters<typeof CarteResultat>[0]>) =>
  renderToString(
    createElement(
      AppRouterContext.Provider,
      { value: routeur as never },
      createElement(MessagesProvider, null, createElement(CarteResultat, { draftId: "o1", entreprise: "Charpente", resultat: { outcome: "gagne", montant: 85000, note: null }, ...props })),
    ),
  ).replace(/&#x27;/g, "'");

test("offre gagnée : « Début des travaux » sur « Le résultat », sous « Gagnée, CHF … HT », pour cette offre (sorte « envoi »)", () => {
  const page = rendre({ debut: { debut: null, prevenir: null, choix } });
  const gagnee = page.search(/Gagnée, CHF 85'000(\.00)? HT/);
  assert.ok(gagnee >= 0 && page.indexOf("Début des travaux") > gagnee);
  assert.match(page, /data-debut-travaux="envoi"/);
  assert.ok(page.includes(">Le fixer<"));
});

test("offre gagnée, date fixée : « Prévenir l'adjudicateur » (le destinataire de l'offre), « Effacer »", () => {
  const prevenir = lienPrevenirLeClient("marches@commune.ch", { titre: "Collège", debut: "2026-11-30", aujourdhui: "2026-11-17", entreprise: { name: "MS Charpente SA", signatory_name: null } });
  const page = rendre({ debut: { debut: "2026-11-30", prevenir, choix, qui: "adjudicateur" } });
  assert.ok(page.includes("30 novembre 2026"));
  assert.ok(page.includes('href="mailto:marches@commune.ch?'));
  assert.match(page, /Prévenir l'adjudicateur<\/a>/);
  assert.ok(!page.includes("Prévenir le client"));
  assert.ok(page.includes(">Effacer<"));
});

test("perdue, en attente, ou pas lue (offre jamais partie) : pas de carte « Début des travaux »", () => {
  assert.ok(!rendre({ resultat: { outcome: "perdu", montant: null, note: null }, debut: { debut: null, prevenir: null, choix } }).includes("data-debut-travaux"));
  assert.ok(!rendre({ resultat: { outcome: null, montant: null, note: null }, debut: { debut: null, prevenir: null, choix } }).includes("data-debut-travaux"));
  assert.ok(!rendre({ debut: null }).includes("data-debut-travaux"));
});

test("la page de l'offre lit le début d'une offre gagnée (lireDebutDeLEnvoi) et le passe à « Le résultat »", () => {
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/page.tsx", "utf8");
  assert.match(page, /debut: draft && draft\.outcome === "gagne" \? await lireDebutDeLEnvoi\(supabase, draft\.id, today\)/);
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/ecran-offre.tsx", "utf8");
  assert.match(ecran, /<CarteResultat [^\n]*debut=\{d\.debut\} \/>/);
});

test("à l'arrivée depuis les Délais : « Le résultat » est la première carte de la page, et « #debut-des-travaux » mène à la carte", () => {
  const page = rendre({ debut: { debut: "2026-11-30", prevenir: null, choix } });
  assert.match(page, /id="le-resultat"/);
  assert.match(page, /id="debut-des-travaux"[^>]*data-debut-travaux="envoi"/);
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/ecran-offre.tsx", "utf8");
  const corps = ecran.slice(ecran.indexOf('<div className="flex min-w-0 flex-col gap-3 px-3 pt-3 lg:mt-2">'));
  assert.match(corps, /^<div[^\n]*>\n(\s*\{\/\*[^\n]*\*\/\}\n)?\s*\{d\.resultat && d\.draftId && <CarteResultat /, "la première carte sous le titre");
  // Les Délais mènent à la page de l'offre (agenda/events.ts, le développeur).
  const evenements = readFileSync("src/agenda/events.ts", "utf8");
  assert.match(evenements, /d\.kind === "offre" \? `\/chantiers\/\$\{d\.project_id\}\/offre\/\$\{d\.company_id\}`/);
});
