import assert from "node:assert/strict";
import { test } from "node:test";
import { commentPart, type LettreDestinataire } from "./destinataires";

// « Qui contacter » : pour chaque lettre, comment elle part et à qui (lettres par la poste au requérant, par e-mail…).

const l = (plus: Partial<LettreDestinataire>): LettreDestinataire => ({
  company_id: "c1",
  status: "brouillon",
  channel: null,
  recipient_kind: null,
  recipient_name: null,
  recipient_address: null,
  recipient_phone: null,
  recipient_email: null,
  ...plus,
});

test("par courrier au requérant : son nom, son adresse sur une ligne, et c'est un tiers (aucun lien qui sorte de la page)", () => {
  assert.deepEqual(commentPart(l({ channel: "courrier", recipient_kind: "requerant", recipient_name: " Jean  Essai ", recipient_address: "Rue de l'Essai 1\n1000 Lausanne" })), {
    canal: "courrier",
    texte: "Par courrier à Jean Essai",
    detail: "Rue de l'Essai 1, 1000 Lausanne",
    qui: "Requérant",
    tiers: true,
  });
});

test("par e-mail à l'architecte, par téléphone au propriétaire", () => {
  assert.deepEqual(commentPart(l({ channel: "email", recipient_kind: "architecte", recipient_email: "bureau@exemple.invalid", recipient_name: "Bureau Essai" })), {
    canal: "email",
    texte: "Par e-mail à bureau@exemple.invalid",
    detail: "Bureau Essai",
    qui: "Architecte",
    tiers: false,
  });
  assert.equal(commentPart(l({ channel: "telephone", recipient_kind: "proprietaire", recipient_phone: "021 000 00 00" }))?.texte, "Par téléphone : 021 000 00 00");
});

test("lettre d'avant le canal : l'e-mail s'il y en a un ; mise de côté ou sans rien : rien à dire", () => {
  assert.equal(commentPart(l({ recipient_email: "a@exemple.invalid" }))?.texte, "Par e-mail à a@exemple.invalid");
  assert.equal(commentPart(l({})), null);
  assert.equal(commentPart(l({ status: "ignore", channel: "courrier", recipient_name: "X" })), null);
});
