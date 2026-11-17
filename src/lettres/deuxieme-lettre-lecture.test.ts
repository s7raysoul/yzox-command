import assert from "node:assert/strict";
import { test } from "node:test";
import { lireDeuxiemesAPoster } from "./deuxieme-lettre-lecture";

// « Lettres à imprimer » : les deuxièmes lettres à poster (relecture finale, points 3 et 9). Faux client qui note la requête et
// applique ses filtres ; noms inventés « (Essai) ».

type Ligne = Record<string, unknown>;
const relance = (id: string, company_id: string, outcome: string | null): Ligne => ({
  id,
  rang: 1,
  objet: null,
  texte: "(Essai)",
  recipient_name: "(Essai) Destinataire",
  recipient_address: "(Essai) Route 1\n1700 Fribourg",
  imprimee_le: null,
  statut: "preparation",
  draft: { project_id: "p1", company_id, outcome, companies: { name: "(Essai)", short_name: null }, projects: null },
});

function fauxClient(lignes: Ligne[]) {
  const appels: unknown[][] = [];
  const filtres: ((l: Ligne) => boolean)[] = [];
  let max = Infinity;
  const b = {
    select: (...a: unknown[]) => (appels.push(["select", ...a]), b),
    eq: (k: string, v: unknown) => (appels.push(["eq", k, v]), filtres.push((l) => (k.startsWith("draft.") ? (l.draft as Ligne)[k.slice(6)] : l[k]) === v), b),
    or: (expr: string, o: unknown) => (appels.push(["or", expr, o]), filtres.push((l) => !["gagne", "perdu"].includes(((l.draft as Ligne).outcome as string) ?? "")), b),
    order: () => b,
    limit: (n: number) => ((max = n), appels.push(["limit", n]), b),
    then: (r: (x: unknown) => unknown) => Promise.resolve({ data: lignes.filter((l) => filtres.every((f) => f(l))).slice(0, max), error: null }).then(r),
  };
  return { client: { from: () => b } as never, appels };
}

test("relecture finale, point 3 : une deuxième lettre d'un suivi terminé (gagné, perdu) n'est jamais à poster", async () => {
  const { client, appels } = fauxClient([relance("r1", "cA", null), relance("r2", "cA", "perdu"), relance("r3", "cA", "gagne"), relance("r4", "cA", "en_attente")]);
  const r = await lireDeuxiemesAPoster(client, null, 10);
  assert.deepEqual(r.map((x) => x.id), ["r1", "r4"]);
  assert.ok(appels.some((a) => a[0] === "or" && a[1] === "outcome.is.null,outcome.not.in.(gagne,perdu)"), "filtré dans la requête");
  assert.ok(String(appels[0][1]).includes("draft:offer_drafts!inner("), "la lettre jointe (inner) : le filtre retire la ligne");
  assert.equal("outcome" in (r[0].draft as Ligne), false, "la forme rendue ne change pas");
});

test("relecture finale, point 9 : l'entreprise est filtrée avant la limite", async () => {
  const { client, appels } = fauxClient([relance("r1", "cB", null), relance("r2", "cB", null), relance("r3", "cA", null)]);
  assert.deepEqual((await lireDeuxiemesAPoster(client, "cA", 1)).map((x) => x.id), ["r3"]);
  assert.ok(appels.findIndex((a) => a[0] === "eq" && a[1] === "draft.company_id") < appels.findIndex((a) => a[0] === "limit"));
  assert.deepEqual(await lireDeuxiemesAPoster(client, "cA", 0), []);
});
