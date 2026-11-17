import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

// Décision du patron (17.11.2026) : un nom tapé en créant un devis entre d'office au carnet ; la case est cochée d'avance,
// décochable. Rien à changer à l'écran : ce test le garde.

const formulaire = readFileSync(fileURLToPath(new URL("./formulaire.tsx", import.meta.url)), "utf8");

test("nouveau devis : « Le mettre dans mon carnet de clients » cochée d'avance, décochable, et une seule fiche pour tous les devis créés", () => {
  assert.match(formulaire, /const \[auCarnet, setAuCarnet\] = useState\(true\);/);
  assert.match(formulaire, /<input type="checkbox" checked=\{auCarnet\} onChange=\{\(e\) => setAuCarnet\(e\.target\.checked\)\}/);
  assert.match(formulaire, /if \(!clientId && auCarnet && nom\.trim\(\)\) \{/);
});

test("« Partir des plans » sur place : le dépôt, puis un seul geste qui crée le devis et lance la lecture, sans l'ancien écran", () => {
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  // Plus de renvoi vers l'ancien formulaire.
  assert.doesNotMatch(formulaire, /\/devis\/nouveau/);
  assert.match(formulaire, /onClick=\{ouvrirLesPlans\}[^>]*>\n\s*Partir des plans/);
  // Le bouton dit ce qu'il fait et se verrouille au premier appui (UnSeulDepart).
  assert.match(formulaire, /"Créer le devis et lancer la lecture"/);
  assert.match(formulaire, /disabled=\{depart\.enRoute \|\| etape !== null \|\| incertain !== null\}/);
  assert.match(formulaire, /void depart\.lancer\(async \(\) => \{/);
  // Les plans déposés dans le dossier de la première entreprise, puis creerUnDevisSurPlans ; rien de créé : plans retirés.
  assert.match(formulaire, /const dossierDepot = dossierDuDepot\(ordre\[0\], crypto\.randomUUID\(\)\);/);
  assert.match(formulaire, /creerUnDevisSurPlans\(\{\n\s*companyId: ordre\[0\],\n\s*companyIds: ordre,\n\s*folder: dossierDepot,/);
  assert.equal((formulaire.match(/await auReseau\(\(\) => retirerLesPlansRates\(ordre\[0\], dossierDepot\)\);/g) ?? []).length, 2);
  assert.match(formulaire, /router\.replace\(r\.lien \?\? lienDuDevis\(r\.quoteIds\?\.\[0\] \?\? ""\)\);\n\s*return "cree";/);
  // Depuis un chantier : le plan publié et les plans du dossier, comme l'ancien écran ; ?plans=1 ouvre le dépôt.
  assert.match(page, /const planPublie = projet \? hasPublishedPlan\(projet\) : false;/);
  assert.match(page, /plans=\{\{\n\s*ouvert: un\(q\.plans\) === "1",\n\s*publie: planPublie,\n\s*dossier: plansDuDossier,/);
});

test("la fiche de l'entreprise mène à Chantiers › Devis pour cette entreprise, jamais à l'ancienne liste des devis", () => {
  const fiche = readFileSync(fileURLToPath(new URL("../../../entreprises/[id]/page.tsx", import.meta.url)), "utf8");
  assert.match(fiche, /href=\{`\/chantiers\?etape=devis&entreprise=\$\{company\.id\}`\}/);
  assert.doesNotMatch(fiche, /href=\{`\/entreprises\/\$\{company\.id\}\/devis`\}/);
});

test("partir des plans : une entreprise sans prix est grisée d'avance, avec sa raison et le lien vers ses prix", () => {
  const page = readFileSync(fileURLToPath(new URL("./page.tsx", import.meta.url)), "utf8");
  // La lecture du serveur (entreprisesSansPrix) : seules les « vides » sont grisées, jamais les « illisibles ».
  assert.match(page, /entreprisesSansPrix\(supabase, l\.actives\.map\(\(e\) => e\.id\)\)/);
  assert.match(page, /sansPrix: avecPrix\.vides,/);
  assert.doesNotMatch(page, /quoteCompanies|avecPrix\.illisibles/);
  assert.match(formulaire, /const griseePourLesPlans = \(id: string\) => avecPlans && sansPrix\.has\(id\);/);
  assert.match(formulaire, /if \(griseePourLesPlans\(id\)\) return;/);
  assert.match(formulaire, /aria-disabled=\{griseePourLesPlans\(e\.id\) \|\| undefined\}/);
  // Une seule mise en garde, partagée avec « Joindre des plans » (SansPrix, plans-vue.tsx).
  const vue = readFileSync(fileURLToPath(new URL("./plans-vue.tsx", import.meta.url)), "utf8");
  assert.match(formulaire, /\{avecPlans && <SansPrix id="sans-prix" className="mt-1\.5" entreprises=\{entreprises\.filter\(\(e\) => sansPrix\.has\(e\.id\)\)\} \/>\}/);
  assert.match(vue, /<a href=\{`\/entreprises\/\$\{e\.id\}\/prix`\}/);
  assert.match(vue, /: la lecture des plans a besoin de sa bibliothèque\./);
  // Ouvrir les plans décoche une entreprise sans prix déjà cochée.
  assert.match(formulaire, /setChoisies\(\(c\) => c\.filter\(\(id\) => !sansPrix\.has\(id\)\)\);/);
});

test("« Partir des plans » vu au navigateur : le dépôt s'amène à l'écran, chaque refus là où l'on regarde, retour sans plans", () => {
  const vue = readFileSync(fileURLToPath(new URL("./plans-vue.tsx", import.meta.url)), "utf8");
  // Au téléphone, le dépôt s'ouvrait sous le pli : la feuille y descend (mouvement réduit respecté).
  assert.match(formulaire, /setChoisies\(\(c\) => c\.filter\(\(id\) => !sansPrix\.has\(id\)\)\);\n\s*montrerSurPlace\("depot-des-plans", "start"\);/);
  assert.match(formulaire, /prefers-reduced-motion: reduce/);
  // Le refus d'un plan sous la liste des plans ; celui des travaux sous leur champ.
  assert.match(vue, /<p id="refus-plans" role="alert"/);
  assert.match(vue, /erreur=\{refusTravaux\}/);
  assert.match(formulaire, /refusTravaux=\{refusPlans && estRefusDesTravaux\(refusPlans\) \? refusPlans : null\}/);
  // Le plan publié et ceux du dossier d'abord : ils sont déjà là, sans rien déposer.
  assert.ok(vue.indexOf("Joindre le plan publié du chantier") < vue.indexOf('type="file"'));
  // Un refus du serveur avant toute création le dit.
  assert.match(formulaire, /Rien n'est créé, les plans déposés sont retirés\./);
  // Revenir au devis sans plans, d'un appui.
  assert.match(formulaire, /Créer le devis sans plans/);
});

test("« Joindre des plans » sur un devis commencé : la même pièce de dépôt, les mêmes mots et la même mise en garde sans prix", () => {
  const suivi = readFileSync(fileURLToPath(new URL("../[quoteId]/suivi.tsx", import.meta.url)), "utf8");
  const page = readFileSync(fileURLToPath(new URL("../[quoteId]/page.tsx", import.meta.url)), "utf8");
  assert.match(suivi, /<DepotDesPlans\n/);
  assert.doesNotMatch(suivi, /Ce qu'il faut y lire/);
  assert.match(suivi, /const r = refusDuDepot\(\{ fichiers, fournis: \{ nombre: 0, octets: 0 \}, description \}\);/);
  assert.match(suivi, /\{bloque && <SansPrix entreprises=\{\[\{ id: devis\.companyId, court: devis\.entreprise \}\]\} \/>\}/);
  assert.match(suivi, /disabled=\{bloque \|\| etape !== null\}/);
  assert.match(page, /sansPrix: sansPrix\.vides\.includes\(q\.company_id\)/);
});

test("« Envoi du plan 2 sur 3… » est dit aux lecteurs d'écran : une zone role=status, toujours là, dans les deux feuilles", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { AnnonceDuDepot } = await import("./plans-vue");
  const html = renderToStaticMarkup(createElement(AnnonceDuDepot, { etape: "Envoi du plan 2 sur 3…" }));
  assert.match(html, /role="status"/);
  assert.match(html, /Envoi du plan 2 sur 3…/);
  // Au repos, la zone existe déjà (vide) : la première étape est lue elle aussi.
  assert.match(renderToStaticMarkup(createElement(AnnonceDuDepot, { etape: null })), /^<p role="status"[^>]*><\/p>$/);
  const suivi = readFileSync(fileURLToPath(new URL("../[quoteId]/suivi.tsx", import.meta.url)), "utf8");
  for (const source of [formulaire, suivi]) assert.match(source, /<AnnonceDuDepot etape=\{etape\} \/>/);
});
