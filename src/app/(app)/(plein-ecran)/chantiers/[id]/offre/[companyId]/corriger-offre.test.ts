import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { CorrigerOffre, type DonneesOffre } from "./ecran-offre";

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

test("l'écran de l'offre ne mène plus à l'ancien éditeur ; « Corriger le texte » envoie les pièces gardées et l'adresse", () => {
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/ecran-offre.tsx", "utf8");
  assert.ok(!ecran.includes("ancienHref"));
  assert.ok(!/éditeur complet/.test(ecran));
  assert.match(ecran, /changes\.documents_checklist = JSON\.stringify\(gardees\)/);
  assert.match(ecran, /changes\.recipient_email = adresse\.trim\(\)/);
});
