import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { BoutonItineraire, itineraire } from "./itineraire";

test("« Itinéraire » : Google Maps jusqu'au point, le lien de l'ancienne page, dans un nouvel onglet", () => {
  assert.equal(itineraire(46.5197, 6.6323), "https://www.google.com/maps/dir/?api=1&destination=46.519700,6.632300");
  const page = renderToString(createElement(BoutonItineraire, { lat: 46.5197, lon: 6.6323 }));
  assert.match(page, /href="https:\/\/www\.google\.com\/maps\/dir\/\?api=1&amp;destination=46\.519700,6\.632300"/);
  assert.match(page, /target="_blank"/);
  assert.match(page, /rel="noopener"/);
  assert.match(page, />Itinéraire<\/a>/);
});

test("« Le lieu » de la page du chantier : « Itinéraire » à côté de « Voir sur la carte », seulement la position connue ; la même pièce que le devis signé", () => {
  const chantier = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/page.tsx", "utf8");
  const lieu = chantier.slice(chantier.indexOf("function LeLieu("), chantier.indexOf("function DetailsAvis("));
  // Sans position (geo), « Le lieu » ne s'affiche pas du tout : l'itinéraire n'est jamais proposé sans point.
  assert.match(lieu, /if \(!geo \|\| !point\) return null;/);
  assert.match(lieu, /Voir sur la carte\n\s*<\/Link>\n\s*<BoutonItineraire lat=\{geo\.lat\} lon=\{geo\.lon\} \/>/);
  const devis = readFileSync("src/app/(app)/(plein-ecran)/chantiers/devis/[quoteId]/suivi.tsx", "utf8");
  assert.match(devis, /<BoutonItineraire lat=\{lieu\.lat\} lon=\{lieu\.lon\}/);
  assert.doesNotMatch(devis, /google\.com\/maps/, "le lien n'est écrit qu'une fois");
  assert.doesNotMatch(chantier, /google\.com\/maps/);
});
