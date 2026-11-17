import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FICHIERS_RESTES, SUPPRESSION_RESERVEE, supprimerEntreprise, type AccesSuppression } from "./suppression";

const ID = "5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e";

/** De faux accès qui notent chaque geste : rien ne touche une base. */
function acces(admin: boolean, refus?: string, restes: { documents?: string[]; logo?: string[] } = {}) {
  const gestes: string[] = [];
  const a: AccesSuppression = {
    estAdministrateur: async () => admin,
    cheminsDocuments: async () => {
      gestes.push("lire documents");
      return ["x/attestation.pdf"];
    },
    retirerDocuments: async () => {
      gestes.push("retirer documents");
      return { restes: restes.documents ?? [] };
    },
    cheminLogo: async () => {
      gestes.push("lire logo");
      return "x/logo.png";
    },
    retirerLogo: async () => {
      gestes.push("retirer logo");
      return { restes: restes.logo ?? [] };
    },
    supprimerFiche: async () => {
      gestes.push("supprimer fiche");
      return refus ? { error: refus } : {};
    },
  };
  return { a, gestes };
}

test("suppression d'une entreprise : un membre est refusé en clair, et rien n'est retiré", async () => {
  const { a, gestes } = acces(false);
  assert.deepEqual(await supprimerEntreprise(ID, a), { error: SUPPRESSION_RESERVEE });
  assert.deepEqual(gestes, []);
});

test("suppression d'une entreprise : un administrateur retire les fichiers puis la fiche", async () => {
  const { a, gestes } = acces(true);
  assert.deepEqual(await supprimerEntreprise(ID, a), { supprimee: true });
  assert.deepEqual(gestes, ["lire documents", "retirer documents", "lire logo", "retirer logo", "supprimer fiche"]);
});

test("suppression d'une entreprise : un identifiant douteux ou un refus de la base se disent", async () => {
  assert.deepEqual(await supprimerEntreprise("pas-un-id", acces(true).a), { error: "Entreprise introuvable." });
  assert.deepEqual(await supprimerEntreprise(ID, acces(true, "La suppression a échoué. Réessayez.").a), { error: "La suppression a échoué. Réessayez." });
});

test("deleteCompany passe par supprimerEntreprise et vérifie le rôle de la personne connectée", () => {
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/actions.ts"), "utf8");
  const action = source.slice(source.indexOf("export async function deleteCompany"));
  assert.match(action, /supprimerEntreprise\(id,/);
  assert.match(action, /estAdministrateur: \(\) => isAdmin\(supabase, user\.id\)/);
  // Plus aucun effacement direct avant le contrôle.
  assert.doesNotMatch(source.slice(0, source.indexOf("export async function deleteCompany")), /\.from\("companies"\)\.delete\(\)/);
});

test("passage au navigateur, point 4 : un fichier resté dans le stockage (rien supprimé, sans erreur) : la fiche n'est pas supprimée, c'est dit", async () => {
  for (const restes of [{ documents: ["x/attestation.pdf"] }, { logo: ["x/logo.png"] }]) {
    const { a, gestes } = acces(true, undefined, restes);
    assert.deepEqual(await supprimerEntreprise(ID, a), { error: FICHIERS_RESTES });
    assert.ok(!gestes.includes("supprimer fiche"), JSON.stringify(restes));
  }
});
