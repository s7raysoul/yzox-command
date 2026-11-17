import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  ENTREPRISE_A_DEVIS_ENVOYES,
  ENTREPRISE_A_DEVIS_SIGNE,
  messageSuppression,
  SUPPRESSION_RESERVEE,
  supprimerEntreprise,
  type AccesSuppression,
} from "./suppression";

// La suppression d'une entreprise, une seule règle (lots 4 et 5) : les refus d'abord, la fiche ensuite (vérifiée), les fichiers
// en dernier (résultat lu, un fichier resté est un orphelin journalisé). De faux accès notent chaque geste : aucune base.

const ID = "5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e";

function acces(
  admin: boolean,
  {
    signe = false,
    envoye = false,
    refusDeLaBase = undefined as string | undefined,
    supprimees = 1,
    restes = {} as { documents?: string[]; logo?: string[] },
  } = {},
) {
  const gestes: string[] = [];
  const journal: { message: string; chemins: string[] }[] = [];
  const a: AccesSuppression = {
    estAdministrateur: async () => admin,
    aUnDevisSigne: async () => (gestes.push("lire devis signés"), signe),
    aUnDevisEnvoye: async () => (gestes.push("lire devis envoyés"), envoye),
    cheminsDocuments: async () => (gestes.push("lire documents"), ["x/attestation.pdf"]),
    retirerDocuments: async () => (gestes.push("retirer documents"), { restes: restes.documents ?? [] }),
    cheminLogo: async () => (gestes.push("lire logo"), "x/logo.png"),
    retirerLogo: async () => (gestes.push("retirer logo"), { restes: restes.logo ?? [] }),
    supprimerFiche: async () => (gestes.push("supprimer fiche"), refusDeLaBase ? { error: refusDeLaBase } : { supprimees }),
    journal: (message, chemins) => void journal.push({ message, chemins }),
  };
  return { a, gestes, journal };
}

const TOUCHE_FICHIERS = (gestes: string[]) => gestes.some((g) => g.startsWith("retirer"));

test("suppression d'une entreprise : un membre est refusé en clair, rien n'est lu ni retiré", async () => {
  const { a, gestes } = acces(false);
  assert.deepEqual(await supprimerEntreprise(ID, a), { error: SUPPRESSION_RESERVEE });
  assert.deepEqual(gestes, []);
});

test("suppression d'une entreprise qui a un devis signé, ou des devis envoyés : refusée en clair, rien n'est touché", async () => {
  const signe = acces(true, { signe: true });
  assert.deepEqual(await supprimerEntreprise(ID, signe.a), { error: ENTREPRISE_A_DEVIS_SIGNE });
  assert.deepEqual(signe.gestes, ["lire devis signés"]);
  const envoye = acces(true, { envoye: true });
  assert.deepEqual(await supprimerEntreprise(ID, envoye.a), { error: ENTREPRISE_A_DEVIS_ENVOYES });
  assert.deepEqual(envoye.gestes, ["lire devis signés", "lire devis envoyés"]);
});

test("suppression d'une entreprise : la fiche part d'abord, puis seulement ses fichiers ; « Entreprise supprimée. »", async () => {
  const { a, gestes, journal } = acces(true);
  assert.deepEqual(await supprimerEntreprise(ID, a), { supprimee: true, restes: 0 });
  assert.deepEqual(gestes, ["lire devis signés", "lire devis envoyés", "lire documents", "lire logo", "supprimer fiche", "retirer documents", "retirer logo"]);
  assert.deepEqual(journal, []);
  assert.equal(messageSuppression(0), "Entreprise supprimée.");
});

test("la base refuse la fiche malgré tout (ou n'en supprime aucune) : aucun fichier n'est touché", async () => {
  const phrase = "Cette entreprise a un devis signé ou déjà envoyé : elle ne peut pas être supprimée.";
  const refus = acces(true, { refusDeLaBase: phrase });
  assert.deepEqual(await supprimerEntreprise(ID, refus.a), { error: phrase });
  assert.equal(TOUCHE_FICHIERS(refus.gestes), false);
  const aucune = acces(true, { supprimees: 0 });
  assert.deepEqual(await supprimerEntreprise(ID, aucune.a), { error: "La suppression a échoué. Réessayez." });
  assert.equal(TOUCHE_FICHIERS(aucune.gestes), false);
  assert.deepEqual(await supprimerEntreprise("pas-un-id", acces(true).a), { error: "Entreprise introuvable." });
});

test("un fichier qui ne part pas : la fiche est partie, l'orphelin est journalisé avec son chemin, le message le dit", async () => {
  const { a, journal } = acces(true, { restes: { documents: ["x/attestation.pdf"], logo: ["x/logo.png"] } });
  assert.deepEqual(await supprimerEntreprise(ID, a), { supprimee: true, restes: 2 });
  assert.equal(journal.length, 1);
  assert.deepEqual(journal[0].chemins, ["x/attestation.pdf", "x/logo.png"]);
  assert.match(journal[0].message, /rattrapage du matin/);
  assert.equal(messageSuppression(2), "Entreprise supprimée ; 2 fichiers seront retirés plus tard.");
  assert.equal(messageSuppression(1), "Entreprise supprimée ; 1 fichier sera retiré plus tard.");
});

test("deleteCompany passe par supprimerEntreprise, vérifie le rôle, retire les fichiers par supprimerDuStockage et dit le résultat", () => {
  const source = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/actions.ts"), "utf8");
  const action = source.slice(source.indexOf("export async function deleteCompany"));
  assert.match(action, /supprimerEntreprise\(id,/);
  assert.match(action, /estAdministrateur: \(\) => isAdmin\(supabase, user\.id\)/);
  assert.match(action, /retirerDocuments: \(chemins\) => supprimerDuStockage\(/);
  assert.match(action, /retirerLogo: \(chemin\) => supprimerDuStockage\(/);
  assert.match(action, /\.or\("accepted_at\.not\.is\.null,signed_on_paper_on\.not\.is\.null,outcome\.eq\.gagne"\)/);
  assert.match(action, /from\("quote_envois"\)\.select\("id, quotes!inner\(company_id\)"\)\.eq\("quotes\.company_id", companyId\)/);
  assert.match(action, /redirect\(`\/entreprises\?supprimee=\$\{rendu\.restes\}`\)/);
  // Plus aucun effacement direct avant le contrôle.
  assert.doesNotMatch(source.slice(0, source.indexOf("export async function deleteCompany")), /\.from\("companies"\)\.delete\(\)/);
});
