import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FormulaireEmail } from "./envoi-vues";
import { MONTANT_CHANGE, propositionDEmail, remplirLEmail } from "./email-propose";
import { depuisServeur, posteVide, totaux } from "./postes";

// Relecture B2 : l'e-mail proposé suit le devis du moment (montant, adresse), pas celui de l'ouverture de la page.

const ENTREPRISE = { signature: null, signatory_name: "[Essai] Paul Exemple", signatory_role: null, legal_name: "FS Carrelage Sàrl", name: "FS Carrelage", phone: null, website: null };

test("nouveau devis vide, trois postes ajoutés, l'e-mail du client saisi : le panneau montre l'adresse et le bon montant", () => {
  // La page s'ouvre sur un devis vide (CHF 0.00, sans e-mail) ; puis le patron tape trois postes et l'e-mail.
  const aLOuverture = propositionDEmail({ numero: "2026-002", titre: "Balcons", totalTTC: 0, options: 0, emailClient: "", entreprise: ENTREPRISE });
  assert.match(aLOuverture.message, /CHF 0\.00 TTC/);
  const postes = [
    { ...posteVide(), designation: "Dépose de carrelage", quantite: "20", prix: "31.55" },
    { ...posteVide(), designation: "Carrelage extérieur", quantite: "20", prix: "61.70" },
    { ...posteVide(), designation: "Plinthe", quantite: "8", prix: "17.10" },
  ];
  const maintenant = propositionDEmail({ numero: "2026-002", titre: "Balcons", totalTTC: totaux(postes).gross, options: 0, emailClient: "essai@exemple.ch", entreprise: ENTREPRISE });
  const { saisi, avis } = remplirLEmail(null, maintenant);
  assert.equal(avis, null);
  const html = renderToStaticMarkup(createElement(FormulaireEmail, { valeurs: { ...saisi, avance: false }, onChanger: () => {}, signatureAvance: null, jour: "17 novembre 2026" }));
  assert.match(html, /value="essai@exemple\.ch"/, "le champ « À » n'est plus vide");
  assert.match(html, /CHF 2&#x27;163\.95 TTC|CHF 2'163\.95 TTC/, "le montant des trois postes");
  assert.doesNotMatch(html, /CHF 0\.00/);
});

test("rouvert après une correction : un message non retouché suit le nouveau montant ; retouché, il est refait et on le dit", () => {
  const p1 = propositionDEmail({ numero: "2026-001", titre: "Balcons", totalTTC: totaux(depuisServeur([])).gross + 147.9, options: 0, emailClient: "essai@exemple.ch", entreprise: ENTREPRISE });
  const p2 = { ...propositionDEmail({ numero: "2026-001", titre: "Balcons", totalTTC: 2387.7, options: 0, emailClient: "essai@exemple.ch", entreprise: ENTREPRISE }) };
  // Pas retouché : suit, sans avis.
  assert.deepEqual(remplirLEmail({ propose: p1, saisi: { a: p1.a, objet: p1.objet, message: p1.message } }, p2), { saisi: { a: p2.a, objet: p2.objet, message: p2.message }, avis: null });
  // Retouché puis le montant change : refait, et dit.
  const r = remplirLEmail({ propose: p1, saisi: { a: p1.a, objet: p1.objet, message: `${p1.message}\nÀ bientôt.` } }, p2);
  assert.equal(r.avis, MONTANT_CHANGE);
  assert.match(r.saisi.message, /CHF 2'387\.70 TTC/);
  // Retouché, même montant : la retouche est gardée.
  const garde = remplirLEmail({ propose: p2, saisi: { a: p2.a, objet: p2.objet, message: "Mon texte" } }, p2);
  assert.equal(garde.saisi.message, "Mon texte");
  // Une adresse tapée à la main est gardée.
  assert.equal(remplirLEmail({ propose: p2, saisi: { a: "autre@exemple.ch", objet: p2.objet, message: p2.message } }, p2).saisi.a, "autre@exemple.ch");
});
