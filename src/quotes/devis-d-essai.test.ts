import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { CROCHET_ESSAI } from "@/offers/crochets";
import { DEVIS_D_ESSAI, refusAuDepart, refusDuMessage, refusEssaiDuDevis } from "./garde-envoi";
import { proposerEnvoi } from "./proposition-envoi";

// La garde d'essai d'un devis (relecture du 18.11.2026), comme celle d'une lettre : un devis dont le client, le titre, un texte
// ou un poste porte la marque « [Essai] » ne part pas, ni par e-mail, ni par lien, ni remis en main propre ; c'est dit dès
// l'ouverture de l'envoi. Aucune base, aucun envoi.

const Q = "44444444-4444-4444-8444-444444444444";
const poste = (designation: string, note: string | null = null) => ({ cfc: null, designation, quantity: 1, unit: "m2", matched_item_id: null, item_label: null, unit_price: 10, total: 10, confidence: null, source: null, note });
const parti = { accepted_at: null, signed_on_paper_on: null, sent_at: null, outcome: null, positions: [poste("Chape (Essai)")] };

test("devis d'essai : la marque [Essai] dans le client, le titre, un texte ou un poste retient le départ, avec les mots de la lettre", () => {
  assert.equal(DEVIS_D_ESSAI, CROCHET_ESSAI.replace("Ce texte", "Ce devis").replace("une lettre d'essai", "un devis d'essai"));
  assert.equal(refusEssaiDuDevis(parti), null, "« (Essai) » entre parenthèses n'est pas la marque");
  for (const champ of ["client_name", "client_address", "client_email", "title", "description", "remarks", "intro_text", "terms_text"]) {
    assert.equal(refusEssaiDuDevis({ ...parti, [champ]: "Villa [Essai] Rochat" }), DEVIS_D_ESSAI, champ);
    assert.equal(refusEssaiDuDevis({ ...parti, [champ]: "[ essai ]" }), DEVIS_D_ESSAI, `${champ}, casse et blancs`);
  }
  assert.equal(refusEssaiDuDevis({ ...parti, positions: [poste("[Essai] Chape")] }), DEVIS_D_ESSAI, "désignation d'un poste");
  assert.equal(refusEssaiDuDevis({ ...parti, positions: [poste("Chape", "[Essai]")] }), DEVIS_D_ESSAI, "note d'un poste");
  assert.equal(refusEssaiDuDevis(parti, "Devis n° 2026-001", "Bonjour [Essai]"), DEVIS_D_ESSAI, "l'e-mail");
  // Avant tout autre refus (signé, perdu, sans poste, sans prix) : rien ne part.
  assert.deepEqual(refusAuDepart({ ...parti, title: "[Essai] Balcons", positions: [] }), { error: DEVIS_D_ESSAI });
  assert.equal(refusAuDepart(parti), null);
  assert.equal(refusDuMessage("Devis [Essai]", "Bonjour"), DEVIS_D_ESSAI);
  assert.match(refusDuMessage("Devis", "Bonjour [Nom]") ?? "", /Il reste « \[Nom\] ».*Rien n'est parti\./);
});

test("devis d'essai : l'ouverture de l'envoi le dit, avant toute proposition", async () => {
  const d = {
    id: Q, number: "2026-001", title: "[Essai] Balcons", status: "done", version: 1, positions: [poste("Chape")], total: 10, client_email: "client@example.invalid", sent_to: null,
    sent_at: null, sent_version: null, sent_channel: null, accepted_at: null, accepted_version: null, accepted_net: null, accepted_gross: null, outcome_amount: null,
    discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null,
    companies: { name: "Entreprise", legal_name: null, signature: "Entreprise", signatory_name: null, signatory_role: null, phone: null, website: null },
  };
  const base = { from: () => { const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: d, error: null }) }; return b; } } as never;
  assert.deepEqual(await proposerEnvoi(base, Q), { error: DEVIS_D_ESSAI });
});

test("devis d'essai : les trois façons de partir refusent avant toute écriture (e-mail, lien, main propre)", () => {
  const send = readFileSync(new URL("./send.ts", import.meta.url), "utf8");
  const corps = (nom: string) => send.slice(send.indexOf(`export async function ${nom}(`), send.indexOf("\n}\n", send.indexOf(`export async function ${nom}(`)));
  const avant = (texte: string, garde: string, ecriture: string) => {
    assert.ok(texte.includes(garde), garde);
    assert.ok(texte.indexOf(garde) < texte.indexOf(ecriture), `${garde} avant ${ecriture}`);
  };
  const email = corps("sendQuote");
  avant(email, "refusDuMessage(subject, body)", "envoyerReserve(");
  avant(email, "refusAuDepart(quote)", "envoyerReserve(");
  avant(corps("shareQuote"), "refusAuDepart(quote)", "prendreLeVerrou(");
  avant(corps("markQuoteSent"), "refusAuDepart(quote)", "prendreLeVerrou(");
  // Les champs de la garde sont lus par chaque façon de partir.
  assert.match(corps("markQuoteSent"), /client_name, client_address, client_email, title, intro_text, terms_text/);
  const lecture = readFileSync(new URL("../app/api/devis/[quoteId]/load.ts", import.meta.url), "utf8");
  for (const c of ["title", "client_name", "client_address", "client_email", "intro_text", "terms_text", "positions"]) assert.match(lecture, new RegExp(`\\b${c}\\b`), c);
});
