import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Plus } from "lucide-react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { nomCourt } from "@/companies/nom-court";
import { Bouton, BoutonRond } from "./bouton";
import { Carte } from "./carte";
import { ProgressionChantier, RailEtapes } from "./etapes";
import { Ligne } from "./ligne";

// Pièces v4 (lot 1a, maquette D) : rendues sans navigateur, et quelques règles lues dans les fichiers du kit et de la coque.

const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const sources = (dir: string) => walk(dir).filter((p) => /\.tsx?$/.test(p) && !p.endsWith(".test.ts"));
const KIT = sources("kit");
const COQUE = [...sources("app/(app)/coque"), ...sources("app/(app)/chercher"), "brand/marque.tsx"];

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
  for (const p of [...KIT, ...COQUE]) {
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
  const enCours = renderToStaticMarkup(createElement(Bouton, { enCours: true }, "Envoyer"));
  assert.match(enCours, /disabled=""/);
  assert.match(enCours, /aria-busy="true"/);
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
  const html = renderToStaticMarkup(createElement(Carte, { ton: "presse", titre: "À rendre demain", compteur: 3, children: "x" }));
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
  assert.match(read("app/(app)/kit/page.tsx"), /if \(process\.env\.NODE_ENV === "production"\) notFound\(\);/);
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
