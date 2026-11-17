import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ficheHref } from "@/offers/readiness";
import { ouCompleter } from "./ou-completer";

const ID = "5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e";
const complete = {
  name: "FS Carrelage",
  legal_name: "FS Carrelage Sàrl",
  address: "Rue du Lac 1, 1700 Fribourg",
  base_locality: "Fribourg",
  phone: "026 000 00 00",
  email: "info@exemple.invalid",
  signatory_name: "Marie Dubois",
  signatory_role: "Gérante",
};

test("compléter la fiche : un manque de la carte (téléphone, e-mail, adresse, raison sociale, qui signe) mène à la carte", () => {
  for (const champ of ["phone", "email", "address", "legal_name", "signatory_name", "signatory_role"] as const) {
    assert.equal(ouCompleter(ID, { ...complete, [champ]: null }), `/carte-entreprise/${ID}`, champ);
  }
});

test("compléter la fiche : la carte complète, le reste (IDE, assurance…) se saisit au bloc administratif", () => {
  assert.equal(ouCompleter(ID, complete), `/entreprises/${ID}#administratif`);
  assert.equal(ouCompleter(ID, null), `/entreprises/${ID}`);
});

test("les liens « Compléter la fiche » des lettres et offres et des chantiers passent par /completer", () => {
  assert.equal(ficheHref(ID), `/entreprises/${ID}/completer`);
  const listes = readFileSync("src/app/(app)/(coque)/chantiers/listes.tsx", "utf8");
  assert.match(listes, /fiches\[id\] \?\? `\/entreprises\/\$\{id\}\/completer`/);
  const page = readFileSync("src/app/(app)/(plein-ecran)/entreprises/[id]/completer/page.tsx", "utf8");
  assert.match(page, /redirect\(avecLeRetour\(ouCompleter\(id, data as FicheCarte\), recherche\.retour\)\)/);
});

test("petites gênes (6) : le retour reçu suit jusqu'à l'écran ouvert, avant l'ancre ; un retour douteux est ignoré", async () => {
  const { avecLeRetour } = await import("./ou-completer");
  const offre = "/chantiers/p1/offre/c1";
  assert.equal(avecLeRetour(`/carte-entreprise/${ID}`, offre), `/carte-entreprise/${ID}?retour=%2Fchantiers%2Fp1%2Foffre%2Fc1`);
  assert.equal(avecLeRetour(`/entreprises/${ID}#administratif`, offre), `/entreprises/${ID}?retour=%2Fchantiers%2Fp1%2Foffre%2Fc1#administratif`);
  assert.equal(avecLeRetour(`/entreprises/${ID}#administratif`, undefined), `/entreprises/${ID}#administratif`);
  assert.equal(avecLeRetour(`/carte-entreprise/${ID}`, "https://exemple.ch"), `/carte-entreprise/${ID}`);
  // L'écran de l'offre : un seul geste, « Compléter la fiche de … » par /completer ; « La carte de … » n'est plus à côté.
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/ecran-offre.tsx", "utf8");
  const bloc = ecran.slice(ecran.indexOf("function RenseignementsDuSoumissionnaire"), ecran.indexOf("function AutresTextes"));
  assert.match(bloc, /href=\{avecRetour\(ficheHref\(d\.companyId\), retour\)\}[\s\S]*?Compléter la fiche \$\{deNom\(d\.entreprise\.court\)\}/);
  assert.doesNotMatch(bloc, /Compléter la carte/);
  assert.match(ecran, /\{!texteSoumissionnaire\(d\.soumissionnaire, deNom\(d\.entreprise\.court\)\) && \(\s*<Link[\s\S]*?La carte \$\{deNom\(d\.entreprise\.court\)\}/);
});
