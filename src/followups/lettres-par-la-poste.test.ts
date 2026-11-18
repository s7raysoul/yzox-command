import assert from "node:assert/strict";
import { test } from "node:test";
import { candidateIds } from "./run";
import { sendFollowUp } from "./send";

// Une lettre par la poste ou par téléphone, ou postée, ne reçoit jamais de relance par e-mail : ni préparée par la tâche des
// relances, ni envoyée. Faux client : aucune base, aucun e-mail. Adresses inventées.

type Ligne = Record<string, unknown>;

/** Un interprète des filtres de candidateIds (eq, lt, not … is null, or « a.op.v,b.op.v »). */
function fauxAdmin(envois: Ligne[]) {
  return {
    // La décision du Tri (tri_decision_de, suiviTermine) : pas écarté.
    rpc: async () => ({ data: [], error: null }),
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const b = {
        select: () => b,
        order: () => b,
        eq: (k: string, v: unknown) => (k.includes(".") ? null : filtres.push((l) => l[k] === v), b),
        in: () => b,
        lt: () => b,
        not: (k: string, _op: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) !== v), b),
        or: (expr: string) => {
          const ok = expr.split(",").map((m) => {
            const [k, op, ...reste] = m.split(".");
            const v = reste.join(".");
            return (l: Ligne) =>
              op === "is" ? (l[k] ?? null) === null : op === "eq" ? l[k] === v : op === "neq" ? (l[k] ?? null) !== null && l[k] !== v : op === "not" ? true : false;
          });
          filtres.push((l) => ok.some((f) => f(l)));
          return b;
        },
        range: async () => ({ data: table === "offer_drafts" ? envois.filter((l) => filtres.every((f) => f(l))) : [], error: null }),
        then: (resoudre: (r: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resoudre),
      };
      return b;
    },
  } as never;
}

const envoi = (id: string, extra: Ligne = {}): Ligne => ({
  id,
  status: "envoye",
  group_member: false,
  recipient_email: "bureau@example.invalid",
  send_error: null,
  kind: "prise_de_contact",
  outcome: null,
  channel: null,
  sent_via: null,
  // Envoyée il y a longtemps, sans date de relance : l'ancienne règle (dix jours après l'envoi) la rend due.
  sent_at: "2026-10-01T09:00:00Z",
  next_action_on: null,
  ...extra,
});

test("relance « sans réponse » : jamais pour une lettre par la poste, par téléphone ou postée (même si un e-mail y a été reporté)", async () => {
  const envois = [
    envoi("email"),
    envoi("ancienne"),
    envoi("canal-email", { channel: "email" }),
    envoi("courrier", { channel: "courrier" }),
    envoi("telephone", { channel: "telephone" }),
    envoi("postee", { channel: "courrier", sent_via: "courrier" }),
    envoi("postee-sans-canal", { sent_via: "courrier" }),
  ];
  const ids = (await candidateIds(fauxAdmin(envois), "sans_reponse")).map((c) => ("draftId" in c ? c.draftId : null));
  assert.deepEqual(ids, ["email", "ancienne", "canal-email"]);
});

test("sendFollowUp : une relance d'une lettre postée est refusée avant tout envoi", async () => {
  const client = {
    // La décision du Tri (tri_decision_de) : pas écarté.
    rpc: async () => ({ data: [], error: null }),
    from: () => {
      const b = {
        select: () => b,
        eq: () => b,
        maybeSingle: async () => ({
          data: {
            status: "a_valider",
            subject: "[Essai] Relance",
            body: "[Essai] Texte",
            recipient_email: "bureau@example.invalid",
            draft_id: "d1",
            quote_id: null,
            offer_drafts: { status: "envoye", channel: "courrier", sent_via: "courrier", companies: { id: "c1" } },
            quotes: null,
          },
          error: null,
        }),
      };
      return b;
    },
  } as never;
  assert.deepEqual(await sendFollowUp(client, "f1"), { error: "Cette lettre est partie par la poste : relancez par courrier ou par téléphone, pas par e-mail." });
});
