import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BoutonParler, CLE_DICTEE_MUETTE, ERREURS_DICTEE, lireDicteeMuette, noterDicteeMuette, phraseDeLErreur, presentationDeLaDictee, SANS_DICTEE } from "./parler";

// « Parler » (src/kit/parler.tsx) : la dictée du navigateur qui ne répond pas (erreur « network ») se dit sans accuser la
// connexion du patron (25.11.2026), puis le champ passe devant pour la suite de la visite ; un navigateur sans dictée ne montre
// jamais un bouton qui aurait l'air de marcher.

function stockage(): Storage & { donnees: Map<string, string> } {
  const donnees = new Map<string, string>();
  return {
    donnees,
    getItem: (k: string) => donnees.get(k) ?? null,
    setItem: (k: string, v: string) => void donnees.set(k, v),
    removeItem: (k: string) => void donnees.delete(k),
    clear: () => donnees.clear(),
    key: () => null,
    get length() {
      return donnees.size;
    },
  };
}

test("l'erreur « network » : la dictée du navigateur ne répond pas, jamais « sans connexion internet »", () => {
  // Les mêmes mots sous une demande et sous la réponse à une question (jamais « votre demande » sous une réponse).
  assert.equal(ERREURS_DICTEE.network, "La dictée de ce navigateur ne répond pas. Écrivez, ou dictez avec le micro de votre clavier.");
  assert.equal(phraseDeLErreur("network"), ERREURS_DICTEE.network);
  assert.doesNotMatch(phraseDeLErreur("network"), /connexion|internet/i);
  assert.equal(phraseDeLErreur("not-allowed"), ERREURS_DICTEE["not-allowed"]);
  assert.equal(phraseDeLErreur("bizarre"), "Dictée interrompue : réessayez.");
});

test("la dictée muette retenue pour la visite (sessionStorage), sans jamais casser sans stockage", () => {
  const s = stockage();
  assert.equal(lireDicteeMuette(s), false);
  noterDicteeMuette(true, s);
  assert.equal(s.donnees.get(CLE_DICTEE_MUETTE), "1");
  assert.equal(lireDicteeMuette(s), true);
  // Une dictée réussie l'oublie.
  noterDicteeMuette(false, s);
  assert.equal(lireDicteeMuette(s), false);
  // Stockage refusé (navigation privée, stockage bloqué) : la mémoire de la page, sans erreur.
  const refuse = {
    getItem: () => {
      throw new Error("refusé");
    },
    setItem: () => {
      throw new Error("refusé");
    },
    removeItem: () => {
      throw new Error("refusé");
    },
  };
  assert.doesNotThrow(() => noterDicteeMuette(true, refuse));
  assert.equal(lireDicteeMuette(refuse), true);
  noterDicteeMuette(false, null);
  assert.equal(lireDicteeMuette(null), false);
});

test("comment se montre la dictée : rien au rendu du serveur, une phrase sans dictée, discrète après une panne, sinon le gros bouton", () => {
  assert.equal(presentationDeLaDictee({ possible: null, muette: false }), "rien");
  assert.equal(presentationDeLaDictee({ possible: false, muette: false }), "phrase");
  assert.equal(presentationDeLaDictee({ possible: false, muette: true }), "phrase");
  assert.equal(presentationDeLaDictee({ possible: true, muette: true }), "discret");
  assert.equal(presentationDeLaDictee({ possible: true, muette: false }), "principal");
  assert.match(SANS_DICTEE, /micro du clavier/);
  // Au rendu du serveur (on ne sait pas encore), aucun bouton : jamais un « Parler » qui ne marcherait pas.
  assert.equal(renderToStaticMarkup(createElement(BoutonParler, { onTexte: () => {} })), "");
});
