import assert from "node:assert/strict";
import { test } from "node:test";
import { proposerEnvoi, refusMontantPerime } from "./proposition-envoi";

// B2 : la proposition d'envoi relue à chaque ouverture ; fausse base en mémoire, aucun envoi.

const Q = "44444444-4444-4444-8444-444444444444";
const poste = (prix: number) => ({ cfc: null, designation: "Poste (Essai)", quantity: 10, unit: "m2", matched_item_id: null, item_label: null, unit_price: prix, total: prix * 10, confidence: null, source: null, note: null });
const devis = (plus: Record<string, unknown> = {}) => ({
  id: Q, number: "2026-001", title: "Balcons (Essai).", status: "done", version: 3, positions: [poste(100)], total: 1000, client_email: "client@example.invalid", sent_to: null,
  sent_at: null, sent_version: null, sent_channel: null, accepted_at: null, accepted_version: null, accepted_net: null, accepted_gross: null, outcome_amount: null,
  discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null,
  companies: { name: "(Essai) SA", legal_name: null, signature: "(Essai) SA", signatory_name: null, signatory_role: null, phone: null, website: null }, ...plus,
});
const base = (d: Record<string, unknown>) => ({ from: () => { const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: d, error: null }) }; return b; } }) as never;

test("proposition d'envoi : relue au moment de l'ouverture, avec le montant, le destinataire et la date du moment", async () => {
  const r = await proposerEnvoi(base(devis()), Q);
  assert.ok("message" in r);
  assert.equal(r.destinataire, "client@example.invalid");
  assert.equal(r.objet, "Devis n° 2026-001 – Balcons (Essai)");
  assert.match(r.message, /d'un montant de CHF 1'081\.00 TTC\./);
  assert.deepEqual([r.montantTTC, r.version], [1081, 3]);
  assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/);
  // Après une correction (prix changé, rabais posé), la proposition suivante dit le nouveau montant.
  const corrige = await proposerEnvoi(base(devis({ version: 4, positions: [poste(200)], discount_kind: "pourcent", discount_value: 10 })), Q);
  assert.ok("message" in corrige);
  assert.match(corrige.message, /d'un montant de CHF 1'945\.80 TTC\./);
});

test("un message qui annonce un ancien montant est refusé ; une phrase récrite par le patron n'est pas vérifiée", () => {
  assert.equal(refusMontantPerime("Veuillez trouver notre devis, d'un montant de CHF 1'081.00 TTC.", 1081), null);
  assert.match(refusMontantPerime("… d'un montant de CHF 0.00 TTC.", 1081) ?? "", /n'est plus celui du devis \(CHF 1'081\.00 TTC\)/);
  assert.match(refusMontantPerime("… d'un montant de CHF 1'081.00 TTC sans option.", 1945.8) ?? "", /Rien n'est parti/);
  assert.equal(refusMontantPerime("Le total est de mille francs environ.", 1081), null);
});

test("B : le renvoi d'un devis déjà parti et changé depuis est proposé « corrigé » ; sans chantier, le client n'est pas redit", async () => {
  const renvoi = await proposerEnvoi(base(devis({ sent_at: "2026-11-10T10:00:00Z", sent_version: 2, version: 3 })), Q);
  assert.ok("message" in renvoi);
  assert.match(renvoi.message, /notre devis corrigé n° 2026-001 pour Balcons \(Essai\), d'un montant de CHF 1'081\.00 TTC\./);
  const premier = await proposerEnvoi(base(devis()), Q);
  assert.ok("message" in premier);
  assert.doesNotMatch(premier.message, /corrigé/);
  const sansChantier = await proposerEnvoi(base(devis({ title: "M. Martin (Essai)", client_name: "M. Martin (Essai)" })), Q);
  assert.ok("message" in sansChantier);
  assert.equal(sansChantier.objet, "Devis n° 2026-001");
  assert.match(sansChantier.message, /notre devis n° 2026-001, d'un montant de/);
});
