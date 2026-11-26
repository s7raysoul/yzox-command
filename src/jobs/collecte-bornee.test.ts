import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import type { analyzePending } from "@/analysis/analyze";
import type { runCollectors } from "@/collectors/run";
import { collecteIncomplete, DERNIER_TRI_MS, FIN_DES_LECTURES_MS, FIN_DES_NOTES_MS, FIN_DU_TRI_MS, LIMITE_HEBERGEUR_MS } from "./budget-collecte";
import type { controlerLesNotesDuLot } from "./notes-du-matin";
import { executeJob } from "./run";

// Une tâche « collect » bornée dans le temps (lot « collecte-qui-deborde ») : doublures de la collecte, du tri et du contrôle
// des notes. Aucune source interrogée, aucune IA appelée, aucune base.

const T0 = Date.parse("2026-11-24T05:01:14Z");
const LOT = "75750df0-7ad9-403f-87c7-dbdb82962318";

test("les heures de fin se suivent et laissent de la marge avant la coupure de l'hébergeur", () => {
  assert.ok(FIN_DES_LECTURES_MS < DERNIER_TRI_MS && DERNIER_TRI_MS < FIN_DU_TRI_MS && FIN_DU_TRI_MS < FIN_DES_NOTES_MS);
  assert.ok(LIMITE_HEBERGEUR_MS - FIN_DES_NOTES_MS >= 60_000, "au moins une minute de marge");
});

function tache(payload: Record<string, unknown>) {
  return clientLot({ jobs: [{ id: "c-vd", type: "collect", status: "queued", created_at: new Date(T0 - 3000).toISOString(), created_by: null, payload }] });
}

test("collecte de Vaud lente : les heures de fin sont données à la collecte, au tri et au contrôle des notes ; le résultat dit « partielle »", async () => {
  const c = tache({ daily: LOT, sources: ["vd_camac"] });
  const vu: { fin?: number; debutMax?: number; finTri?: number; finNotes?: number } = {};
  const collecter = (async (_s, o) => {
    vu.fin = o?.fin;
    return [
      {
        source: "vd_camac",
        status: "success",
        fetched: 391,
        created: 42,
        partielle: { raison: "temps", communes: 19, detail: "Collecte partielle : le temps de la collecte est passé avant la fin de la lecture des avis PDF (19 communes à retrouver) ; la suite sera reprise à la prochaine collecte." },
      },
    ];
  }) as typeof runCollectors;
  const trier = (async (o) => {
    vu.debutMax = o?.debutMax;
    vu.finTri = o?.fin;
    return { analyzed: 29, failed: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0, arrete: "temps" as const, restants: 13 };
  }) as typeof analyzePending;
  const controlerLesNotes = (async (_a, _l, r) => {
    vu.finNotes = r?.fin;
    return null;
  }) as typeof controlerLesNotesDuLot;
  await executeJob("c-vd", { supabase: c as never, maintenant: () => T0, collecter, trier, controlerLesNotes });

  assert.deepEqual(vu, { fin: T0 + FIN_DES_LECTURES_MS, debutMax: T0 + DERNIER_TRI_MS, finTri: T0 + FIN_DU_TRI_MS, finNotes: T0 + FIN_DES_NOTES_MS });
  const j = c.tables.jobs[0];
  assert.equal(j.status, "done", "jamais « en cours » : la tâche finit, avec un état honnête");
  const r = j.result as Record<string, unknown>;
  assert.equal(r.partielle, true);
  assert.deepEqual(r.reste, [
    "vd_camac : Collecte partielle : le temps de la collecte est passé avant la fin de la lecture des avis PDF (19 communes à retrouver) ; la suite sera reprise à la prochaine collecte.",
    "tri : 13 avis pas encore triés, repris à la prochaine collecte",
  ]);
});

test("collecte complète : pas de « partielle » dans le résultat", async () => {
  const c = tache({ sources: ["ge_sitg"] });
  const collecter = (async () => [{ source: "ge_sitg", status: "success", fetched: 1, created: 1 }]) as typeof runCollectors;
  const trier = (async () => ({ analyzed: 1, failed: 0, inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 })) as typeof analyzePending;
  await executeJob("c-vd", { supabase: c as never, maintenant: () => T0, collecter, trier });
  const r = c.tables.jobs[0].result as Record<string, unknown>;
  assert.equal(c.tables.jobs[0].status, "done");
  assert.equal(r.partielle, undefined);
  assert.equal(r.reste, undefined);
});

test("collecteIncomplete : une source en échec compte, avec son message", () => {
  assert.deepEqual(collecteIncomplete([{ source: "vd_camac", status: "error", error: "HTTP 503 sur www.ogc.vd.ch" }], null), {
    partielle: true,
    reste: ["vd_camac : HTTP 503 sur www.ogc.vd.ch"],
  });
  assert.equal(collecteIncomplete([{ source: "vd_camac", status: "success" }], { arrete: undefined }), null);
});

test("collecteIncomplete : le tri arrêté par la base occupée le dit, avec les avis qui restent", () => {
  assert.deepEqual(collecteIncomplete([{ source: "vd_camac", status: "success" }], { arrete: "base", restants: 1 }), {
    partielle: true,
    reste: ["tri : arrêté, la base était occupée ; 1 avis pas encore trié, repris à la prochaine collecte"],
  });
});
