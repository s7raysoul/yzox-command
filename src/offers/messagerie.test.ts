import assert from "node:assert/strict";
import { test } from "node:test";
import { noterOuverteMessagerie } from "./messagerie";

// « Ouverte dans la messagerie » avec un faux client : aucune base, aucun envoi.

const client = (reponse: { data?: unknown; error?: { code: string; message: string } | null }, appels: unknown[] = []) =>
  ({
    rpc: async (nom: string, args: unknown) => {
      appels.push([nom, args]);
      return { data: reponse.data ?? null, error: reponse.error ?? null };
    },
  }) as never;

test("ouverte dans la messagerie : la date de la base, et ses refus en clair", async () => {
  const appels: unknown[] = [];
  assert.deepEqual(await noterOuverteMessagerie(client({ data: { draft: "d1", ouverte_messagerie_le: "2026-11-16T08:00:00Z", deja: false } }, appels), "d1"), {
    ouverteLe: "2026-11-16T08:00:00Z",
    deja: false,
  });
  assert.deepEqual(appels, [["lettre_ouverte_messagerie", { p_draft: "d1", p_ouverte: true }]]);
  assert.deepEqual(await noterOuverteMessagerie(client({ error: { code: "55000", message: "Cette lettre est déjà partie." } }), "d1"), { error: "Cette lettre est déjà partie." });
  assert.match((await noterOuverteMessagerie(client({ error: { code: "42501", message: "réservé à l'équipe" } }), "d1")).error ?? "", /réservé à l'équipe : reconnectez-vous/);
  assert.match((await noterOuverteMessagerie(client({ error: { code: "P0002", message: "lettre introuvable" } }), "d1")).error ?? "", /n'existe plus/);
  assert.equal((await noterOuverteMessagerie(client({ error: { code: "XX000", message: "panne" } }), "d1")).error, "Enregistrement impossible : réessayez.");
});
