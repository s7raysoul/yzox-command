import assert from "node:assert/strict";
import { test } from "node:test";
import { lireVisas, panneauxDuRegistre, visaDuChantier } from "./registre";

// Le registre lit tri_visas_du_jour : le nombre annoncé est ce que « Annuler la liasse » défait, même après un retrait.

const visa = (liasse: string, extra: Record<string, unknown> = {}) => ({
  liasse,
  regle: "sans_contact",
  n: 3,
  restants: 2,
  chantiers: ["p1", "p2"],
  concernes: null,
  nouveau_chemin: true,
  decided_at: "2026-11-16T08:00:00Z",
  decided_by: null,
  ...extra,
});

test("trois chantiers mis de côté, un retiré : le panneau annonce 2, les chantiers de la base", () => {
  const [v] = lireVisas([visa("v1")]);
  assert.deepEqual([v.n, v.restants, v.chantiers, v.nouveau_chemin], [3, 2, ["p1", "p2"], true]);
  assert.equal(visaDuChantier([v], "p2"), "v1");
  assert.equal(visaDuChantier([v], "p3"), null, "le chantier retiré n'est plus sous le visa");
});

test("panneaux : seulement les visas qui ont encore des chantiers ; avec une entreprise, ceux qui la concernent", () => {
  const visas = lireVisas([visa("v1"), visa("v2", { restants: 0, chantiers: [] }), visa("v3", { regle: "autre_metier" }), visa("v4", { concernes: 0 })]);
  assert.deepEqual(panneauxDuRegistre(visas, "sans_contact", false).map((v) => v.liasse), ["v1", "v4"]);
  assert.deepEqual(panneauxDuRegistre(lireVisas([visa("v1", { concernes: 1 }), visa("v4", { concernes: 0 })]), "sans_contact", true).map((v) => v.liasse), ["v1"]);
  assert.deepEqual(lireVisas([{ regle: "x" }, null]), [], "une ligne abîmée est laissée");
});
