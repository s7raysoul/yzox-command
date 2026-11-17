import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { chantierEcrit } from "./chantier-ecrit";
import { quoteDocument } from "./document";
import { estUnRenvoiCorrige, quoteEmail } from "./email";
import { texteDuLien } from "./etat-devis";
import { texteDeRelance } from "./relance";
import { buildQuoteXlsx } from "./xlsx";

// Décisions du patron du 17.11.2026 (points A, B et C), ce que le client lit. Aucune base, aucun envoi.

const COMPANY = {
  name: "FS Carrelage (Essai)", legal_name: null, address: null, phone: null, email: null, website: null, uid_number: null, base_locality: null,
  signatory_name: null, signatory_role: null, quote_validity_days: 30, quote_payment_terms: null,
};
const SIGNATURE = { signature: "FS Carrelage (Essai)", signatory_name: null, signatory_role: null, legal_name: null, name: "FS Carrelage (Essai)", phone: null, website: null };
const poste = { cfc: null, designation: "Carrelage (Essai)", quantity: 10, unit: "m2", matched_item_id: null, item_label: null, unit_price: 100, total: 1000, confidence: null, source: null, note: null };
const AVEC = { number: "2026-001", title: "Villa Dupont, Pully", client_name: "M. Martin (Essai)", client_address: null, positions: [poste], created_at: "2026-11-17T08:00:00Z" };
const SANS = { ...AVEC, title: "M. Martin (Essai)" };

test("A : le chantier que lit le client — le chantier tapé, jamais le nom du client redit comme chantier", () => {
  assert.equal(chantierEcrit("Villa Dupont, Pully", "M. Martin"), "Villa Dupont, Pully");
  assert.equal(chantierEcrit("M. Martin", "M. Martin"), null);
  assert.equal(chantierEcrit("m.  martin -", "M. Martin"), null);
  assert.equal(chantierEcrit("Balcons.", null), "Balcons");
  assert.equal(chantierEcrit("", "M. Martin"), null);
  assert.equal(quoteDocument(COMPANY, AVEC, null).chantier, "Villa Dupont, Pully");
  assert.equal(quoteDocument(COMPANY, SANS, null).chantier, null);
});

test("A : le PDF et l'Excel n'écrivent la ligne « Chantier » que si un chantier est indiqué", async () => {
  const lignes = async (q: typeof AVEC) => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildQuoteXlsx(quoteDocument(COMPANY, q, null))) as unknown as ExcelJS.Buffer);
    const t: string[] = [];
    wb.getWorksheet("Devis")!.eachRow((r) => r.eachCell((c) => typeof c.value === "string" && t.push(c.value)));
    return t;
  };
  assert.ok((await lignes(AVEC)).includes("Chantier : Villa Dupont, Pully"));
  assert.equal((await lignes(SANS)).some((t) => t.startsWith("Chantier")), false);
  const pdf = readFileSync(join(process.cwd(), "src/quotes/pdf.tsx"), "utf8");
  assert.match(pdf, /\{doc\.chantier && <Text style=\{styles\.subtitle\}>Chantier : \{pdfText\(doc\.chantier\)\}<\/Text>\}/);
  assert.doesNotMatch(pdf, /Chantier : \{pdfText\(doc\.title\)\}/);
});

test("A : l'e-mail du devis, la relance proposée, la confirmation et la page ne redisent pas le client comme chantier", () => {
  const avec = quoteEmail(AVEC, SIGNATURE, { gross: 1081 });
  assert.equal(avec.subject, "Devis n° 2026-001 – Villa Dupont, Pully");
  assert.match(avec.body, /^Bonjour,\n\nVeuillez trouver ci-joint notre devis n° 2026-001 pour Villa Dupont, Pully, d'un montant de CHF 1'081\.00 TTC\./);
  const sans = quoteEmail(SANS, SIGNATURE, { gross: 1081 });
  assert.equal(sans.subject, "Devis n° 2026-001");
  assert.match(sans.body, /^Bonjour,\n\nVeuillez trouver ci-joint notre devis n° 2026-001, d'un montant de CHF 1'081\.00 TTC\./);
  assert.doesNotMatch(sans.subject + sans.body, /Martin/);
  const relance = texteDeRelance({ number: "2026-001", title: "M. Martin (Essai)", client_name: "M. Martin (Essai)", sent_at: "2026-11-10T10:00:00Z", sent_channel: "email", sent_subject: null });
  assert.equal(relance.subject, "Relance — devis n° 2026-001");
  assert.match(relance.body, /au sujet de notre devis n° 2026-001, envoyé le 10 novembre 2026\./);
  const accept = readFileSync(join(process.cwd(), "src/quotes/accept.ts"), "utf8");
  assert.match(accept, /votre acceptation du devis n° \$\{quote\.number\}\$\{chantierPhrase\(quote\)\}/);
  const page = readFileSync(join(process.cwd(), "src/app/devis/accepter/[token]/client-space.tsx"), "utf8");
  assert.match(page, /chantierEcrit\(view\.title, view\.clientName\) \?/);
  assert.match(page, /<TitleBlock title=\{subtitleOf\(view\)\} \/>/);
  const ia = readFileSync(join(process.cwd(), "src/followups/write.ts"), "utf8");
  assert.match(ia, /\["Chantier", chantier\]/);
});

test("B : renvoi d'un devis déjà envoyé et changé depuis, le message dit « devis corrigé » ; le premier envoi, rien de plus", () => {
  assert.equal(estUnRenvoiCorrige({ sent_at: null, sent_version: null, version: 1 }), false);
  assert.equal(estUnRenvoiCorrige({ sent_at: "2026-11-10T10:00:00Z", sent_version: 2, version: 2 }), false);
  assert.equal(estUnRenvoiCorrige({ sent_at: "2026-11-10T10:00:00Z", sent_version: 2, version: 3 }), true);
  const corrige = quoteEmail(AVEC, SIGNATURE, { gross: 1081 }, { corrige: true });
  assert.match(corrige.body, /^Bonjour,\n\nVeuillez trouver ci-joint notre devis corrigé n° 2026-001 pour Villa Dupont, Pully, d'un montant de CHF 1'081\.00 TTC\./);
  assert.equal(corrige.subject, "Devis n° 2026-001 – Villa Dupont, Pully");
  assert.equal(texteDuLien("2026-001", 1081, "https://lien.example"), "Bonjour, voici notre devis n° 2026-001 (CHF 1'081.00 TVA comprise). Vous pouvez le lire et le signer ici : https://lien.example");
  assert.equal(texteDuLien("2026-001", 1081, "https://lien.example", { corrige: true }), "Bonjour, voici notre devis corrigé n° 2026-001 (CHF 1'081.00 TVA comprise). Vous pouvez le lire et le signer ici : https://lien.example");
});

test("C : sans lieu des travaux trouvé, la couverture ne montre plus de photo ; la bande et le sceau restent", async () => {
  const { Couverture } = await import("@/app/devis/accepter/[token]/sections");
  const company = { name: "FS Carrelage (Essai)", mark: "FS", material: "carreau", ambiance: "carrelage" } as never;
  const html = renderToString(createElement(Couverture, { company, site: null }));
  assert.doesNotMatch(html, /<img|Image d(&#x27;|')illustration|ambiance/);
  assert.match(html, /<svg/);
});
