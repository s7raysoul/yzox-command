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
        order: () => b,
        range: () => b,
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

test("carnet, doublons : même nom (sans majuscules, accents ni espaces) ET même e-mail ou même téléphone = la même fiche ; sinon une nouvelle", async () => {
  const { ficheQuiConcorde, telephoneComparable } = await import("./carnet");
  const fiches = [
    { id: "f1", name: "(Essai) Jean  Dupont", email: "jean.dupont@example.invalid", phone: null },
    { id: "f2", name: "(essai) Jean Dupont", email: null, phone: "+41 79 123 45 67" },
  ];
  assert.equal(ficheQuiConcorde(fiches, { name: "(Essai) JEAN DUPONT", email: "Jean.Dupont@example.invalid" })?.id, "f1");
  assert.equal(ficheQuiConcorde(fiches, { name: "(Essai) Jéan Dupont", phone: "079 123 45 67" })?.id, "f2");
  // Le nom seul ne suffit pas : deux « Dupont » peuvent exister.
  assert.equal(ficheQuiConcorde(fiches, { name: "(Essai) Jean Dupont" }), null);
  assert.equal(ficheQuiConcorde(fiches, { name: "(Essai) Jean Dupont", email: "autre@example.invalid" }), null);
  assert.equal(ficheQuiConcorde(fiches, { name: "(Essai) Paul Dupont", email: "jean.dupont@example.invalid" }), null);
  assert.equal(telephoneComparable("+41 79 123 45 67"), "0791234567");
  assert.equal(telephoneComparable("0041 79 123 45 67"), "0791234567");
});

test("carnet : la fiche à créer n'est que contrôlée d'abord ; posée ensuite, elle réutilise la fiche qui concorde", async () => {
  const { poserClientDuDevis, preparerClientDuDevis } = await import("./carnet");
  const tables: Record<string, Ligne[]> = { clients: [{ id: "f1", name: "(Essai) Marie Exemple", email: "marie@example.invalid", phone: null, address: null }] };
  const inserees: Ligne[] = [];
  const base = fauxClient(tables, inserees);
  const prepare = await preparerClientDuDevis(base, { nouveauClient: { name: "(essai) marie  exemple", email: "MARIE@example.invalid" } });
  assert.ok(prepare && "aPoser" in prepare);
  assert.deepEqual(inserees, []);
  assert.deepEqual(await preparerClientDuDevis(base, { nouveauClient: { name: "(Essai) X", email: "pas-un-email" } }), { error: "L'e-mail n'est pas valide." });
  const pose = await poserClientDuDevis(base, "u1", prepare);
  assert.ok("clientId" in pose);
  assert.deepEqual([pose.clientId, pose.cree, inserees.length], ["f1", false, 0]);
  const autre = await poserClientDuDevis(base, "u1", { aPoser: { name: "(Essai) Marie Exemple", email: "autre@example.invalid" } });
  assert.ok("clientId" in autre);
  assert.deepEqual([autre.cree, inserees.length], [true, 1]);
});

test("« ne plus contacter » : un architecte marqué n'est ni proposé dans la recherche du carnet, ni repris comme client", async () => {
  const { chercherClients } = await import("./carnet");
  const tables: Record<string, Ligne[]> = {
    clients: [],
    architects: [
      { id: "m", name: "Atelier Marqué SA", email: "marque@bureau.invalid", phone: null, address: null, ne_plus_contacter: true },
      { id: "l", name: "Atelier Libre SA", email: "libre@bureau.invalid", phone: null, address: null, ne_plus_contacter: false },
    ],
  };
  const r = await chercherClients(fauxClient(tables), "Atelier");
  assert.deepEqual(r.architectes.map((a) => a.id), ["l"]);
  const inserees: Ligne[] = [];
  assert.deepEqual(await reprendreArchitecte(fauxClient(tables, inserees), "u1", "00000000-0000-4000-8000-000000000001"), { error: "Architecte introuvable." });
  tables.architects[0].id = "00000000-0000-4000-8000-0000000000aa";
  const refus = await reprendreArchitecte(fauxClient(tables, inserees), "u1", "00000000-0000-4000-8000-0000000000aa");
  assert.match((refus as { error: string }).error, /ne plus être contacté/);
  assert.equal(inserees.length, 0);
});
