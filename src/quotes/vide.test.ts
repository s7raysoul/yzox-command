import assert from "node:assert/strict";
import { test } from "node:test";
import { creerDevisVide } from "./vide";

// Devis sans plans : faux client ; aucune écriture en base, aucun appel à l'IA (le module n'en importe aucun).

type Ligne = Record<string, unknown>;
const C = "11111111-1111-4111-8111-111111111111";
const P = "22222222-2222-4222-8222-222222222222";

function fauxClient({ company = true, project = null as Ligne | null, client = null as Ligne | null } = {}, inserees: Ligne[] = []) {
  return {
    from(table: string) {
      const b = {
        select: () => b,
        eq: () => b,
        insert: (v: Ligne) => (inserees.push(v), b),
        maybeSingle: async () => ({ data: table === "companies" ? (company ? { id: C } : null) : table === "clients" ? client : project, error: null }),
        single: async () => ({ data: { id: "nouveau" }, error: null }),
      };
      return b;
    },
  } as never;
}

test("devis vide : prêt, sans poste ni plan ni description, total nul, relié au chantier dont il prend le titre", async () => {
  const inserees: Ligne[] = [];
  const r = await creerDevisVide(fauxClient({ project: { id: P, title: "Balcons à Corcelles (Essai).", description: null, nature: null, project_analyses: null } }, inserees), "u1", {
    companyId: C,
    clientName: "(Essai) Client -",
    projectId: P,
  });
  assert.deepEqual(r, { quoteId: "nouveau", companyId: C, projectId: P });
  assert.deepEqual(
    { ...inserees[0] },
    {
      company_id: C,
      title: "Balcons à Corcelles (Essai)",
      client_name: "(Essai) Client -",
      client_email: null,
      client_phone: null,
      client_address: null,
      description: "",
      files: [],
      positions: [],
      total: 0,
      status: "done",
      project_id: P,
      client_id: null,
      created_by: "u1",
    },
  );
});

test("devis vide : sans chantier, le titre est celui donné, sinon le nom du client ; refus en clair", async () => {
  const inserees: Ligne[] = [];
  await creerDevisVide(fauxClient({}, inserees), "u1", { companyId: C, clientName: "(Essai) Client" });
  assert.equal(inserees[0].title, "(Essai) Client");
  assert.deepEqual(await creerDevisVide(fauxClient(), "u1", { companyId: C }), { error: "Indiquez le client ou le chantier." });
  assert.deepEqual(await creerDevisVide(fauxClient(), "u1", { companyId: "x", title: "T" }), { error: "Choisissez l'entreprise qui fait le devis." });
  assert.deepEqual(await creerDevisVide(fauxClient({ company: false }), "u1", { companyId: C, title: "T" }), { error: "Entreprise introuvable." });
  assert.deepEqual(await creerDevisVide(fauxClient(), "u1", { companyId: C, title: "T", projectId: P }), { error: "Chantier introuvable." });
  assert.deepEqual(await creerDevisVide(fauxClient(), "u1", { companyId: C, title: "T", clientEmail: "pas-un-email" }), { error: "L'e-mail du client n'est pas valide." });
});

test("devis vide pour un client du carnet : sa fiche est copiée sur le devis, qui lui est rattaché", async () => {
  const K = "33333333-3333-4333-8333-333333333333";
  const inserees: Ligne[] = [];
  await creerDevisVide(fauxClient({ client: { name: "(Essai) Régie", email: "regie@example.invalid", phone: null, address: "1000 Lausanne" } }, inserees), "u1", { companyId: C, clientId: K, clientName: "autre nom" });
  assert.deepEqual([inserees[0].client_id, inserees[0].client_name, inserees[0].client_email, inserees[0].client_address, inserees[0].title], [K, "(Essai) Régie", "regie@example.invalid", "1000 Lausanne", "(Essai) Régie"]);
  assert.deepEqual(await creerDevisVide(fauxClient(), "u1", { companyId: C, clientId: K }), { error: "Client introuvable." });
});
