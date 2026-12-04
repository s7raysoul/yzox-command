import assert from "node:assert/strict";
import { test } from "node:test";
import { ABANDONNEE, fermerLesRecherchesEnFile } from "./relance";

// Relancer une recherche ne fait jamais partir l'ancienne tâche restée en file : elle est fermée (faux client, aucune base).

test("fermerLesRecherchesEnFile : seules les recherches « en file » de cette fiche sont fermées, avec la raison", async () => {
  const taches = [
    { id: "a", type: "architects", status: "queued", architectId: "F1" },
    { id: "b", type: "architects", status: "running", architectId: "F1" },
    { id: "c", type: "architects", status: "queued", architectId: "F2" },
    { id: "d", type: "draft", status: "queued", architectId: "F1" },
  ] as Record<string, unknown>[];
  let valeurs: Record<string, unknown> = {};
  const filtres: Record<string, unknown> = {};
  const client = {
    from: (t: string) => {
      assert.equal(t, "jobs");
      return {
        update: (v: Record<string, unknown>) => {
          valeurs = v;
          const b = {
            eq: (k: string, x: unknown) => ((filtres[k] = x), b),
            select: async () => {
              const cibles = taches.filter((j) => j.type === filtres.type && j.status === filtres.status && j.architectId === filtres["payload->>architectId"]);
              for (const j of cibles) Object.assign(j, valeurs);
              return { data: cibles.map((j) => ({ id: j.id })), error: null };
            },
          };
          return b;
        },
      };
    },
  };
  assert.equal(await fermerLesRecherchesEnFile(client as never, "F1"), 1);
  assert.deepEqual(taches.map((j) => [j.id, j.status]), [["a", "error"], ["b", "running"], ["c", "queued"], ["d", "queued"]]);
  assert.equal(taches[0].error, ABANDONNEE);
  // La prise d'une tâche exige le statut « queued » (src/jobs/run.ts, prendreLaTache) : une tâche fermée ne part plus.
  assert.match(String(valeurs.status), /^error$/);
});
