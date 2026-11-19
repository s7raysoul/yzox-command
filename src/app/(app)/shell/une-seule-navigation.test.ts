import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ATTENTE_MAX_MS, cibleDuLien, toucherIgnore, type EtatNavigation } from "./une-seule-navigation-regle";

// Une navigation, une seule requête : un deuxième toucher sur ce qui est déjà en route est ignoré, rien d'autre.

const base: EtatNavigation = { cible: "/chantiers", adresse: "/", depuisMs: 5_000, pageEnRoute: false, enRoute: null };

test("un toucher vers une autre page passe toujours", () => {
  assert.equal(toucherIgnore(base), false);
  assert.equal(toucherIgnore({ ...base, pageEnRoute: true }), false, "même si la page affichée arrive encore");
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/carte", depuisMs: 100 } }), false, "une autre page était en route : on en change");
});

test("le même lien touché de nouveau avant que sa page soit là : ignoré", () => {
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/chantiers", depuisMs: 300 } }), true);
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/chantiers", depuisMs: ATTENTE_MAX_MS - 1 } }), true);
  // Rien ne reste bloqué : passé ATTENTE_MAX_MS, le toucher repart.
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/chantiers", depuisMs: ATTENTE_MAX_MS } }), false);
});

test("l'onglet de la page affichée : ignoré tant qu'elle arrive, relu au toucher une fois arrivée", () => {
  const ici: EtatNavigation = { ...base, cible: "/chantiers", adresse: "/chantiers", depuisMs: 1_500 };
  assert.equal(toucherIgnore({ ...ici, pageEnRoute: true }), true, "squelette ou places grises à l'écran");
  assert.equal(toucherIgnore({ ...ici, pageEnRoute: false }), false, "page arrivée en entier : le toucher relit, comme avant");
  assert.equal(toucherIgnore({ ...ici, pageEnRoute: true, depuisMs: ATTENTE_MAX_MS }), false, "une page qui n'arrive jamais ne bloque pas le toucher");
});

test("« Réessayer » d'une page en échec (lien vers la même adresse) passe : rien n'y arrive plus", () => {
  assert.equal(toucherIgnore({ ...base, cible: "/chercher?q=gland", adresse: "/chercher?q=gland", depuisMs: 200, pageEnRoute: false }), false);
});

test("l'adresse d'un lien : chemin et recherche ; ni autre site, ni ancre de la page, ni nouvel onglet, ni téléchargement", () => {
  const ici = { origin: "https://app.example", pathname: "/chantiers", search: "?etape=garde" };
  assert.equal(cibleDuLien("/chantiers?etape=nouveau", ici), "/chantiers?etape=nouveau");
  assert.equal(cibleDuLien("/", ici), "/");
  assert.equal(cibleDuLien("/parametres#collecte", ici), "/parametres");
  assert.equal(cibleDuLien("https://app.example/carte", ici), "/carte");
  assert.equal(cibleDuLien("https://ailleurs.example/carte", ici), null);
  assert.equal(cibleDuLien("#contenu", ici), null);
  assert.equal(cibleDuLien("/api/devis/1/pdf", ici, { download: true }), null);
  assert.equal(cibleDuLien("/carte", ici, { target: "_blank" }), null);
  assert.equal(cibleDuLien("/carte", ici, { target: "_self" }), "/carte");
});

test("la règle est posée dans la mise en page de l'outil, et chaque bloc en route le dit", () => {
  const racine = join(process.cwd(), "src/app/(app)");
  const miseEnPage = readFileSync(join(racine, "layout.tsx"), "utf8");
  assert.ok(miseEnPage.includes("<UneSeuleNavigation />"), "UneSeuleNavigation dans (app)/layout.tsx");
  const bloc = readFileSync(join(racine, "(coque)/_aujourdhui/bloc.tsx"), "utf8");
  assert.ok(bloc.includes("data-bloc-en-route"), "la marque d'un bloc en route (Bloc)");
  const garde = readFileSync(join(racine, "shell/une-seule-navigation.tsx"), "utf8");
  assert.ok(garde.includes("[data-bloc-en-route]"), "la garde lit la marque des blocs");
  assert.ok(garde.includes('addEventListener("click", auToucher, true)'), "en capture, avant le lien de Next");
});
