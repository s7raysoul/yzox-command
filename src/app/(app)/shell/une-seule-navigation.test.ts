import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ATTENTE_LIEN_MS, ATTENTE_MAX_MS, ATTENTE_MEME_PAGE_MS, cibleDuLien, toucherIgnore, type EtatNavigation } from "./une-seule-navigation-regle";

// Une navigation, une seule requête : un deuxième toucher sur ce qui est déjà en route est ignoré, rien d'autre.

const base: EtatNavigation = { cible: "/chantiers", adresse: "/", depuisMs: 5_000, pageEnRoute: false, enRoute: null };

test("un toucher vers une autre page passe toujours", () => {
  assert.equal(toucherIgnore(base), false);
  assert.equal(toucherIgnore({ ...base, pageEnRoute: true }), false, "même si la page affichée arrive encore");
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/carte", depuisMs: 100 } }), false, "une autre page était en route : on en change");
});

test("le même lien touché de nouveau avant que sa page soit là : ignoré, un court moment seulement", () => {
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/chantiers", depuisMs: 300 } }), true);
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/chantiers", depuisMs: ATTENTE_LIEN_MS - 1 } }), true);
  // Rien ne reste bloqué : passé ATTENTE_LIEN_MS (un lien qui renvoie vers l'adresse déjà affichée, dont l'adresse ne change
  // jamais), le toucher repart.
  assert.equal(toucherIgnore({ ...base, enRoute: { cible: "/chantiers", depuisMs: ATTENTE_LIEN_MS } }), false);
  assert.ok(ATTENTE_LIEN_MS < ATTENTE_MAX_MS);
});

test("un lien vers l'adresse affichée n'est retenu qu'un court instant : le double toucher, pas la relecture voulue", () => {
  const ici: EtatNavigation = { ...base, cible: "/chantiers", adresse: "/chantiers", pageEnRoute: false };
  // Page arrivée, onglet retouché trois fois de suite : Next relit sans squelette, seul ce court instant retient les doubles.
  assert.equal(toucherIgnore({ ...ici, enRoute: null }), false, "le premier toucher relit la page");
  assert.equal(toucherIgnore({ ...ici, enRoute: { cible: "/chantiers", depuisMs: 300 } }), true);
  assert.equal(toucherIgnore({ ...ici, enRoute: { cible: "/chantiers", depuisMs: ATTENTE_MEME_PAGE_MS - 1 } }), true);
  assert.equal(toucherIgnore({ ...ici, enRoute: { cible: "/chantiers", depuisMs: ATTENTE_MEME_PAGE_MS } }), false, "passé ce délai, le toucher relit");
  assert.ok(ATTENTE_MEME_PAGE_MS < ATTENTE_LIEN_MS);
});

test("l'onglet de la page affichée : ignoré tant qu'elle arrive, relu au toucher une fois arrivée", () => {
  const ici: EtatNavigation = { ...base, cible: "/chantiers", adresse: "/chantiers", depuisMs: 1_500 };
  assert.equal(toucherIgnore({ ...ici, pageEnRoute: true }), true, "squelette ou places grises à l'écran");
  assert.equal(toucherIgnore({ ...ici, pageEnRoute: false }), false, "page arrivée en entier : le toucher relit, comme avant");
  assert.equal(toucherIgnore({ ...ici, pageEnRoute: true, depuisMs: ATTENTE_MAX_MS }), false, "une page qui n'arrive jamais ne bloque pas le toucher");
});

/** Le chemin de la garde pour un toucher : la décision, puis, s'il est passé, ce qu'elle note (comme une-seule-navigation.tsx). */
function toucher(etat: { adresse: string; depuisMs: number; pageEnRoute: boolean; enRoute: EtatNavigation["enRoute"] }, cible: string) {
  const ignore = toucherIgnore({ ...etat, cible });
  const enRoute = !ignore ? { cible, depuisMs: 0 } : etat.enRoute;
  return { ignore, enRoute };
}

test("« Réessayer » d'une page en échec (lien vers la même adresse) passe, et passe encore si la relecture échoue de nouveau", () => {
  const adresse = "/chercher?q=gland";
  // Premier essai : l'écran d'erreur est là, rien n'arrive.
  const premier = toucher({ adresse, depuisMs: 200, pageEnRoute: false, enRoute: null }, adresse);
  assert.equal(premier.ignore, false);
  // Un double toucher d'impatience, 300 ms plus tard : ignoré (la recherche est déjà repartie).
  assert.equal(toucher({ adresse, depuisMs: 500, pageEnRoute: false, enRoute: { cible: adresse, depuisMs: 300 } }, adresse).ignore, true);
  // La relecture échoue encore : le même écran d'erreur revient, identique. Second essai, deux secondes après le premier : il passe.
  const second = toucher({ adresse, depuisMs: 2_300, pageEnRoute: false, enRoute: { cible: adresse, depuisMs: ATTENTE_MEME_PAGE_MS } }, adresse);
  assert.equal(second.ignore, false);
  // Un troisième, deux secondes plus tard encore : il passe aussi. Rien ne reste bloqué.
  assert.equal(toucher({ adresse, depuisMs: 4_400, pageEnRoute: false, enRoute: { cible: adresse, depuisMs: ATTENTE_MEME_PAGE_MS + 100 } }, adresse).ignore, false);
});

test("le triple toucher sur l'onglet d'une page qui arrive : un seul part", () => {
  // Premier toucher depuis Aujourd'hui : il part, noté.
  const un = toucher({ adresse: "/", depuisMs: 5_000, pageEnRoute: false, enRoute: null }, "/chantiers");
  assert.equal(un.ignore, false);
  // Sans squelette déjà préchargé : l'adresse n'a pas encore changé, le deuxième toucher est ignoré.
  assert.equal(toucher({ adresse: "/", depuisMs: 5_400, pageEnRoute: false, enRoute: { cible: "/chantiers", depuisMs: 400 } }, "/chantiers").ignore, true);
  // Avec le squelette : l'adresse a changé, la page arrive ; le troisième toucher est ignoré.
  assert.equal(toucher({ adresse: "/chantiers", depuisMs: 900, pageEnRoute: true, enRoute: null }, "/chantiers").ignore, true);
});

test("l'adresse d'un lien de page : chemin et recherche ; ni autre site, ni ancre de la page, ni nouvel onglet, ni téléchargement", () => {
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

test("un fichier ou une route d'API n'est jamais regardé : un deuxième téléchargement passe toujours", () => {
  const ici = { origin: "https://app.example", pathname: "/chantiers/1/offre/2", search: "" };
  // Excel du bordereau, Word de la lettre et de l'offre, PDF du devis : sans attribut download, l'adresse ne change jamais.
  for (const href of ["/api/estimations/e1/xlsx", "/api/estimations/e1/bordereau", "/api/offres/d1/docx", "/api/devis/q1/pdf", "/api/devis/q1/pdf-signe", "/api/agenda.ics?token=x"]) {
    assert.equal(cibleDuLien(href, ici), null, href);
  }
  assert.equal(cibleDuLien("/manifest.webmanifest", ici), null);
  assert.equal(cibleDuLien("/apercu/devis/q1", ici), null, "aperçu du devis du client");
  assert.equal(cibleDuLien("/devis/accepter/jeton/pdf", ici), null, "fichier du lien du client");
  // Les pages de l'équipe restent regardées, /devis/nouveau compris.
  assert.equal(cibleDuLien("/devis/nouveau", ici), "/devis/nouveau");
  assert.equal(cibleDuLien("/chantiers/devis/q1", ici), "/chantiers/devis/q1");
});

test("la règle est posée dans la mise en page de l'outil, et chaque bloc en route le dit", () => {
  const racine = join(process.cwd(), "src/app/(app)");
  const miseEnPage = readFileSync(join(racine, "layout.tsx"), "utf8");
  assert.ok(miseEnPage.includes("<UneSeuleNavigation />"), "UneSeuleNavigation dans (app)/layout.tsx");
  const bloc = readFileSync(join(racine, "(coque)/_aujourdhui/bloc.tsx"), "utf8");
  assert.ok(bloc.includes("data-bloc-en-route"), "la marque d'un bloc en route (Bloc)");
  const garde = readFileSync(join(racine, "shell/une-seule-navigation.tsx"), "utf8");
  assert.ok(garde.includes("[data-bloc-en-route]"), "la garde lit la marque des blocs");
  assert.ok(garde.includes('document.addEventListener("click", decider, true)'), "la décision en capture, avant le lien de Next");
  // Le lien n'est noté qu'au bout du chemin du clic : un « Quitter la page ? » refusé (stopPropagation en capture) ne l'y
  // laisse pas arriver, et le même lien répond aussitôt qu'on le retouche.
  assert.ok(garde.includes('window.addEventListener("click", noter)'), "la note sur window, sans capture");
  assert.ok(!/addEventListener\("click", noter, true\)/.test(garde));
  for (const page of ["(plein-ecran)/chantiers/devis/[quoteId]/ecran-devis.tsx", "_offre/prix-gardes.ts"]) {
    const texte = readFileSync(join(racine, page), "utf8");
    assert.ok(/e\.preventDefault\(\);\s*e\.stopPropagation\(\);/.test(texte), `${page} : un départ refusé arrête le clic en route`);
  }
});
