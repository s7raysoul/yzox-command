import assert from "node:assert/strict";
import { test } from "node:test";
import { ecarterLeMessage } from "./ecarter";

// « Écarter ce message » (ignoreContact) avec un faux client : la décision « garder » de l'ancien Tri est retirée par
// tri_retirer_decision (copies « recopie » comprises), jamais par une écriture de project_triage.

type Ligne = Record<string, unknown>;

function fauxClient(tables: Record<string, Ligne[]>, rpc: { data?: unknown; error?: { code: string; message: string } } = { data: { retirees: [{}], brouillons_rendus: 1 } }) {
  const ecritures: { table: string; quoi: string }[] = [];
  const appels: { nom: string; args: unknown }[] = [];
  const c = {
    rpc: async (nom: string, args: unknown) => (appels.push({ nom, args }), { data: rpc.data ?? null, error: rpc.error ?? null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      let supprimer = false;
      const b = {
        select: () => b,
        limit: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        neq: (k: string, v: unknown) => (filtres.push((l) => l[k] !== v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        contains: (k: string, v: unknown[]) => (filtres.push((l) => v.every((x) => (l[k] as unknown[] | undefined)?.includes(x))), b),
        update: (v: Ligne) => ((valeurs = v), ecritures.push({ table, quoi: "update" }), b),
        delete: () => ((supprimer = true), ecritures.push({ table, quoi: "delete" }), b),
        maybeSingle: async () => ({ data: (tables[table] ?? []).find((l) => filtres.every((f) => f(l))) ?? null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          const vises = (tables[table] ?? []).filter((l) => filtres.every((f) => f(l)));
          if (valeurs) for (const l of vises) Object.assign(l, valeurs);
          if (supprimer) tables[table] = (tables[table] ?? []).filter((l) => !vises.includes(l));
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
  return { c, ecritures, appels };
}

const P = "p1";
const base = (lignes: Ligne[]) => ({
  project_contacts: [{ id: "m1", project_id: P, status: "pret" }],
  project_triage: [{ project_id: P, decision: "garder" }],
  project_company_triage: lignes,
});

test("message écarté, décision « garder » de l'ancien Tri avec des copies « recopie » : retirée par la base pour tout le chantier", async () => {
  const tables = base([
    { id: "w", project_id: P, company_id: null, origine: "ancien_tri" },
    { id: "r1", project_id: P, company_id: "cB", origine: "recopie" },
  ]);
  const { c, ecritures, appels } = fauxClient(tables);
  const r = await ecarterLeMessage(c, "m1");
  assert.deepEqual(r, { message: "Message écarté : le chantier revient dans le tri.", projectId: P, retire: true });
  assert.deepEqual(appels, [{ nom: "tri_retirer_decision", args: { p_projet: P } }]);
  assert.deepEqual(ecritures, [{ table: "project_contacts", quoi: "update" }], "aucune écriture de project_triage");
  assert.equal(tables.project_contacts[0].status, "ignore");
});

test("une entreprise a décidé seule depuis : rien n'est retiré ; un refus de la base est dit en clair", async () => {
  const seule = fauxClient(base([{ id: "e", project_id: P, company_id: "cA", origine: "entreprise" }]));
  const r = await ecarterLeMessage(seule.c, "m1");
  assert.match(r.message ?? "", /reste gardé \(une entreprise l'a décidé seule\)/);
  assert.deepEqual(seule.appels, []);
  const refus = fauxClient(base([{ id: "r1", project_id: P, company_id: "cB", origine: "recopie" }]), {
    error: { code: "55000", message: "Ce chantier a déjà une lettre envoyée, un message commun ou un devis : ses décisions restent." },
  });
  const r2 = await ecarterLeMessage(refus.c, "m1");
  assert.match(r2.message ?? "", /^Message écarté\. Le chantier reste gardé : Une lettre est déjà partie/);
  assert.ok(!refus.ecritures.some((e) => e.table === "project_triage"));
});

test("un message déjà parti ne s'écarte pas", async () => {
  const tables = base([]);
  tables.project_contacts[0].status = "envoye";
  assert.deepEqual(await ecarterLeMessage(fauxClient(tables).c, "m1"), { error: "Ce message est déjà parti." });
});

test("une lecture de la décision manquée : rien n'est retiré, et l'écran le dit", async () => {
  const tables = base([]);
  const { c, appels } = fauxClient(tables);
  const casse = c as unknown as { from: (t: string) => unknown };
  const from = casse.from.bind(casse);
  casse.from = (t: string) => {
    if (t !== "project_triage") return from(t);
    const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: null, error: { message: "panne" } }) };
    return b;
  };
  const r = await ecarterLeMessage(c, "m1");
  assert.match(r.message ?? "", /n'a pas pu être lue/);
  assert.equal(r.retire, false);
  assert.deepEqual(appels, []);
});

test("relecture finale, point 10 : un refus arrivé sans code — la décision relue dit si le geste a réussi ; jamais « reste gardé » à tort", async () => {
  const { RAISON_NON_LUE } = await import("./ecarter");
  const brouille = { error: { code: undefined as unknown as string, message: "Something went wrong" } };
  // La base a retiré la décision (P0002 avalé, ou geste fait entre-temps) : réussi.
  const tables = base([{ id: "r1", project_id: P, company_id: "cB", origine: "recopie" }]);
  const fait = fauxClient(tables, brouille);
  const c = fait.c as unknown as { rpc: (n: string, a: unknown) => Promise<unknown> };
  const rpc = c.rpc;
  c.rpc = async (n, a) => ((tables.project_triage = []), rpc(n, a));
  const r = await ecarterLeMessage(fait.c, "m1");
  assert.deepEqual([r.message, r.retire], ["Message écarté : le chantier revient dans le tri.", true]);
  // Vraiment retenu (la décision est toujours « garder ») : dit, sans inventer la raison.
  const retenu = fauxClient(base([{ id: "r1", project_id: P, company_id: "cB", origine: "recopie" }]), brouille);
  const r2 = await ecarterLeMessage(retenu.c, "m1");
  assert.deepEqual([r2.message, r2.retire], [RAISON_NON_LUE, false]);
  // Un P0002 lisible avec la décision partie : réussi, comme avant.
  const p2 = base([{ id: "r1", project_id: P, company_id: "cB", origine: "recopie" }]);
  const lisible = fauxClient(p2, { error: { code: "P0002", message: "rien à retirer : aucune décision sur ce chantier" } });
  const c2 = lisible.c as unknown as { rpc: (n: string, a: unknown) => Promise<unknown> };
  const rpc2 = c2.rpc;
  c2.rpc = async (n, a) => ((p2.project_triage = []), rpc2(n, a));
  assert.equal((await ecarterLeMessage(lisible.c, "m1")).retire, true);
});
