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
  assert.match(formulaire, /disabled=\{depart\.enRoute \|\| etape !== null\}/);
  assert.match(formulaire, /void depart\.lancer\(async \(\) => \{/);
  // Les plans déposés dans le dossier de la première entreprise, puis creerUnDevisSurPlans ; rien de créé : plans retirés.
  assert.match(formulaire, /const dossierDepot = dossierDuDepot\(ordre\[0\], crypto\.randomUUID\(\)\);/);
  assert.match(formulaire, /creerUnDevisSurPlans\(\{\n\s*companyId: ordre\[0\],\n\s*companyIds: ordre,\n\s*folder: dossierDepot,/);
  assert.equal((formulaire.match(/await auReseau\(\(\) => retirerLesPlansRates\(ordre\[0\], dossierDepot\)\);/g) ?? []).length, 2);
  assert.match(formulaire, /router\.replace\(r\.lien \?\? lienDuDevis\(r\.quoteIds\[0\]\)\);\n\s*return "cree";/);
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
  assert.match(formulaire, /<a href=\{`\/entreprises\/\$\{e\.id\}\/prix`\}/);
  assert.match(formulaire, /: la lecture des plans a besoin de sa bibliothèque\./);
  // Ouvrir les plans décoche une entreprise sans prix déjà cochée.
  assert.match(formulaire, /setChoisies\(\(c\) => c\.filter\(\(id\) => !sansPrix\.has\(id\)\)\);/);
});
