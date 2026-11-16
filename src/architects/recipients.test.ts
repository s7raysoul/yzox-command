import assert from "node:assert/strict";
import { test } from "node:test";
import { fillDraftRecipients } from "./recipients";

// L'e-mail trouvé d'un architecte n'est reporté que sur les lettres qui partent par e-mail (ou d'avant, sans canal) : jamais
// sur une lettre par la poste ou par téléphone. Faux client : aucune base. Adresses inventées.

test("fillDraftRecipients : seulement les lettres par e-mail ou sans canal, jamais celles par la poste ou par téléphone", async () => {
  const brouillons = [
    { id: "a", kind: "prise_de_contact", status: "brouillon", recipient_email: null, project_id: "p1", channel: null },
    { id: "b", kind: "prise_de_contact", status: "brouillon", recipient_email: null, project_id: "p1", channel: "email" },
    { id: "c", kind: "prise_de_contact", status: "pret", recipient_email: null, project_id: "p1", channel: "courrier" },
    { id: "d", kind: "prise_de_contact", status: "brouillon", recipient_email: null, project_id: "p1", channel: "telephone" },
  ] as Record<string, unknown>[];
  const client = {
    from(table: string) {
      const filtres: ((l: Record<string, unknown>) => boolean)[] = [];
      let valeurs: Record<string, unknown> | null = null;
      const b = {
        select: () => b,
        limit: () => b,
        update: (v: Record<string, unknown>) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        // « channel.is.null,channel.eq.email » : l'un ou l'autre.
        or: (expr: string) => {
          const ok = expr.split(",").map((m) => {
            const [k, op, v] = m.split(".");
            return (l: Record<string, unknown>) => (op === "is" ? (l[k] ?? null) === null : l[k] === v);
          });
          filtres.push((l) => ok.some((f) => f(l)));
          return b;
        },
        maybeSingle: async () => ({ data: table === "architects" ? { email: "bureau@example.invalid" } : null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          if (table === "projects") return Promise.resolve({ data: [{ id: "p1" }], error: null }).then(resoudre);
          const vises = brouillons.filter((l) => filtres.every((f) => f(l)));
          if (valeurs) for (const l of vises) Object.assign(l, valeurs);
          return Promise.resolve({ data: vises.map((l) => ({ id: l.id })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  } as never;
  assert.equal(await fillDraftRecipients(client, "arch1"), 2);
  assert.deepEqual(
    brouillons.map((l) => [l.id, l.recipient_email]),
    [
      ["a", "bureau@example.invalid"],
      ["b", "bureau@example.invalid"],
      ["c", null],
      ["d", null],
    ],
  );
});
