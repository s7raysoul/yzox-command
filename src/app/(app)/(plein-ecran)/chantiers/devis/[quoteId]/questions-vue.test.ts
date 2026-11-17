import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { depuisServeur, questionOuverte } from "./postes";
import { VueQuestions } from "./questions-vue";
import type { PosteServeur } from "./types";

// Écran 15 : les questions de l'IA arrivent du serveur jusqu'à l'écran (types.ts), une par poste, 2 à 4 réponses.

const poste = (plus: Partial<PosteServeur>): PosteServeur => ({
  cfc: "281.6", designation: "Carrelage terrasse", quantity: 42, unit: "m2", unitPrice: 61.7, option: false, ia: true, confiance: "moyenne", source: "plan", note: null, modifie: false, lie: false, prixBibliotheque: null, question: null, ...plus,
});

test("une question par poste, ses réponses en boutons et « Je ne sais pas » ; sans question, rien", () => {
  const postes = depuisServeur([poste({ question: { texte: "La terrasse fait-elle 42 m² ou 38 m² ?", choix: ["42 m²", "38 m²"] } }), poste({ designation: "Plinthe" })]);
  const ouvertes = postes.flatMap((p, i) => (questionOuverte(p) ? [{ cle: p.cle, rang: i + 1, designation: p.designation, texte: questionOuverte(p)!.texte, choix: questionOuverte(p)!.choix }] : []));
  assert.equal(ouvertes.length, 1);
  const html = renderToStaticMarkup(createElement(VueQuestions, { questions: ouvertes, enCours: false, onChoisir: () => {}, onIgnorer: () => {} }));
  assert.match(html, /L&#x27;IA a une question|L'IA a une question/);
  assert.match(html, /Poste 1 : /);
  assert.match(html, /La terrasse fait-elle 42 m² ou 38 m² \?/);
  assert.equal((html.match(/<button/g) ?? []).length, 3, "deux réponses et « Je ne sais pas »");
  assert.match(html, /Je ne sais pas/);
  assert.equal(renderToStaticMarkup(createElement(VueQuestions, { questions: [], enCours: false, onChoisir: () => {}, onIgnorer: () => {} })), "");
});

test("la quantité changée à la main ferme la question (le serveur la retire aussi)", () => {
  const [p] = depuisServeur([poste({ question: { texte: "42 ou 38 ?", choix: ["42", "38"] } })]);
  assert.ok(questionOuverte(p));
  assert.equal(questionOuverte({ ...p, quantite: "40" }), null);
  // Jamais sur un poste neuf (pas de rang dans la version écrite).
  assert.equal(questionOuverte({ ...p, origin: null }), null);
});
