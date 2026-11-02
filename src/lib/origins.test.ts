import assert from "node:assert/strict";
import { test } from "node:test";
import { ORIGINS, originHref, projectLinkFromList } from "./origins";

test("chaque origine connue : lien et nom de la page", () => {
  assert.deepEqual(originHref("tri"), { href: "/tri", label: "Tri", origin: "tri" });
  assert.deepEqual(originHref("accueil"), { href: "/", label: "Accueil", origin: "accueil" });
  assert.deepEqual(originHref("carte"), { href: "/carte", label: "Carte", origin: "carte" });
  assert.deepEqual(originHref("projets"), { href: "/projets", label: "Projets", origin: "projets" });
  assert.deepEqual(originHref("a-valider"), { href: "/a-valider", label: "À valider", origin: "a-valider" });
  assert.deepEqual(originHref("suivi"), { href: "/suivi", label: "Suivi", origin: "suivi" });
  for (const key of Object.keys(ORIGINS)) assert.equal(originHref(key)?.origin, key);
});

test("origine inconnue ou absente : null", () => {
  assert.equal(originHref(null), null);
  assert.equal(originHref(""), null);
  assert.equal(originHref("ailleurs"), null);
  assert.equal(originHref("toString"), null);
  assert.equal(originHref("https://exemple.ch"), null);
});

test("liste de Projets restituée, clés connues seulement, valeurs bornées", () => {
  assert.equal(originHref("projets", "vue=tous&q=pompe&n=60")?.href, "/projets?vue=tous&q=pompe&n=60");
  assert.equal(originHref("projets", "vue=tous&pirate=1&q=pompe")?.href, "/projets?vue=tous&q=pompe");
  assert.equal(originHref("projets", "n=999")?.href, "/projets?n=30");
  assert.equal(originHref("projets", "n=45")?.href, "/projets?n=30");
  assert.equal(originHref("projets", "n=abc")?.href, "/projets?n=30");
  assert.equal(originHref("projets", "vue=autre&type=appel_offres&canton=VD&canton=GE")?.href, "/projets?type=appel_offres&canton=VD");
  assert.equal(originHref("projets", "entreprise=abc&type=autre&canton=ZH")?.href, "/projets");
  assert.equal(
    originHref("projets", "entreprise=6f1d2c8e-1b2a-4c3d-9e8f-0a1b2c3d4e5f")?.href,
    "/projets?entreprise=6f1d2c8e-1b2a-4c3d-9e8f-0a1b2c3d4e5f",
  );
  assert.equal(originHref("projets", `q=${"x".repeat(120)}`)?.href, `/projets?q=${"x".repeat(80)}`);
  assert.equal(originHref("projets", "commune=Lancy")?.href, "/projets?commune=Lancy");
  // La liste ne vaut que pour Projets.
  assert.equal(originHref("tri", "vue=tous")?.href, "/tri");
});

test("lien d'une ligne de Projets vers la fiche, avec la liste à restituer", () => {
  const link = projectLinkFromList("652d474a-8fcb-4d47-ba48-d4ef72f960ee", new URLSearchParams("vue=tous&q=pompe&n=60&pirate=1"));
  assert.equal(link, "/projets/652d474a-8fcb-4d47-ba48-d4ef72f960ee?depuis=projets&liste=vue%3Dtous%26q%3Dpompe%26n%3D60");
  const query = new URL(link, "https://yzox.local").searchParams;
  assert.equal(originHref(query.get("depuis"), query.get("liste"))?.href, "/projets?vue=tous&q=pompe&n=60");
  assert.equal(projectLinkFromList("abc", new URLSearchParams()), "/projets/abc?depuis=projets");
});
