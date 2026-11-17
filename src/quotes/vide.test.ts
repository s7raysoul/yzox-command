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
        order: () => b,
        range: () => b,
        delete: () => (inserees.push({ retire: table }), b),
        then: (r: (x: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r),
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

test("un nom tapé en créant un devis entre au carnet quand la case est cochée ; décochée, non ; pareil pour « Partir des plans »", async () => {
  const { clientACreer } = await import("./carnet");
  // La règle commune : la case, et un nom tapé, sans fiche choisie.
  assert.deepEqual(clientACreer({ auCarnet: true, clientName: "  (Essai)  Marie   Exemple ", clientEmail: "marie@example.invalid", clientAddress: "" }), {
    name: "(Essai) Marie Exemple",
    email: "marie@example.invalid",
    phone: undefined,
    address: undefined,
  });
  assert.equal(clientACreer({ auCarnet: false, clientName: "(Essai) Marie" }), null);
  assert.equal(clientACreer({ clientName: "(Essai) Marie" }), null);
  assert.equal(clientACreer({ auCarnet: true, clientName: "  " }), null);
  assert.equal(clientACreer({ auCarnet: true, clientName: "(Essai) Marie", clientId: "77777777-7777-4777-8777-777777777777" }), null);
  // Le devis vide : la fiche est créée au carnet, puis le devis y est rattaché.
  const inserees: Ligne[] = [];
  const fiche = { name: "(Essai) Marie Exemple", email: "marie@example.invalid", phone: null, address: null };
  const r = await creerDevisVide(fauxClient({ client: fiche }, inserees), "u1", { companyId: C, clientName: "(Essai) Marie Exemple", clientEmail: "marie@example.invalid", auCarnet: true });
  assert.ok("quoteId" in r, JSON.stringify(r));
  assert.deepEqual(inserees[0], { name: "(Essai) Marie Exemple", email: "marie@example.invalid", created_by: "u1" });
  assert.equal(inserees[1]?.client_id, "nouveau");
  const sans: Ligne[] = [];
  await creerDevisVide(fauxClient({}, sans), "u1", { companyId: C, clientName: "(Essai) Marie Exemple", auCarnet: false });
  assert.equal(sans.length, 1);
  assert.equal(sans[0].client_id, null);
  // « Partir des plans » : la même règle, une fiche pour tous les devis créés ; l'ancien formulaire coche la case d'avance.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const jobs = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/jobs-actions.ts"), "utf8");
  assert.match(jobs, /preparerClientDuDevis\(supabase, \{ clientId: input\?\.clientId, nouveauClient: clientACreer\(input \?\? \{\}\) \}\)/);
  const formulaire = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/entreprises/[id]/devis/quote-form.tsx"), "utf8");
  assert.match(formulaire, /const \[auCarnet, setAuCarnet\] = useState\(true\);/);
  assert.match(formulaire, /dossierPlans: fromDossier\.map\(\(p\) => p\.id\), auCarnet \}/);
});

test("devis vide : la fiche du carnet n'est posée qu'après les contrôles ; un devis refusé ne laisse aucune fiche", async () => {
  // Entreprise introuvable : refus, et rien n'a été écrit (ni fiche ni devis).
  const rien: Ligne[] = [];
  assert.deepEqual(await creerDevisVide(fauxClient({ company: false }, rien), "u1", { companyId: C, clientName: "(Essai) Marie", auCarnet: true }), { error: "Entreprise introuvable." });
  assert.deepEqual(rien, []);
  const pasDeTitre: Ligne[] = [];
  assert.deepEqual(await creerDevisVide(fauxClient({}, pasDeTitre), "u1", { companyId: C, clientEmail: "pas-un-email", auCarnet: true }), { error: "L'e-mail du client n'est pas valide." });
  assert.deepEqual(pasDeTitre, []);
  // L'ordre : la fiche juste avant le devis.
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const vide = readFileSync(join(process.cwd(), "src/quotes/vide.ts"), "utf8");
  assert.ok(vide.indexOf("poserClientDuDevis(") > vide.indexOf('if (!title) return { error: "Indiquez le client ou le chantier." };'));
  assert.match(vide, /if \(pose\?\.cree\) await retirerFicheCreee\(supabase, pose\.clientId\);/);
  const jobs = readFileSync(join(process.cwd(), "src/app/(app)/(coque)/jobs-actions.ts"), "utf8");
  assert.ok(jobs.indexOf("poserClientDuDevis(") > jobs.indexOf("const listed = await listPlans(admin, folder);"));
  assert.match(jobs, /if \(ficheCreee && kept\.size === 0\) await retirerFicheCreee\(supabase, ficheCreee\);/);
});

test("« Partir des plans » : le devis naît avec son dossier et son dépôt ; un dossier déjà tenu (23505) ne crée rien et le dit", async () => {
  const { DOSSIER_DEJA_PRIS } = await import("./vide");
  const dossier = `plans/${C}/33333333-3333-4333-8333-333333333333`;
  const inserees: Ligne[] = [];
  const r = await creerDevisVide(fauxClient({}, inserees), "u1", { companyId: C, clientName: "(Essai) Client" }, { plansFolder: dossier, groupId: "33333333-3333-4333-8333-333333333333" });
  assert.deepEqual(r, { quoteId: "nouveau", companyId: C, projectId: null });
  assert.deepEqual([inserees[0].plans_folder, inserees[0].group_id], [dossier, "33333333-3333-4333-8333-333333333333"]);
  // Sans dépôt (devis vide ordinaire) : ni dossier ni dépôt, quoi que l'écran envoie.
  const ordinaire: Ligne[] = [];
  await creerDevisVide(fauxClient({}, ordinaire), "u1", { companyId: C, clientName: "(Essai) Client", plansFolder: dossier, groupId: "x" } as never);
  assert.equal("plans_folder" in ordinaire[0] || "group_id" in ordinaire[0], false);
  // L'index unique refuse : rien n'est créé, la phrase le dit.
  const refus = { code: "23505", message: 'duplicate key value violates unique constraint "quotes_plans_folder_key"' };
  const base = fauxClient({}, []) as unknown as { from: (t: string) => Record<string, unknown> };
  const prise = {
    from(table: string) {
      const b = base.from(table);
      if (table === "quotes") b.single = async () => ({ data: null, error: refus });
      return b;
    },
  } as never;
  assert.deepEqual(await creerDevisVide(prise, "u1", { companyId: C, clientName: "(Essai) Client" }, { plansFolder: dossier, groupId: "g" }), { error: DOSSIER_DEJA_PRIS, dejaPris: true });
  // Une autre erreur, ou sans dépôt : la phrase ordinaire.
  assert.deepEqual(await creerDevisVide(prise, "u1", { companyId: C, clientName: "(Essai) Client" }), { error: "Création du devis impossible. Réessayez." });
});
