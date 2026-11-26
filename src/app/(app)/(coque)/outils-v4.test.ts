import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { renvoiAncienneListe } from "@/lib/renvois";
import { sansCommentaires } from "@/outils-de-test/sans-commentaires";

// Lot 7a : Chercher, Délais, Carte et Statistiques sont construits avec les pièces v4 (src/kit), mêmes règles que la coque et
// Aujourd'hui (src/kit/kit.test.ts). Ce garde-fou est à part pour ne pas toucher au fichier commun du kit.

const ICI = fileURLToPath(new URL(".", import.meta.url));
// Lot « prix-achat » : la liste des prix d'achat, mêmes règles (sa fiche et ses factures : src/achats/prix-achat.test.ts).
const ECRANS = ["chercher", "agenda", "carte", "statistiques", "prix-achat"];
const sources = ECRANS.flatMap((dir) =>
  readdirSync(join(ICI, dir))
    .filter((f) => /\.(tsx?|css)$/.test(f) && !f.endsWith(".test.ts"))
    .map((f) => join(dir, f)),
);
const lire = (p: string) => readFileSync(join(ICI, p), "utf8");

test("les quatre écrans ne prennent rien de l'ancien kit (src/components/ui) ni de l'ancien en-tête de page", () => {
  const trouves = sources.filter((p) => /from\s+["']@\/components\/ui|from\s+["']\.\.\/page-header["']/.test(lire(p)));
  assert.deepEqual(trouves, []);
});

test("ni couleur en dur, ni variante sombre écrite à la main, ni texte sous 14 px", () => {
  const trouves: string[] = [];
  for (const p of sources) {
    const code = lire(p);
    if (/#[0-9a-fA-F]{6}\b|\b(rgb|hsl)a?\(/.test(code)) trouves.push(`${p} : couleur en dur`);
    if (/(^|[^A-Za-z0-9_-])dar[k]:/.test(code)) trouves.push(`${p} : variante sombre`);
    if (/text-(xs|micro|small)\b|text-\[1[0-3]px\]|font-size:\s*1[0-3]px/.test(code)) trouves.push(`${p} : texte sous 14 px`);
    // Les anciens jetons (--surface, --ink, --fg…) partiront avec le lot « ménage » : les écrans v4 n'en dépendent pas.
    if (/var\(--(surface|ink|fg|muted|faint|line|signal|accent)(-[a-z0-9]+)?\)/.test(code)) trouves.push(`${p} : ancien jeton`);
  }
  assert.deepEqual(trouves, []);
});

test("l'ancien langage ne revient pas à l'écran (liasses, sigles, trous, « à valider », mur et pierres)", () => {
  const trouves: string[] = [];
  for (const p of sources.filter((f) => !f.endsWith(".css"))) {
    const code = sansCommentaires(p, lire(p));
    for (const mot of [/[Ll]iasse/, /\bFS[CP]\b/, /\btrous?\b/, /[àÀ] valider/, /\bpierres?\b/, /\bassises?\b/, /Sceau/]) {
      if (mot.test(code)) trouves.push(`${p} : ${mot.source}`);
    }
  }
  assert.deepEqual(trouves, []);
});

test("Chercher : « Clients » juste après « Architectes » (la même ligne que l'écran du carnet des clients)", () => {
  const page = lire("chercher/page.tsx");
  const architectes = page.indexOf('href: "/architectes"');
  const clients = page.indexOf('{ href: "/clients", titre: "Clients", detail: "Vos clients et leurs devis", icone: Contact }');
  assert.ok(architectes > 0 && clients > architectes);
  assert.equal(page.slice(architectes, clients).split("href:").length, 2);
  // Une seule ligne « Clients » après la fusion, et un détail qui tient sur une ligne à 390 px (l'ancien était coupé).
  assert.equal(page.split('href: "/clients"').length, 2);
  assert.ok("Vos clients et leurs devis".length <= 30);
});

test("Chercher lit les étapes de tous les chantiers trouvés d'un coup (deux lectures en tout), jamais une par chantier", () => {
  const page = sansCommentaires("chercher/page.tsx", lire("chercher/page.tsx"));
  assert.doesNotMatch(page, /lireChantier\(/);
  assert.match(page, /lireChantiers\(supabase, projets,/);
});

test("les liens d'une commune mènent à sa liste dans Chantiers, avec son canton (recherche rapide, Chercher, Carte, ancienne adresse)", () => {
  const racine = fileURLToPath(new URL("../../../../", import.meta.url));
  const palette = sansCommentaires("p.tsx", readFileSync(join(racine, "src/app/(app)/shell/command-palette.tsx"), "utf8"));
  assert.match(palette, /return adresseCommune\(c\.commune, c\.canton\);/);
  assert.match(sansCommentaires("p.tsx", lire("chercher/page.tsx")), /adresseCommune\(c\.commune, c\.canton\)/);
  assert.match(sansCommentaires("p.tsx", lire("carte/carte-et-communes.tsx")), /adresseCommune\(nomCommune\(choisie\.label\), choisie\.key\.split\(":"\)\[0\], entreprise\)/);
  // /projets?commune=…&canton=… mène à la liste de la commune ; sans canton, à Chercher (src/lib/renvois.ts).
  assert.equal(renvoiAncienneListe({ commune: "Lancy", canton: "GE" }), "/chantiers?commune=Lancy&canton=GE");
  assert.equal(renvoiAncienneListe({ commune: "Lancy" }), "/chercher?q=Lancy");
  // La page Chantiers ne fait que passer la main à la liste de la commune (ajout le plus petit, fichier commune.tsx à part).
  const chantiers = lire("chantiers/page.tsx");
  assert.equal(chantiers.match(/communeDemandee\(/g)?.length, 1);
  assert.match(chantiers, /if \(communeVue\) \{[\s\S]{0,400}?return <ListeCommune supabase=\{supabase\} \{\.\.\.communeVue\}/);
  assert.equal(chantiers.match(/<ListeCommune /g)?.length, 1);
});

test("Carte : « Type d'avis » (plus « Sorte ») ; simap dit ce que c'est", () => {
  const carte = sansCommentaires("p.tsx", lire("carte/page.tsx"));
  assert.match(carte, /label: "Type d'avis"/);
  assert.doesNotMatch(carte, /label: "Sorte"/);
  assert.doesNotMatch(carte, /appels d'offres simap n'ont/);
});
