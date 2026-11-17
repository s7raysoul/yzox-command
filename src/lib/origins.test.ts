import assert from "node:assert/strict";
import { test } from "node:test";
import { ORIGINS, originHref, originParam, withOrigin } from "./origins";

const CABLEX = "22faf05b-35aa-4f3e-a1eb-698df90a24d4";

test("chaque origine connue : lien et nom de la page", () => {
  // L'ancien Tri mène à Nouveau (lot 11) : le retour aussi.
  assert.deepEqual(originHref("tri"), { href: "/chantiers?etape=nouveau", label: "Chantiers", origin: "tri" });
  assert.deepEqual(originHref("accueil"), { href: "/", label: "Aujourd'hui", origin: "accueil" });
  assert.deepEqual(originHref("carte"), { href: "/carte", label: "Carte", origin: "carte" });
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
  // L'ancienne liste de Projets : plus une origine (la page du chantier rend son retour à la liste par étape).
  assert.equal(originHref("projets"), null);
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
});

test("withOrigin ajoute ou remplace depuis, avant le # éventuel", () => {
  assert.equal(withOrigin("/chantiers/x", "agenda"), "/chantiers/x?depuis=agenda");
  assert.equal(withOrigin("/chantiers/x?a=1#dossier", "agenda"), "/chantiers/x?a=1&depuis=agenda#dossier");
  assert.equal(withOrigin("/x?depuis=tri", "agenda"), "/x?depuis=agenda");
  assert.equal(withOrigin("/x?depuis=tri&a=1&depuis=carte", "statistiques"), "/x?depuis=statistiques&a=1");
  assert.equal(withOrigin("/chantiers/devis/abc", "statistiques"), "/chantiers/devis/abc?depuis=statistiques");
  assert.equal(withOrigin("/chantiers/x", "architecte", CABLEX), `/chantiers/x?depuis=architecte%3A${CABLEX}`);
  // Un identifiant n'est écrit que pour l'origine qui en porte un.
  assert.equal(withOrigin("/chantiers/x", "agenda", CABLEX), "/chantiers/x?depuis=agenda");
});

test("withOrigin relu par originHref", () => {
  const link = withOrigin("/chantiers/652d474a-8fcb-4d47-ba48-d4ef72f960ee#dossier", "architecte", CABLEX);
  const query = new URL(link, "https://erigo.local").searchParams;
  assert.deepEqual(originHref(query.get("depuis")), { href: `/architectes/${CABLEX}`, label: "Architecte", origin: "architecte" });
  const agenda = new URL(withOrigin("/chantiers/x?a=1", "agenda"), "https://erigo.local").searchParams;
  assert.equal(originHref(agenda.get("depuis"))?.href, "/agenda");
});

test("originParam : la valeur de depuis à reposer, identifiant de l'architecte compris", () => {
  assert.equal(originParam(`architecte:${CABLEX}`), `architecte:${CABLEX}`);
  assert.equal(originParam("architecte:abc"), "architecte");
  assert.equal(originParam("architecte"), "architecte");
  assert.equal(originParam("suivi"), "suivi");
  assert.equal(originParam("projets"), null);
  assert.equal(originParam(null), null);
  assert.equal(originParam("ailleurs"), null);
  assert.equal(originParam(`agenda:${CABLEX}`), null);
  // Reposée par une page qui refait sa requête (fiche du projet, brouillon, message commun), elle mène encore à la fiche.
  const query = new URLSearchParams({ depuis: originParam(`architecte:${CABLEX}`) ?? "" });
  assert.equal(originHref(query.get("depuis"))?.href, `/architectes/${CABLEX}`);
});
