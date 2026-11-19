import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { APRES_LE_CHARGEMENT_MS, ecranReste, SANS_NOUVELLES_MS } from "./ecran-coupe";

// L'écran ouvert en entier puis coupé en route le dit, avec « Réessayer » ; jamais de fausse alerte.

const ici = "http://x/";
/** Un écran resté incomplet, document fini de charger depuis un instant. */
const reste = { placesGrises: true, blocsAttendusDuServeur: true, adresseAuDepart: ici, adresse: ici, chargeDepuisMs: APRES_LE_CHARGEMENT_MS, sansNouvellesDepuisMs: APRES_LE_CHARGEMENT_MS };

test("l'écran est resté incomplet : une place grise et un bloc encore attendu du serveur, et plus rien n'arrivera", () => {
  // Coupure propre : le document a fini de charger depuis un instant.
  assert.equal(ecranReste(reste), true);
  // Coupure nette : le document ne finit jamais de charger, mais plus aucun bloc n'arrive depuis longtemps.
  assert.equal(ecranReste({ ...reste, chargeDepuisMs: null, sansNouvellesDepuisMs: SANS_NOUVELLES_MS }), true);
});

test("pas de fausse alerte : l'écran arrive encore, il est complet, navigation au toucher, pastille seule, autre adresse", () => {
  // L'écran arrive encore : le document charge, un bloc est arrivé il y a peu.
  assert.equal(ecranReste({ ...reste, chargeDepuisMs: null, sansNouvellesDepuisMs: 3_000 }), false);
  assert.equal(ecranReste({ ...reste, chargeDepuisMs: null, sansNouvellesDepuisMs: SANS_NOUVELLES_MS - 1 }), false);
  // Le document vient juste de finir : les derniers morceaux se posent encore.
  assert.equal(ecranReste({ ...reste, chargeDepuisMs: 200, sansNouvellesDepuisMs: 200 }), false);
  // Tout est arrivé.
  assert.equal(ecranReste({ ...reste, placesGrises: false, blocsAttendusDuServeur: false }), false);
  // Navigation au toucher : des places grises, mais aucun bloc attendu du document d'origine (les morceaux viennent par un autre chemin).
  assert.equal(ecranReste({ ...reste, blocsAttendusDuServeur: false, sansNouvellesDepuisMs: 60_000 }), false);
  // Seul un bloc sans place à l'écran manque (la pastille de l'icône) : l'écran est entier.
  assert.equal(ecranReste({ ...reste, placesGrises: false, sansNouvellesDepuisMs: 60_000 }), false);
  // On a changé de page depuis : ce qui est gris appartient à la nouvelle page.
  assert.equal(ecranReste({ ...reste, adresse: "http://x/chantiers", sansNouvellesDepuisMs: 60_000 }), false);
});

test("les délais, les mots et le geste prévus ; posé dans la mise en page de l'outil", () => {
  // Plus long que l'écart entre deux blocs d'un écran lent (une lecture est coupée à 8 s par la base).
  assert.ok(APRES_LE_CHARGEMENT_MS >= 1_000 && SANS_NOUVELLES_MS > 8_000);
  const source = readFileSync("src/app/(app)/shell/ecran-coupe.tsx", "utf8");
  assert.match(source, /if \(document\.readyState === "complete"\) charge \?\?= maintenant;/);
  assert.match(source, /dire\.current\("L'écran n'est pas arrivé en entier\.", \{ reessayer: \(\) => window\.location\.reload\(\), /);
  // Les places grises portent toutes aria-busy : celles des blocs, celle de l'attente d'une page.
  assert.match(source, /\[aria-busy="true"\]/);
  assert.match(readFileSync("src/app/(app)/(coque)/_aujourdhui/bloc.tsx", "utf8"), /<div aria-busy="true" aria-hidden/);
  assert.match(readFileSync("src/app/(app)/(coque)/loading.tsx", "utf8"), /aria-busy="true"/);
  assert.match(readFileSync("src/app/(app)/layout.tsx", "utf8"), /<MessagesProvider>[\s\S]*<EcranCoupe \/>[\s\S]*<\/MessagesProvider>/);
});
