import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { quoteFileName, titreDuPdf } from "./document";
import { chantierEcrit } from "./chantier-ecrit";
import { quoteEmail } from "./email";
import { quoteEmailHtml } from "./email-html";

// Décision du patron du 17.11.2026 (point A), relue le 18.11.2026 : sans chantier indiqué, rien de ce que reçoit le client ne
// redit son nom comme chantier. L'encadré de l'e-mail (le titre en gras au-dessus du bouton), le nom du fichier joint ou
// téléchargé et la propriété « Titre » du PDF suivent la règle de l'objet (chantierEcrit). Avec un chantier : rien ne change,
// au caractère près (empreintes de la sortie entière, prises avant le changement). Aucun envoi.

const ENTREPRISE = "[Essai] Couverture SA";
const company = { name: ENTREPRISE, legal_name: null, signature: "[Essai] Couverture SA\nRue 1", signatory_name: null, signatory_role: null, phone: null, website: null } as never;
const html = (titre: string, client: string | null, options: number) => {
  const { body } = quoteEmail({ number: "2026-099", title: titre, client_name: client }, company, { gross: 1081, options });
  return quoteEmailHtml(body, {
    url: "https://devis.example.invalid/devis/accepter/abc",
    number: "2026-099",
    // Comme src/quotes/send.ts : le chantier tel que le client le lit (QuoteDocument.chantier).
    title: chantierEcrit(titre, client),
    gross: 1081,
    validUntil: "Valable jusqu'au 18 décembre 2026",
    companyName: ENTREPRISE,
    options,
  });
};
const empreinte = (t: string) => createHash("sha256").update(t).digest("hex");

test("avec un chantier : l'e-mail HTML, le nom du fichier et le titre du PDF sont ceux d'avant, au caractère près", () => {
  assert.equal(empreinte(html("Villa [Essai], Pully", "M. Martin", 0)), "f20251f2bb2cc60dbba78f067c105a186b5787c2c58713dd832647c61a77de46");
  assert.equal(empreinte(html("Villa [Essai], Pully", "M. Martin", 2)), "49b7a228133803997fc8e9138fc32916bf1beddc0d600958f62d627eceda314d");
  assert.equal(empreinte(html("Toiture", null, 0)), "fc0f591c73edc22854bac41f22d188d8106e7730fbd094db54d37c1eef074e58");
  assert.equal(empreinte(html("Toiture", null, 2)), "dd923abc8ad15cfd7258f7a9b163ee9dfea8e8d5d57dd50e9d6af37737a18510");
  assert.match(html("Toiture", null, 0), /<p style="margin:0;color:#5b6474;font-size:13px">Devis n° 2026-099<\/p><p style="margin:2px 0 0;color:#1f2937;font-size:15px;font-weight:600">Toiture<\/p>/);
  assert.equal(quoteFileName("2026-099", ENTREPRISE, "Villa [Essai], Pully", "pdf"), "Devis 2026-099 - [Essai] Couverture SA - Villa [Essai], Pully.pdf");
  assert.equal(quoteFileName("2026-099", ENTREPRISE, "Toiture", "xlsx"), "Devis 2026-099 - [Essai] Couverture SA - Toiture.xlsx");
  assert.equal(titreDuPdf("2026-099", "Toiture"), "Devis 2026-099 - Toiture");
});

test("sans chantier : l'encadré dit « Devis n° … », le fichier et le titre du PDF ne redisent pas le client", () => {
  // Le titre d'un devis créé sans chantier est le nom du client.
  const e = html("M. Martin", "M. Martin", 0);
  assert.doesNotMatch(e, /Martin/, "le client n'est redit nulle part dans l'e-mail");
  assert.match(e, /<p style="margin:0;color:#1f2937;font-size:15px;font-weight:600">Devis n° 2026-099<\/p><p style="margin:12px 0 0;color:#111827;font-size:24px/);
  const encadre = e.slice(e.indexOf('<table role="presentation" width="100%"'), e.indexOf("Si le bouton ne s'ouvre pas"));
  assert.equal((encadre.match(/Devis n° 2026-099/g) ?? []).length, 1, "le numéro une seule fois dans l'encadré");
  // Le reste de l'encadré ne change pas : montant, validité, bouton, lien de secours.
  assert.match(e, /CHF 1&#39;081\.00|CHF 1'081\.00/);
  assert.match(e, /Consulter et accepter le devis<\/a>/);
  assert.equal(chantierEcrit("M. Martin", "M. Martin"), null);
  assert.equal(quoteFileName("2026-099", ENTREPRISE, null, "pdf"), "Devis 2026-099 - [Essai] Couverture SA.pdf");
  assert.equal(quoteFileName("2026-099", ENTREPRISE, null, "xlsx"), "Devis 2026-099 - [Essai] Couverture SA.xlsx");
  assert.equal(titreDuPdf("2026-099", null), "Devis 2026-099");
});

test("les pièces du client lisent le chantier (QuoteDocument.chantier), jamais le titre brut", () => {
  const send = readFileSync(new URL("./send.ts", import.meta.url), "utf8");
  assert.match(send, /title: doc\.chantier,/);
  assert.doesNotMatch(send, /title: doc\.title/);
  assert.match(readFileSync(new URL("../app/api/devis/[quoteId]/load.ts", import.meta.url), "utf8"), /quoteFileName\(doc\.number, doc\.companyName, doc\.chantier, extension\)/);
  assert.match(readFileSync(new URL("./pdf.tsx", import.meta.url), "utf8"), /<Document title=\{pdfText\(titreDuPdf\(doc\.number, doc\.chantier\)\)\}/);
});
