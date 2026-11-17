import assert from "node:assert/strict";
import { test } from "node:test";
import { connexionVers, PARAM_VERS, VERS_MAX, versSur } from "./apres-connexion";

// Après la connexion, arriver là où l'on allait : une seule fonction trie l'adresse (versSur). Seule une adresse interne de
// l'outil passe ; tout le reste retombe sur l'accueil.

test("adresses internes de l'outil : gardées telles quelles (chemin et requête), sans le fragment", () => {
  for (const sure of [
    "/",
    "/chantiers/3f1c2b8e-1111-4111-8111-111111111111",
    "/chantiers/3f1c2b8e-1111-4111-8111-111111111111/lettre/c1?retour=%2Flettres-et-offres",
    "/lettres-et-offres?famille=a_relancer",
    "/chantiers?etape=devis&entreprise=toutes",
    "/tour",
    "/devis/nouveau",
    "/chercher?q=Le%20Landeron",
    // Les anciennes adresses : leur page renvoie au nouvel écran (src/lib/renvois.ts).
    "/projets/3f1c2b8e-1111-4111-8111-111111111111",
    "/tri",
    "/suivi?devis=3f1c2b8e-1111-4111-8111-111111111111",
  ]) {
    assert.equal(versSur(sure), sure, sure);
  }
  assert.equal(versSur("/chantiers#lettre"), "/chantiers");
  assert.equal(versSur(["/tri"]), "/tri");
});

test("adresses hostiles ou hors de l'outil : toujours l'accueil (aucune redirection ouverte, même encodée deux fois)", () => {
  const hostiles: unknown[] = [
    // Autre site, sous toutes ses formes.
    "https://autre.ch",
    "http://autre.ch/chantiers",
    "//autre.ch",
    "//autre.ch/chantiers",
    "///autre.ch",
    "/\\autre.ch",
    "\\\\autre.ch",
    "\\/autre.ch",
    "/%2F%2Fautre.ch",
    "/%2f/autre.ch",
    "%2F%2Fautre.ch",
    "/%252F%252Fautre.ch",
    "/%25252F%25252Fautre.ch",
    "/%5Cautre.ch",
    "/%255Cautre.ch",
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "/chantiers\n//autre.ch",
    "/\t/autre.ch",
    " /chantiers",
    "/chantiers\u0000",
    "/%0D%0ALocation:%20https://autre.ch",
    "/%E0%A4%A",
    "chantiers",
    "",
    "?vers=//autre.ch",
    // La connexion (boucle), l'API, la session, les fichiers.
    "/login",
    "/login?vers=/chantiers",
    "/LOGIN",
    "/a/../login",
    "/%6Cogin",
    "/api/agenda.ics",
    "/api/autre",
    "/auth/confirm?code=x",
    "/mot-de-passe",
    "/_next/static/x.js",
    "/.netlify/functions/daily",
    "/sw.js",
    "/manifest.webmanifest",
    "/icon.png",
    "/robots.txt",
    "/chantiers/x/devis.pdf",
    // Les pages du client sous /devis.
    "/devis/accepter/AbcdefghijAbcdefghijAbcdefghij1234",
    "/Devis/accepter/abc",
    // Trop long, ou pas une chaîne seule.
    `/chantiers/${"a".repeat(VERS_MAX)}`,
    ["/tri", "/chantiers"],
    [],
    null,
    undefined,
    42,
    { toString: () => "/chantiers" },
  ];
  for (const h of hostiles) assert.equal(versSur(h), "/", JSON.stringify(h));
});

test("la page de connexion porte l'adresse demandée seulement quand elle est sûre et n'est pas l'accueil", () => {
  assert.equal(connexionVers("/"), "/login");
  assert.equal(connexionVers("//autre.ch"), "/login");
  assert.equal(connexionVers("/api/agenda.ics"), "/login");
  const vers = connexionVers("/chantiers/x?onglet=lettre&retour=%2Ftour");
  assert.ok(vers.startsWith("/login?"));
  assert.equal(new URL(vers, "http://interne.invalid").searchParams.get(PARAM_VERS), "/chantiers/x?onglet=lettre&retour=%2Ftour");
  // Relue après la page de connexion, l'adresse reste la même (aucune transformation en route).
  assert.equal(versSur(new URL(vers, "http://interne.invalid").searchParams.get(PARAM_VERS)), "/chantiers/x?onglet=lettre&retour=%2Ftour");
});
