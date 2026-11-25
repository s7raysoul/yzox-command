import assert from "node:assert/strict";
import { test } from "node:test";
import { clientLot } from "@/offers/client-lot-essai";
import { fluxDeLAgenda } from "./flux";

// Le flux .ics : sans jeton valable, rien d'autre que le jeton n'est lu dans la base. Faux client, aucune base.

const ENTREPRISE = "6b0c1f7e-2d3a-4e5f-8a9b-1c2d3e4f5a6b";

function client() {
  const c = clientLot({ app_settings: [{ id: true, calendar_token: "jeton-du-lien-0123456789" }], companies: [] });
  const lues: string[] = [];
  const from = c.from.bind(c);
  return { admin: { ...c, from: (t: string) => (lues.push(t), from(t)) }, lues };
}

test("jeton faux ou absent : 404, et seul le jeton est lu (jamais les entreprises)", async () => {
  for (const token of ["faux", null]) {
    const { admin, lues } = client();
    const r = await fluxDeLAgenda(admin as never, { token, entreprise: ENTREPRISE, appUrl: "https://exemple.invalid" });
    assert.equal(r.status, 404);
    assert.deepEqual(lues, token ? ["app_settings"] : []);
  }
});

test("jeton juste, entreprise inconnue : les entreprises sont lues après le jeton, puis 404", async () => {
  const { admin, lues } = client();
  const r = await fluxDeLAgenda(admin as never, { token: "jeton-du-lien-0123456789", entreprise: ENTREPRISE, appUrl: "https://exemple.invalid" });
  assert.equal(r.status, 404);
  assert.deepEqual(lues, ["app_settings", "companies"]);
});
