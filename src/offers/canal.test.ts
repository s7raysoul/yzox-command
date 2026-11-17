import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveRecipient } from "@/contacts/resolve";
import {
  canalDeLaLettre,
  colonnesDestinataire,
  departDeLaLettre,
  destinataireDuWord,
  enveloppeHorsEmail,
  gesteHorsEmail,
  partParEmail,
  refusCourrier,
} from "./canal";

// Comment part une lettre par entreprise (accord du 16.11.2026). Noms et adresses inventés, marqués « [Essai] ».

const COURRIER = {
  channel: "courrier",
  recipient_kind: "requerant",
  recipient_name: "[Essai] Requérant",
  recipient_email: null,
  recipient_phone: null,
  recipient_address: "[Essai] Route 1\n1700 Fribourg",
};
const TEXTE = "Madame, Monsieur,\n\nNous vous proposons nos services.";

test("colonnes d'une nouvelle lettre : celles de resolveRecipient (requérant FR par la poste, e-mail du bureau, rien)", () => {
  const requerant = resolveRecipient({
    source: "fr_fo",
    architect: null,
    architectContact: null,
    applicant: "[Essai] Requérant, [Essai] Route 1, 1700 Fribourg",
    owner: null,
    architectRecord: null,
  });
  assert.deepEqual(colonnesDestinataire(requerant), COURRIER);
  const bureau = resolveRecipient({
    source: "vd_camac",
    architect: "[Essai] Bureau",
    architectContact: null,
    applicant: null,
    owner: null,
    architectRecord: { email: "essai@example.invalid", phone: "021 000 00 00", address: null },
  });
  assert.deepEqual(colonnesDestinataire(bureau), {
    channel: "email",
    recipient_kind: "architecte",
    recipient_name: "[Essai] Bureau",
    recipient_email: "essai@example.invalid",
    recipient_phone: "021 000 00 00",
    recipient_address: null,
  });
  const rien = resolveRecipient({ source: "vd_camac", architect: null, architectContact: null, applicant: null, owner: null, architectRecord: null });
  assert.equal(colonnesDestinataire(rien).channel, null);
  assert.equal(colonnesDestinataire(rien).recipient_address, null);
});

test("une lettre d'avant, sans canal : son e-mail seul décide (par e-mail, sinon on ne sait pas)", () => {
  assert.equal(canalDeLaLettre({ recipient_email: "essai@example.invalid" }), "email");
  assert.equal(canalDeLaLettre({ recipient_email: "  " }), null);
  assert.equal(canalDeLaLettre({}), null);
  assert.equal(partParEmail({ recipient_email: "essai@example.invalid" }), true);
  assert.equal(partParEmail(COURRIER), false);
  assert.equal(destinataireDuWord({ recipient_email: "essai@example.invalid" }), null);
});

test("ce que l'écran dit du départ", () => {
  assert.equal(departDeLaLettre({ channel: "email", recipient_email: "essai@example.invalid" }), "Par e-mail à essai@example.invalid");
  assert.equal(departDeLaLettre(COURRIER), "Par courrier à [Essai] Requérant, 1700 Fribourg");
  assert.equal(departDeLaLettre({ channel: "courrier" }), "Par courrier (adresse à compléter)");
  assert.equal(departDeLaLettre({ channel: "telephone", recipient_phone: "026 000 00 00" }), "Par téléphone : 026 000 00 00");
  assert.equal(departDeLaLettre({ channel: "telephone" }), null);
  assert.equal(departDeLaLettre({}), null);
});

test("enveloppe et bloc du Word : nom puis adresse ; nom puis numéro pour le téléphone", () => {
  assert.deepEqual(destinataireDuWord(COURRIER), ["[Essai] Requérant", "[Essai] Route 1", "1700 Fribourg"]);
  assert.deepEqual(enveloppeHorsEmail(COURRIER), ["[Essai] Requérant", "[Essai] Route 1", "1700 Fribourg"]);
  assert.deepEqual(enveloppeHorsEmail({ channel: "telephone", recipient_name: "[Essai] Bureau", recipient_phone: "026 000 00 00" }), [
    "[Essai] Bureau",
    "026 000 00 00",
  ]);
  assert.equal(enveloppeHorsEmail({ channel: "email", recipient_email: "essai@example.invalid" }), null);
});

test("au courrier à poster : par la poste, nom, adresse avec NPA, lettre écrite sans « [à compléter] »", () => {
  assert.equal(refusCourrier({ ...COURRIER, cover_letter: TEXTE }), null);
  assert.equal(refusCourrier({ channel: "email", recipient_email: "essai@example.invalid", cover_letter: TEXTE }), "Cette lettre ne part pas par la poste.");
  assert.equal(refusCourrier({ ...COURRIER, recipient_name: " ", cover_letter: TEXTE }), "Indiquez le nom du destinataire.");
  assert.equal(refusCourrier({ ...COURRIER, recipient_address: "[Essai] Route 1", cover_letter: TEXTE }), "Adresse incomplète : complétez-la.");
  assert.equal(refusCourrier({ ...COURRIER, cover_letter: "" }), "La lettre est vide : écrivez-la d'abord.");
  assert.equal(refusCourrier({ ...COURRIER, cover_letter: `${TEXTE} [à compléter]` }), "Remplacez d'abord les « [à compléter] » de la lettre.");
});

test("geste d'une lettre hors e-mail : au courrier, déjà dedans, à compléter, appeler ; rien pour l'e-mail", () => {
  const href = "/projets/p/offre/c";
  assert.deepEqual(gesteHorsEmail({ ...COURRIER, status: "brouillon", cover_letter: TEXTE }, href), { type: "courrier", label: "Mettre au courrier à poster" });
  assert.deepEqual(gesteHorsEmail({ ...COURRIER, status: "pret", cover_letter: TEXTE }, href), { type: "link", label: "Voir les lettres à imprimer", href: "/lettres-a-imprimer" });
  assert.deepEqual(gesteHorsEmail({ ...COURRIER, status: "brouillon", cover_letter: "" }, href), { type: "link", label: "Compléter le texte", href: `${href}#texte` });
  assert.deepEqual(gesteHorsEmail({ ...COURRIER, recipient_address: null, status: "brouillon", cover_letter: TEXTE }, href), {
    type: "link",
    label: "Ouvrir la lettre",
    href,
  });
  assert.deepEqual(gesteHorsEmail({ channel: "telephone", recipient_phone: "026 000 00 00" }, href), {
    type: "tel",
    label: "Appeler le 026 000 00 00",
    href: "tel:0260000000",
  });
  assert.equal(gesteHorsEmail({ channel: "email", recipient_email: "essai@example.invalid" }, href), null);
  assert.equal(gesteHorsEmail({}, href), null);
});

test("fiche : l'état d'une lettre par la poste dit « Au courrier à poster » ou « Postée le … », jamais « Prêt à envoyer »", async () => {
  const { etatLettreParLaPoste } = await import("./canal");
  const date = () => "15 novembre 2026";
  assert.deepEqual(etatLettreParLaPoste({ kind: "prise_de_contact", channel: "courrier", status: "pret" }, date), { label: "Au courrier à poster", tone: "neutral" });
  assert.deepEqual(etatLettreParLaPoste({ kind: "prise_de_contact", channel: "courrier", status: "envoye", sent_at: "2026-11-15T08:00:00Z" }, date), {
    label: "Postée le 15 novembre 2026",
    tone: "success",
  });
  assert.equal(etatLettreParLaPoste({ kind: "prise_de_contact", channel: "courrier", status: "brouillon" }, date), null);
  assert.equal(etatLettreParLaPoste({ kind: "prise_de_contact", channel: "email", status: "pret" }, date), null);
  assert.equal(etatLettreParLaPoste({ kind: "offre", channel: "courrier", status: "pret" }, date), null);
});
