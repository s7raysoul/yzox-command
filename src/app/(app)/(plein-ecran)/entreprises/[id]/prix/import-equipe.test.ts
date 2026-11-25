import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

// L'import d'une liste de prix supprime le fichier déposé avec la clé de service quand l'entreprise est illisible : l'équipe
// est vérifiée avant (un compte hors de l'équipe ne voit aucune entreprise, et aurait sinon fait supprimer le fichier).
// Contrôle du texte de l'action (elle charge Next).

test("importPriceItems vérifie l'équipe avant toute écriture par la clé de service", () => {
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(plein-ecran)/entreprises/[id]/prix/actions.ts"), "utf8");
  const debut = source.indexOf("export async function importPriceItems(");
  const corps = source.slice(debut, source.indexOf("\n}\n", debut));
  const equipe = corps.indexOf("refusHorsEquipe(supabase, user.id)");
  assert.ok(equipe > 0, "refusHorsEquipe appelé");
  for (const ecriture of ["createAdminClient()", "supprimerDuStockage(", "importPriceFile("]) {
    assert.ok(corps.indexOf(ecriture) > equipe, `${ecriture} après la vérification de l'équipe`);
  }
});
