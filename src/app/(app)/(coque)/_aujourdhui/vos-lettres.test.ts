import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import type { LigneLettres } from "@/lettres/vos-lettres";
import { CarteVosLettres } from "./vos-lettres";

// La carte « Vos lettres et offres » : sur l'accueil, avec son titre ; sur la page du même nom, sans (le titre une seule fois).
// Données d'essai seulement (« [Essai] »), rien en base.

const ligne = (rang: number): LigneLettres =>
  ({
    famille: "a_relancer",
    famille_ordre: 4,
    rang,
    draft_id: `d${rang}`,
    project_id: `p${rang}`,
    company_id: "c1",
    nom_court: "[Essai]",
    commune: "[Essai] Commune",
    kind: "prise_de_contact",
    canal: "email",
  }) as unknown as LigneLettres;

const fois = (html: string, texte: string) => html.split(texte).length - 1;

test("petites gênes (1) : sur sa propre page, la carte ne répète pas « Vos lettres et offres »", () => {
  const accueil = renderToString(createElement(CarteVosLettres, { lignes: [ligne(1), ligne(2)], jour: "2026-11-17" }));
  assert.equal(fois(accueil, "Vos lettres et offres"), 1, "l'accueil garde le titre de la carte");
  const page = renderToString(createElement(CarteVosLettres, { lignes: [ligne(1), ligne(2)], jour: "2026-11-17", dansLaListe: true }));
  assert.equal(fois(page, "Vos lettres et offres"), 0, "le grand titre de la page suffit");
  assert.ok(!page.includes("<h2"), "aucun titre de carte");
  // La famille ouverte depuis la page sait d'où l'on vient (petites gênes, 2) ; depuis l'accueil, rien ne change.
  assert.ok(page.includes('href="/lettres-et-offres?famille=a_relancer&amp;depuis=liste"'));
  assert.ok(accueil.includes('href="/lettres-et-offres?famille=a_relancer"'));
});
