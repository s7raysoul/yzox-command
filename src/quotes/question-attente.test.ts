import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { phraseQuestionQuiAttend, questionQuiAttend } from "./question-attente";

// La question du client qui attend, pour la page du devis ; et ce que fait le serveur à son arrivée. Aucune base.

test("la question qui attend : la plus ancienne non traitée (les demandes de nouvelle version et les questions traitées à part)", () => {
  const m = [
    { kind: "question", created_at: "2026-11-16T09:00:00Z", handled_at: null },
    { kind: "question", created_at: "2026-11-15T09:00:00Z", handled_at: "2026-11-15T10:00:00Z" },
    { kind: "nouvelle_version", created_at: "2026-11-14T09:00:00Z", handled_at: null },
  ];
  assert.deepEqual(questionQuiAttend(m), { le: "2026-11-16T09:00:00Z", nombre: 1 });
  assert.equal(questionQuiAttend([]), null);
  assert.equal(phraseQuestionQuiAttend({ le: "2026-11-16T09:00:00Z", nombre: 1 }, "2026-11-17"), "Le client a posé une question le 16 nov. : répondez-lui.");
  assert.equal(phraseQuestionQuiAttend({ le: "2026-11-16T09:00:00Z", nombre: 2 }, "2026-11-17"), "2 questions du client attendent depuis le 16 nov. : répondez-lui.");
});

test("à l'arrivée d'une question : la relance n'est plus ramenée à aujourd'hui ; la tâche du matin ne prépare pas de relance « pas de réponse »", () => {
  const messages = readFileSync(join(process.cwd(), "src/quotes/client-messages.ts"), "utf8");
  const marque = messages.slice(messages.indexOf("async function markClientReplied("));
  assert.doesNotMatch(marque.slice(0, 900), /next_action_on/);
  assert.match(marque, /update\(\{ replied_at: new Date\(\)\.toISOString\(\) \}\)/);
  assert.match(marque, /from\("follow_ups"\)\.delete\(\)\.eq\("quote_id", quote\.id\)\.eq\("status", "a_valider"\)\.eq\("reason", "sans_reponse"\)/);
  // La tâche du matin ne prend que les devis sans réponse (replied_at nul) : une question l'écarte.
  const run = readFileSync(join(process.cwd(), "src/followups/run.ts"), "utf8");
  const candidats = run.slice(run.indexOf("export async function quoteCandidates("));
  assert.match(candidats.slice(0, 1200), /\.is\("replied_at", null\)/);
});
