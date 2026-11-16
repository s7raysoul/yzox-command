import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Tables } from "@/lib/database.types";
import { CompanyForm } from "./company-form";
import { CHAMPS_DE_LA_CARTE, ficheSansLaCarte, parseCompany } from "./fiche-formulaire";

/** Le formulaire de la fiche tel que l'écran l'envoie : sans aucun champ de la carte. */
function formulaireDeLaFiche() {
  const f = new FormData();
  f.set("name", "Essai Plâtrerie");
  f.append("cantons", "VD");
  f.append("cfc_codes", "271");
  f.set("website", "https://exemple.invalid");
  f.set("is_active", "on");
  return f;
}

test("fiche enregistrée : les coordonnées de la carte ne sont pas écrites, même absentes du formulaire", () => {
  const lue = parseCompany(formulaireDeLaFiche());
  assert.notEqual(typeof lue, "string");
  const ecrite = ficheSansLaCarte(lue as Exclude<typeof lue, string>);
  for (const champ of CHAMPS_DE_LA_CARTE) assert.ok(!(champ in ecrite), `${champ} ne doit pas être écrit par la fiche`);
  // Le reste de la fiche, lui, part bien.
  assert.equal(ecrite.name, "Essai Plâtrerie");
  assert.equal(ecrite.website, "https://exemple.invalid");
  assert.deepEqual(ecrite.cantons, ["VD"]);
});

test("fiche enregistrée : même un formulaire qui enverrait des coordonnées ne les écrit pas", () => {
  const f = formulaireDeLaFiche();
  f.set("email", "ancienne@exemple.invalid");
  f.set("signatory_name", "Ancien signataire");
  const ecrite = ficheSansLaCarte(parseCompany(f) as Exclude<ReturnType<typeof parseCompany>, string>);
  assert.ok(!("email" in ecrite));
  assert.ok(!("signatory_name" in ecrite));
});

test("updateCompany n'écrit que la fiche sans la carte", () => {
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/actions.ts"), "utf8");
  const action = source.slice(source.indexOf("export async function updateCompany"), source.indexOf("export async function deleteCompany"));
  assert.match(action, /update\(\{ \.\.\.ficheSansLaCarte\(company\), \.\.\.position \}\)/);
});

test("le formulaire de la fiche n'envoie aucun champ de la carte ; celui de la création, si", () => {
  const fiche = { id: "x", name: "Essai", cfc_codes: [], cantons: ["VD"], project_sizes: [], communes: [], email: "a@exemple.invalid" } as unknown as Tables<"companies">;
  const page = renderToString(createElement(CompanyForm, { company: fiche, action: async () => ({}), submitLabel: "Enregistrer" }));
  for (const champ of CHAMPS_DE_LA_CARTE) assert.ok(!page.includes(`name="${champ}"`), `la fiche ne doit pas envoyer ${champ}`);
  const creation = renderToString(createElement(CompanyForm, { action: async () => ({}), submitLabel: "Ajouter" }));
  for (const champ of CHAMPS_DE_LA_CARTE) assert.ok(creation.includes(`name="${champ}"`), `la création demande ${champ}`);
});

test("après l'enregistrement de la fiche : retour sur la page de l'entreprise, qui le dit", async () => {
  const { adresseApresEnregistrement, messageApresEnregistrement } = await import("./fiche-formulaire");
  assert.equal(adresseApresEnregistrement("abc", null), "/entreprises/abc?enregistree=1");
  assert.equal(adresseApresEnregistrement("abc", { total: 0, lettres: [] }), "/entreprises/abc?enregistree=1");
  assert.equal(adresseApresEnregistrement("abc", { total: 3, lettres: [1, 2] }), "/entreprises/abc?reprises=3&lettres=2");
  assert.equal(adresseApresEnregistrement("abc", { error: "x", total: 0, lettres: [] }), "/entreprises/abc?reprises=erreur");
  assert.equal(messageApresEnregistrement({ enregistree: "1" }, null), "Fiche enregistrée.");
  assert.equal(messageApresEnregistrement({}, null), null);
  assert.equal(messageApresEnregistrement({ reprises: "3", lettres: "2" }, "Fiche enregistrée. 3 informations reprises dans 2 lettres en préparation."), "Fiche enregistrée. 3 informations reprises dans 2 lettres en préparation.");
});

test("« Annuler » sur la fiche d'une entreprise : jamais un lien vers la page déjà ouverte, un vrai retour à l'enregistré", () => {
  const fiche = { id: "abc", name: "Essai", cfc_codes: ["271"], cantons: ["VD"], project_sizes: [], communes: [] } as unknown as Tables<"companies">;
  const page = renderToString(createElement(CompanyForm, { company: fiche, action: async () => ({}), submitLabel: "Enregistrer la fiche" }));
  // Un bouton, inactif tant que rien n'a changé ; aucun lien « Annuler » (vers /entreprises/abc, il garderait la saisie).
  const bouton = page.match(/<button[^>]*data-annuler-fiche[^>]*>([^<]*)<\/button>/);
  assert.ok(bouton, "un bouton « Annuler les changements »");
  assert.equal(bouton[1], "Annuler les changements");
  assert.match(bouton[0], / disabled=""/);
  assert.match(bouton[0], /type="button"/);
  assert.doesNotMatch(page, /<a [^>]*>Annuler<\/a>/);
  // L'annulation remonte le formulaire avec une nouvelle clé : champs, cases, compteur des métiers, blocs et erreur repartent
  // de ce qui est enregistré.
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/company-form.tsx"), "utf8");
  assert.match(source, /<FormulaireFiche key=\{cle\} \{\.\.\.props\} annule=\{cle > 0\} onAnnuler=\{\(\) => setCle\(\(k\) => k \+ 1\)\} \/>/);
  // À la création, rien n'est encore enregistré : « Annuler » quitte vers la liste.
  const creation = renderToString(createElement(CompanyForm, { action: async () => ({}), submitLabel: "Ajouter" }));
  assert.match(creation, /<a [^>]*href="\/entreprises"[^>]*>Annuler<\/a>/);
});
