import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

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
