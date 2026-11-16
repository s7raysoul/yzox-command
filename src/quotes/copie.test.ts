import assert from "node:assert/strict";
import { test } from "node:test";
import { copierDevis } from "./copie";

type Ligne = Record<string, unknown>;
/** Faux client : le devis lu, l'insertion retenue ; aucune écriture en base. */
function fauxClient(devis: Ligne | null, inserees: Ligne[]) {
  return {
    from() {
      const b = {
        select: () => b,
        eq: () => b,
        update: () => b,
        insert: (v: Ligne) => (inserees.push(v), b),
        maybeSingle: async () => ({ data: devis ? { ...devis } : null, error: null }),
        single: async () => ({ data: { id: "copie" }, error: null }),
        then: (r: (x: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(r),
      };
      return b;
    },
  } as never;
}

const signe: Ligne = {
  id: "q1", company_id: "c1", status: "done", title: "Balcons (Essai)", client_name: "(Essai) Client", client_address: null, client_email: null, client_phone: null,
  description: "", files: [], remarks: null, project_id: "p1", show_site: true, site_lat: null, site_lon: null, site_label: null, site_located_at: null,
  positions: [{ cfc: null, designation: "Plinthe", quantity: 8, unit: "m", matched_item_id: null, item_label: null, unit_price: 17.1, total: 136.8, confidence: null, source: null, note: null }],
  accepted_at: "2026-11-10T10:00:00Z", accepted_name: "(Essai) Client", sent_at: "2026-11-02T10:00:00Z", accept_token_hash: "a".repeat(64),
};

test("copie d'un devis signé : même contenu, lien avec l'original, sans signature, sans envoi, titre inchangé", async () => {
  const inserees: Ligne[] = [];
  const r = await copierDevis(fauxClient(signe, inserees), fauxClient(null, []), "u1", "q1");
  assert.deepEqual(r, { quoteId: "copie", companyId: "c1", projectId: "p1", aLocaliser: false });
  const copie = inserees[0];
  assert.equal(copie.copied_from, "q1");
  assert.equal(copie.title, "Balcons (Essai)");
  assert.equal(copie.total, 136.8);
  for (const col of ["accepted_at", "accepted_name", "sent_at", "accept_token_hash", "number", "version", "outcome"]) assert.equal(col in copie, false, col);
});

test("copie pour une variante (« Dupliquer ») : le titre porte le suffixe ; devis introuvable refusé", async () => {
  const inserees: Ligne[] = [];
  await copierDevis(fauxClient(signe, inserees), fauxClient(null, []), "u1", "q1", { suffixe: " (copie)" });
  assert.equal(inserees[0].title, "Balcons (Essai) (copie)");
  assert.deepEqual(await copierDevis(fauxClient(null, []), fauxClient(null, []), "u1", "q1"), { error: "Devis introuvable." });
});
