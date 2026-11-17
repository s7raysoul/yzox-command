import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ENVOI_INCOMPLET, texteEnvoiEnSuspens } from "@/quotes/envoi-reserve";
import { motEnvoiAConfirmer, MOT_ENVOI_A_CONFIRMER, etatLigneDevis } from "@/quotes/etat-devis";
import { VueEnSuspens } from "./envoi-vues";

// « Envoi à confirmer » : la phrase du serveur, selon la voie, et seulement les réponses qu'il permet.

const rendre = (r: Parameters<typeof texteEnvoiEnSuspens>[0], renvoi = false) =>
  renderToStaticMarkup(createElement(VueEnSuspens, { enSuspens: { etat: r.etat, destinataire: r.recipient, ...texteEnvoiEnSuspens(r) }, enCours: false, erreur: null, renvoi, onGeste: () => {}, onRenvoi: () => {} }));

test("e-mail non confirmé : la phrase avec l'adresse, et les trois réponses", () => {
  const html = rendre({ etat: "non_confirme", canal: "email", recipient: "essai@exemple.ch" });
  assert.match(html, /Envoi par e-mail non confirmé à essai@exemple\.ch/);
  assert.match(html, /Oui, il est parti/);
  assert.match(html, /Renvoyer/);
  assert.match(html, /Non, il n&#x27;est pas parti|Non, il n'est pas parti/);
  assert.match(rendre({ etat: "non_confirme", canal: "email", recipient: "essai@exemple.ch" }, true), /recevra deux fois/);
});

test("lien à partager ou main propre interrompus, e-mail incomplet : seulement « Non, il n'est pas parti », sans adresse", () => {
  for (const canal of ["lien", "main_propre"] as const) {
    const html = rendre({ etat: "non_confirme", canal, recipient: null });
    assert.doesNotMatch(html, /Oui, il est parti|Renvoyer|null/);
    assert.match(html, /Non, il n&#x27;est pas parti|Non, il n'est pas parti/);
  }
  const incomplet = rendre({ etat: "non_confirme", canal: "email", recipient: null, incomplet: true });
  assert.match(incomplet, new RegExp(ENVOI_INCOMPLET.slice(0, 40)));
  assert.doesNotMatch(incomplet, /Oui, il est parti|>Renvoyer</);
});

test("en route : la phrase seule, aucune réponse", () => {
  const html = rendre({ etat: "en_cours", canal: "lien", recipient: null });
  assert.match(html, /Le lien à partager est en train d&#x27;être préparé|Le lien à partager est en train d'être préparé/);
  assert.doesNotMatch(html, /<button/);
});

test("les listes disent par quelle voie l'envoi est à confirmer", () => {
  assert.equal(motEnvoiAConfirmer(null), MOT_ENVOI_A_CONFIRMER);
  const ligne = (envoiPar: string) => ({ etat: "a_finir", aFinir: "envoi_non_confirme", questions: 0, prixManquants: 0, envoiPar }) as never;
  assert.equal(etatLigneDevis(ligne("lien"), "2026-11-17").texte, "Envoi à confirmer (lien à partager)");
  assert.equal(etatLigneDevis(ligne("main_propre"), "2026-11-17").texte, "Envoi à confirmer (remis en main propre)");
  assert.equal(etatLigneDevis(ligne("email"), "2026-11-17").texte, "Envoi à confirmer (e-mail)");
});
