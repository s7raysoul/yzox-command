import assert from "node:assert/strict";
import { test } from "node:test";
import type Anthropic from "@anthropic-ai/sdk";
import { analyzeOne } from "./analyze";

// analyzeOne avec un faux client : la réponse de l'IA passe par le filtre des codes et la fusion des doublons.
test("analyse : un code noté deux fois n'en fait plus qu'un ; un code hors liste est retiré", async () => {
  const reponse = {
    summary: "Faux-plafonds",
    work_type: "renovation",
    size: "grand",
    is_relevant_work: true,
    trades: [
      { cfc: "271", confidence: "moyenne", reason: "plâtrerie" },
      { cfc: "283", confidence: "haute", reason: "lot" },
      { cfc: "271", confidence: "haute", reason: "faux-plafonds, matériau non précisé" },
      { cfc: "999", confidence: "haute", reason: "hors liste" },
    ],
  };
  const client = {
    beta: {
      messages: {
        create: async () => ({
          stop_reason: "end_turn",
          model: "claude-haiku-5-5",
          content: [{ type: "text", text: JSON.stringify(reponse) }],
          usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
        }),
      },
    },
  } as unknown as Anthropic;
  const r = await analyzeOne(client, { kind: "appel_offres", canton: "VD", raw: null } as never);
  assert.deepEqual(r.analysis!.trades, [
    { cfc: "271", confidence: "haute", reason: "plâtrerie ; faux-plafonds, matériau non précisé" },
    { cfc: "283", confidence: "haute", reason: "lot" },
  ]);
});
