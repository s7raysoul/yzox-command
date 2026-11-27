import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Plus } from "lucide-react";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NOM_APPLICATION } from "@/brand/nom";
import { sansCommentaires } from "@/outils-de-test/sans-commentaires";
import { nomCourt } from "@/companies/nom-court";
import { Bouton, BoutonRond } from "./bouton";
import { Carte } from "./carte";
import { ProgressionChantier, RailEtapes } from "./etapes";
import { Ligne } from "./ligne";
import { LigneADecider } from "./ligne-a-decider";
import { OptionCase } from "./panneau";
import { LieuEntete } from "@/app/(app)/_lieu/lieu-entete";
import { nordSuisse } from "@/places/tuiles";
import { VueAerienne } from "./vue-aerienne";

// Pièces v4 (lot 1a, maquette D) : rendues sans navigateur, et quelques règles lues dans les fichiers du kit et de la coque.

const SRC = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(SRC, path), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
const sources = (dir: string) => walk(dir).filter((p) => /\.tsx?$/.test(p) && !p.endsWith(".test.ts"));
const KIT = sources("kit");
// Écran Aujourd'hui (lot 2) : construit avec les pièces v4, mêmes règles que la coque (sa page garde son titre d'onglet).
const AUJOURDHUI = [...sources("app/(app)/(coque)/_aujourdhui"), "app/(app)/(coque)/page.tsx"];
// Lot 3 : le module commun des décisions, la liste des chantiers par étape et la page d'un chantier, mêmes règles ; lot 8 :
// l'en-tête du lieu de la page d'un chantier (vue aérienne et parcelle).
const CHANTIERS = [
  ...sources("app/(app)/_decisions"),
  ...sources("app/(app)/_lieu"),
  ...sources("app/(app)/(coque)/chantiers"),
  ...sources("app/(app)/(plein-ecran)/chantiers"),
];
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
  for (const p of [...KIT, ...COQUE, ...AUJOURDHUI, ...CHANTIERS]) {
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

test("la marque vient d'un seul endroit : nom écrit une fois (src/brand/nom.ts), signe et nom de la coque par src/brand/marque.tsx", () => {
  assert.match(read("brand/nom.ts"), /^export const NOM_APPLICATION = "Erigo";$/m);
  assert.doesNotMatch(read("brand/marque.tsx"), /NOM_APPLICATION\s*=/);
  assert.match(read("brand/marque.tsx"), /from "\.\/nom"/);
  // La coque ne recopie ni le nom ni l'ancien : elle passe par Marque.
  assert.deepEqual(COQUE.filter((p) => p !== "brand/marque.tsx" && /Yzox|Erigo/.test(read(p))), []);
  // Le signe est un dessin vectoriel d'une couleur qui suit le thème (text-action), sans image ni tuile.
  assert.match(read("brand/marque.tsx"), /text-action/);
  assert.doesNotMatch(read("brand/marque.tsx"), /next\/image|\.png/);
});

// ——— Le nom de l'application dans tout le code (src/, public/, netlify/functions/) ———

const APP = fileURLToPath(new URL("../..", import.meta.url));
const TEXTES = /\.(tsx?|mts|cts|m?js|cjs|css|json|html|svg|webmanifest)$/;
const parcourir = (dir: string): string[] =>
  readdirSync(join(APP, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? parcourir(join(dir, e.name)) : [join(dir, e.name)]));
/** Fichiers de texte de l'application, tests exclus (ils vérifient justement les identifiants). Chemins depuis la racine. */
const FICHIERS_TEXTE = ["src", "public", "netlify/functions"]
  .flatMap(parcourir)
  .filter((p) => TEXTES.test(p) && !/\.test\.tsx?$/.test(p));


/**
 * « yzox » permis, et seulement là : des identifiants techniques dont dépendent des données existantes. Les renommer
 * déconnecterait, ferait perdre un réglage ou doublerait les événements des calendriers abonnés (lot 9, Erigo).
 */
const YZOX_PERMIS: { nom: string; fichier: string; textes: string[] }[] = [
  { nom: "cookies du réglage Affichage", fichier: "src/app/(app)/shell/affichage.ts", textes: ['"yzox-affichage"', '"yzox-soleil"'] },
  // Le nom du cookie du choix n'est écrit que dans choix.ts (garde-fous v3.5 n° 1) : ici, il est assemblé.
  { nom: "cookie et clé du choix d'entreprise", fichier: "src/companies/choix.ts", textes: [JSON.stringify(["yzox", "entreprise"].join("-")), '"yzox:entreprise"'] },
  { nom: "clé du retour au Tri", fichier: "src/app/(app)/(coque)/tri/return-check.tsx", textes: ['"yzox:tri-retour"'] },
  { nom: "domaine des identifiants d'événements du calendrier", fichier: "src/agenda/events.ts", textes: ['"yzox-command"'] },
];

/**
 * « Erigo » écrit en dur, permis provisoirement. À RETIRER QUAND L'ÉCRAN AUJOURD'HUI EST INTÉGRÉ : son titre d'onglet
 * (« Aujourd'hui — Erigo ») passera par NOM_APPLICATION. Le test échoue dès que l'exception ne sert plus, pour qu'on la retire.
 */
const ERIGO_EN_DUR_PROVISOIRE: string[] = [];

test("plus aucun « Yzox » dans le code, quelle que soit la casse, hors identifiants techniques nommés", () => {
  const trouves = FICHIERS_TEXTE.filter((p) => {
    let code = sansCommentaires(p, readFileSync(join(APP, p), "utf8"));
    for (const permis of YZOX_PERMIS.filter((x) => x.fichier === p)) for (const t of permis.textes) code = code.split(t).join("");
    return /yzox/i.test(code);
  });
  assert.deepEqual(trouves, []);
  // Chaque identifiant permis existe encore là où on le dit (sinon l'exception est à retirer).
  for (const permis of YZOX_PERMIS) for (const t of permis.textes) assert.ok(readFileSync(join(APP, permis.fichier), "utf8").includes(t), `${permis.nom} : ${t}`);
});

test("« Erigo » n'est écrit en dur que dans src/brand/nom.ts et public/sw.js (hors commentaires et tests)", () => {
  const ecrit = (p: string) => /erigo/i.test(sansCommentaires(p, readFileSync(join(APP, p), "utf8")));
  const trouves = FICHIERS_TEXTE.filter((p) => p !== "src/brand/nom.ts" && p !== "public/sw.js" && !ERIGO_EN_DUR_PROVISOIRE.includes(p) && ecrit(p));
  assert.deepEqual(trouves, []);
  for (const p of ERIGO_EN_DUR_PROVISOIRE) assert.ok(ecrit(p), `${p} n'écrit plus le nom en dur : retirer l'exception`);
});

test("public/sw.js recopie le nom de NOM_APPLICATION (titre par défaut des alertes)", () => {
  assert.ok(readFileSync(join(APP, "public/sw.js"), "utf8").includes(`data.title || ${JSON.stringify(NOM_APPLICATION)}`));
});

test("lecture sans commentaires : un commentaire est retiré, une chaîne ou un gabarit reste", () => {
  const code = sansCommentaires(
    "x.tsx",
    'const a = "https://a.ch"; // Yzox\n/* fin */ const b = "YZOX";\nconst c = `${a}/x // pas un commentaire`;\nconst r = /\\/\\//; const d = "yzox Command";\n/*\n Yzox sans étoile\n*/',
  );
  assert.match(code, /https:\/\/a\.ch/);
  assert.match(code, /"YZOX"/);
  assert.match(code, /pas un commentaire/);
  assert.match(code, /"yzox Command"/);
  assert.doesNotMatch(code, /\/\/ Yzox|fin|sans étoile/);
  assert.equal(sansCommentaires("x.css", "/* Yzox */ a{color:red}"), " a{color:red}");
  assert.equal(sansCommentaires("x.html", "<!-- Yzox --><p>Erigo</p>"), "<p>Erigo</p>");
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

test("ligne : l'entreprise passe à la ligne (jamais coupée), ✕ ✓ sous le texte sous 360 px, une action ronde seule", () => {
  const actions = { ecarter: { label: "Écarter A", onClick: () => {} }, garder: { label: "Garder A", onClick: () => {} } };
  const avec = renderToStaticMarkup(createElement(Ligne, { titre: "A", detail: "Charpente et Chauffage", actions }));
  assert.match(avec, /max-\[359px\]:flex-wrap/);
  assert.match(avec, /font-semibold text-encre \[overflow-wrap:anywhere\]">Charpente et Chauffage/);
  assert.doesNotMatch(avec, /truncate text-second font-semibold/);
  const entier = renderToStaticMarkup(createElement(Ligne, { titre: "A", sousTitre: "Un très long titre", sousTitreEntier: true }));
  assert.doesNotMatch(entier, /line-clamp-2|truncate text-second/);
  const ronde = renderToStaticMarkup(createElement(Ligne, { titre: "Devis", href: "/x", actionRonde: { icone: Plus, label: "Ne pas envoyer le devis", onClick: () => {} } }));
  assert.match(ronde, /relative z-10[^"]*"><button type="button" aria-label="Ne pas envoyer le devis"/);
});

test("ligne : un titre entier n'est jamais coupé ; « Aussi à faire » montre chaque chose à faire en entier", async () => {
  const titre = "Le devis de M. Rochat attend depuis un mois : gagné, perdu, ou le laisser ?";
  const entier = renderToStaticMarkup(createElement(Ligne, { titre, href: "/x", fleche: true, titreEntier: true }));
  assert.doesNotMatch(entier, /line-clamp|truncate/);
  assert.match(entier, /ou le laisser \?/);
  // Dernier passage : la question du rappel était coupée à « gagné, perdu,… » (deux lignes au plus).
  const { AussiAFaire } = await import("@/app/(app)/(coque)/_aujourdhui/cartes");
  const geste = {
    key: "rappel_devis:devis:x",
    kind: "rappel_devis",
    title: "Le devis de M. Rochat attend depuis un mois",
    shortLabel: "devis",
    detail: "Gagné, perdu, ou le laisser ?",
    amount: null,
    sortAmount: 0,
    due: null,
    late: false,
    eventAt: null,
    companies: [],
    primary: { label: "Ouvrir le devis", href: "/chantiers/devis/x" },
    secondary: null,
    handleQuoteId: null,
    dismissQuoteId: null,
    tone: "verifier",
    devisRef: null,
    devisHref: null,
  } as unknown as Parameters<typeof AussiAFaire>[0]["gestes"][number];
  const html = renderToStaticMarkup(createElement(AussiAFaire, { gestes: [geste], erreur: false, sansCoordonnees: false }));
  assert.match(html, /gagné, perdu, ou le laisser \?/);
  assert.doesNotMatch(html, /line-clamp-2|block truncate/);
  assert.doesNotMatch(read("app/(app)/(coque)/_aujourdhui/cartes.tsx").split("// ——— Aussi à faire")[1].split("// ——— Vos chantiers")[0], /titreSurDeuxLignes/);
});

test("panneau : la ponctuation haute du titre et de la phrase reste collée au mot d'avant (jamais « : pourquoi ? » seul)", async () => {
  const { insecables } = await import("./insecables");
  assert.equal(insecables("Écarter Genève : pourquoi ?"), "Écarter Genève : pourquoi ?");
  assert.equal(insecables("Réglages, « Lancer la collecte »."), "Réglages, « Lancer la collecte ».");
  const code = read("kit/panneau.tsx");
  assert.match(code, /\{insecables\(titre\)\}/);
  assert.match(code, /typeof intro === "string" \? insecables\(intro\) : intro/);
});

test("message, règle 6 : seul le panneau qui découle du geste accueille son message ; un panneau sans rapport, jamais", async () => {
  const { panneauDuMessage } = await import("./message");
  const annuler = () => undefined;
  const carte = { el: "carte", nom: "garder:p1" };
  const relance = { el: "corriger-la-relance", nom: "autre" };
  // Relecture : « Poste retiré du devis · Annuler », puis « Corriger la relance » ou « Supprimer ce devis ? » : le message, qui
  // ne nomme aucun panneau, n'y entre pas (il reste derrière, comme avant) ; ces panneaux n'offrent d'ailleurs aucune place.
  assert.equal(panneauDuMessage({ annuler }, [relance]), null);
  assert.equal(panneauDuMessage({ annuler }, []), null);
  // « Gardé · Annuler » et un panneau sans rapport ouvert : il n'y entre pas ; ni s'il est ouvert par-dessus la carte.
  assert.equal(panneauDuMessage({ annuler, accueil: "garder:p1" }, [relance]), null);
  assert.equal(panneauDuMessage({ annuler, accueil: "garder:p1" }, [carte, relance]), null);
  // Le « Garder » d'une autre ligne : la carte ou « Changer » de cette ligne-ci ne le reçoit pas.
  assert.equal(panneauDuMessage({ annuler, accueil: "garder:p2" }, [carte]), null);
  // La carte et « Changer » du même « Garder » l'accueillent (« Annuler » ou « Réessayer »), jamais un message sans action.
  assert.equal(panneauDuMessage({ annuler, accueil: "garder:p1" }, [carte]), "carte");
  assert.equal(panneauDuMessage({ reessayer: annuler, accueil: "garder:p1" }, [relance, carte]), "carte");
  assert.equal(panneauDuMessage({ accueil: "garder:p1" }, [carte]), null);
  const message = read("kit/message.tsx");
  const panneau = read("kit/panneau.tsx");
  // Par défaut, aucun panneau n'accueille : la place n'existe qu'avec un nom (accueille), avant « Fermer » (Maj+Tab y mène).
  assert.match(panneau, /useEmplacementMessage\(ouvert, emplacement, accueille\);/);
  assert.match(panneau, /\{accueille && <div ref=\{emplacement\} role="status" aria-live="polite" data-emplacement-message/);
  assert.ok(panneau.indexOf("data-emplacement-message") < panneau.indexOf("data-fermer\n"));
  assert.match(message, /if \(!ouvert \|\| !el \|\| !offrir \|\| !nom\) return;/);
  assert.match(message, /const dansPanneau = panneauDuMessage\(message, emplacements\);/);
  assert.match(message, /\{message && dansPanneau && createPortal\(bande\(message, true\), dansPanneau\)\}/);
  // Une seule annonce : la zone qui reçoit un message déjà lu se tait (aria-live="off"), réglée à sa pose.
  assert.match(message, /bande\.parentElement\?\.setAttribute\("aria-live", lus\.current\.has\(id\) \? "off" : "polite"\);/);
  assert.match(message, /ref=\{poser\(m\.id\)\}/);
  // Qui accueille : « Changer » de la ligne gardée, et la carte ouverte par ce « Garder » ; les messages du « Garder » le nomment.
  const dec = read("app/(app)/_decisions/decisions.tsx");
  assert.match(dec, /accueille=\{aChanger\?\.mode === "changer" \? accueilGarder\(aChanger\.ligne\.cle\) : undefined\}/);
  assert.match(dec, /accueil: decision === "garde" \? accueilGarder\(cle\) : undefined/);
  assert.match(dec, /numero: \(d\?\.numero \?\? 0\) \+ 1, accueil: accueilGarder\(ligne\.cle\)/);
  assert.match(read("app/(app)/_carte/cartes-au-garder.tsx"), /setAccueil\(demande\.accueil\);[\s\S]*accueille=\{accueil\}/);
  assert.match(read("app/(app)/_carte/panneau-carte.tsx"), /ouvert=\{carte !== null\}\s*accueille=\{accueille\}/);
  // L'aide devant un poste sans prix (lot « poste-materiel ») : le panneau du poste (devis, offre) et celui d'un prix posé
  // accueillent les messages de leurs gestes (matériel retenu, lien défait), qui les nomment.
  assert.match(read("app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/panneau-poste.tsx"), /accueille=\{ACCUEIL_POSTE\}/);
  assert.match(read("app/(app)/_poste-materiel/aide.tsx"), /accueille=\{accueil\}/);
  assert.match(read("app/(app)/_poste-materiel/aide.tsx"), /annuler: \(\) => setChoix\(avant\), accueil \}/);
  assert.match(read("app/(app)/_poste-materiel/proposition.tsx"), /annulerRetenir\(\{ posteId, lienId: r.lienId, annulation \}\);[\s\S]*?accueil,\n\s*\}/);
  assert.match(read("app/(app)/(plein-ecran)/entreprises/[id]/prix/liste-prix.tsx"), /accueille=\{ACCUEIL_PRIX\}/);
  assert.equal(read("app/(app)/_poste-materiel/materiel-du-prix.tsx").match(/accueil: ACCUEIL_PRIX/g)?.length, 2);
  // Aucun autre panneau du code ne demande la place.
  const demandeurs = sources("app").filter((p) => /\baccueille=\{/.test(read(p)));
  assert.deepEqual(demandeurs.sort(), [
    "app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/panneau-poste.tsx",
    "app/(app)/(plein-ecran)/entreprises/[id]/prix/liste-prix.tsx",
    "app/(app)/_carte/cartes-au-garder.tsx",
    "app/(app)/_carte/panneau-carte.tsx",
    "app/(app)/_decisions/decisions.tsx",
    "app/(app)/_poste-materiel/aide.tsx",
  ]);
  assert.match(message, /\{message && !dansPanneau && bande\(message, false\)\}/);
  // Le même « Annuler » (la même action), pas une copie ; « Changer » n'ouvre pas un second panneau par-dessus.
  assert.match(message, /onAnnuler=\{m\.annuler \? \(\) => void annuler\(m\) : undefined\}/);
  assert.match(message, /action=\{enPanneau \? undefined : m\.action\}/);
  // Un « Garder » annulé depuis un panneau : la carte « avant sa lettre » et « Changer » sur cette ligne se ferment.
  const decisions = dec;
  assert.match(decisions, /setFermerCartes\(\(n\) => n \+ 1\);\s*setAChanger\(\(ch\) => \(ch\?\.ligne\.cle === cle \? null : ch\)\);/);
  assert.match(decisions, /<CartesAuGarder demande=\{demandeCartes\} fermer=\{fermerCartes\} \/>/);
  assert.match(read("app/(app)/_carte/cartes-au-garder.tsx"), /if \(fermer === ferme\.current\) return;\s*ferme\.current = fermer;\s*setFile\(\[\]\);/);
});

test("panneau : le focus d'ouverture va sur « Fermer », jamais sur un choix qui décide", () => {
  const code = readFileSync(join(SRC, "kit/panneau.tsx"), "utf8");
  assert.match(code, /querySelector<HTMLElement>\("\[data-autofocus\]"\) \?\? dialog\.querySelector<HTMLElement>\("\[data-fermer\]"\)/);
  assert.match(code, /data-fermer/);
  assert.doesNotMatch(readFileSync(join(SRC, "app/(app)/_decisions/decisions.tsx"), "utf8"), /data-autofocus/);
});

test("panneau : le clavier se décide sur sa présence (un champ actif et 150 px de perdus), jamais sur la hauteur de l'écran", async () => {
  const { clavierOuvert, ECART_CLAVIER } = await import("./panneau");
  assert.equal(ECART_CLAVIER, 150);
  // Relecture : iPhone SE ou petit Android clavier fermé, 548 à 553 px visibles. Le pied reste fixé en bas.
  assert.equal(clavierOuvert({ hauteurFenetre: 553, hauteurVisible: 553, champActif: true, zoome: false }), false);
  assert.equal(clavierOuvert({ hauteurFenetre: 548, hauteurVisible: 548, champActif: false, zoome: false }), false);
  // Les barres du navigateur qui se replient (moins de 100 px) ne sont pas un clavier.
  assert.equal(clavierOuvert({ hauteurFenetre: 667, hauteurVisible: 580, champActif: true, zoome: false }), false);
  // Clavier ouvert sur un champ du panneau : oui ; sans champ actif (un bouton), non ; pendant un zoom au doigt, non.
  assert.equal(clavierOuvert({ hauteurFenetre: 667, hauteurVisible: 407, champActif: true, zoome: false }), true);
  assert.equal(clavierOuvert({ hauteurFenetre: 844, hauteurVisible: 480, champActif: true, zoome: false }), true);
  assert.equal(clavierOuvert({ hauteurFenetre: 844, hauteurVisible: 480, champActif: false, zoome: false }), false);
  assert.equal(clavierOuvert({ hauteurFenetre: 844, hauteurVisible: 400, champActif: true, zoome: true }), false);
  const code = read("kit/panneau.tsx");
  assert.doesNotMatch(code, /HAUTEUR_COURTE|visible\.height < /);
  // Ce qui ouvre un clavier : un texte, pas une case ni un bouton.
  assert.match(code, /el\.isContentEditable \|\| el\.tagName === "TEXTAREA"/);
  assert.match(code, /"button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"/);
  // Le focus qui entre ou sort d'un champ relit l'état.
  assert.match(code, /dialog\.addEventListener\("focusin", suivre\)/);
  assert.match(code, /dialog\.addEventListener\("focusout", apres\)/);
  // Le pied qui défile est rappelé par une pastille qui y mène, sans ôter le focus du champ.
  assert.match(code, /piedQuiDefile && !piedEnVue && \(/);
  assert.match(code, /Les boutons sont plus bas/);
  assert.match(code, /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/);
  assert.match(code, /min-h-11 items-center/);
});

test("panneau : clavier ouvert, il se pose au-dessus, tient dans la partie visible, et le pied suit le contenu", () => {
  const code = read("kit/panneau.tsx");
  // La partie visible (visualViewport) est suivie tant que le panneau est ouvert ; dvh seul ne rapetisse pas sur iPhone.
  assert.match(code, /visible\.addEventListener\("resize", suivre\)/);
  assert.match(code, /visible\.addEventListener\("scroll", suivre\)/);
  assert.match(code, /window\.innerHeight - visible\.height - visible\.offsetTop/);
  // Au téléphone : posé au-dessus du clavier, jamais plus haut que la partie visible ; l'ordinateur reste au milieu.
  assert.match(code, /mb-\(--panneau-bas,0px\) max-h-\[min\(88dvh,calc\(var\(--panneau-visible,100dvh\)-0\.75rem\)\)\]/);
  assert.match(code, /lg:my-auto lg:max-h-\[80dvh\]/);
  // Court : tout le panneau défile d'un bloc (le pied après le contenu) ; le champ actif reste en vue.
  assert.match(code, /const piedQuiDefile = court && Boolean\(pied\);/);
  assert.match(code, /piedQuiDefile && "overflow-y-auto overscroll-contain"/);
  assert.match(code, /piedQuiDefile \? "shrink-0" : "min-h-0 overflow-y-auto"/);
  assert.match(code, /actif\.scrollIntoView\(\{ block: "nearest" \}\)/);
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
  assert.match(perdu, /Perdu<\/span><span class="sr-only"> : arrêté ici/);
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

// Contrôle d'ensemble (G7) : le retour depuis un chantier retrouve la ligne quittée, même quand la page a été relue entre-temps
// (écran d'attente, position perdue) ; la position se lit à l'adresse du moment (chaque filtre a la sienne).
test("liste Chantiers : la position de la page retenue et rendue au retour par l'historique", () => {
  const code = read("kit/memoire-liste.tsx");
  assert.match(code, /export function RetenirDefilement\(\{ nom, fenetre = false \}/);
  assert.match(code, /const cle = \(\) => cleDe\(`defilement:\$\{nom\}`\);/);
  assert.match(code, /if \(parHistorique\) \{/);
  assert.match(read("app/(app)/(coque)/chantiers/page.tsx"), /<RetenirDefilement nom="page" fenetre \/>/);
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


test("ligne à décider : le délai entier à droite du lieu, l'objet sur deux lignes pleine largeur, les ronds sous le texte", () => {
  const props = {
    lieu: "Bex",
    canton: "VD",
    delai: { texte: "Demain 12 h", presse: true },
    objet: "Démolition et construction",
    entreprises: "Plâtrerie",
    href: "/x",
    ecarter: { label: "Écarter Bex", onClick: () => {} },
    garder: { label: "Garder Bex pour Plâtrerie", onClick: () => {} },
  };
  const html = renderToStaticMarkup(createElement(LigneADecider, props));
  // Le délai ne rétrécit pas, et passe sous le lieu faute de place (C1) : le lieu ne rétrécit jamais non plus.
  assert.match(html, /ml-auto[^"]*shrink-0[^"]*">Demain 12 h/);
  assert.match(html, /data-ouvre[^>]*class="max-w-full shrink-0/);
  assert.match(html, /line-clamp-2[^"]*">Démolition et construction/);
  // Les ronds sont sur la ligne des entreprises, après l'objet : ils ne prennent pas la largeur du texte.
  assert.ok(html.indexOf("Démolition") < html.indexOf('aria-label="Garder Bex pour Plâtrerie"'));
  const enCours = renderToStaticMarkup(createElement(LigneADecider, { ...props, enCours: true }));
  assert.doesNotMatch(enCours, /aria-label="(Garder|Écarter) Bex/);
  // L'erreur est écrite sur la ligne, sans seconde annonce : le message de retour (zone polie) la lit déjà, une seule fois.
  const enErreur = renderToStaticMarkup(createElement(LigneADecider, { ...props, erreur: "Garder Bex n'a pas pu s'enregistrer" }));
  assert.match(enErreur, /Garder Bex n&#x27;a pas pu s&#x27;enregistrer/);
  assert.doesNotMatch(enErreur, /role="alert"/);
});

// Règle 5 du message (17.11.2026) : avec une action, au moins 10 s, puis le premier appui ailleurs, 30 s au plus.
test("message de retour : avec « Annuler », au moins 10 s, puis le premier appui ailleurs, 30 s au plus", async () => {
  const { regleDuMessage, ACTION_MIN, ACTION_MAX, DUREE_SANS_ACTION } = await import("./message");
  const annuler = () => undefined;
  assert.equal(ACTION_MIN, 10_000);
  assert.equal(ACTION_MAX, 30_000);
  // Par défaut, pour tout message avec une action : aucune option à passer.
  assert.deepEqual(regleDuMessage({ annuler }), { min: 10_000, max: 30_000, auToucher: true });
  assert.deepEqual(regleDuMessage({ reessayer: annuler }), { min: 10_000, max: 30_000, auToucher: true });
  // Une durée plus courte donnée par l'écran ne descend jamais sous le minimum ; une plus longue est gardée.
  assert.deepEqual(regleDuMessage({ annuler, duree: 8000 }), { min: 10_000, max: 10_000, auToucher: true });
  assert.deepEqual(regleDuMessage({ annuler, duree: 20_000 }), { min: 10_000, max: 20_000, auToucher: true });
  // Le tour guidé : jusqu'au geste suivant (un appui ailleurs ne le fait pas partir).
  assert.equal(regleDuMessage({ annuler, partAuToucher: false }).auToucher, false);
  // Sans action : 3,6 s, comme avant ; jamais retiré par un appui.
  assert.deepEqual(regleDuMessage(undefined), { min: DUREE_SANS_ACTION, max: DUREE_SANS_ACTION, auToucher: false });
  assert.deepEqual(regleDuMessage({ duree: 6000 }), { min: 6000, max: 6000, auToucher: false });
});

test("message de retour : l'appui ailleurs compte à la fin du clic, jamais sur la bande ni pendant une pause", () => {
  const code = read("kit/message.tsx");
  // Un clic fini (capture), lu après le geste qu'il déclenche : rien ne bouge sous le doigt.
  assert.match(code, /document\.addEventListener\("click", appui, true\)/);
  assert.doesNotMatch(code, /addEventListener\("pointerdown", appui/);
  assert.match(code, /setTimeout\(\(\) => \{\s*if \(courant\.current !== vise \|\| enPause\.current\) return;/);
  // Un appui sur la bande (« Annuler », « Voir ») ne la fait pas partir ; la bande est marquée pour cela.
  assert.match(code, /closest\?\.\("\[data-message-retour\]"\)/);
  assert.match(code, /data-message-retour=""/);
  // L'accessibilité ne recule pas : zone polie, pause au survol et au clavier, entrée sans mouvement si demandé.
  assert.match(code, /role="status"\s+aria-live="polite"/);
  assert.match(code, /onPointerEnter=\{\(\) => pause\(true\)\}/);
  assert.match(code, /onFocus=\{\(\) => pause\(true, "clavier"\)\}/);
  assert.match(code, /motion-reduce:animate-none/);
});

test("message de retour : les messages qui promettent 20 secondes les tiennent (écart en bloc, devis abandonné)", () => {
  for (const f of ["app/(app)/(coque)/chantiers/ecarter-sous-note.tsx", "app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/envoi.tsx"]) {
    assert.match(read(f), /duree: 20_?000,\s*partAuToucher: false,/, f);
  }
});

test("message de retour : un message tenu (partAuToucher: false) ignore le survol, garde la pause au clavier sans plafond", async () => {
  const { effetDeLaPause } = await import("./message");
  // Un message ordinaire : pause au survol et au clavier, plafonnée (10 s).
  assert.equal(effetDeLaPause("survol", false), "plafonnee");
  assert.equal(effetDeLaPause("clavier", false), "plafonnee");
  // Tenu : le survol ne fait rien (ni pause, ni plafond qui le retirerait) ; le clavier le tient, sans plafond (relecture, point 3).
  assert.equal(effetDeLaPause("survol", true), "aucun");
  assert.equal(effetDeLaPause("clavier", true), "sans_plafond");
  assert.equal(effetDeLaPause("panneau", true), "sans_plafond");
  assert.equal(effetDeLaPause("panneau", false), "sans_plafond");
  const code = read("kit/message.tsx");
  // Le focus et le pointeur sont deux causes distinctes ; le plafond ne vaut que si toutes les causes sont plafonnées.
  assert.match(code, /onFocus=\{\(\) => pause\(true, "clavier"\)\}/);
  assert.match(code, /pause\(false, "clavier"\)/);
  assert.match(code, /onPointerEnter=\{\(\) => pause\(true\)\}/);
  assert.match(code, /every\(\(c\) => effetDeLaPause\(c, tenu\) === "plafonnee"\)/);
});

test("lieu d'un chantier : une photo par mise en page, le contour posé dessus, la parcelle dite en mots, rien d'inventé", () => {
  const geo = { lat: 46.5355, lon: 6.5735 };
  const point = { east: 2_534_100, north: 1_156_440 };
  const carre = (cote: number): [number, number][][] => [
    [
      [point.east - cote / 2, point.north - cote / 2],
      [point.east + cote / 2, point.north - cote / 2],
      [point.east + cote / 2, point.north + cote / 2],
      [point.east - cote / 2, point.north + cote / 2],
    ],
  ];
  const parcel = { number: "952", egrid: null, canton: "VD", rings: carre(30), point: "publie" as const };
  const avec = renderToStaticMarkup(createElement(LieuEntete, { geo, point, commune: "Crissier", parcel, pending: false }));
  // Téléphone et dès 640 px : deux photos, l'une sous display:none, chacune avec son contour au vert de l'action.
  assert.equal((avec.match(/role="img"/g) ?? []).length, 2);
  assert.match(avec, /sm:hidden/);
  assert.match(avec, /max-sm:hidden/);
  assert.equal((avec.match(/stroke-action/g) ?? []).length, 2);
  assert.match(avec, /aria-label="Vue aérienne autour du chantier à Crissier, avec le contour de la parcelle 952"/);
  assert.match(avec, /Parcelle 952, Crissier/);
  // La surface seule : les côtés du rectangle qui entoure la parcelle trompaient (contrôle d'ensemble, G11).
  assert.doesNotMatch(avec, /environ \d+ m sur/);
  assert.match(avec, /900 m²\s?de terrain/);
  assert.match(avec, /Photo © swisstopo, parcelle © cantons/);
  assert.doesNotMatch(avec, /bâtiment le plus proche/);
  // La parcelle lue au bâtiment le plus proche le dit.
  const batiment = renderToStaticMarkup(createElement(LieuEntete, { geo, point, commune: null, parcel: { ...parcel, point: "batiment" as const }, pending: false }));
  assert.match(batiment, /Parcelle du bâtiment le plus proche du point publié/);
  assert.match(batiment, /Parcelle 952</);
  // Lecture à venir : la photo et la phrase, sans contour ni numéro.
  const lecture = renderToStaticMarkup(createElement(LieuEntete, { geo, point, commune: "Crissier", parcel: null, pending: true }));
  assert.match(lecture, /Recherche de la parcelle…/);
  assert.doesNotMatch(lecture, /stroke-action|Parcelle \d/);
  // Rien au point : la photo seule et sa mention.
  const seule = renderToStaticMarkup(createElement(LieuEntete, { geo, point, commune: "Crissier", parcel: null, pending: false }));
  assert.equal((seule.match(/role="img"/g) ?? []).length, 2);
  assert.doesNotMatch(seule, /stroke-action|Recherche|Parcelle/);
  assert.match(seule, /Photo © swisstopo</);
  // Le contour tourne de l'écart du nord suisse, dans le sens de rotate() (le sens est vérifié dans tuiles.test.ts).
  assert.ok(avec.includes(`rotate(${nordSuisse(point).toFixed(3)} 640 384)`));
  assert.ok(nordSuisse(point) < -0.3);
  // Aucun anneau utilisable (moins de trois points) ou une surface nulle : « rien de lu », la photo seule, jamais 0 m².
  const deuxPoints = { ...parcel, rings: [[[point.east, point.north], [point.east + 10, point.north]]] as [number, number][][] };
  const aligne = { ...parcel, rings: [[[point.east, point.north], [point.east + 10, point.north], [point.east + 20, point.north]]] as [number, number][][] };
  for (const faux of [deuxPoints, aligne, { ...parcel, rings: [] }]) {
    const html = renderToStaticMarkup(createElement(LieuEntete, { geo, point, commune: "Crissier", parcel: faux, pending: false }));
    assert.doesNotMatch(html, /m²|environ|stroke-action|Parcelle 952/);
    assert.match(html, /Photo © swisstopo</);
  }
  // L'ancienne pièce du kit v3 n'y sert plus ; la page du client garde SiteThumb, qu'on ne touche pas.
  assert.doesNotMatch(read("app/(app)/_lieu/lieu-entete.tsx"), /@\/components\/ui/);
});

test("vue aérienne : coordonnées absentes ou hors du monde, elle le dit sans demander de tuile ; l'échec de la photo se lit sur l'erreur", () => {
  const bonne = renderToStaticMarkup(createElement(VueAerienne, { lat: 46.5355, lon: 6.5735, zoom: 18, description: "Vue" }));
  assert.equal((bonne.match(/<img /g) ?? []).length, 15);
  assert.doesNotMatch(bonne, /NaN|Infinity/);
  for (const [lat, lon] of [[null, 6.6], [46.5, undefined], [Number.NaN, 6.6], [46.5, Number.POSITIVE_INFINITY], [90, 6.6], [46.5, 200]] as const) {
    const html = renderToStaticMarkup(createElement(VueAerienne, { lat, lon, zoom: 18, description: "Vue" }));
    assert.doesNotMatch(html, /<img |NaN|Infinity/, `${lat}, ${lon}`);
    assert.match(html, /Pas de vue aérienne pour ce lieu/);
  }
  const code = read("kit/vue-aerienne.tsx");
  // Jamais l'état d'une image différée (« complete » sans largeur selon le navigateur) : l'événement d'erreur seul.
  assert.doesNotMatch(code, /\.complete/);
  assert.match(code, /onError=\{milieu \? \(\) => setManque\(true\) : undefined\}/);
  // La sonde : seulement pour une tuile affichée et pas encore chargée, et seule son erreur compte.
  assert.match(code, /img\.naturalWidth > 0 \|\| img\.getClientRects\(\)\.length === 0\) return;/);
  assert.match(code, /sonde\.onerror = \(\) => setManque\(true\);/);
});
