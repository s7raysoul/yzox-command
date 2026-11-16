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
  assert.match(page, /redirect\(ouCompleter\(id, data as FicheCarte\)\)/);
});
