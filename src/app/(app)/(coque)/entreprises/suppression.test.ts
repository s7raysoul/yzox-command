import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ENTREPRISE_A_DEVIS_SIGNE, SUPPRESSION_RESERVEE, supprimerEntreprise, type AccesSuppression } from "./suppression";

const ID = "5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e";

/** De faux accès qui notent chaque geste : rien ne touche une base. */
function acces(admin: boolean, refus?: string, { signe = false, envoye = false, supprimees = 1 } = {}) {
  const gestes: string[] = [];
  const a: AccesSuppression = {
    estAdministrateur: async () => admin,
    aUnDevisSigne: async () => {
      gestes.push("lire devis signés");
      return signe;
    },
    aUnDevisEnvoye: async () => {
      gestes.push("lire devis envoyés");
      return envoye;
    },
    cheminsDocuments: async () => {
      gestes.push("lire documents");
      return ["x/attestation.pdf"];
    },
    retirerDocuments: async () => {
      gestes.push("retirer documents");
    },
    cheminLogo: async () => {
      gestes.push("lire logo");
      return "x/logo.png";
    },
    retirerLogo: async () => {
      gestes.push("retirer logo");
    },
    supprimerFiche: async () => {
      gestes.push("supprimer fiche");
      return refus ? { error: refus } : { supprimees };
    },
  };
  return { a, gestes };
}

test("suppression d'une entreprise : un membre est refusé en clair, et rien n'est retiré", async () => {
  const { a, gestes } = acces(false);
  assert.deepEqual(await supprimerEntreprise(ID, a), { error: SUPPRESSION_RESERVEE });
  assert.deepEqual(gestes, []);
});

test("suppression d'une entreprise : un administrateur supprime la fiche d'abord, puis seulement ses fichiers", async () => {
  const { a, gestes } = acces(true);
  assert.deepEqual(await supprimerEntreprise(ID, a), { supprimee: true });
  assert.deepEqual(gestes, ["lire devis signés", "lire devis envoyés", "lire documents", "lire logo", "supprimer fiche", "retirer documents", "retirer logo"]);
});

test("suppression d'une entreprise qui a un devis signé : refusée en clair, rien n'est touché (ni fichiers, ni fiche)", async () => {
  const { a, gestes } = acces(true, undefined, { signe: true });
  assert.deepEqual(await supprimerEntreprise(ID, a), { error: ENTREPRISE_A_DEVIS_SIGNE });
  assert.deepEqual(gestes, ["lire devis signés"]);
});

test("suppression d'une entreprise : la base refuse (YZ016 ou autre) ou ne supprime rien : les fichiers restent", async () => {
  const refusee = acces(true, ENTREPRISE_A_DEVIS_SIGNE);
  assert.deepEqual(await supprimerEntreprise(ID, refusee.a), { error: ENTREPRISE_A_DEVIS_SIGNE });
  assert.equal(refusee.gestes.some((g) => g.startsWith("retirer")), false);
  const rien = acces(true, undefined, { supprimees: 0 });
  assert.deepEqual(await supprimerEntreprise(ID, rien.a), { error: "La suppression a échoué. Réessayez." });
  assert.equal(rien.gestes.some((g) => g.startsWith("retirer")), false);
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

test("une entreprise qui a des devis déjà envoyés ne se supprime pas : refus clair avant de toucher aux fichiers", async () => {
  const { ENTREPRISE_A_DEVIS_ENVOYES } = await import("./suppression");
  const { a, gestes } = acces(true, undefined, { envoye: true });
  assert.deepEqual(await supprimerEntreprise(ID, a), { error: ENTREPRISE_A_DEVIS_ENVOYES });
  assert.deepEqual(gestes, ["lire devis signés", "lire devis envoyés"]);
  // L'action lit les devis envoyés par sent_at et par le journal ; signé = en ligne, sur papier ou noté gagné.
  const action = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/actions.ts"), "utf8");
  assert.match(action, /\.or\("accepted_at\.not\.is\.null,signed_on_paper_on\.not\.is\.null,outcome\.eq\.gagne"\)/);
  assert.match(action, /from\("quote_envois"\)\.select\("id, quotes!inner\(company_id\)"\)\.eq\("quotes\.company_id", companyId\)/);
});
