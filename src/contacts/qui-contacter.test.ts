import assert from "node:assert/strict";
import { test } from "node:test";
import { quiContacterDe } from "./qui-contacter";
import { colonnesDestinataire } from "@/offers/canal";
import { resolveRecipient } from "./resolve";

// « Qui contacter » avant « Garder » : la même lecture que la lettre qui naîtra. Noms et adresses inventés, « [Essai] ».

const avis = (extra: Record<string, unknown> = {}) => ({ source: "fr_fo", architect: null, architect_contact: null, applicant: null, owner: null, architects: null, ...extra });

test("l'avis ne donne ni architecte ni adresse, mais le requérant avec son adresse : la lettre partira par la poste au requérant", () => {
  const q = quiContacterDe(avis({ applicant: "[Essai] Jean Exemple, Route de l'Essai 2, 1700 Fribourg" }));
  assert.deepEqual([q.canal, q.sorte, q.particulier, q.nom, q.adresse], ["courrier", "requerant", true, "[Essai] Jean Exemple", ["Route de l'Essai 2", "1700 Fribourg"]]);
  assert.equal(q.manque, null);
  // C'est exactement ce que la lettre portera à sa création (createDraft → colonnesDestinataire(resolveRecipient)).
  const lettre = colonnesDestinataire(resolveRecipient({ source: "fr_fo", architect: null, architectContact: null, applicant: "[Essai] Jean Exemple, Route de l'Essai 2, 1700 Fribourg", owner: null, architectRecord: null }));
  assert.deepEqual([lettre.channel, lettre.recipient_kind, lettre.recipient_name], [q.canal, q.sorte, q.nom]);
});

test("e-mail du bureau d'abord ; personne : canal nul et la raison", () => {
  const bureau = quiContacterDe(avis({ source: "vd_camac", architect: "[Essai] Bureau", architects: { email: "bureau@example.invalid", phone: null, address: null } }));
  assert.deepEqual([bureau.canal, bureau.sorte, bureau.particulier, bureau.email], ["email", "architecte", false, "bureau@example.invalid"]);
  const personne = quiContacterDe(avis({ source: "vd_camac" }));
  assert.deepEqual([personne.canal, personne.manque], [null, "L'avis vaudois ne nomme pas l'architecte."]);
});
