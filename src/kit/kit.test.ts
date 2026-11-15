import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Plus } from "lucide-react";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { nomCourt } from "@/companies/nom-court";
import { Bouton, BoutonRond } from "./bouton";
import { Carte } from "./carte";
import { ProgressionChantier, RailEtapes } from "./etapes";
import { Ligne } from "./ligne";
import { OptionCase } from "./panneau";

// Pièces v4 (lot 1a, maquette D) : rendues sans navigateur, et quelques règles lues dans les fichiers du kit et de la coque.

const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const sources = (dir: string) => walk(dir).filter((p) => /\.tsx?$/.test(p) && !p.endsWith(".test.ts"));
const KIT = sources("kit");
// Écran Aujourd'hui (lot 2) : construit avec les pièces v4, mêmes règles que la coque (sa page garde son titre d'onglet).
const AUJOURDHUI = [...sources("app/(app)/(coque)/_aujourdhui"), "app/(app)/(coque)/page.tsx"];
const COQUE = [...sources("app/(app)/_coque"), ...sources("app/(app)/(coque)/chercher"), "app/(app)/(coque)/layout.tsx", "app/(app)/(plein-ecran)/layout.tsx", "brand/marque.tsx"];

test("nomCourt : le nom court s'il existe, sinon le métier trouvé dans le nom, sinon le nom", () => {
  assert.equal(nomCourt({ name: "FS Chauffage et Sanitaire" }), "Chauffage");
  assert.equal(nomCourt({ name: "FS Plâtrerie et Peinture" }), "Plâtrerie");
  assert.equal(nomCourt({ name: "MS Charpente et Couverture" }), "Charpente");
  assert.equal(nomCourt({ name: "APS Concept Carrelage" }), "Carrelage");
  assert.equal(nomCourt({ name: "Uniform" }), "Uniform");
  assert.equal(nomCourt({ name: "Uniform", short_name: "Menuiserie" }), "Menuiserie");
  assert.equal(nomCourt({ name: "Uniform", short_name: "  " }), "Uniform");
});

test("le kit v4 ne dépend jamais du kit v3 (le lot « ménage » supprimera src/components/ui d'un bloc)", () => {
  const found = KIT.filter((p) => /from\s+["']@\/components\/ui/.test(read(p)));
  assert.deepEqual(found, []);
});

test("kit et coque v4 : ni couleur en dur, ni variante dark:, ni texte sous 14 px", () => {
  const found: string[] = [];
  for (const p of [...KIT, ...COQUE, ...AUJOURDHUI]) {
    const code = read(p);
    if (/#[0-9a-fA-F]{6}\b|\b(rgb|hsl)a?\(/.test(code)) found.push(`${p} : couleur en dur`);
    if (/(^|[^A-Za-z0-9_-])dar[k]:/.test(code)) found.push(`${p} : dark:`);
    if (/text-(xs|micro|small)\b|text-\[1[0-3]px\]/.test(code)) found.push(`${p} : texte sous 14 px`);
  }
  assert.deepEqual(found, []);
});

test("boutons : 52 px, 48 px en compact, ronds de 48 ou 56 px, nom lu sur le rond", () => {
  assert.match(renderToStaticMarkup(createElement(Bouton, null, "Garder")), /min-h-13/);
  assert.match(renderToStaticMarkup(createElement(Bouton, { taille: "compacte" }, "Garder")), /min-h-12/);
  const rond = renderToStaticMarkup(createElement(BoutonRond, { icone: Plus, label: "Nouveau devis sur plans" }));
  assert.match(rond, /size-12/);
  assert.match(rond, /aria-label="Nouveau devis sur plans"/);
  assert.match(renderToStaticMarkup(createElement(BoutonRond, { icone: Plus, label: "Grand", grand: true })), /size-14/);
  // En cours : bloqué mais toujours focalisable (aria-disabled, jamais disabled : le focus ne tombe pas sur la page).
  const enCours = renderToStaticMarkup(createElement(Bouton, { enCours: true }, "Envoyer"));
  assert.doesNotMatch(enCours, /disabled=""/);
  assert.match(enCours, /aria-disabled="true"/);
  assert.match(enCours, /aria-busy="true"/);
  // Bouton d'envoi pendant l'envoi : il reste « submit » (sinon un formulaire d'un seul champ partirait à la touche Entrée) ; le
  // clic, y compris celui que le navigateur simule pour Entrée, est bloqué par preventDefault.
  const envoi = renderToStaticMarkup(createElement(Bouton, { type: "submit", enCours: true }, "Envoyer la lettre"));
  assert.match(envoi, /type="submit"/);
  assert.match(envoi, /aria-disabled="true"/);
  assert.doesNotMatch(read("kit/bouton.tsx"), /type=\{enCours \?/);
  assert.match(read("kit/bouton.tsx"), /if \(enCours\) event\.preventDefault\(\);/);
  // Un libellé long passe à la ligne au lieu de déborder de la pilule.
  assert.doesNotMatch(enCours, /whitespace-nowrap/);
});

test("ligne : le lien porte le titre, les ronds ✕ ✓ sont des boutons à part, jamais dans le lien", () => {
  const html = renderToStaticMarkup(
    createElement(Ligne, {
      titre: "Titre",
      sousTitre: "Ligne grise",
      href: "/projets",
      actions: { ecarter: { label: "Écarter Titre", onClick: () => {} }, garder: { label: "Garder Titre", onClick: () => {} } },
    }),
  );
  const lien = /<a [^>]*>([\s\S]*?)<\/a>/.exec(html);
  assert.ok(lien);
  assert.doesNotMatch(lien[1], /<button/);
  assert.match(html, /aria-label="Écarter Titre"/);
  assert.match(html, /aria-label="Garder Titre"/);
  assert.match(html, /aria-describedby="[^"]+"/);
  // Le lien couvre toute la ligne (after:inset-0), au-dessus de laquelle les ronds restent touchables (z-10).
  assert.match(lien[0], /after:inset-0/);
  assert.match(html, /relative z-10/);
});

test("carte « presse » : orangé sans ombre, lignes séparées d'un filet orangé", () => {
  const html = renderToStaticMarkup(createElement(Carte, { ton: "presse", titre: "À rendre demain", compteur: 3 } as ComponentProps<typeof Carte>, "x"));
  assert.match(html, /data-ton="presse"/);
  assert.match(html, /bg-presse-fond/);
  assert.doesNotMatch(html, /shadow-carte/);
  assert.match(html, /<h2[^>]*>[\s\S]*À rendre demain[\s\S]*3[\s\S]*<\/h2>/);
});

test("étapes : cinq étapes, nombre lu avec l'étape, étape choisie pressée ; progression avec l'étape en cours", () => {
  const rail = renderToStaticMarkup(createElement(RailEtapes, { nombres: [20, 10, 0, 1, 0], choisie: 1, onChoisir: () => {} }));
  assert.equal((rail.match(/<button/g) ?? []).length, 5);
  assert.equal((rail.match(/aria-pressed="true"/g) ?? []).length, 1);
  assert.match(rail, /Gardé<\/span><span class="sr-only">, 10<\/span>/);
  assert.match(rail, /Contacté<\/span><span class="sr-only">, aucun<\/span>/);
  const progression = renderToStaticMarkup(createElement(ProgressionChantier, { etape: 2 }));
  assert.equal((progression.match(/aria-current="step"/g) ?? []).length, 1);
  assert.equal((progression.match(/ : fait/g) ?? []).length, 2);
});

test("page des pièces : introuvable en production", () => {
  for (const page of ["app/(app)/(coque)/kit/page.tsx", "app/(app)/(plein-ecran)/kit-plein-ecran/page.tsx"]) {
    assert.match(read(page), /if \(process\.env\.NODE_ENV === "production"\) notFound\(\);/, page);
  }
  // Un vrai 404 (et non « page introuvable » servie en 200) : posé par le proxy avant tout rendu.
  assert.match(read("proxy.ts"), /process\.env\.NODE_ENV === "production" && DEV_ONLY\.test/);
});

test("la marque de la coque vient d'un seul endroit (src/brand/marque.tsx)", () => {
  const found = COQUE.filter((p) => p !== "brand/marque.tsx" && /Yzox/.test(read(p)));
  assert.deepEqual(found, []);
  assert.match(read("brand/marque.tsx"), /^export const NOM_APPLICATION = "Yzox Command";$/m);
});

test("espace client : ni pièce v4 ni Figtree (Figtree est chargée par la coque, jamais par la mise en page racine)", () => {
  const client = [...sources("app/devis"), ...sources("app/apercu")].filter((p) => !p.startsWith("app/devis/nouveau"));
  assert.deepEqual(client.filter((p) => /@\/kit\/|figtree/i.test(read(p))), []);
  assert.doesNotMatch(read("app/layout.tsx"), /import[^;]*(Figtree|@\/kit\/police)/);
  assert.match(read("app/(app)/layout.tsx"), /figtree\.variable/);
});

test("ligne décidée : les ronds laissent la place à l'état, la ligne reste en place, un second appui ne décide rien", () => {
  const actions = { ecarter: { label: "Écarter A", onClick: () => {} }, garder: { label: "Garder A", onClick: () => {} } };
  const avant = renderToStaticMarkup(createElement(Ligne, { titre: "A", href: "/x", actions }));
  // Avec des ronds, le titre tient sur deux lignes : on décide en lisant le nom.
  assert.match(avant, /line-clamp-2/);
  const garde = renderToStaticMarkup(createElement(Ligne, { titre: "A", href: "/x", actions, decision: "garde" }));
  assert.doesNotMatch(garde, /aria-label="(Écarter|Garder) A"/);
  assert.match(garde, /Gardé/);
  // L'état occupe la place des ronds (104 px), au-dessus du lien étendu.
  assert.match(garde, /relative z-10 flex h-12 w-26/);
  assert.match(renderToStaticMarkup(createElement(Ligne, { titre: "A", actions, decision: "ecarte" })), /opacity-60[\s\S]*Écarté/);
  assert.match(renderToStaticMarkup(createElement(Ligne, { titre: "A", actions, surTuile: true })), /bg-carte text-encre/);
  // « Plus tard » : pâli comme écarté, avec son propre mot ; un geste qui précise la décision se pose sous l'état.
  assert.match(renderToStaticMarkup(createElement(Ligne, { titre: "A", actions, decision: "plus_tard" })), /opacity-60[\s\S]*Plus tard/);
  const changer = renderToStaticMarkup(
    createElement(Ligne, { titre: "A", actions, decision: "garde", apresDecision: createElement("button", { type: "button" }, "Changer") }),
  );
  assert.match(changer, /relative z-10 flex w-26[^"]*flex-col[\s\S]*Gardé[\s\S]*Changer/);
});

test("panneau : une option à cocher est lue comme une case, cochée ou non", () => {
  const coche = renderToStaticMarkup(createElement(OptionCase, { icone: Plus, titre: "Chauffage", coche: true, onBasculer: () => {} }));
  assert.match(coche, /role="checkbox"/);
  assert.match(coche, /aria-checked="true"/);
  assert.match(renderToStaticMarkup(createElement(OptionCase, { icone: Plus, titre: "Chauffage", coche: false, onBasculer: () => {} })), /aria-checked="false"/);
});

test("avancement : signé = tout fait, arrêté = croix et libellé à l'étape atteinte, valeurs hors bornes ramenées", () => {
  const signe = renderToStaticMarkup(createElement(ProgressionChantier, { etape: 4 }));
  assert.equal((signe.match(/ : fait/g) ?? []).length, 5);
  assert.doesNotMatch(signe, /en cours/);
  const perdu = renderToStaticMarkup(createElement(ProgressionChantier, { etape: 2, arret: "Perdu" }));
  assert.match(perdu, /Perdu<span class="sr-only"> : arrêté ici/);
  assert.equal((perdu.match(/ : non atteint/g) ?? []).length, 2);
  const hors = renderToStaticMarkup(createElement(ProgressionChantier, { etape: 9, depuis: 12 }));
  assert.doesNotMatch(hors, /width:calc\(\(100% - 76px\) \* -/);
});

test("message de retour : règles écrites pour tous les écrans, adresse réelle, onFin si l'annulation échoue, anneau visible", () => {
  const code = read("kit/message.tsx");
  assert.match(code, /La décision s'écrit en base au moment du geste/);
  assert.match(code, /« Annuler » la défait par une action serveur/);
  assert.match(code, /onFin ne sert qu'à l'affichage/);
  // Adresse prise au moment de montrer() (pas dans l'effet du fournisseur, qui passe après ceux des pages).
  assert.match(code, /page: window\.location\.pathname/);
  assert.match(code, /suivre\?: boolean/);
  // L'annulation qui échoue : onFin appelé, puis le message le dit.
  assert.match(code, /if \(echec\) \{\s*\/\/[^\n]*\n\s*m\.onFin\?\.\(\);/);
  // Anneau de focus d'« Annuler » : couleur du fond de page sur la bande du message (16:1 et plus, voir le test des contrastes).
  assert.match(code, /outline-fond/);
});

test("plein écran : page d'erreur et attente en français, dans le style v4", () => {
  const erreur = read("app/(app)/(plein-ecran)/error.tsx");
  assert.match(erreur, /^"use client";/);
  assert.match(erreur, /Cet écran n&apos;a pas pu s&apos;afficher/);
  assert.match(erreur, /Réessayer/);
  assert.match(erreur, /from "@\/kit\/bouton"/);
  assert.match(read("app/(app)/(plein-ecran)/loading.tsx"), /Chargement…/);
});

test("barre d'actions : réserve mesurée (--barre-actions-h), 6rem seulement avant la mesure", () => {
  assert.match(read("kit/barre-actions.tsx"), /new ResizeObserver/);
  assert.match(read("app/globals.css"), /--barre-actions-reserve: var\(--barre-actions-h, 6rem\);/);
});

test("colonnes des étapes : largeur minimale par colonne et défilement plutôt qu'un rond coupé", () => {
  const code = read("kit/colonnes-etapes.tsx");
  assert.match(code, /minmax\(252px,1\.55fr\)/);
  assert.match(code, /overflow-x-auto/);
  assert.doesNotMatch(code, /overflow-hidden/);
});

