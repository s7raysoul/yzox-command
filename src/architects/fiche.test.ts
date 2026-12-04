import assert from "node:assert/strict";
import { test } from "node:test";
import { detacherAvant, introDuCanton, mailtoSur, phraseDuCanton, phraseDuJournal, provenance, quiEst, telSur } from "./fiche";

test("fiche : les phrases suivent la nature (bureau, personne, pas classée)", () => {
  assert.equal(quiEst("personne").ce, "cette personne");
  assert.equal(phraseDuCanton(null, null, "personne"), "Choisissez-le : la personne se retrouvera dans son canton.");
  assert.equal(phraseDuCanton(null, null, null), "Choisissez-le : la fiche se retrouvera dans son canton.");
  assert.equal(introDuCanton("bureau"), "Celui où se trouve le bureau.");
  assert.equal(introDuCanton("personne"), "Celui où elle travaille.");
  assert.equal(provenance("haute", "bureau"), "trouvé sur le site du bureau");
  assert.equal(provenance("haute", "personne"), "trouvé sur un site officiel");
  assert.equal(provenance("manuel", null), "saisi à la main");
  assert.equal(provenance(null, "bureau"), null);
  assert.equal(detacherAvant(0), undefined);
  assert.equal(detacherAvant(1), "D'abord détacher la personne rattachée");
  assert.equal(detacherAvant(3), "D'abord détacher ses 3 personnes");
});

test("fiche : la source du canton, « annuaire » comprise, jamais « Déduit de l'adresse » pour elle", () => {
  assert.match(phraseDuCanton("FR", "adresse", "bureau"), /^Déduit de l'adresse \(répertoire officiel des localités, swisstopo\)\.$/);
  assert.equal(phraseDuCanton("FR", "annuaire", "bureau"), "D'après le registre du commerce.");
  assert.equal(phraseDuCanton("FR", "main", "personne"), "Choisi à la main : il ne change plus avec l'adresse.");
});

test("fiche : le lien mailto ne porte que l'adresse ; le lien tel que des chiffres", () => {
  assert.equal(mailtoSur("info@bureau.ch"), "mailto:info@bureau.ch");
  assert.equal(mailtoSur(" Info.Dupont+devis@sous-domaine.bureau.ch "), "mailto:Info.Dupont+devis@sous-domaine.bureau.ch");
  for (const faux of ["info@x.ch?cc=y@z.ch", "info@x.ch&body=salut", "a b@x.ch", "info@x", "info@x.ch,autre@y.ch", "info@x.ch#a", "%0Acc@x.ch", null, ""]) {
    assert.equal(mailtoSur(faux), null, String(faux));
  }
  assert.equal(telSur("+41 21 000 00 00"), "tel:+41210000000");
  assert.equal(telSur("021 / 000.00.00"), "tel:0210000000");
  assert.equal(telSur("ab"), null);
});

test("fiche : l'historique de « ne plus contacter », du plus ancien au plus récent", () => {
  const noms = (id: string | null) => (id === "u1" ? "Fabrice" : id === "u2" ? "Marc" : null);
  assert.equal(phraseDuJournal([], noms), null);
  assert.equal(
    phraseDuJournal(
      [
        { n: 9, action: "retrait", le: "2026-12-03T10:00:00Z", par: "u2", raison: null },
        { n: 4, action: "pose", le: "2026-12-01T10:00:00Z", par: "u1", raison: "Demandé" },
        { n: 11, action: "pose", le: "2026-12-04T10:00:00Z", par: null, raison: null },
      ],
      noms,
    ),
    "Marquée le 1er décembre 2026 par Fabrice, retirée le 3 décembre 2026 par Marc, marquée le 4 décembre 2026.",
  );
});

test("phraseSansChantier : pour Vaud et Genève, la vraie raison ; sinon ce qui arrivera", async () => {
  const { phraseSansChantier } = await import("./fiche");
  assert.match(phraseSansChantier("VD", "ce bureau"), /^Pour un bureau de Vaud ou de Genève, l'application ne peut pas encore montrer ses mises à l'enquête/);
  assert.match(phraseSansChantier("GE", "ce bureau"), /ne donnent pas le nom de l'architecte\.$/);
  assert.match(phraseSansChantier("FR", "ce bureau"), /^Pas encore de chantier relié\. Les avis de Fribourg et de Neuchâtel qui citent ce bureau/);
});
