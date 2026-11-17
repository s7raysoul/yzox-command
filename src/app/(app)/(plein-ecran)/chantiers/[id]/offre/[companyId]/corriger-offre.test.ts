import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync } from "node:fs";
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

// Ménage des anciens écrans : l'ancien éditeur proposait « Copier mon texte » quand la lettre avait changé ailleurs. L'offre
// aussi, désormais : rien n'est enregistré, le texte tapé reste dans les champs et se copie d'un appui.
test("offre changée ailleurs : « Copier mon texte » copie les seuls textes corrigés, et « Recharger l'offre »", async () => {
  const { texteACopier } = await import("@/lettres/correction");
  const { GestesOffreChangee } = await import("./ecran-offre");
  const avant = { cover_letter: "Madame, Monsieur,", approach: "[Essai] Méthode", references_intro: "", questions: "" };
  const valeurs = { ...avant, approach: "[Essai] Méthode corrigée", questions: "[Essai] Une question ?" };
  assert.equal(texteACopier(avant, valeurs), "L'organisation et la méthodologie :\n[Essai] Méthode corrigée\n\nLes questions à l'adjudicateur :\n[Essai] Une question ?");
  assert.equal(texteACopier(avant, { ...avant, cover_letter: "Madame, Monsieur, " }), "", "un espace n'est pas une correction");
  // Relecteur : une pièce retirée ou ajoutée, une adresse de l'adjudicateur corrigée se copient aussi, seulement si elles ont changé.
  assert.equal(
    texteACopier(avant, avant, { pieces: { changees: true, gardees: ["[Essai] Attestation SUVA", "[Essai] Plan de situation"] }, adresse: { avant: "marches@commune.invalid", apres: " achats@commune.invalid " } }),
    "Pièces à joindre :\n- [Essai] Attestation SUVA\n- [Essai] Plan de situation\n\nAdresse de l'adjudicateur : achats@commune.invalid",
  );
  assert.equal(texteACopier(avant, avant, { pieces: { changees: true, gardees: [] } }), "Pièces à joindre : aucune");
  assert.equal(texteACopier(avant, avant, { pieces: { changees: false, gardees: ["[Essai] Attestation SUVA"] }, adresse: { avant: "a@b.invalid", apres: "a@b.invalid" } }), "");
  assert.equal(texteACopier(avant, valeurs, { adresse: { avant: "a@b.invalid", apres: "" } }).endsWith("Adresse de l'adjudicateur : effacée"), true);
  const rendre = (aCopier: string, copie: "non" | "oui" | "rate") =>
    renderToString(createElement(GestesOffreChangee, { aCopier, copie, onCopier: () => {}, onRecharger: () => {} })).replace(/&#x27;/g, "'");
  const avecTexte = rendre(texteACopier(avant, valeurs), "non");
  assert.ok(avecTexte.includes("Copier mon texte") && avecTexte.includes("Recharger l'offre"));
  assert.ok(rendre(texteACopier(avant, valeurs), "oui").includes("Texte copié"));
  assert.ok(rendre(texteACopier(avant, valeurs), "rate").includes("La copie n'a pas marché : sélectionnez le texte dans le champ, puis copiez-le."));
  // Rien de corrigé : rien à copier, seulement « Recharger l'offre ».
  const sans = rendre("", "non");
  assert.ok(!sans.includes("Copier mon texte") && sans.includes("Recharger l'offre"));
});

test("offre et lettre changées ailleurs : le texte tapé reste dans les champs (jamais remplacé par la page relue)", () => {
  const offre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/ecran-offre.tsx", "utf8");
  const lettre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/lettre/[companyId]/ecran-lettre.tsx", "utf8");
  // Les champs partent des textes figés à l'ouverture : une page relue (router.refresh) ne les écrase pas.
  assert.match(offre, /const \[avant\] = useState\(maintenant\);[\s\S]*?const \[valeurs, setValeurs\] = useState\(avant\);/);
  assert.match(offre, /changeeEntreTemps && \(\s*<GestesOffreChangee/);
  // Tout ce que la correction peut changer est copié : les textes, les pièces gardées, l'adresse.
  assert.match(offre, /texteACopier\(avant, valeurs, \{\s*pieces: \{ changees: piecesChangees\(piecesAvant, gardees\)/);
  assert.match(lettre, /const \[objet, setObjet\] = useState\(c\.objet\);[\s\S]*?const \[corps, setCorps\] = useState\(c\.corps\);/);
  assert.match(lettre, /\{copie \? "Texte copié" : "Copier mon texte"\}/);
});
