import assert from "node:assert/strict";
import { test } from "node:test";
import { DEVIS_SIGNE, estSigne, postesSansPrix, refusDeLaBase, refusPrixManquant } from "./garde-envoi";

const poste = (designation: string, unit_price: number | null, option = false) => ({
  cfc: null, designation, quantity: 2, unit: "m2", matched_item_id: null, item_label: null, unit_price, total: null, confidence: null, source: null, note: null, ...(option ? { option } : {}),
});

test("prix manquant : le refus nomme le poste, une option (toujours chiffrée) ne compte pas", () => {
  const positions = [poste("Plinthe carrelée", 17.1), poste("Carrelage extérieur de balcon", null), poste("Option (Essai)", 10, true)];
  assert.deepEqual(postesSansPrix(positions), [{ poste: 1, designation: "Carrelage extérieur de balcon" }]);
  assert.deepEqual(refusPrixManquant(positions), {
    error: "Le poste « Carrelage extérieur de balcon » n'a pas de prix : donnez le prix, retirez le poste ou faites-en une option avant d'envoyer le devis. Rien n'est parti.",
    postesSansPrix: [{ poste: 1, designation: "Carrelage extérieur de balcon" }],
  });
});

test("prix manquant : plusieurs postes, les trois premiers nommés ; tout chiffré, aucun refus", () => {
  const r = refusPrixManquant([poste("A", null), poste("B", null), poste("C", null), poste("D", null)]);
  assert.equal(r?.error, "4 postes n'ont pas de prix (« A », « B », « C », …) : donnez le prix, retirez le poste ou faites-en une option avant d'envoyer le devis. Rien n'est parti.");
  assert.equal(r?.postesSansPrix.length, 4);
  assert.equal(refusPrixManquant([poste("A", 1)]), null);
  assert.equal(refusPrixManquant([]), null);
});

test("devis signé et refus de la base reconnus à leur code", () => {
  assert.equal(estSigne({ accepted_at: "2026-11-10T10:00:00Z" }), true);
  assert.equal(estSigne({ accepted_at: null }), false);
  assert.equal(refusDeLaBase({ code: "YZ010" }), DEVIS_SIGNE);
  assert.match(refusDeLaBase({ code: "YZ012" }) ?? "", /n'a pas de prix/);
  assert.equal(refusDeLaBase({ code: "23505" }), null);
  assert.equal(refusDeLaBase(null), null);
});

test("les trois façons de partir refusent un devis signé, un devis « Perdu » déjà envoyé, puis un poste sans prix", async () => {
  const { DEVIS_SIGNE_ENVOI, refusAuDepart } = await import("./garde-envoi");
  const sansPrix = [{ designation: "Carrelage (Essai)", quantity: 1, unit: null, unit_price: null }];
  const chiffre = [{ designation: "Plinthe (Essai)", quantity: 1, unit: null, unit_price: 10 }];
  assert.deepEqual(refusAuDepart({ accepted_at: "2026-11-10T10:00:00Z", sent_at: "2026-11-02T10:00:00Z", outcome: "gagne", positions: chiffre }), { error: DEVIS_SIGNE_ENVOI });
  assert.match(refusAuDepart({ accepted_at: null, sent_at: "2026-11-02T10:00:00Z", outcome: "perdu", positions: chiffre })?.error ?? "", /classé « Perdu »/);
  // Jamais envoyé mais classé perdu (« Ne pas l'envoyer ») : il peut encore partir.
  assert.equal(refusAuDepart({ accepted_at: null, sent_at: null, outcome: "perdu", positions: chiffre }), null);
  assert.deepEqual(refusAuDepart({ accepted_at: null, sent_at: null, outcome: null, positions: sansPrix })?.postesSansPrix, [{ poste: 0, designation: "Carrelage (Essai)" }]);
  assert.equal(refusAuDepart({ accepted_at: null, sent_at: null, outcome: null, positions: chiffre }), null);
});

test("e-mail du devis : un crochet « […] » resté dans l'objet ou le message est refusé ; le repère du lien est permis", async () => {
  const { refusDuMessage } = await import("./garde-envoi");
  assert.equal(refusDuMessage("Devis n° 2026-001", "Bonjour,\n\nPour accepter : [lien d'acceptation]\n\nSalutations"), null);
  assert.equal(refusDuMessage("Devis n° 2026-001", "Bonjour [à compléter],"), "Il reste « [à compléter] » dans le texte : complétez-le ou retirez les crochets. Rien n'est parti.");
  assert.match(refusDuMessage("Devis [numéro]", "Bonjour") ?? "", /\[numéro\]/);
});

test("un devis sans poste, ou qui n'a que des options, ne part pas (il partirait à CHF 0.00)", async () => {
  const { AUCUN_POSTE, refusAuDepart } = await import("./garde-envoi");
  const base = { accepted_at: null, sent_at: null, outcome: null };
  assert.deepEqual(refusAuDepart({ ...base, positions: [] }), { error: AUCUN_POSTE });
  assert.deepEqual(refusAuDepart({ ...base, positions: [{ designation: "Option (Essai)", quantity: 1, unit: null, unit_price: 50, option: true }] }), { error: AUCUN_POSTE });
  assert.equal(refusAuDepart({ ...base, positions: [{ designation: "Poste (Essai)", quantity: 1, unit: null, unit_price: 50 }] }), null);
});

test("le verrou d'envoi montré par la page ne dit que l'état du devis (signé, perdu), jamais « aucun poste »", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const send = readFileSync(join(process.cwd(), "src/quotes/send.ts"), "utf8");
  const lock = send.slice(send.indexOf("export function linkSendLock"), send.indexOf("export function linkSendLock") + 600);
  assert.doesNotMatch(lock, /positions: \[\] \}/);
});
