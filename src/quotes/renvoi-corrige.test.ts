import assert from "node:assert/strict";
import { test } from "node:test";
import { dernierEnvoiCorrige, renvoiCorrige, type EnvoiDuJournal } from "./renvoi-corrige";
import { proposerEnvoi } from "./proposition-envoi";

// « Corrigé » se dit d'après le contenu parti (journal des envois), jamais d'après le seul numéro de version. Aucune base.

const poste = (prix: number) => ({ cfc: null, designation: "Poste (Essai)", quantity: 10, unit: "m2", matched_item_id: null, item_label: null, unit_price: prix, total: prix * 10, confidence: null, source: null, note: null });
const contenu = (plus: Record<string, unknown> = {}) => ({
  title: "Balcons (Essai)", client_name: "M. Martin (Essai)", client_address: "Rue (Essai) 1\n2000 Neuchâtel", positions: [poste(100)], remarks: null,
  discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null, intro_text: null, terms_text: null, validity_days: null, ...plus,
});
const envoi = (version: number, plus: Record<string, unknown> = {}): EnvoiDuJournal => ({ ...contenu(plus), version, sent_at: `2026-11-1${version}T10:00:00Z` }) as EnvoiDuJournal;
const parti = (version: number, plus: Record<string, unknown> = {}) => ({ ...contenu(plus), sent_at: "2026-11-12T10:00:00Z", sent_version: 2, version });

test("retiré puis remis (« Annuler ») : la version a monté, le contenu est celui qui est parti, ce n'est pas un devis corrigé", () => {
  // v2 envoyée, v3 (retrait), v4 (remis) : même contenu que l'envoi.
  assert.equal(renvoiCorrige(parti(4), [envoi(2)]), false);
  // Un prix changé, un rabais posé, une introduction récrite : corrigé.
  assert.equal(renvoiCorrige(parti(3, { positions: [poste(120)] }), [envoi(2)]), true);
  assert.equal(renvoiCorrige(parti(3, { discount_kind: "pourcent", discount_value: 5 }), [envoi(2)]), true);
  assert.equal(renvoiCorrige(parti(3, { intro_text: "Bonjour (Essai)" }), [envoi(2)]), true);
  // Montants lus en texte d'un côté, en nombre de l'autre ; blancs autour d'un texte : le même contenu.
  assert.equal(renvoiCorrige(parti(3, { discount_kind: "pourcent", discount_value: "5.0", title: " Balcons (Essai) " }), [envoi(2, { discount_kind: "pourcent", discount_value: 5 })]), false);
  // Même version que l'envoi, jamais parti : pas un renvoi corrigé.
  assert.equal(renvoiCorrige({ ...parti(2) }, [envoi(2)]), false);
  assert.equal(renvoiCorrige({ ...parti(3), sent_at: null, sent_version: null }, null), false);
  // Journal illisible ou vide (envoi d'avant le journal) : le numéro décide, comme avant.
  assert.equal(renvoiCorrige(parti(3), null), true);
  assert.equal(renvoiCorrige(parti(3), []), true);
});

test("« Redonner le lien » : le dernier envoi était-il le renvoi d'une version corrigée ? (journal des envois)", () => {
  assert.equal(dernierEnvoiCorrige([envoi(3, { positions: [poste(120)] }), envoi(2)]), true);
  // Retiré puis remis et renvoyé : nouvelle version, même contenu : pas « corrigé ».
  assert.equal(dernierEnvoiCorrige([envoi(4), envoi(2)]), false);
  // La même version renvoyée (lien redonné, e-mail renvoyé) ; un seul envoi ; journal illisible : pas « corrigé ».
  assert.equal(dernierEnvoiCorrige([envoi(2), envoi(2)]), false);
  assert.equal(dernierEnvoiCorrige([envoi(2)]), false);
  assert.equal(dernierEnvoiCorrige(null), false);
});

test("l'e-mail proposé après « Retirer » puis « Annuler » ne dit pas « corrigé » ; après un vrai changement, si", async () => {
  const Q = "44444444-4444-4444-8444-444444444444";
  const companies = { name: "(Essai) SA", legal_name: null, signature: "(Essai) SA", signatory_name: null, signatory_role: null, phone: null, website: null };
  const base = (d: Record<string, unknown>, journal: EnvoiDuJournal[]) =>
    ({
      from: (table: string) => {
        const b = { select: () => b, eq: () => b, order: () => b, limit: async () => ({ data: journal, error: null }), maybeSingle: async () => ({ data: table === "quotes" ? d : null, error: null }) };
        return b;
      },
    }) as never;
  const devis = (plus: Record<string, unknown>) => ({
    id: Q, number: "2026-001", status: "done", total: 1000, client_email: "client@example.invalid", sent_to: null, sent_channel: "email",
    accepted_at: null, accepted_version: null, accepted_net: null, accepted_gross: null, outcome_amount: null, companies, ...parti(4), ...plus,
  });
  const remis = await proposerEnvoi(base(devis({}), [envoi(2)]), Q);
  assert.ok("message" in remis);
  assert.doesNotMatch(remis.message, /corrigé/);
  const change = await proposerEnvoi(base(devis({ positions: [poste(120)] }), [envoi(2)]), Q);
  assert.ok("message" in change);
  assert.match(change.message, /notre devis corrigé n° 2026-001/);
});

test("la page du devis rend les deux champs ; l'e-mail proposé et l'ancienne page lisent le journal", async () => {
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const lire = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
  const page = lire("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/page.tsx");
  assert.match(page, /renvoiCorrige: renvoiCorrige\(q, envois\),/);
  assert.match(page, /dernierEnvoiCorrige: dernierEnvoiCorrige\(envois\),/);
  assert.match(lire("src/quotes/proposition-envoi.ts"), /const corrige = renvoiCorrige\(q, envois\);/);
  assert.match(lire("src/app/(app)/(coque)/entreprises/[id]/devis/[quoteId]/page.tsx"), /corrige: renvoiCorrige\(quote,/);
});

test("« corrigé » rendu par la proposition d'envoi, lu à l'ouverture : une correction puis l'envoi aussitôt le dit, une correction annulée non", async () => {
  const { texteDuLien } = await import("./etat-devis");
  const Q = "44444444-4444-4444-8444-444444444444";
  const companies = { name: "(Essai) SA", legal_name: null, signature: "(Essai) SA", signatory_name: null, signatory_role: null, phone: null, website: null };
  // La base telle qu'elle est au moment de l'ouverture : le devis lu à cet instant, et son journal des envois.
  const devis: Record<string, unknown> = {
    id: Q, number: "2026-001", status: "done", total: 1000, client_email: "client@example.invalid", sent_to: null, sent_channel: "lien",
    accepted_at: null, accepted_version: null, accepted_net: null, accepted_gross: null, outcome_amount: null, companies, ...parti(2),
  };
  const journal = [envoi(2)];
  const base = {
    from: (table: string) => {
      const b = { select: () => b, eq: () => b, order: () => b, limit: async () => ({ data: journal, error: null }), maybeSingle: async () => ({ data: table === "quotes" ? { ...devis } : null, error: null }) };
      return b;
    },
  } as never;
  // Envoyé tel quel : pas un renvoi corrigé.
  const avant = await proposerEnvoi(base, Q);
  assert.ok("corrige" in avant);
  assert.equal(avant.corrige, false);
  // Un prix changé juste avant (la page n'a pas été relue) : l'envoi ouvert aussitôt le lit dans la base.
  Object.assign(devis, { version: 3, positions: [poste(120)] });
  const apres = await proposerEnvoi(base, Q);
  assert.ok("corrige" in apres);
  assert.equal(apres.corrige, true);
  assert.match(apres.message, /notre devis corrigé/);
  assert.match(texteDuLien("2026-001", 1300, "https://exemple.invalid/x", { corrige: apres.corrige }), /^Bonjour, voici notre devis corrigé n° 2026-001/);
  // La correction annulée (« Annuler » : le contenu est redevenu celui envoyé, la version a monté) : pas « corrigé ».
  Object.assign(devis, { version: 4, positions: [poste(100)] });
  const annulee = await proposerEnvoi(base, Q);
  assert.ok("corrige" in annulee);
  assert.equal(annulee.corrige, false);
  assert.doesNotMatch(annulee.message, /corrigé/);
  assert.match(texteDuLien("2026-001", 1081, "https://exemple.invalid/x", { corrige: annulee.corrige }), /^Bonjour, voici notre devis n° 2026-001/);
});
