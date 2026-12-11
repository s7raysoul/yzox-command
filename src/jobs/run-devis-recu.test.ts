import assert from "node:assert/strict";
import { test } from "node:test";
import { executeJob } from "./run";

// executeJob("devis_recu") : ce que la table jobs garde à la fin (relecture du 11.12.2026). Faux client : aucune base, aucun
// appel à l'IA (une charge illisible échoue avant ; un rapprochement d'une comparaison introuvable finit sans rien payer).

type Client = NonNullable<NonNullable<Parameters<typeof executeJob>[1]>["supabase"]>;
const JOB = "0b6c1f7e-2d3a-4e5f-8a9b-1c2d3e4f5a6d";
const AUTEUR = "33333333-3333-4333-8333-333333333333";
const LECTURES = { md5: "0123456789abcdef0123456789abcdef", premiere: { brut: { document: { entreprise: "Concurrent Essai SA" } }, modele: "claude-haiku-5-5", cout_usd: 0.003 } };

function faux(job: { payload: unknown; result: unknown }) {
  const ecritures: Record<string, unknown>[] = [];
  const client = {
    from(table: string) {
      let valeurs: Record<string, unknown> | null = null;
      const r: Record<string, unknown> = {
        select: () => r,
        update: (v: Record<string, unknown>) => ((valeurs = v), r),
        eq: () => r,
        in: () => r,
        maybeSingle: async () =>
          table === "jobs" ? { data: { id: JOB, type: "devis_recu", status: "queued", created_at: new Date().toISOString(), created_by: AUTEUR, ...job }, error: null } : { data: null, error: null },
        then: (resoudre: (v: unknown) => void) => {
          if (valeurs && table === "jobs") ecritures.push(valeurs);
          resoudre({ data: valeurs ? [{ id: JOB }] : [], error: null });
        },
      };
      return r;
    },
  } as unknown as Client;
  return { client, ecritures };
}
const fin = (e: Record<string, unknown>[]) => e.find((x) => x.status === "done" || x.status === "error")!;

test("devis à comparer : une tâche en échec ne garde que les lectures déjà payées (ni nom, ni rien d'autre) ; une phrase sûre", async () => {
  const f = faux({ payload: { sorte: "lire", md5: "pas-une-empreinte", nom: "Dossier client/devis.pdf" }, result: { nom: "devis.pdf", lectures: LECTURES } });
  await executeJob(JOB, { supabase: f.client });
  const e = fin(f.ecritures);
  assert.equal(e.status, "error");
  assert.deepEqual(e.result, { lectures: LECTURES });
  assert.ok(!JSON.stringify(e.error).includes("devis.pdf"));
});

test("devis à comparer : une tâche réussie ne garde ni nom d'origine (charge et résultat), ni lectures brutes", async () => {
  const comp = "44444444-4444-4444-8444-444444444444";
  const f = faux({ payload: { sorte: "rapprocher", comparaisonId: comp, nom: "devis.pdf" }, result: { nom: "devis.pdf", lectures: LECTURES } });
  await executeJob(JOB, { supabase: f.client });
  const e = fin(f.ecritures);
  assert.equal(e.status, "done");
  assert.ok(!JSON.stringify(e.result).includes("devis.pdf") && !JSON.stringify(e.result).includes("lectures"));
  assert.deepEqual(e.payload, { sorte: "rapprocher", comparaisonId: comp });
});
