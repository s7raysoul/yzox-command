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

test("la requête n'est décodée qu'une fois (sa forme brute suffit) : une recherche avec « % », « \\ » ou un retour à la ligne encodés est gardée", () => {
  for (const sure of ["/chercher?q=100%25", "/chercher?q=a%5Cb", "/chercher?q=a%0Ab", "/chercher?q=%2F%2Fautre.ch", "/chercher?q=%E0%A4%A"]) {
    assert.equal(versSur(sure), sure, sure);
  }
  // Le chemin, lui, reste décodé jusqu'à trois fois : les refus d'avant tiennent.
  for (const h of ["/%2F%2Fautre.ch?q=1", "/%252F%252Fautre.ch", "/%5Cautre.ch?q=a%5Cb", "/%E0%A4%A?q=1", "/chercher?q=a\nb", "/chercher?q=a\\b"]) assert.equal(versSur(h), "/", h);
});

test("« ; » encodé en sortie : Next coupe la destination d'une action au premier « ; » (x-action-redirect)", () => {
  assert.equal(versSur("/chercher?q=a;b"), "/chercher?q=a%3Bb");
  assert.equal(versSur("/chantiers;x"), "/chantiers%3Bx");
  assert.ok(!versSur("/chercher?q=a;b;c").includes(";"));
});

test("la connexion : une seule règle pour le proxy et pour le tri (« /login » et dessous, rien d'autre)", async () => {
  const { estLaConnexion } = await import("./apres-connexion");
  for (const oui of ["/login", "/login/", "/login/x"]) assert.equal(estLaConnexion(oui), true, oui);
  for (const non of ["/login.", "/loginx", "/login;x", "/logins", "/", "/chantiers/login"]) assert.equal(estLaConnexion(non), false, non);
  // Jamais une destination ; « /login. », « /loginx » ne sont pas la connexion (une page introuvable de l'outil, sans saut de plus).
  for (const h of ["/login", "/login/", "/login?vers=/tour", "/LOGIN", "/Login/x"]) assert.equal(versSur(h), "/", h);
  assert.equal(versSur("/loginx"), "/loginx");
  assert.equal(versSur("/login;x"), "/login%3Bx");
});

test("connexion après une session refusée : marquée, avec l'adresse quand elle est sûre", async () => {
  const { connexionApresRefus, sessionRefusee } = await import("./apres-connexion");
  assert.equal(connexionApresRefus("refusee", "/tour"), "/login?session=refusee&vers=%2Ftour");
  assert.equal(connexionApresRefus("indisponible", "/"), "/login?session=indisponible");
  assert.equal(connexionApresRefus("refusee", "//autre.ch"), "/login?session=refusee");
  assert.equal(connexionApresRefus("refusee", null), "/login?session=refusee");
  assert.equal(sessionRefusee("refusee"), "refusee");
  assert.equal(sessionRefusee(["indisponible"]), "indisponible");
  for (const non of ["", "autre", "REFUSEE", ["refusee", "refusee"], null, 1]) assert.equal(sessionRefusee(non), null, JSON.stringify(non));
});
