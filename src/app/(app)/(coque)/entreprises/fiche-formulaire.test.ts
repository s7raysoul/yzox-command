import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { Tables } from "@/lib/database.types";
import { CompanyForm } from "./company-form";
import { CHAMPS_DE_LA_CARTE, LOCALITE_A_L_OUVERTURE, ficheAEcrire, ficheSansLaCarte, parseCompany } from "./fiche-formulaire";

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
  assert.match(action, /const \{ colonnes, localiteChangee \} = ficheAEcrire\(company, formData\);/);
  assert.match(action, /update\(\{ \.\.\.colonnes, \.\.\.position \}\)/);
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

test("bloc administratif (#administratif) : la carte en tête, avec tout ce qu'elle porte et ce qui y manque", () => {
  const fiche = { id: "abc", name: "Essai", cfc_codes: [], cantons: ["VD"], project_sizes: [], communes: [] } as unknown as Tables<"companies">;
  const rendu = (manque: string | null) =>
    renderToString(createElement(CompanyForm, { company: fiche, action: async () => ({}), submitLabel: "Enregistrer", carteHref: "/carte-entreprise/abc", carteManque: manque })).replace(/&#x27;/g, "'");
  const bloc = (page: string) => page.slice(page.indexOf('id="administratif"'), page.indexOf('id="reglages-devis"'));
  const avecManque = bloc(rendu("l'adresse et le téléphone"));
  const lien = avecManque.match(/<a [^>]*data-vers-carte[^>]*>/)?.[0] ?? "";
  assert.match(lien, /href="\/carte-entreprise\/abc"/);
  assert.ok(avecManque.includes("Il manque l'adresse et le téléphone."));
  // Le téléphone et l'e-mail sont dits avec la raison sociale, l'adresse et qui signe.
  assert.ok(bloc(rendu(null)).includes("La raison sociale, l'adresse, le téléphone, l'e-mail et qui signe"));
  // Le lien vers la carte vient avant le premier champ du bloc.
  assert.ok(avecManque.indexOf("data-vers-carte") < avecManque.indexOf('name="uid_number"'));
});

test("« Qui peut faire quoi » : supprimer une entreprise est dit réservé aux administrateurs", () => {
  const page = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/equipe/page.tsx"), "utf8");
  assert.match(page, /supprime une entreprise/);
});

test("localité de base : une fiche ouverte avant que la carte la remplisse ne la remet jamais à vide", () => {
  // La fiche a été ouverte quand la localité était vide ; la carte l'a remplie depuis ; la fiche est enregistrée vide.
  const ancienne = formulaireDeLaFiche();
  ancienne.set("base_locality", "");
  ancienne.set(LOCALITE_A_L_OUVERTURE, "");
  const { colonnes, localiteChangee } = ficheAEcrire(parseCompany(ancienne) as Exclude<ReturnType<typeof parseCompany>, string>, ancienne);
  assert.equal(localiteChangee, false);
  assert.ok(!("base_locality" in colonnes));
});

test("localité de base : écrite quand ce formulaire l'a changée, même pour la vider exprès", () => {
  const changee = formulaireDeLaFiche();
  changee.set("base_locality", "Bulle");
  changee.set(LOCALITE_A_L_OUVERTURE, "Fribourg");
  const a = ficheAEcrire(parseCompany(changee) as Exclude<ReturnType<typeof parseCompany>, string>, changee);
  assert.equal(a.localiteChangee, true);
  assert.equal(a.colonnes.base_locality, "Bulle");
  const videe = formulaireDeLaFiche();
  videe.set("base_locality", "");
  videe.set(LOCALITE_A_L_OUVERTURE, "Fribourg");
  const b = ficheAEcrire(parseCompany(videe) as Exclude<ReturnType<typeof parseCompany>, string>, videe);
  assert.equal(b.localiteChangee, true);
  assert.equal(b.colonnes.base_locality, null);
  // Inchangée : pas écrite (la valeur enregistrée reste, quelle qu'elle soit devenue).
  const pareille = formulaireDeLaFiche();
  pareille.set("base_locality", "Fribourg");
  pareille.set(LOCALITE_A_L_OUVERTURE, "Fribourg");
  assert.ok(!("base_locality" in ficheAEcrire(parseCompany(pareille) as Exclude<ReturnType<typeof parseCompany>, string>, pareille).colonnes));
});

test("localité de base : un formulaire sans repère ne l'efface jamais", () => {
  const sansRepere = formulaireDeLaFiche();
  sansRepere.set("base_locality", "");
  const { colonnes } = ficheAEcrire(parseCompany(sansRepere) as Exclude<ReturnType<typeof parseCompany>, string>, sansRepere);
  assert.ok(!("base_locality" in colonnes));
});

test("le formulaire de la fiche porte la localité à l'ouverture comme repère", () => {
  const fiche = { id: "abc", name: "Essai", cfc_codes: [], cantons: ["VD"], project_sizes: [], communes: [], base_locality: "Bulle" } as unknown as Tables<"companies">;
  const page = renderToString(createElement(CompanyForm, { company: fiche, action: async () => ({}), submitLabel: "Enregistrer" }));
  assert.match(page, new RegExp(`<input type="hidden" name="${LOCALITE_A_L_OUVERTURE}" value="Bulle"/>`));
});
