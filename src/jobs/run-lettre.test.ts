import assert from "node:assert/strict";
import { test } from "node:test";
import { executeJob } from "./run";

// executeJob("draft") lancée par « Garder » (payload.nouveau) : jamais un remplacement, et rien si le chantier n'est plus gardé
// pour l'entreprise. Faux client : aucune base, aucune rédaction réelle (les deux cas s'arrêtent avant le service d'IA).

type Client = NonNullable<NonNullable<Parameters<typeof executeJob>[1]>["supabase"]>;
const JOB = "0b6c1f7e-2d3a-4e5f-8a9b-1c2d3e4f5a6c";
const P = "e11b7000-0000-4000-8000-000000000001";
const C = "e11b7000-0000-4000-8000-0000000000a0";

function faux(tables: { offer_drafts: Record<string, unknown>[]; project_company_triage: Record<string, unknown>[] }) {
  const ecritures: Record<string, unknown>[] = [];
  const client = {
    from(table: string) {
      if (table === "jobs") {
        let valeurs: Record<string, unknown> | null = null;
        const r = {
          select: () => r,
          update: (v: Record<string, unknown>) => ((valeurs = v), r),
          eq: () => r,
          maybeSingle: async () => ({ data: { id: JOB, type: "draft", status: "queued", payload: { projectId: P, companyId: C, nouveau: true }, created_by: null }, error: null }),
          then: (resoudre: (v: unknown) => void) => {
            if (valeurs) ecritures.push(valeurs);
            resoudre({ data: valeurs ? [{ id: JOB }] : null, error: null });
          },
        };
        return r;
      }
      if (table === "offer_drafts" || table === "project_company_triage") {
        const lignes = tables[table];
        const r = {
          select: () => r,
          eq: () => r,
          maybeSingle: async () => ({ data: lignes[0] ?? null, error: null }),
          then: (resoudre: (v: unknown) => void) => resoudre({ data: lignes, error: null }),
        };
        return r;
      }
      throw new Error(`table ${table} hors de l'essai`);
    },
  } as unknown as Client;
  return { client, ecritures };
}

const fin = (ecritures: Record<string, unknown>[]) => ecritures.find((e) => e.status === "done" || e.status === "error")!;

test("lettre de « Garder » : chantier plus gardé pour l'entreprise, la tâche finit sans rien écrire (skipped)", async () => {
  const f = faux({ offer_drafts: [], project_company_triage: [] });
  await executeJob(JOB, { supabase: f.client });
  assert.equal(fin(f.ecritures).status, "done");
  assert.deepEqual(fin(f.ecritures).result, { projectId: P, companyId: C, skipped: true });
});

test("lettre de « Garder » : un brouillon existe déjà pour l'entreprise, jamais remplacé (skipped)", async () => {
  const f = faux({
    offer_drafts: [{ id: "d1", status: "envoye", sent_at: "2026-11-14T10:00:00Z", send_error: null }],
    project_company_triage: [{ project_id: P, company_id: C, decision: "garder", cochees: [] }],
  });
  await executeJob(JOB, { supabase: f.client });
  assert.deepEqual(fin(f.ecritures).result, { projectId: P, companyId: C, skipped: true });
});
