import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { CorrigerOffre, type DonneesOffre } from "./ecran-offre";
import { basculerPiece, changementsDeLOffre } from "./changements";
import type { Piece } from "@/offers/pieces";

// « Corriger le texte » de l'offre (lot 8, point 3) : les pièces à joindre se retirent, se remettent et s'ajoutent, l'adresse de
// l'adjudicateur se corrige ; plus aucun renvoi vers l'ancien éditeur. Dessiné sans navigateur, rien n'est enregistré.

const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const d = {
  lettre: "Madame, Monsieur,",
  textes: { approach: "", references_intro: "", pieces: ["Attestation SUVA", "Extrait du registre"] },
  piecesDetail: [
    { item: "Attestation SUVA", status: "dans_le_profil", note: "" },
    { item: "Extrait du registre", status: "a_preparer", note: "" },
  ],
  destinataire: "marches@commune.invalid",
  questions: [],
  empreinte: "e",
  passages: { total: 0, parChamp: {} },
} as unknown as DonneesOffre;

test("corriger l'offre : chaque pièce a « Retirer », on peut en ajouter une, l'adresse de l'adjudicateur se corrige", () => {
  const page = renderToString(
    createElement(AppRouterContext.Provider, { value: routeur as never }, createElement(MessagesProvider, null, createElement(CorrigerOffre, { d, draftId: "00000000-0000-4000-8000-0000000000d1", onFermer: () => {} }))),
  ).replace(/&#x27;/g, "'");
  assert.equal((page.match(/data-piece="true"/g) ?? []).length, 2);
  assert.ok(page.includes("Retirer « Attestation SUVA »"));
  assert.ok(page.includes("Ajouter une pièce"));
  assert.match(page, /value="marches@commune\.invalid"/);
  assert.ok(!page.includes("éditeur complet"));
});

test("corriger l'offre : rien de changé, rien n'est envoyé ; une pièce retirée envoie la liste des pièces gardées", () => {
  const piecesAvant = (d as unknown as { piecesDetail: Piece[] }).piecesDetail;
  const base = { avant: { cover_letter: "Lettre" }, valeurs: { cover_letter: "Lettre" }, piecesAvant, adresseAvant: "a@exemple.invalid", adresse: "a@exemple.invalid" };
  const telles = piecesAvant.map((p) => ({ p, retiree: false }));
  assert.deepEqual(changementsDeLOffre({ ...base, pieces: telles }), {});
  // « Retirer » la première pièce : seule la seconde part.
  const retiree = basculerPiece(telles, 0);
  assert.deepEqual(changementsDeLOffre({ ...base, pieces: retiree }), { documents_checklist: JSON.stringify([piecesAvant[1]]) });
  // « Remettre » avant d'enregistrer : de nouveau rien à envoyer.
  assert.deepEqual(changementsDeLOffre({ ...base, pieces: basculerPiece(retiree, 0) }), {});
});

test("corriger l'offre : un texte ou l'adresse de l'adjudicateur changés partent seuls, l'adresse nettoyée", () => {
  const piecesAvant = (d as unknown as { piecesDetail: Piece[] }).piecesDetail;
  const telles = piecesAvant.map((p) => ({ p, retiree: false }));
  assert.deepEqual(
    changementsDeLOffre({ avant: { cover_letter: "A", approach: "B" }, valeurs: { cover_letter: "A corrigée", approach: "B " }, piecesAvant, pieces: telles, adresseAvant: "a@exemple.invalid", adresse: "  b@exemple.invalid " }),
    { cover_letter: "A corrigée", recipient_email: "b@exemple.invalid" },
  );
  // Une pièce ajoutée à la main part avec les autres, à préparer.
  const ajout = [...telles, { p: { item: "Plan de situation", status: "a_preparer" as const, note: "" }, retiree: false }];
  const envoye = changementsDeLOffre({ avant: {}, valeurs: {}, piecesAvant, pieces: ajout, adresseAvant: "", adresse: "" });
  assert.equal(JSON.parse(envoye.documents_checklist).length, 3);
});
