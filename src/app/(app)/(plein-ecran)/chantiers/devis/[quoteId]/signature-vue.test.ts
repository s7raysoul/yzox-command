import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { optionsSignees } from "./options-signees";
import { CarteSignature } from "./signature-vue";

// Ce que montrait l'ancienne page « Chantier signé » et que la page d'un devis signé reprend (décision de l'orchestrateur) :
// la signature, le début des travaux (trois lundis, effacer, prévenir le client), l'itinéraire. Sans navigateur.

const PNG = "data:image/png;base64,iVBORw0KGgo=";
const lire = (c: string) => readFileSync(fileURLToPath(new URL(c, import.meta.url)), "utf8");

test("signé en ligne : les deux signatures, le jour et l'heure, les options choisies par leur nom", () => {
  const html = renderToStaticMarkup(
    createElement(CarteSignature, {
      entreprise: "FS Carrelage",
      signature: {
        sorte: "en_ligne",
        le: "2026-11-16T14:05:00Z",
        client: { nom: "[Essai] Marie Exemple", image: PNG },
        patron: { image: PNG, legende: "[Essai] Paul Exemple, directeur" },
        options: ["Plinthe carrelée", "Seuil en pierre"],
      },
    }),
  );
  assert.match(html, /La signature/);
  assert.match(html, /Signé en ligne le <b>16 novembre 2026 à/);
  assert.match(html, /Pour FS Carrelage/);
  assert.match(html, /Bon pour accord/);
  assert.equal((html.match(/<img /g) ?? []).length, 2);
  assert.match(html, /\[Essai\] Marie Exemple, le 16 novembre 2026 à/);
  assert.match(html, /Les 2 options choisies par le client/);
  assert.match(html, /<li[^>]*>Plinthe carrelée<\/li>/);
  assert.match(html, /<li[^>]*>Seuil en pierre<\/li>/);
});

test("sans image conservée : « Signature non conservée » ; sans signature d'avance : celle du client seule", () => {
  const html = renderToStaticMarkup(
    createElement(CarteSignature, { entreprise: "FS Carrelage", signature: { sorte: "en_ligne", le: "2026-11-16T14:05:00Z", client: { nom: "Le client", image: null }, patron: null, options: [] } }),
  );
  assert.match(html, /Signature non conservée/);
  assert.doesNotMatch(html, /Pour FS Carrelage|<img |options choisies/);
});

test("signé sur papier : on le dit à la place ; pas signé : rien", () => {
  const html = renderToStaticMarkup(createElement(CarteSignature, { entreprise: "FS Carrelage", signature: { sorte: "papier", le: "2026-11-15" } }));
  assert.match(html, /Signé sur papier le <b>15 novembre 2026<\/b>/);
  assert.doesNotMatch(html, /<img |Bon pour accord/);
  assert.equal(renderToStaticMarkup(createElement(CarteSignature, { entreprise: "FS Carrelage", signature: null })), "");
});

test("la page lit la signature comme l'ancienne page, sans dupliquer sa logique (readSentPresign, pngDataUrl, optionsSignees)", () => {
  const page = lire("./page.tsx");
  const ecran = lire("./ecran-devis.tsx");
  assert.match(page, /\.from\("quote_acceptances"\)\.select\("quote_version, signature_png, chosen_options, accept_token_hash"\)/);
  assert.match(page, /readSentPresign\(createAdminClient\(\), q\.id, preuve\.accept_token_hash\)/);
  assert.match(page, /options: optionsSignees\(preuve\?\.chosen_options, stored\),/);
  assert.match(page, /choixDuDebut: startChoices\(todayZurich\(\)\)/);
  assert.match(ecran, /<CarteSignature signature=\{devis\.signature\} entreprise=\{devis\.entreprise\} \/>/);
});

test("début des travaux : trois lundis d'un appui, « Effacer », « Prévenir le client » (la messagerie du patron) ; l'itinéraire", async () => {
  const suivi = lire("./suivi.tsx");
  // La carte est la pièce partagée (_outils/debut-travaux.tsx), avec les données du devis ; son comportement y est testé.
  assert.match(suivi, /vu=\{\{ debut: devis\.debutTravaux, prevenir: devis\.prevenirLeClient, choix: devis\.choixDuDebut \}\}/);
  const carte = lire("../../../../_outils/debut-travaux.tsx");
  assert.match(carte, /vu\.choix\.map\(\(c\) =>/);
  assert.match(carte, /effacerWorksStart\(kind, id\)/);
  assert.match(carte, /<BoutonLien href=\{vu\.prevenir\}[^>]*>\s*\{boutonPrevenir\(vu\.qui\)\}/);
  assert.match(carte, /export const PREVENIR_LE_CLIENT = "Votre messagerie s'ouvre avec le message prêt : vous l'envoyez vous-même\.";/);
  assert.match(carte, /\{vu\.debut && vu\.prevenir && \(\n\s*<p[^>]*>\n\s*\{PREVENIR_LE_CLIENT\}/);
  // L'itinéraire : la pièce partagée avec la page du chantier (_outils/itineraire.tsx).
  assert.match(suivi, /<BoutonItineraire lat=\{lieu\.lat\} lon=\{lieu\.lon\} className="self-start" \/>/);
  const itin = lire("../../../../_outils/itineraire.tsx");
  assert.match(itin, /<BoutonLien href=\{itineraire\(lat, lon\)\} target="_blank"/);
  // Le lien de l'itinéraire, le même que l'ancienne page.
  assert.match(itin, /`https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=\$\{lat\.toFixed\(6\)\},\$\{lon\.toFixed\(6\)\}`/);
});

test("les options signées par leur nom : la preuve les garde telles que présentées (accept.ts), ou seulement leurs rangs", () => {
  const postes = [
    { designation: "Carrelage", option: false },
    { designation: "Plinthes", option: false },
    { designation: "Peinture des portes", option: true },
  ];
  // Ce qu'écrit la page du client (accept.ts → accept_quote_signed) : vu au navigateur, rien ne s'affichait.
  const preuve = [{ index: 2, designation: "Peinture des portes", quantity: 12, unit: "m2", unit_price: 20, total: 240 }];
  assert.deepEqual(optionsSignees(preuve, postes), ["Peinture des portes"]);
  assert.deepEqual(optionsSignees(JSON.stringify(preuve), postes), ["Peinture des portes"]);
  // Une preuve qui ne garde que les rangs : le nom du poste du devis.
  assert.deepEqual(optionsSignees([2], postes), ["Peinture des portes"]);
  assert.deepEqual(optionsSignees([], postes), []);
  assert.deepEqual(optionsSignees(null, postes), []);
  assert.deepEqual(optionsSignees("illisible", postes), []);
});
