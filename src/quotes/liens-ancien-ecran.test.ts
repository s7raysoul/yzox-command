import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pageApresCreation } from "./limits";

// Les liens qui ouvrent un devis mènent à la nouvelle page (lienDuDevis), jamais à l'ancien écran
// /entreprises/<id>/devis/<id>. Aucun appel à l'IA : la redirection de « Partir des plans » est une fonction pure.

test("« Partir des plans » : à la création, la nouvelle page du devis (le premier s'il y en a plusieurs), qui suit la lecture", () => {
  assert.equal(pageApresCreation(["q1"]), "/chantiers/devis/q1");
  assert.equal(pageApresCreation(["q1", "q2"]), "/chantiers/devis/q1");
  const formulaire = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/[id]/devis/quote-form.tsx"), "utf8");
  // Remplacé dans l'historique (second passage au navigateur) : le retour ne ramène pas au formulaire déjà envoyé.
  assert.match(formulaire, /router\.replace\(pageApresCreation\(result\.quoteIds\)\);/);
});

test("aucun lien, aucune redirection vers l'ancien écran d'un devis (seuls les rafraîchissements de pages le nomment encore)", () => {
  const fichiers: string[] = [];
  const parcourir = (dossier: string) => {
    for (const nom of readdirSync(dossier)) {
      const chemin = join(dossier, nom);
      if (statSync(chemin).isDirectory()) parcourir(chemin);
      else if (/\.(ts|tsx)$/.test(nom) && !/\.test\.tsx?$/.test(nom)) fichiers.push(chemin);
    }
  };
  parcourir(join(process.cwd(), "src"));
  const fautifs: string[] = [];
  for (const f of fichiers) {
    for (const ligne of readFileSync(f, "utf8").split("\n")) {
      if (/`\/entreprises\/\$\{[^}]+\}\/devis\/\$\{/.test(ligne) && !/revalidatePath|const paths = /.test(ligne)) fautifs.push(`${f.slice(process.cwd().length + 1)} : ${ligne.trim()}`);
    }
  }
  assert.deepEqual(fautifs, []);
});
