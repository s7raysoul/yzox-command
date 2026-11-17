import assert from "node:assert/strict";
import { test } from "node:test";
import { ajouterDesPlans, cheminDuPlan, refusDuDepot, TRAVAUX_DEMANDES, UnSeulDepart } from "./plans";

// « Partir des plans » : les contrôles du dépôt et le verrou du bouton, sans navigateur ni IA.

const plan = (name: string, size = 1_000, lastModified = 1) => ({ name, size, lastModified });

test("les plans acceptés : formats, 50 Mo par plan, le nombre, un même fichier gardé une fois", () => {
  const { fichiers, refus } = ajouterDesPlans([], [plan("rez.pdf"), plan("rez.pdf"), plan("etage.PNG"), plan("photo.heic"), plan("note.docx"), plan("gros.pdf", 51 * 1024 * 1024)], 20);
  assert.deepEqual(fichiers.map((f) => f.name), ["rez.pdf", "etage.PNG"]);
  assert.equal(refus, "« photo.heic » est une photo HEIC : enregistrez-la en JPEG, ou faites-en une capture d'écran.");
  // Vu au navigateur : 21 plans choisis, 20 gardés ; le refus dit combien ne sont pas ajoutés.
  assert.equal(ajouterDesPlans([plan("a.pdf")], [plan("b.pdf")], 1).refus, "20 plans au plus : 1 plan n'est pas ajouté.");
  const vingtEtUn = ajouterDesPlans([], Array.from({ length: 21 }, (_, i) => plan(`p${i}.pdf`)), 20);
  assert.equal(vingtEtUn.fichiers.length, 20);
  assert.equal(ajouterDesPlans(vingtEtUn.fichiers, [plan("x.pdf"), plan("y.pdf")], 20).refus, "20 plans au plus : 2 plans ne sont pas ajoutés.");
  // Un plan déjà là, choisi une seconde fois quand tout est plein : rien à dire, il y est.
  assert.equal(ajouterDesPlans(vingtEtUn.fichiers, [plan("p0.pdf")], 20).refus, null);
});

test("ce qui empêche de lancer : aucun plan, trop de plans ou trop lourds, travaux non décrits", () => {
  const rien = { nombre: 0, octets: 0 };
  assert.equal(refusDuDepot({ fichiers: [], fournis: rien, description: "Carrelage" }), "Ajoutez au moins un plan.");
  // Le plan publié ou ceux du dossier suffisent.
  assert.equal(refusDuDepot({ fichiers: [], fournis: { nombre: 1, octets: 50 * 1024 * 1024 }, description: "Carrelage" }), null);
  assert.match(refusDuDepot({ fichiers: [plan("a.pdf", 60 * 1024 * 1024)], fournis: { nombre: 1, octets: 50 * 1024 * 1024 }, description: "x" }) ?? "", /100 Mo/);
  assert.equal(refusDuDepot({ fichiers: [plan("a.pdf")], fournis: rien, description: "  " }), TRAVAUX_DEMANDES);
  assert.equal(refusDuDepot({ fichiers: [plan("a.pdf")], fournis: rien, description: "Carrelage des salles d'eau" }), null);
  assert.equal(cheminDuPlan("plans/c1/u1", 0, "Plan rez-de-chaussée.pdf"), "plans/c1/u1/01-Plan_rez-de-chaussee.pdf");
});

test("le bouton ne part qu'une fois : un second appui pendant le départ ne fait rien ; un départ sans devis créé rend la main", async () => {
  const depart = new UnSeulDepart();
  let departs = 0;
  let finir!: (r: "cree" | "rien_cree") => void;
  const premier = depart.lancer(() => {
    departs += 1;
    return new Promise((r) => (finir = r));
  });
  assert.equal(depart.enRoute, true);
  assert.equal(await depart.lancer(async () => (departs += 1, "cree")), false, "le second appui ne lance rien");
  finir("rien_cree");
  assert.equal(await premier, true);
  assert.equal(departs, 1);
  assert.equal(depart.enRoute, false, "rien de créé : on peut réessayer");
  await depart.lancer(async () => (departs += 1, "cree"));
  assert.equal(depart.enRoute, true, "un devis créé : verrouillé pour de bon");
  assert.equal(await depart.lancer(async () => (departs += 1, "cree")), false);
  assert.equal(departs, 2);
  // Une erreur inattendue rend la main.
  const autre = new UnSeulDepart();
  await assert.rejects(autre.lancer(async () => Promise.reject(new Error("réseau"))));
  assert.equal(autre.enRoute, false);
});

test("coupure après la création : ni « rien n'est créé », ni seconde lecture ; le bouton reste verrouillé et l'écran vérifie", async () => {
  const { apresVerification, CREATION_INCERTAINE, issueDeLaCreation } = await import("./plans");
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  // Les trois issues, jamais confondues : une coupure n'est pas un refus du serveur.
  assert.equal(issueDeLaCreation({ quoteIds: ["q1"], lien: "/chantiers/devis/q1" } as never), "cree");
  assert.equal(issueDeLaCreation({ error: "Bibliothèque de prix vide." }), "refuse");
  assert.equal(issueDeLaCreation({ coupure: true }), "incertain");
  // La vérification : ouvrir le devis trouvé ; rendre la main seulement si rien n'est créé ; sans réponse, attendre.
  assert.equal(apresVerification({ quoteId: "q1" }), "ouvrir");
  assert.equal(apresVerification({ aucun: true }), "rendre_la_main");
  assert.equal(apresVerification(null), "attendre");
  assert.match(CREATION_INCERTAINE, /^On ne sait pas si le devis est créé/);

  // Le verrou : une coupure rend « cree » à UnSeulDepart (le bouton reste verrouillé) ; rendre() seulement après la vérification.
  const depart = new UnSeulDepart();
  await depart.lancer(async () => "cree");
  assert.equal(await depart.lancer(async () => "cree"), false, "un second appui ne relance rien");
  depart.rendre();
  assert.equal(depart.enRoute, false);

  const formulaire = readFileSync(fileURLToPath(new URL("./formulaire.tsx", import.meta.url)), "utf8");
  const coupure = formulaire.slice(formulaire.indexOf("} catch {\n        // La réponse s'est perdue"), formulaire.indexOf('if (issueDeLaCreation(r) === "refuse")'));
  assert.match(coupure, /setIncertain\(\{ premiere: ordre\[0\], dossier: dossierDepot \}\);/);
  assert.match(coupure, /return "cree";/);
  assert.doesNotMatch(coupure, /retirerLesPlansRates/, "les plans restent tant qu'on ne sait pas");
  assert.match(formulaire, /disabled=\{depart\.enRoute \|\| etape !== null \|\| incertain !== null\}/);
  assert.match(formulaire, /Voir dans Chantiers › Devis/);
  assert.doesNotMatch(formulaire, /Réessayer la création/);
  // Les plans ne sont retirés qu'une fois sûr que rien n'est créé.
  assert.match(formulaire, /if \(suite === "rendre_la_main"\) \{\n\s*await auReseau\(\(\) => retirerLesPlansRates\(premiere, dossierDepot\)\);/);
});
