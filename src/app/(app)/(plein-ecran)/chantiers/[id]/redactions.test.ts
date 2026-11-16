import assert from "node:assert/strict";
import { test } from "node:test";
import { delaiRelecture, etatRedactions } from "./redactions";

const MAINTENANT = Date.parse("2026-11-16T10:00:00Z");
const t = (companyId: string, status: string, minutes: number) => ({ payload: { projectId: "p1", companyId }, status, created_at: new Date(MAINTENANT - minutes * 60_000).toISOString(), started_at: null });

test("rédactions : la dernière tâche de chaque entreprise dit si sa lettre s'écrit ou si la rédaction n'a pas abouti", () => {
  const e = etatRedactions([t("a", "running", 1), t("b", "error", 2), t("c", "error", 9), t("c", "done", 3), t("d", "running", 25), t("e", "queued", 30), t("e", "error", 2)], MAINTENANT);
  assert.deepEqual([...e.enCours], ["a"]);
  assert.deepEqual([...e.echouees].sort(), ["b", "e"], "c a réussi depuis son échec ; d est une tâche coupée");
});

test("relectures pendant une rédaction : 5 s, 10 s, puis toutes les 30 s", () => {
  assert.deepEqual([0, 1, 2, 9].map(delaiRelecture), [5_000, 10_000, 30_000, 30_000]);
});
