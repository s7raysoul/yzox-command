import assert from "node:assert/strict";
import { test } from "node:test";
import { fillDraftRecipients } from "./recipients";

// L'e-mail trouvé d'un architecte n'est reporté que sur les lettres qui partent par e-mail (ou d'avant, sans canal) : jamais
// sur une lettre par la poste ou par téléphone, ni sur une lettre jamais modifiée d'un chantier que son entreprise n'a pas
// gardé. Faux client : aucune base. Adresses inventées.

type Ligne = Record<string, unknown>;
const NE = "2026-11-10T07:00:00.000000+00:00";
const lettre = (id: string, plus: Ligne): Ligne => ({
  id,
  kind: "prise_de_contact",
  status: "brouillon",
  recipient_email: null,
  project_id: "p1",
  company_id: "c1",
  channel: null,
  created_at: NE,
  // Modifiée (une écriture après la rédaction), sauf mention contraire.
  updated_at: "2026-11-11T07:00:00.000000+00:00",
  content: { email_body: "[Essai] Lettre" },
  ...plus,
});

function fauxClient(brouillons: Ligne[], tri: Ligne[]) {
  const ecritures: string[][] = [];
  const client = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      let valeurs: Ligne | null = null;
      const b = {
        select: () => b,
        limit: () => b,
        update: (v: Ligne) => ((valeurs = v), b),
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        is: (k: string, v: unknown) => (filtres.push((l) => (l[k] ?? null) === v), b),
        // « channel.is.null,channel.eq.email » : l'un ou l'autre.
        or: (expr: string) => {
          const ok = expr.split(",").map((m) => {
            const [k, op, v] = m.split(".");
            return (l: Ligne) => (op === "is" ? (l[k] ?? null) === null : l[k] === v);
          });
          filtres.push((l) => ok.some((f) => f(l)));
          return b;
        },
        maybeSingle: async () => ({ data: table === "architects" ? { email: "bureau@example.invalid" } : null, error: null }),
        then: (resoudre: (r: unknown) => unknown) => {
          if (table === "projects") return Promise.resolve({ data: [{ id: "p1" }, { id: "p2" }], error: null }).then(resoudre);
          const lignes = table === "project_company_triage" ? tri : brouillons;
          const vises = lignes.filter((l) => filtres.every((f) => f(l)));
          if (valeurs) {
            for (const l of vises) Object.assign(l, valeurs);
            ecritures.push(vises.map((l) => l.id as string));
          }
          return Promise.resolve({ data: vises.map((l) => ({ ...l })), error: null }).then(resoudre);
        },
      };
      return b;
    },
  };
  return { client: client as never, ecritures };
}

test("fillDraftRecipients : seulement les lettres par e-mail ou sans canal, jamais celles par la poste ou par téléphone", async () => {
  const brouillons = [lettre("a", {}), lettre("b", { channel: "email" }), lettre("c", { status: "pret", channel: "courrier" }), lettre("d", { channel: "telephone" })];
  const { client } = fauxClient(brouillons, []);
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

test("fillDraftRecipients : une lettre jamais modifiée d'un chantier non gardé pour son entreprise n'est pas touchée ; gardé : écrite comme avant", async () => {
  const brouillons = [
    // Jamais modifiée, chantier p1 pas gardé (aucune décision) : rien.
    lettre("intacte-non-gardee", { updated_at: NE }),
    // Jamais modifiée, chantier p2 gardé pour c1 : écrite.
    lettre("intacte-gardee", { updated_at: NE, project_id: "p2" }),
    // Jamais modifiée, chantier p2 gardé pour une autre entreprise seulement : rien.
    lettre("intacte-autre", { updated_at: NE, project_id: "p2", company_id: "c2" }),
    // Modifiée, chantier non gardé : écrite comme avant.
    lettre("modifiee", {}),
  ];
  const tri = [{ project_id: "p2", company_id: "c1", decision: "garder", cochees: [] }, { project_id: "p2", company_id: "c2", decision: "ecarter", cochees: [] }];
  const { client, ecritures } = fauxClient(brouillons, tri);
  assert.equal(await fillDraftRecipients(client, "arch1"), 2);
  assert.deepEqual(brouillons.filter((l) => l.recipient_email).map((l) => l.id), ["intacte-gardee", "modifiee"]);
  assert.deepEqual(ecritures, [["intacte-gardee", "modifiee"]]);
  assert.deepEqual(brouillons.find((l) => l.id === "intacte-non-gardee")?.updated_at, NE, "elle reste réécrivable au « Garder »");
});
