import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { MessagesProvider } from "@/kit/message";
import { CarteResultat } from "../(plein-ecran)/chantiers/[id]/offre/[companyId]/resultat-offre";
import { lireResultat, messageResultat, phraseResultat } from "./resultat";

// Résultat d'une offre d'appel d'offres (lot 8, point 1) : formulaire, phrases, carte. Aucune écriture : l'action n'est pas appelée.

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const routeur = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
const rendre = (el: ReactElement) =>
  renderToString(createElement(AppRouterContext.Provider, { value: routeur as never }, createElement(MessagesProvider, null, el))).replace(/&#x27;/g, "'").replace(/&quot;/g, '"');
const ID = "5b1c7d2e-0a4f-4c3b-9e8d-1f2a3b4c5d6e";

test("résultat d'une offre : gagnée avec un montant à la suisse, perdue avec sa raison, en attente efface tout", () => {
  assert.deepEqual(lireResultat(form({ outcome: "gagne", outcome_amount: "85'000" })), { fields: { outcome: "gagne", outcome_amount: 85000, outcome_note: null } });
  assert.deepEqual(lireResultat(form({ outcome: "gagne", outcome_amount: "" })), { fields: { outcome: "gagne", outcome_amount: null, outcome_note: null } });
  assert.deepEqual(lireResultat(form({ outcome: "perdu", outcome_note: " Prix trop haut " })), { fields: { outcome: "perdu", outcome_amount: null, outcome_note: "Prix trop haut" } });
  assert.deepEqual(lireResultat(form({ outcome: "en_attente", outcome_amount: "12", outcome_note: "x" })), { fields: { outcome: "en_attente", outcome_amount: null, outcome_note: null } });
  assert.ok("error" in lireResultat(form({ outcome: "visite" })));
  assert.ok("error" in lireResultat(form({ outcome: "gagne", outcome_amount: "beaucoup" })));
});

test("résultat d'une offre : les phrases redisent le geste", () => {
  assert.equal(phraseResultat({ outcome: "gagne", outcome_amount: 85000, outcome_note: null }), "Gagnée, CHF 85'000.00 HT");
  assert.equal(phraseResultat({ outcome: "perdu", outcome_amount: null, outcome_note: "Prix trop haut" }), "Perdue : Prix trop haut");
  assert.equal(phraseResultat({ outcome: "en_attente", outcome_amount: null, outcome_note: null }), null);
  assert.equal(messageResultat("gagne", "Charpente"), "Offre gagnée : le chantier passe à « Signé » pour Charpente.");
});

test("résultat d'une offre, carte : sans résultat « Gagnée » et « Perdue » ; gagnée, la phrase, « Corriger le montant » et « Effacer le résultat »", () => {
  const vide = rendre(createElement(CarteResultat, { draftId: ID, entreprise: "Charpente", resultat: { outcome: null, montant: null, note: null } }));
  assert.ok(vide.includes("L&#x27;adjudicateur a décidé ? Notez le résultat.") || vide.includes("L'adjudicateur a décidé ? Notez le résultat."));
  assert.ok(vide.includes(">Gagnée<"));
  assert.ok(vide.includes(">Perdue<"));
  assert.ok(!vide.includes("Effacer le résultat"));
  const gagnee = rendre(createElement(CarteResultat, { draftId: ID, entreprise: "Charpente", resultat: { outcome: "gagne", montant: 85000, note: null } }));
  assert.ok(gagnee.includes("Gagnée, CHF 85'000.00 HT"));
  assert.ok(gagnee.includes("à l'étape « Signé » pour Charpente"));
  assert.ok(gagnee.includes("Corriger le montant"));
  assert.ok(gagnee.includes("Finalement perdue"));
  assert.ok(gagnee.includes("Effacer le résultat"));
});

test("résultat d'une offre, action : une offre déposée (ou partie) seulement, jamais vers l'ancien écran « Affaire gagnée »", () => {
  const action = readFileSync("src/app/(app)/_offre/resultat-actions.ts", "utf8");
  // Le comportement (offre déposée ou partie seulement, la course avec « Annuler le dépôt ») : resultat-serveur.test.ts.
  assert.match(action, /noterResultatSur\(supabase, draftId, lu\.fields\)/);
  assert.ok(!/redirect\(/.test(action));
  assert.ok(!action.includes("/gagne/"));
  const page = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/offre/[companyId]/page.tsx", "utf8");
  // Vu au navigateur (lot 8) : déposée, ou un résultat déjà noté, ou partie et le délai de remise passé ; des questions parties
  // avant la remise ne sont pas l'offre remise.
  assert.match(page, /resultat:\s*\n\s*draft &&\s*\n\s*!draft\.group_member &&\s*\n\s*\(draft\.depose_le \|\|/);
  assert.match(page, /draft\.status === "envoye" && \(!remiseJour \|\| remiseJour < today\)/);
  const laLettre = readFileSync("src/app/(app)/(plein-ecran)/chantiers/[id]/la-lettre.tsx", "utf8");
  assert.ok(!laLettre.includes("gardent l'ancienne carte"));
});

test("résultat d'une offre : un résultat de l'ancien suivi (« Il a répondu ») se dit et s'efface, pour pouvoir annuler le dépôt", () => {
  const page = rendre(createElement(CarteResultat, { draftId: ID, entreprise: "Charpente", resultat: { outcome: "reponse", montant: null, note: null } }));
  assert.ok(page.includes("Noté dans l'ancien suivi"));
  assert.ok(page.includes("Effacer le résultat"));
  assert.ok(page.includes(">Gagnée<"));
  // En attente : rien à effacer.
  const attente = rendre(createElement(CarteResultat, { draftId: ID, entreprise: "Charpente", resultat: { outcome: "en_attente", montant: null, note: null } }));
  assert.ok(!attente.includes("Effacer le résultat"));
});
