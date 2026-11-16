import assert from "node:assert/strict";
import { test } from "node:test";
import { lireClientSaisi, meilleursClients, rattacherAuCarnet, reprendreArchitecte } from "./carnet";

// Carnet de clients : faux client en mémoire ; aucune écriture en base, aucune donnée réelle.

const fiche = (name: string, email: string | null = null, phone: string | null = null, address: string | null = null) => ({ name, email, phone, address });
const carnet = [
  fiche("Régie du Lac (Essai)", "contact@regie.example.invalid", "021 555 00 11", "Rue du Port 2, 1000 Lausanne"),
  fiche("Jean-Pierre Exemple (Essai)", null, "079 555 22 33", "2525 Le Landeron"),
  fiche("Régisseurs associés (Essai)"),
];

test("carnet : recherche pendant la frappe, sans accents, par nom, e-mail, adresse ou chiffres du téléphone", () => {
  assert.deepEqual(meilleursClients(carnet, "regie").map((c) => c.name), ["Régie du Lac (Essai)"]);
  assert.deepEqual(meilleursClients(carnet, "landeron").map((c) => c.name), ["Jean-Pierre Exemple (Essai)"]);
  assert.deepEqual(meilleursClients(carnet, "079 555 22").map((c) => c.name), ["Jean-Pierre Exemple (Essai)"]);
  assert.deepEqual(meilleursClients(carnet, "r"), []);
  assert.equal(meilleursClients(carnet, "essai", 2).length, 2);
});

test("carnet : une fiche tapée est contrôlée ; une modification ne touche que ce qui est donné", () => {
  assert.deepEqual(lireClientSaisi({ name: "  Anne  Exemple ", email: "", kind: "particulier" }), { fiche: { name: "Anne Exemple", email: null, kind: "particulier" } });
  assert.deepEqual(lireClientSaisi({ name: "" }), { error: "Indiquez le nom du client." });
  assert.deepEqual(lireClientSaisi({ name: "A", email: "pas-un-email" }), { error: "L'e-mail n'est pas valide." });
  assert.deepEqual(lireClientSaisi({ name: "A", kind: "ami" }), { error: "Sorte de client inconnue." });
  assert.deepEqual(lireClientSaisi({ phone: "021 555 00 11" }, true), { fiche: { phone: "021 555 00 11" } });
});

type Ligne = Record<string, unknown>;
function fauxClient(tables: Record<string, Ligne[]>, inserees: Ligne[] = []) {
  return {
    from(table: string) {
      const filtres: [string, unknown][] = [];
      let valeurs: Ligne | null = null;
      const vises = () => (tables[table] ?? []).filter((l) => filtres.every(([k, v]) => (v === null ? l[k] == null : l[k] === v)));
      const b = {
        select: () => b,
        eq: (k: string, v: unknown) => (filtres.push([k, v]), b),
        is: (k: string, v: unknown) => (filtres.push([k, v]), b),
        update: (v: Ligne) => ((valeurs = v), b),
        insert: (v: Ligne) => (inserees.push(v), (tables[table] ??= []).push({ id: "nouveau", ...v }), b),
        maybeSingle: async () => ({ data: vises()[0] ?? null, error: null }),
        single: async () => ({ data: { id: "nouveau" }, error: null }),
        then: (r: (x: unknown) => unknown) => {
          const v = vises();
          if (valeurs) for (const l of v) Object.assign(l, valeurs);
          return Promise.resolve({ data: v, error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
}

const A = "44444444-4444-4444-8444-444444444444";

test("carnet : un architecte connu est repris une seule fois, avec ce que son carnet sait de lui", async () => {
  const inserees: Ligne[] = [];
  const tables = { clients: [] as Ligne[], architects: [{ id: A, name: "Atelier (Essai)", email: "atelier@example.invalid", phone: "12", address: null }] };
  assert.deepEqual(await reprendreArchitecte(fauxClient(tables, inserees), "u1", A), { clientId: "nouveau" });
  assert.deepEqual(inserees[0], { name: "Atelier (Essai)", email: "atelier@example.invalid", phone: null, address: null, kind: "architecte", architect_id: A, created_by: "u1" });
  assert.deepEqual(await reprendreArchitecte(fauxClient(tables, inserees), "u1", A), { clientId: "nouveau" });
  assert.equal(inserees.length, 1);
});

test("carnet : rattacher un devis ne touche qu'au lien (pas aux nom et adresse reçus par le client), une seule fois", async () => {
  const Q = "55555555-5555-4555-8555-555555555555";
  const K = "66666666-6666-4666-8666-666666666666";
  const devis: Ligne = { id: Q, company_id: "c1", client_id: null, client_name: "Texte d'origine (Essai)" };
  const tables = { clients: [{ id: K }], quotes: [devis] };
  assert.deepEqual(await rattacherAuCarnet(fauxClient(tables), Q, K), { companyId: "c1" });
  assert.deepEqual([devis.client_id, devis.client_name], [K, "Texte d'origine (Essai)"]);
  assert.deepEqual(await rattacherAuCarnet(fauxClient(tables), Q, K), { error: "Ce devis est déjà rattaché à un client, ou introuvable." });
});

test("nouveau devis (avec ou sans plans) : le client du carnet, ou un nouveau client créé, donne la fiche copiée sur le devis", async () => {
  const { clientPourLeDevis } = await import("./carnet");
  const K = "77777777-7777-4777-8777-777777777777";
  const tables = { clients: [{ id: K, name: "(Essai) Régie", email: "regie@example.invalid", phone: "021 555 00 11", address: "1000 Lausanne" }] as Ligne[] };
  assert.deepEqual(await clientPourLeDevis(fauxClient(tables), "u1", { clientId: K }), {
    clientId: K,
    fiche: { id: K, name: "(Essai) Régie", email: "regie@example.invalid", phone: "021 555 00 11", address: "1000 Lausanne" },
  });
  assert.equal(await clientPourLeDevis(fauxClient(tables), "u1", {}), null);
  assert.deepEqual(await clientPourLeDevis(fauxClient(tables), "u1", { clientId: "pas-un-uuid" }), { error: "Client introuvable." });
  const inserees: Ligne[] = [];
  const nouveau = await clientPourLeDevis(fauxClient(tables, inserees), "u1", { nouveauClient: { name: "(Essai) Nouveau" } });
  assert.equal(nouveau && "clientId" in nouveau ? nouveau.clientId : null, "nouveau");
  assert.deepEqual(inserees, [{ name: "(Essai) Nouveau", created_by: "u1" }]);
});
