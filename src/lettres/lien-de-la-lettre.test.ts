import assert from "node:assert/strict";
import { test } from "node:test";
import { lienDeLaLettre } from "./lien-de-la-lettre";

test("une lettre mène à sa page sous le chantier, une offre à la sienne ; depuis suit", () => {
  assert.equal(lienDeLaLettre({ kind: "prise_de_contact", project_id: "p1", company_id: "c1" }), "/chantiers/p1/lettre/c1");
  assert.equal(lienDeLaLettre({ kind: "offre", project_id: "p1", company_id: "c1" }), "/chantiers/p1/offre/c1");
  assert.equal(lienDeLaLettre({ kind: null, project_id: "p1", company_id: "c1" }, "accueil"), "/chantiers/p1/lettre/c1?depuis=accueil");
});
