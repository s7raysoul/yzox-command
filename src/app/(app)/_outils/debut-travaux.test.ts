import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { lienPrevenirLeClient } from "@/quotes/prevenir-client";
import { CarteDebutDesTravaux, DebutDesTravauxBloc, PREVENIR_LE_CLIENT, SANS_ADRESSE_SURE, lienSansAdresse, type DebutVu } from "./debut-travaux";

// La pièce partagée « Début des travaux » (devis signé, lettre signée, offre gagnée), rendue telle que le patron la voit. Aucune
// écriture : les actions ne sont pas appelées.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (el: ReturnType<typeof createElement>) =>
  renderToString(createElement(AppRouterContext.Provider, { value: routeur as never }, createElement(MessagesProvider, null, el))).replace(/&#x27;/g, "'");

const choix = [{ date: "2026-11-23", label: "Semaine prochaine (lundi 23 novembre)" }];
const d = { titre: "Transformation d'une villa", debut: "2026-11-30", aujourdhui: "2026-11-17", entreprise: { name: "MS Charpente", signatory_name: "Marc Sousa" } };

test("pas encore fixé : « Le fixer », ni « Prévenir le client » ni « Effacer »", () => {
  const vu: DebutVu = { debut: null, prevenir: null, choix };
  for (const page of [rendre(createElement(DebutDesTravauxBloc, { kind: "envoi", id: "d1", vu, titre: true })), rendre(createElement(CarteDebutDesTravaux, { kind: "devis", id: "q1", vu }))]) {
    assert.ok(page.includes("Début des travaux"));
    assert.ok(page.includes("Pas encore fixé : il ira dans les Délais."));
    assert.ok(page.includes(">Le fixer<"));
    assert.ok(!page.includes("Prévenir le client"));
    assert.ok(!page.includes(">Effacer<"));
  }
});

test("fixé : la date, « Changer », « Prévenir le client » (le lien mailto: prêt) et « Effacer »", () => {
  const prevenir = lienPrevenirLeClient("architecte@exemple.ch", d);
  const page = rendre(createElement(DebutDesTravauxBloc, { kind: "envoi", id: "d1", vu: { debut: "2026-11-30", prevenir, choix }, titre: true }));
  assert.ok(page.includes("30 novembre 2026"));
  assert.ok(page.includes("Il figure dans les Délais."));
  assert.ok(page.includes(">Changer<"));
  assert.ok(page.includes(">Effacer<"));
  assert.ok(page.includes("Prévenir le client"));
  assert.ok(page.includes(`href="${prevenir.replace(/&/g, "&amp;")}"`));
  assert.ok(page.includes(PREVENIR_LE_CLIENT));
  assert.ok(!page.includes(SANS_ADRESSE_SURE));
  assert.match(page, /data-debut-travaux="envoi"/);
});

test("fixé sans adresse e-mail sûre : le lien part sans destinataire, et on le dit", () => {
  const prevenir = lienPrevenirLeClient(null, d);
  assert.equal(lienSansAdresse(prevenir), true);
  const page = rendre(createElement(DebutDesTravauxBloc, { kind: "envoi", id: "d1", vu: { debut: "2026-11-30", prevenir, choix } }));
  assert.ok(page.includes(SANS_ADRESSE_SURE));
});

test("dans une carte qui existe déjà : l'intitulé « Début des travaux » sous un filet ; seule, la carte porte ce titre", () => {
  const vu: DebutVu = { debut: null, prevenir: null, choix };
  assert.match(rendre(createElement(DebutDesTravauxBloc, { kind: "envoi", id: "d1", vu, titre: true })), /border-t border-filet[^"]*"[^>]*><p[^>]*>Début des travaux<\/p>/);
  assert.doesNotMatch(rendre(createElement(DebutDesTravauxBloc, { kind: "envoi", id: "d1", vu })), /<p[^>]*>Début des travaux<\/p>/);
});

test("celui qu'on prévient : le bouton et la phrase le nomment ; le devis garde « le client » et « pour ce client »", async () => {
  const { boutonPrevenir, sansAdresseSure } = await import("./debut-travaux");
  assert.equal(boutonPrevenir(), "Prévenir le client");
  assert.equal(boutonPrevenir("client"), "Prévenir le client");
  assert.equal(boutonPrevenir("architecte"), "Prévenir l'architecte");
  assert.equal(boutonPrevenir("destinataire"), "Prévenir le destinataire");
  assert.equal(boutonPrevenir("adjudicateur"), "Prévenir l'adjudicateur");
  assert.equal(sansAdresseSure(), SANS_ADRESSE_SURE);
  assert.equal(sansAdresseSure("architecte"), "Pas d'adresse e-mail sûre pour l'architecte : vous la choisirez dans votre messagerie.");
  assert.equal(sansAdresseSure("adjudicateur"), "Pas d'adresse e-mail sûre pour l'adjudicateur : vous la choisirez dans votre messagerie.");
  // À l'écran : sans adresse sûre, une lettre à un architecte.
  const page = rendre(createElement(DebutDesTravauxBloc, { kind: "envoi", id: "d1", vu: { debut: "2026-11-30", prevenir: lienPrevenirLeClient(null, d), choix, qui: "architecte" } }));
  assert.ok(page.includes(">Prévenir l'architecte<") || /Prévenir l'architecte<\/a>/.test(page));
  assert.ok(page.includes("Pas d'adresse e-mail sûre pour l'architecte : vous la choisirez dans votre messagerie."));
  assert.ok(!page.includes("Prévenir le client"));
  assert.ok(!page.includes(SANS_ADRESSE_SURE));
});
