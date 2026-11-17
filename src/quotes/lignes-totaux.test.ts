import assert from "node:assert/strict";
import { test } from "node:test";
import { quoteDocument } from "./document";
import { ligneEscompte, lignesDesTotaux, montantEcrit } from "./lignes-totaux";
import { quoteTotals, SANS_REMISE, type QuotePosition, type Remise } from "./positions";

const ligne = (quantity: number, unit_price: number): QuotePosition => ({
  cfc: "281.6", designation: "Poste (Essai)", quantity, unit: "m2", matched_item_id: null, item_label: null, unit_price,
  total: Math.round(quantity * unit_price * 100) / 100, confidence: null, source: null, note: null,
});
const MAQUETTE = [ligne(20, 103.6), ligne(8, 17.1)];
const REMISE: Remise = { rabais: { sorte: "pourcent", valeur: 5 }, escompte: { pourcent: 2, jours: 10 } };

test("chez le client, avec rabais et escompte : les lignes de la maquette (écrans 24b et 34b), mot pour mot", () => {
  const t = quoteTotals(MAQUETTE, new Set(), REMISE);
  assert.deepEqual(
    lignesDesTotaux(t, REMISE).map((l) => `${l.libelle} ${montantEcrit(l.montant)}`),
    ["Total des travaux 2'208.80", "Rabais 5 % –110.45", "Total hors TVA 2'098.35", "TVA 8.1 % 169.95"],
  );
  assert.equal(ligneEscompte(t), "Escompte 2 % si payé dans les 10 jours : CHF 2'222.95");
  assert.equal(lignesDesTotaux(quoteTotals(MAQUETTE, new Set(), { rabais: { sorte: "montant", valeur: 50 }, escompte: null }), { rabais: { sorte: "montant", valeur: 50 }, escompte: null })[1].libelle, "Rabais");
});

test("chez le client, sans rabais ni escompte ni introduction ni conditions : exactement les lignes d'avant, rien de plus", () => {
  const t = quoteTotals(MAQUETTE);
  assert.deepEqual(lignesDesTotaux(t, SANS_REMISE).map((l) => l.libelle), ["Total hors TVA", "TVA 8.1 %"]);
  assert.equal(ligneEscompte(t), null);
  const company = { name: "(Essai) SA", legal_name: null, address: null, phone: null, email: null, website: null, uid_number: null, base_locality: null, signatory_name: null, signatory_role: null, quote_validity_days: 30, quote_payment_terms: null };
  const doc = quoteDocument(company, { number: "2026-001", title: "Essai", client_name: null, client_address: null, positions: MAQUETTE, created_at: "2026-11-17T09:00:00Z" }, null, new Date("2026-11-17T09:00:00Z"));
  assert.deepEqual([doc.intro, doc.terms, doc.remise], [null, null, SANS_REMISE]);
  assert.equal(doc.validUntil, "Valable jusqu'au 17 décembre 2026");
  const propre = quoteDocument(company, { number: "2026-001", title: "Essai", client_name: null, client_address: null, positions: MAQUETTE, created_at: "2026-11-17T09:00:00Z", intro_text: " Madame, Monsieur (Essai) ", terms_text: "Acompte de 30 % à la commande.", validity_days: 60 }, null, new Date("2026-11-17T09:00:00Z"));
  assert.deepEqual([propre.intro, propre.terms, propre.validUntil], ["Madame, Monsieur (Essai)", "Acompte de 30 % à la commande.", "Valable jusqu'au 16 janvier 2027"]);
});

test("rabais en pour cent et options : la phrase, avec le pour cent réel ; rien sans rabais en pour cent ou sans option", async () => {
  const { ligneRabaisOptions } = await import("./lignes-totaux");
  const { quoteTotals } = await import("./positions");
  const pourcent = { rabais: { sorte: "pourcent" as const, valeur: 5 }, escompte: { pourcent: 2, jours: 10 } };
  assert.equal(ligneRabaisOptions(pourcent, 2), "Le rabais de 5 % s'applique aussi aux options choisies.");
  assert.equal(ligneRabaisOptions({ ...pourcent, rabais: { sorte: "pourcent", valeur: 2.5 } }, 1), "Le rabais de 2.5 % s'applique aussi aux options choisies.");
  assert.equal(ligneRabaisOptions(pourcent, 0), null);
  assert.equal(ligneRabaisOptions({ ...pourcent, rabais: { sorte: "montant", valeur: 100 } }, 2), null);
  assert.equal(ligneRabaisOptions({ rabais: null, escompte: null }, 2), null);
  // La règle du total signé et de l'escompte : le rabais porte sur les options cochées, l'escompte sur le TTC qui en sort.
  const postes = [
    { total: 1000, unit_price: 100, option: false },
    { total: 200, unit_price: 20, option: true },
  ];
  const sans = quoteTotals(postes, new Set(), pourcent);
  const avec = quoteTotals(postes, new Set([1]), pourcent);
  assert.deepEqual([sans.travaux, sans.rabais, sans.net], [1000, 50, 950]);
  assert.deepEqual([avec.travaux, avec.rabais, avec.net], [1200, 60, 1140]);
  assert.equal(avec.escompte?.apres, Math.round((avec.gross - Math.round(avec.gross * 0.02 * 20) / 20) * 100) / 100);
  // Le PDF et la page du client la montrent sous les totaux, seulement dans ce cas (la fonction rend null sinon).
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const pdf = readFileSync(join(process.cwd(), "src/quotes/pdf.tsx"), "utf8");
  assert.match(pdf, /ligneRabaisOptions\(doc\.remise, doc\.options\.length\) && <Text style=\{styles\.escompte\}>/);
  const page = readFileSync(join(process.cwd(), "src/app/devis/accepter/[token]/sections.tsx"), "utf8");
  assert.match(page, /ligneRabaisOptions\(view\.remise, view\.detail\.positions\.length - positions\.length\) && \(/);
});
