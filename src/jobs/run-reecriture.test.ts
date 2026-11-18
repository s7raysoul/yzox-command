import assert from "node:assert/strict";
import { test } from "node:test";
import { executeJob } from "./run";

// executeJob("draft") de réécriture (payload.reecrire, lu) : une lettre touchée depuis la lecture n'est jamais réécrite (skipped),
// sans aucune rédaction (le cas s'arrête avant le service d'IA). Faux client : aucune base.

type Client = NonNullable<NonNullable<Parameters<typeof executeJob>[1]>["supabase"]>;
const JOB = "0b6c1f7e-2d3a-4e5f-8a9b-1c2d3e4f5a6d";
const P = "e11b7000-0000-4000-8000-000000000001";
const C = "e11b7000-0000-4000-8000-0000000000a0";
const LE = "2026-11-10T06:00:00.123456+00:00";

function faux(lettre: Record<string, unknown> | null) {
  const ecritures: Record<string, unknown>[] = [];
  const client = {
    from(table: string) {
      if (table === "jobs") {
        let valeurs: Record<string, unknown> | null = null;
        const r = {
          select: () => r,
          update: (v: Record<string, unknown>) => ((valeurs = v), r),
          eq: () => r,
          maybeSingle: async () => ({ data: { id: JOB, type: "draft", status: "queued", payload: { projectId: P, companyId: C, reecrire: true, lu: LE }, created_by: null }, error: null }),
          then: (resoudre: (v: unknown) => void) => {
            if (valeurs) ecritures.push(valeurs);
            resoudre({ data: valeurs ? [{ id: JOB }] : null, error: null });
          },
        };
        return r;
      }
      const r = { select: () => r, eq: () => r, maybeSingle: async () => ({ data: table === "offer_drafts" ? lettre : null, error: null }) };
      return r;
    },
  } as unknown as Client;
  return { client, ecritures };
}
const fin = (e: Record<string, unknown>[]) => e.find((x) => x.status === "done" || x.status === "error")!;

test("réécriture : lettre touchée depuis le « Garder » (autre date), ou disparue : la tâche finit sans rien écrire (skipped)", async () => {
  for (const lettre of [
    { id: "d1", status: "brouillon", created_at: LE, updated_at: "2026-11-16T09:00:00.000000+00:00", content: { email_body: "x" } },
    { id: "d1", status: "brouillon", created_at: LE, updated_at: LE, content: { email_body: "x", aide_memoire: { points: [], question: "" } } },
    null,
  ]) {
    const f = faux(lettre);
    await executeJob(JOB, { supabase: f.client });
    assert.deepEqual([fin(f.ecritures).status, fin(f.ecritures).result], ["done", { projectId: P, companyId: C, skipped: true }]);
  }
});
