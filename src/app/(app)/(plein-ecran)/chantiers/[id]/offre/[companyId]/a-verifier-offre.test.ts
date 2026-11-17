import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// L'écran de l'offre montre ce que l'ancien éditeur montrait encore : les notes de l'analyse (« À vérifier ») et ce que le Word
// laisserait vide dans les renseignements du soumissionnaire. Les phrases et le rendu sont testés dans src/lettres/a-verifier
// et src/offers/bidder ; ici, le branchement.
const DOSSIER = "src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]";
const ecran = readFileSync(`${DOSSIER}/ecran-offre.tsx`, "utf8");
const page = readFileSync(`${DOSSIER}/page.tsx`, "utf8");

test("offre : « À vérifier » avec les notes encore vraies, là où l'on relit avant de déposer", () => {
  assert.match(page, /aVerifier: contenu\s*\?\s*notesEncoreVraies\(\[\.\.\.contenu\.internal_notes, \.\.\.contenu\.missing_info\]/);
  assert.match(ecran, /<AVerifier\s+notes=\{d\.aVerifier\}\s+carte=\{\{ href: avecRetour\(`\/carte-entreprise\/\$\{d\.companyId\}`/);
});

test("offre : les renseignements du soumissionnaire qui manquent, et la fiche pour ce que la carte n'a pas", () => {
  assert.match(page, /soumissionnaire: manquesDuSoumissionnaire\(company\)/);
  assert.match(ecran, /<RenseignementsDuSoumissionnaire d=\{d\} \/>/);
  // Petites gênes (6) : un seul geste, « Compléter la fiche de … », par /entreprises/<id>/completer (la carte s'il lui manque
  // quelque chose, sinon le bloc administratif), avec le retour vers l'offre.
  assert.match(ecran, /avecRetour\(ficheHref\(d\.companyId\), retour\)/);
});
