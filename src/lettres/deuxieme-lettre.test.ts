import assert from "node:assert/strict";
import { test } from "node:test";
import {
  datesDeRelance,
  etatDeuxiemeLettre,
  lienDeuxiemeLettre,
  manqueDuDestinataire,
  messagePostee,
  nomDeLaLettre,
  phraseDeLEtat,
  refusDeLaDeuxieme,
  suiteDesRelances,
  type RelanceVue,
} from "./deuxieme-lettre";

// Données simulées seulement (la table relances_postales n'est pas encore dans la base locale).
const R = (o: Partial<RelanceVue>): RelanceVue => ({ id: "r1", rang: 1, statut: "preparation", imprimee_le: null, postee_le: null, prochaine_relance_le: null, ...o });

test("deuxième lettre : où elle en est", () => {
  assert.equal(etatDeuxiemeLettre(R({}), false), "a_completer");
  assert.equal(etatDeuxiemeLettre(R({}), true), "a_imprimer");
  assert.equal(etatDeuxiemeLettre(R({ imprimee_le: "2026-11-17T10:00:00Z" }), true), "imprimee");
  assert.equal(etatDeuxiemeLettre(R({ statut: "postee" }), true), "postee");
});

test("deuxième lettre : son nom selon le rang", () => {
  assert.equal(nomDeLaLettre(1), "Deuxième lettre");
  assert.equal(nomDeLaLettre(2), "Troisième lettre");
  assert.equal(nomDeLaLettre(3), "Lettre de relance n° 4");
  assert.equal(nomDeLaLettre(9), "Lettre de relance n° 10");
});

test("deuxième lettre : le destinataire, comme la base (un nom, une adresse avec un NPA)", () => {
  assert.equal(manqueDuDestinataire({ recipient_name: "Bureau Martin", recipient_address: "Rue du Lac 4\n1096 Cully" }), null);
  assert.equal(manqueDuDestinataire({ recipient_name: "Bureau Martin", recipient_address: "Rue du Lac 4" }), "l'adresse du destinataire, avec son numéro postal");
  assert.equal(manqueDuDestinataire({ recipient_name: " ", recipient_address: "1096 Cully" }), "le nom du destinataire");
  assert.equal(manqueDuDestinataire({ recipient_name: null, recipient_address: null }), "le nom et l'adresse du destinataire");
});

test("deuxième lettre : ce qui la retient dans « Lettres à imprimer »", () => {
  const dest = { recipient_name: "Bureau Martin", recipient_address: "1096 Cully" };
  assert.equal(refusDeLaDeuxieme({ objet: "Votre projet", texte: "Madame, Monsieur,\n\nNous vous avons écrit le 5 novembre.", ...dest }), null);
  assert.equal(refusDeLaDeuxieme({ objet: null, texte: "Nous vous avons écrit le [à compléter : date de la première lettre].", ...dest }), "un passage reste à compléter : ouvrez-la pour le faire.");
  assert.equal(refusDeLaDeuxieme({ objet: "[Lot]", texte: "[à compléter : commune du projet]", ...dest }), "2 passages restent à compléter : ouvrez-la pour le faire.");
  assert.equal(refusDeLaDeuxieme({ objet: null, texte: "Bonjour.", recipient_name: "Bureau Martin", recipient_address: "" }), "il manque l'adresse du destinataire, avec son numéro postal : ouvrez-la pour le compléter.");
});

test("deuxième lettre : la phrase sous le titre", () => {
  assert.equal(phraseDeLEtat("a_completer", { passages: 1, manque: null, imprimeeLe: null, posteeLe: null, prochaine: null }), "Avant de l'imprimer, complétez 1 passage.");
  assert.equal(phraseDeLEtat("a_completer", { passages: 2, manque: "le nom du destinataire", imprimeeLe: null, posteeLe: null, prochaine: null }), "Avant de l'imprimer, complétez 2 passages et le nom du destinataire.");
  assert.equal(phraseDeLEtat("a_completer", { passages: 0, manque: null, imprimeeLe: null, posteeLe: null, prochaine: null }), "Pas encore prête à imprimer : rechargez la page.");
  assert.equal(phraseDeLEtat("imprimee", { passages: 0, manque: null, imprimeeLe: "17 novembre 2026", posteeLe: null, prochaine: null }), "Imprimée le 17 novembre 2026. Une fois à la poste, dites-le ici.");
  assert.equal(phraseDeLEtat("postee", { passages: 0, manque: null, imprimeeLe: null, posteeLe: "17 novembre 2026", prochaine: "vendredi 27 novembre" }), "Postée le 17 novembre 2026. Prochaine relance le vendredi 27 novembre.");
  assert.equal(messagePostee(nomDeLaLettre(1), "vendredi 27 novembre"), "Deuxième lettre notée postée. Prochaine relance le vendredi 27 novembre.");
});

test("deuxième lettre : les dates proposées à « Oui, postée », entre demain et 180 jours", () => {
  assert.deepEqual(datesDeRelance("2026-11-27", "2026-11-17"), { min: "2026-11-18", max: "2027-05-16", choix: ["2026-11-27", "2026-12-04", "2026-12-11"] });
  // Une date proposée hors des bornes n'est pas proposée.
  assert.deepEqual(datesDeRelance("2027-05-10", "2026-11-17").choix, ["2027-05-10"]);
});

test("deuxième lettre : sur la lettre partie, celle en préparation s'ouvre ; la suivante prend son rang", () => {
  assert.deepEqual(suiteDesRelances([]), { enPreparation: null, dernierePostee: null, derniereAnnulee: null, prochaine: "Lui écrire une deuxième lettre" });
  const postee = R({ id: "a", rang: 1, statut: "postee", postee_le: "2026-11-10T09:00:00Z" });
  const enCours = R({ id: "b", rang: 2 });
  assert.deepEqual(suiteDesRelances([enCours, postee]), { enPreparation: enCours, dernierePostee: postee, derniereAnnulee: null, prochaine: "Lui écrire une lettre de relance n° 4" });
  assert.equal(suiteDesRelances([postee]).prochaine, "Lui écrire une troisième lettre");
  assert.equal(lienDeuxiemeLettre("p", "c", "r"), "/chantiers/p/lettre/c/relance/r");
});

test("le papier d'une lettre de relance postée suit la formule gardée à l'impression, comme le PDF", async () => {
  const { formuleDuPapier } = await import("./deuxieme-lettre");
  assert.deepEqual(formuleDuPapier({ statut: "postee", formule_appel: "Madame Dupont," }), { partie: true, formule: "Madame Dupont," });
  // En préparation, ou annulée (jamais partie) : la civilité choisie aujourd'hui, rien de gardé.
  assert.deepEqual(formuleDuPapier({ statut: "preparation", formule_appel: "Madame Dupont," }), { partie: false, formule: null });
  assert.deepEqual(formuleDuPapier({ statut: "annulee", formule_appel: null }), { partie: false, formule: null });
  // La même règle que relancesDuPdf (partie: Boolean(gardee), formule: gardee), et l'écran la passe au papier.
  const { readFileSync } = await import("node:fs");
  const pdf = readFileSync("src/offers/relance-postale-serveur.ts", "utf8");
  assert.ok(pdf.includes('const gardee = r.statut === "postee" ? r.formule_appel : null;') && pdf.includes("partie: Boolean(gardee),"));
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/relance/[relanceId]/page.tsx", "utf8");
  assert.ok(page.includes("...formuleDuPapier(r)"), "l'écran de la relance passe la formule gardée au papier");
  assert.ok(!page.includes("partie: false"), "plus de papier forcé « pas encore parti »");
});

test("ce qu'une lettre de relance relance : la première, puis la dernière lettre de relance postée", async () => {
  const { phraseDeSuite } = await import("./deuxieme-lettre");
  assert.equal(phraseDeSuite({ annulee: false, premiereLe: "5 novembre 2026", precedente: null }), "Elle relance la lettre postée le 5 novembre 2026, restée sans réponse.");
  assert.equal(
    phraseDeSuite({ annulee: false, premiereLe: "5 novembre 2026", precedente: { nom: nomDeLaLettre(1), le: "17 novembre 2026" } }),
    "Elle relance la deuxième lettre postée le 17 novembre 2026, restée sans réponse.",
  );
  assert.equal(
    phraseDeSuite({ annulee: true, premiereLe: "5 novembre 2026", precedente: { nom: nomDeLaLettre(1), le: "17 novembre 2026" } }),
    "Elle devait relancer la deuxième lettre postée le 17 novembre 2026. Elle ne s'imprime plus.",
  );
  assert.equal(phraseDeSuite({ annulee: false, premiereLe: null, precedente: null }), null);
});

test("lettre de relance annulée d'office (le suivi terminé) : dite sur les deux écrans, jamais à imprimer", () => {
  const postee = R({ id: "a", rang: 1, statut: "postee", postee_le: "2026-11-10T09:00:00Z" });
  const annulee = R({ id: "b", rang: 2, statut: "annulee", annulee_le: "2026-11-17T10:00:00Z" });
  // L'écran de la relance : ni « à compléter », ni « à imprimer », même prête.
  assert.equal(etatDeuxiemeLettre(annulee, true), "annulee");
  assert.equal(etatDeuxiemeLettre(annulee, false), "annulee");
  assert.equal(
    phraseDeLEtat("annulee", { passages: 0, manque: null, imprimeeLe: null, posteeLe: null, prochaine: null, annuleeLe: "17 novembre 2026" }),
    "Annulée le 17 novembre 2026 : le suivi de la lettre est terminé.",
  );
  // L'écran de la lettre : l'annulée n'est pas « en préparation », elle se dit à part ; la dernière postée reste dite.
  const s = suiteDesRelances([annulee, postee]);
  assert.equal(s.enPreparation, null);
  assert.equal(s.dernierePostee, postee);
  assert.equal(s.derniereAnnulee, annulee);
  // Une annulée suivie d'une nouvelle (le suivi rouvert) n'est plus la dernière : elle ne se dit plus.
  assert.equal(suiteDesRelances([annulee, postee, R({ id: "c", rang: 3 })]).derniereAnnulee, null);
});

test("deuxième lettre : « Lettres à imprimer » dit ce que fait « Oui, postées »", async () => {
  const { introPostees, messagePostees } = await import("./deuxieme-lettre");
  assert.equal(introPostees({ premieres: 1, deuxiemes: 0 }), "Chaque chantier passe à « Contacté » ; le suivi de la lettre démarre aujourd'hui.");
  assert.equal(introPostees({ premieres: 0, deuxiemes: 1 }), "La lettre de relance pose la date de la relance suivante.");
  assert.equal(introPostees({ premieres: 2, deuxiemes: 2 }), "Chaque chantier passe à « Contacté » ; le suivi des 2 lettres démarre aujourd'hui. Les 2 lettres de relance posent chacune la date de la relance suivante.");
  assert.equal(messagePostees({ premieres: 0, deuxiemes: 1 }), "Lettre de relance notée postée : la relance suivante est posée.");
  assert.equal(messagePostees({ premieres: 2, deuxiemes: 0 }), "2 lettres postées : chaque chantier passe à « Contacté ».");
  assert.equal(messagePostees({ premieres: 1, deuxiemes: 1 }), "2 lettres postées : les premières font passer leur chantier à « Contacté », les lettres de relance posent la relance suivante.");
});

// Relecture finale du lot 4 (point 2) : « C'est posté » seulement pour une lettre imprimée dans son texte actuel.
test("deuxième lettre : « C'est posté » ne se propose qu'imprimée, et le panneau ne parle d'impression que si elle a eu lieu", async () => {
  const { peutDirePostee, introPostee } = await import("./deuxieme-lettre");
  assert.equal(peutDirePostee("a_imprimer", false), false);
  assert.equal(peutDirePostee("a_imprimer", true), true);
  assert.equal(peutDirePostee("imprimee", false), true);
  assert.equal(peutDirePostee("a_completer", true), false);
  assert.equal(peutDirePostee("postee", true), false);
  assert.equal(introPostee("17 novembre 2026", false), "Elle reste datée du 17 novembre 2026, le jour de son impression, et ne se modifie plus ensuite.");
  assert.equal(introPostee(null, true), "Elle reste datée d'aujourd'hui, le jour de son impression, et ne se modifie plus ensuite.");
  assert.equal(introPostee(null, false), "Imprimez-la d'abord : le texte a changé depuis l'impression.");
});

// Relecture finale du lot 4 (point 7) : le nom suit le numéro rendu par la base (relance_postale_numero).
test("lettre de relance : son nom selon son numéro", async () => {
  const { nomDeLaRelance, nomDeLaRelanceEnPhrase } = await import("./deuxieme-lettre");
  assert.equal(nomDeLaRelance(2), "Deuxième lettre");
  assert.equal(nomDeLaRelance(3), "Troisième lettre");
  assert.equal(nomDeLaRelance(4), "Lettre de relance n° 4");
  assert.equal(nomDeLaRelanceEnPhrase(3), "troisième lettre");
  assert.equal(nomDeLaRelanceEnPhrase(5), "lettre de relance n° 5");
});
