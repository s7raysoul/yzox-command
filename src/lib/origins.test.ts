import assert from "node:assert/strict";
import { test } from "node:test";
import { ORIGINS, keepOrigin, originHref, originParam, projectLinkFromList, withOrigin } from "./origins";

const CABLEX = "22faf05b-35aa-4f3e-a1eb-698df90a24d4";

test("chaque origine connue : lien et nom de la page", () => {
  // L'ancien Tri mène à Nouveau (lot 11) : le retour aussi.
  assert.deepEqual(originHref("tri"), { href: "/chantiers?etape=nouveau", label: "Chantiers", origin: "tri" });
  assert.deepEqual(originHref("accueil"), { href: "/", label: "Aujourd'hui", origin: "accueil" });
  assert.deepEqual(originHref("carte"), { href: "/carte", label: "Carte", origin: "carte" });
  assert.deepEqual(originHref("projets"), { href: "/projets", label: "Chantiers", origin: "projets" });
  assert.deepEqual(originHref("a-valider"), { href: "/lettres-et-offres", label: "Vos lettres et offres", origin: "a-valider" });
  assert.deepEqual(originHref("suivi"), { href: "/chantiers?etape=devis", label: "Devis", origin: "suivi" });
  assert.deepEqual(originHref("agenda"), { href: "/agenda", label: "Délais", origin: "agenda" });
  assert.deepEqual(originHref("statistiques"), { href: "/statistiques", label: "Statistiques", origin: "statistiques" });
  assert.deepEqual(originHref("architecte"), { href: "/architectes", label: "Architecte", origin: "architecte" });
  for (const key of Object.keys(ORIGINS)) assert.equal(originHref(key)?.origin, key);
});

test("origine inconnue ou absente : null", () => {
  assert.equal(originHref(null), null);
  assert.equal(originHref(""), null);
  assert.equal(originHref("ailleurs"), null);
  assert.equal(originHref("toString"), null);
  assert.equal(originHref("https://exemple.ch"), null);
  assert.equal(originHref(":architecte"), null);
});

test("architecte : la fiche quittée si l'identifiant est un UUID, sinon la liste", () => {
  assert.deepEqual(originHref(`architecte:${CABLEX}`), { href: `/architectes/${CABLEX}`, label: "Architecte", origin: "architecte" });
  assert.equal(originHref("architecte:abc")?.href, "/architectes");
  assert.equal(originHref("architecte:")?.href, "/architectes");
  assert.equal(originHref(`architecte:${CABLEX}/../../tri`)?.href, "/architectes");
  // Les autres origines ne portent pas d'identifiant.
  assert.equal(originHref(`agenda:${CABLEX}`), null);
  assert.equal(originHref(`projets:${CABLEX}`, "vue=tous"), null);
});

test("withOrigin ajoute ou remplace depuis, avant le # éventuel", () => {
  assert.equal(withOrigin("/projets/x", "agenda"), "/projets/x?depuis=agenda");
  assert.equal(withOrigin("/projets/x?a=1#dossier", "agenda"), "/projets/x?a=1&depuis=agenda#dossier");
  assert.equal(withOrigin("/x?depuis=tri", "agenda"), "/x?depuis=agenda");
  assert.equal(withOrigin("/x?depuis=tri&a=1&depuis=carte", "statistiques"), "/x?depuis=statistiques&a=1");
  assert.equal(withOrigin("/gagne/devis/abc", "statistiques"), "/gagne/devis/abc?depuis=statistiques");
  assert.equal(withOrigin("/projets/x", "architecte", CABLEX), `/projets/x?depuis=architecte%3A${CABLEX}`);
  // Un identifiant n'est écrit que pour l'origine qui en porte un.
  assert.equal(withOrigin("/projets/x", "agenda", CABLEX), "/projets/x?depuis=agenda");
});

test("withOrigin relu par originHref", () => {
  const link = withOrigin("/projets/652d474a-8fcb-4d47-ba48-d4ef72f960ee#dossier", "architecte", CABLEX);
  const query = new URL(link, "https://erigo.local").searchParams;
  assert.deepEqual(originHref(query.get("depuis")), { href: `/architectes/${CABLEX}`, label: "Architecte", origin: "architecte" });
  const agenda = new URL(withOrigin("/projets/x?a=1", "agenda"), "https://erigo.local").searchParams;
  assert.equal(originHref(agenda.get("depuis"))?.href, "/agenda");
});

test("keepOrigin garde l'origine reçue sur un lien sortant", () => {
  assert.equal(keepOrigin("/projets/x", "suivi"), "/projets/x?depuis=suivi");
  assert.equal(keepOrigin("/projets/x#dossier", `architecte:${CABLEX}`), `/projets/x?depuis=architecte%3A${CABLEX}#dossier`);
  assert.equal(keepOrigin("/projets/x", "architecte:abc"), "/projets/x?depuis=architecte");
  assert.equal(keepOrigin("/projets/x", null), "/projets/x");
  assert.equal(keepOrigin("/projets/x", "ailleurs"), "/projets/x");
  assert.equal(keepOrigin("/projets/x?depuis=tri", "ailleurs"), "/projets/x?depuis=tri");
});

test("originParam : la valeur de depuis à reposer, identifiant de l'architecte compris", () => {
  assert.equal(originParam(`architecte:${CABLEX}`), `architecte:${CABLEX}`);
  assert.equal(originParam("architecte:abc"), "architecte");
  assert.equal(originParam("architecte"), "architecte");
  assert.equal(originParam("suivi"), "suivi");
  assert.equal(originParam("projets"), "projets");
  assert.equal(originParam(null), null);
  assert.equal(originParam("ailleurs"), null);
  assert.equal(originParam(`agenda:${CABLEX}`), null);
  // Reposée par une page qui refait sa requête (fiche du projet, brouillon, message commun), elle mène encore à la fiche.
  const query = new URLSearchParams({ depuis: originParam(`architecte:${CABLEX}`) ?? "" });
  assert.equal(originHref(query.get("depuis"))?.href, `/architectes/${CABLEX}`);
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
  // L'état du registre est gardé : le retour rend le même onglet.
  assert.equal(originHref("projets", "etat=ecartes&pirate=1")?.href, "/projets?etat=ecartes");
  assert.equal(originHref("projets", "vue=tous&etat=fermes_sans_decision")?.href, "/projets?vue=tous&etat=fermes_sans_decision");
  assert.equal(originHref("projets", "etat=autre")?.href, "/projets");
  // La liste ne vaut que pour Projets.
  assert.equal(originHref("tri", "vue=tous")?.href, "/chantiers?etape=nouveau");
});

test("liste de Projets : l'entreprise du lien gardée, en UUID ou « toutes », sinon retirée", () => {
  const MS = "c51ac66c-0f8a-44ec-8bf7-7813f5e5d631";
  // Encodée comme la pose projectLinkFromList : liste=entreprise%3Dtoutes.
  const toutes = new URL("/projets/x?depuis=projets&liste=entreprise%3Dtoutes", "https://erigo.local").searchParams;
  assert.equal(originHref(toutes.get("depuis"), toutes.get("liste"))?.href, "/projets?entreprise=toutes");
  assert.equal(originHref("projets", "vue=tous&entreprise=toutes&q=pompe")?.href, "/projets?vue=tous&entreprise=toutes&q=pompe");
  assert.equal(originHref("projets", `entreprise=${MS}&vue=tous`)?.href, `/projets?entreprise=${MS}&vue=tous`);
  assert.equal(originHref("projets", `entreprise=${MS}-abîmé&vue=tous`)?.href, "/projets?vue=tous");
  assert.equal(originHref("projets", "entreprise=Toutes")?.href, "/projets");
  assert.equal(
    projectLinkFromList("abc", new URLSearchParams("entreprise=toutes&vue=tous")),
    "/chantiers/abc?depuis=projets&liste=entreprise%3Dtoutes%26vue%3Dtous",
  );
});

test("lien d'une ligne de Projets vers la fiche, avec la liste à restituer", () => {
  const link = projectLinkFromList("652d474a-8fcb-4d47-ba48-d4ef72f960ee", new URLSearchParams("vue=tous&q=pompe&n=60&pirate=1"));
  assert.equal(link, "/chantiers/652d474a-8fcb-4d47-ba48-d4ef72f960ee?depuis=projets&liste=vue%3Dtous%26q%3Dpompe%26n%3D60");
  const query = new URL(link, "https://erigo.local").searchParams;
  assert.equal(originHref(query.get("depuis"), query.get("liste"))?.href, "/projets?vue=tous&q=pompe&n=60");
  assert.equal(projectLinkFromList("abc", new URLSearchParams()), "/chantiers/abc?depuis=projets");
  assert.equal(projectLinkFromList("abc", new URLSearchParams("etat=gardes")), "/chantiers/abc?depuis=projets&liste=etat%3Dgardes");
});
