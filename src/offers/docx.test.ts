import assert from "node:assert/strict";
import { test } from "node:test";
import { blocDestinataire } from "./docx";

// Bloc du destinataire du Word (accord du 16.11.2026) : nom et adresse de la lettre quand ils sont connus, sinon exactement
// le bloc d'avant. Noms inventés, marqués « [Essai] ».

const projet = {
  contracting_authority: "[Essai] Commune",
  commune: "Fribourg",
  architect: "[Essai] Bureau",
  architect_contact: "[Essai] Rue 2, 1700 Fribourg",
  address: "[Essai] Chemin 3",
};

test("sans destinataire : le bloc d'avant (architecte de l'avis, ou « À l'attention de l'architecte du projet »)", () => {
  const avant = ["[Essai] Bureau", "[Essai] Rue 2", "1700 Fribourg"];
  assert.deepEqual(blocDestinataire("prise_de_contact", projet), avant);
  assert.deepEqual(blocDestinataire("prise_de_contact", projet, null), avant);
  assert.deepEqual(blocDestinataire("prise_de_contact", projet, []), avant);
  assert.deepEqual(blocDestinataire("prise_de_contact", { ...projet, architect: null }), [
    "À l'attention de l'architecte du projet",
    "[Essai] Chemin 3",
    "Fribourg",
  ]);
});

test("avec destinataire : son nom et son adresse ; une offre garde l'adjudicateur", () => {
  const lettre = ["[Essai] Requérant", "[Essai] Route 1", "1700 Fribourg"];
  assert.deepEqual(blocDestinataire("prise_de_contact", projet, lettre), lettre);
  assert.deepEqual(blocDestinataire("offre", projet, lettre), ["[Essai] Commune", "Fribourg"]);
});

test("le Word d'une lettre qui ne part pas par la poste : exactement le bloc d'avant ce lot (point 4)", async () => {
  const { destinataireDuWordSelonCanal } = await import("./canal");
  const avant = blocDestinataire("prise_de_contact", projet);
  const nomEtAdresse = { recipient_name: "[Essai] Requérant", recipient_address: "[Essai] Route 1\n1700 Fribourg" };
  for (const channel of ["email", "telephone", null, undefined]) {
    const d = destinataireDuWordSelonCanal({ kind: "prise_de_contact", channel, ...nomEtAdresse });
    assert.equal(d, null, String(channel));
    assert.deepEqual(blocDestinataire("prise_de_contact", projet, d), avant);
  }
  // Seule une lettre par la poste prend son nom et son adresse ; une offre jamais.
  assert.deepEqual(destinataireDuWordSelonCanal({ kind: "prise_de_contact", channel: "courrier", ...nomEtAdresse }), ["[Essai] Requérant", "[Essai] Route 1", "1700 Fribourg"]);
  assert.equal(destinataireDuWordSelonCanal({ kind: "offre", channel: "courrier", ...nomEtAdresse }), null);
});

test("tour 14, point 2 : le Word d'une lettre partie porte la date de son départ (l'envoi, ou le dépôt de l'offre) ; sinon la date du jour", async () => {
  const { buildOfferDocx, dateDuWord } = await import("./docx");
  const { unzipSync, strFromU8 } = await import("fflate");
  const le17 = new Date("2026-11-17T10:00:00Z");
  assert.equal(dateDuWord({ kind: "prise_de_contact", status: "envoye", sent_at: "2026-11-05T09:00:00Z" }, le17).toISOString(), "2026-11-05T09:00:00.000Z");
  assert.equal(dateDuWord({ kind: "prise_de_contact", status: "pret", sent_at: null }, le17), le17);
  assert.equal(dateDuWord({ kind: "offre", status: "pret", sent_at: "2026-11-02T09:00:00Z", depose_le: "2026-11-10T15:00:00Z" }, le17).toISOString(), "2026-11-10T15:00:00.000Z");
  assert.equal(dateDuWord({ kind: "offre", status: "envoye", sent_at: "2026-11-02T09:00:00Z", depose_le: null }, le17), le17, "les questions parties ne datent pas l'offre");
  assert.equal(dateDuWord({ kind: "prise_de_contact", status: "envoye", sent_at: "pas une date" }, le17), le17);
  // Le fichier lui-même : avant (sans date), le jour de l'export ; avec la date du départ, « Bulle, le 5 novembre 2026 ».
  const company = { name: "[Essai] Entreprise", legal_name: null, address: "[Essai] Rue 1", phone: null, email: null, website: null, uid_number: null, base_locality: "Bulle", signatory_name: null, signatory_role: null, signature: null } as never;
  const project = { ...projet, title: "[Essai] Chantier", description: null } as never;
  const content = { cover_letter: "[Essai] Lettre", email_subject: "", email_body: "", questions: [] } as never;
  const texte = async (date?: Date) => strFromU8(unzipSync(new Uint8Array(await buildOfferDocx({ kind: "prise_de_contact", content, company, project, date })))["word/document.xml"]);
  assert.ok((await texte(dateDuWord({ kind: "prise_de_contact", status: "envoye", sent_at: "2026-11-05T09:00:00Z" }, le17))).includes("Bulle, le 5 novembre 2026"));
  const aujourdhui = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Zurich" }).format(new Date());
  assert.ok((await texte()).includes(`Bulle, le ${aujourdhui}`), "sans date : le jour de l'export, comme avant");
});
