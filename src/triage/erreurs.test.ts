import assert from "node:assert/strict";
import { test } from "node:test";
import { DEUX_GESTES, ECHEC, ETAT, IMPOSSIBLE, INTROUVABLE, RESERVE, RIEN_A_ANNULER, phraseErreurTri } from "./erreurs";

// Les refus des fonctions du Tri, dits en une phrase simple : un seul endroit, jamais le texte brut de la base.

test("chaque code a sa phrase simple", () => {
  assert.equal(phraseErreurTri({ code: "42501", message: "réservé à l'équipe" }), RESERVE);
  assert.equal(phraseErreurTri({ code: "22023", message: "quelque chose d'imprévu" }), IMPOSSIBLE);
  assert.equal(phraseErreurTri({ code: "P0002", message: "?" }), INTROUVABLE);
  assert.equal(phraseErreurTri({ code: "P0002", message: "?" }, "annuler"), RIEN_A_ANNULER);
  assert.equal(phraseErreurTri({ code: "55000", message: "?" }), ETAT);
  assert.equal(phraseErreurTri({ code: "XX000", message: "panne" }), ECHEC);
  assert.equal(phraseErreurTri(null), ECHEC, "réseau : aucune réponse");
});

test("deux gestes en même temps (40P01, et les autres croisements) : « Un autre geste vient de passer sur ce chantier : rechargez. »", () => {
  assert.equal(DEUX_GESTES, "Un autre geste vient de passer sur ce chantier : rechargez.");
  for (const code of ["40P01", "40001", "55P03"]) assert.equal(phraseErreurTri({ code, message: "deadlock detected" }), DEUX_GESTES);
});

test("les refus connus de la base ont leur propre phrase ; jamais le texte technique", () => {
  assert.equal(phraseErreurTri({ code: "22023", message: "écarter demande un motif" }), "Choisissez une raison pour l'écarter.");
  assert.equal(phraseErreurTri({ code: "22023", message: "plus tard : une date de demain à 180 jours" }), "Choisissez une date entre demain et dans 180 jours.");
  assert.equal(phraseErreurTri({ code: "22023", message: "entreprise désactivée : rien à décider pour elle" }), "Une de ces entreprises est désactivée : rien à décider pour elle. Rechargez la page.");
  assert.equal(
    phraseErreurTri({ code: "22023", message: "décision de l'ancien Tri : elle s'annule depuis la fiche du chantier" }, "annuler"),
    "Cette décision a été prise dans l'ancien Tri : annulez-la depuis la fiche du chantier.",
  );
  assert.equal(phraseErreurTri({ code: "P0002", message: "rien à annuler : ce geste est déjà défait ou remplacé" }, "annuler"), RIEN_A_ANNULER);
  assert.equal(
    phraseErreurTri({ code: "55000", message: "Ce chantier a des décisions prises pour une seule entreprise : annulez-les d'abord." }),
    "D'autres entreprises ont encore leur décision sur ce chantier : remettez-le à trier entreprise par entreprise.",
  );
  // Un texte connu sous un code inattendu ne passe pas pour un refus connu.
  assert.equal(phraseErreurTri({ code: "XX000", message: "écarter demande un motif" }), ECHEC);
});

test("migration 20261115260000 : YZ001 (la liste a changé) et l'effacement d'un résumé refusé quand des copies existent", async () => {
  const { COPIES, LISTE_CHANGEE } = await import("./erreurs");
  assert.equal(phraseErreurTri({ code: "YZ001", message: "La liste a changé : relisez le nombre avant d'écarter." }), LISTE_CHANGEE);
  assert.equal(LISTE_CHANGEE, "La liste a changé : relisez le nombre avant d'écarter.");
  assert.equal(phraseErreurTri({ code: "55000", message: "Ce chantier a des décisions prises pour une seule entreprise : annulez-les d'abord." }), COPIES);
  assert.equal(COPIES, "D'autres entreprises ont encore leur décision sur ce chantier : remettez-le à trier entreprise par entreprise.");
});

test("YZ002 (tri_decider avec p_attendu, 280000) : « Cette entreprise a décidé entre-temps : rechargez. »", () => {
  assert.equal(phraseErreurTri({ code: "YZ002", message: "Cette entreprise a décidé entre-temps : rechargez." }), "Cette entreprise a décidé entre-temps : rechargez.");
});

test("offre déposée (20261116190000) : « Remettre à trier », « Annuler » et la suppression refusés, dits en clair ; l'écriture directe du dépôt aussi", async () => {
  const { phraseErreurTri, OFFRE_DEPOSEE, OFFRE_DU_CHANTIER_DEPOSEE, GARDER_DU_DEPOT, DEPOT_PAR_SES_GESTES, RESERVE } = await import("./erreurs");
  assert.equal(phraseErreurTri({ code: "55000", message: "L'offre de cette entreprise est déposée : retirez d'abord le dépôt." }, "annuler"), OFFRE_DEPOSEE);
  assert.equal(phraseErreurTri({ code: "55000", message: "Une offre de ce chantier est déposée : retirez d'abord le dépôt." }), OFFRE_DU_CHANTIER_DEPOSEE);
  assert.equal(phraseErreurTri({ code: "55000", message: "Cette décision « Garder » vient du dépôt de l'offre : retirez d'abord le dépôt, puis remettez le chantier à trier." }, "annuler"), GARDER_DU_DEPOT);
  assert.equal(phraseErreurTri({ code: "42501", message: "Le dépôt d'une offre ne s'écrit que par « Offre déposée » ou « Retirer le dépôt »." }), DEPOT_PAR_SES_GESTES);
  assert.equal(phraseErreurTri({ code: "42501", message: "réservé à l'équipe" }), RESERVE);
});
