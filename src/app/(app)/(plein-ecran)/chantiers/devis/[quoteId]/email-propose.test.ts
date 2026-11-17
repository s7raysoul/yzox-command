import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { proposerEnvoi } from "@/quotes/proposition-envoi";
import { FormulaireEmail } from "./envoi-vues";
import { depuisLaProposition, DEVIS_CHANGE, MONTANT_CHANGE, remplirLEmail } from "./email-propose";

// Relecture B2 : l'e-mail proposé suit le devis du moment (montant, adresse), pas celui de l'ouverture de la page. Fausse
// base en mémoire (comme proposition-envoi.test.ts), aucun envoi.

const Q = "44444444-4444-4444-8444-444444444444";
const poste = (designation: string, quantity: number, prix: number) => ({ cfc: null, designation, quantity, unit: "m2", matched_item_id: null, item_label: null, unit_price: prix, total: prix * quantity, confidence: null, source: null, note: null });
const devis = (plus: Record<string, unknown>) => ({
  id: Q, number: "2026-002", title: "Balcons", status: "done", version: 0, positions: [], total: 0, client_email: null, sent_to: null,
  sent_at: null, sent_version: null, sent_channel: null, accepted_at: null, accepted_version: null, accepted_net: null, accepted_gross: null, outcome_amount: null,
  discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null,
  companies: { name: "[Essai] SA", legal_name: null, signature: "[Essai] SA", signatory_name: null, signatory_role: null, phone: null, website: null }, ...plus,
});
const base = (d: Record<string, unknown>) => ({ from: () => { const b = { select: () => b, eq: () => b, maybeSingle: async () => ({ data: d, error: null }) }; return b; } }) as never;
const rendre = (saisi: { a: string; objet: string; message: string }, avis: string | null = null) =>
  renderToStaticMarkup(createElement(FormulaireEmail, { valeurs: { ...saisi, avance: false }, onChanger: () => {}, signatureAvance: null, jour: "17 novembre 2026", avis }));

test("nouveau devis vide, trois postes et l'e-mail ajoutés : le panneau ouvert ensuite montre l'adresse et le bon montant", async () => {
  // L'ancien code remplissait le panneau au chargement de la page : CHF 0.00, sans destinataire.
  const aLOuverture = await proposerEnvoi(base(devis({})), Q);
  assert.ok("message" in aLOuverture);
  assert.match(aLOuverture.message, /CHF 0\.00 TTC/);
  assert.doesNotMatch(rendre(remplirLEmail(null, depuisLaProposition(aLOuverture)).saisi), /value="essai@exemple\.ch"/);
  // Le patron tape trois postes et l'e-mail ; tout est enregistré, puis « Par e-mail » relit la proposition.
  const postes = [poste("Dépose de carrelage", 20, 31.55), poste("Carrelage extérieur", 20, 61.7), poste("Plinthe", 8, 17.1)];
  const maintenant = await proposerEnvoi(base(devis({ version: 3, positions: postes, total: 2009.8, client_email: "essai@exemple.ch" })), Q);
  assert.ok("message" in maintenant);
  const { saisi, avis } = remplirLEmail(null, depuisLaProposition(maintenant));
  assert.equal(avis, null);
  const html = rendre(saisi);
  assert.match(html, /value="essai@exemple\.ch"/, "le champ « À » n'est plus vide");
  assert.match(html, /CHF 2&#x27;163\.95 TTC|CHF 2'163\.95 TTC/, "le montant des trois postes, TVA comprise");
  assert.doesNotMatch(html, /CHF 0\.00/);
});

test("rouvert après une correction : un message non retouché suit le nouveau montant ; retouché, il est refait et on le dit", async () => {
  const lire = async (prix: number) => {
    const r = await proposerEnvoi(base(devis({ positions: [poste("Plinthe", 10, prix)], total: prix * 10, client_email: "essai@exemple.ch" })), Q);
    assert.ok("message" in r);
    return depuisLaProposition(r);
  };
  const p1 = await lire(100);
  const p2 = await lire(200);
  // Pas retouché : suit, sans avis.
  assert.deepEqual(remplirLEmail({ propose: p1, saisi: { a: p1.a, objet: p1.objet, message: p1.message } }, p2), { saisi: { a: p2.a, objet: p2.objet, message: p2.message }, avis: null });
  // Retouché puis le montant change : refait, et dit en tête du formulaire.
  const r = remplirLEmail({ propose: p1, saisi: { a: p1.a, objet: p1.objet, message: `${p1.message}\nÀ bientôt.` } }, p2);
  assert.equal(r.avis, MONTANT_CHANGE);
  assert.match(r.saisi.message, /CHF 2'162\.00 TTC/);
  assert.match(rendre(r.saisi, r.avis), /Le montant a changé : le message proposé a été refait\./);
  // Retouché, même montant : la retouche est gardée.
  assert.equal(remplirLEmail({ propose: p2, saisi: { a: p2.a, objet: p2.objet, message: "Mon texte" } }, p2).saisi.message, "Mon texte");
  // Une adresse tapée à la main est gardée.
  assert.equal(remplirLEmail({ propose: p2, saisi: { a: "autre@exemple.ch", objet: p2.objet, message: p2.message } }, p2).saisi.a, "autre@exemple.ch");
});

test("retouché, même montant, mais le titre ou le nombre d'options a changé : le message est refait, et on le dit", async () => {
  const lire = async (plus: Record<string, unknown>) => {
    const r = await proposerEnvoi(base(devis({ positions: [poste("Plinthe", 10, 100)], total: 1000, client_email: "essai@exemple.ch", ...plus })), Q);
    assert.ok("message" in r);
    return depuisLaProposition(r);
  };
  const avant = await lire({});
  const retouche = { a: avant.a, objet: avant.objet, message: `${avant.message}\nÀ bientôt.` };
  // Une option ajoutée (hors total) : même montant, la ligne des options change.
  const avecOption = await lire({ positions: [poste("Plinthe", 10, 100), { ...poste("Option : seuil", 1, 50), option: true }] });
  assert.equal(avecOption.montant, avant.montant);
  assert.notEqual(avecOption.message, avant.message);
  const r = remplirLEmail({ propose: avant, saisi: retouche }, avecOption);
  assert.equal(r.avis, DEVIS_CHANGE);
  assert.equal(r.saisi.message, avecOption.message);
  // Le titre seul change : l'objet change, refait aussi.
  const autreTitre = await lire({ title: "Terrasse" });
  assert.equal(remplirLEmail({ propose: avant, saisi: retouche }, autreTitre).avis, DEVIS_CHANGE);
  assert.match(remplirLEmail({ propose: avant, saisi: retouche }, autreTitre).saisi.objet, /Terrasse/);
});

test("renvoi d'un devis corrigé : le formulaire de l'e-mail montre « notre devis corrigé », le texte du lien aussi", async () => {
  const { readFileSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const corrige = await proposerEnvoi(
    base(devis({ version: 2, sent_at: "2026-11-15T09:00:00Z", sent_version: 1, sent_channel: "email", positions: [poste("Plinthe", 10, 100)], total: 1000, client_email: "essai@exemple.ch" })),
    Q,
  );
  assert.ok("message" in corrige);
  const html = rendre(remplirLEmail(null, depuisLaProposition(corrige)).saisi);
  assert.match(html, /devis corrigé/);
  // Le premier envoi ne le dit pas.
  const premier = await proposerEnvoi(base(devis({ positions: [poste("Plinthe", 10, 100)], total: 1000, client_email: "essai@exemple.ch" })), Q);
  assert.ok("message" in premier);
  assert.doesNotMatch(premier.message, /corrigé/);
  const envoi = readFileSync(fileURLToPath(new URL("./envoi.tsx", import.meta.url)), "utf8");
  // Une seule règle, celle du serveur (contenu comparé au dernier envoi) : devis.renvoiCorrige, figé à la création du lien ;
  // le lien redonné : devis.dernierEnvoiCorrige.
  assert.match(envoi, /const corrige = \(\) => corrigeALOuverture;/);
  const ecran = readFileSync(fileURLToPath(new URL("./ecran-devis.tsx", import.meta.url)), "utf8");
  assert.match(ecran, /const corrige = r\.proposition\.corrige;/);
  assert.match(ecran, /corrige=\{email\.corrige\}/);
  assert.match(envoi, /texteDuLien\(devis\.numero, total, lien \?\? "", \{ corrige: lienCorrige \?\? corrige\(\) \}\)/);
  assert.match(envoi, /texteDuLien\(devis\.numero, total, lu\.url, \{ corrige: devis\.dernierEnvoiCorrige \}\)/);
  assert.doesNotMatch(envoi, /estUnRenvoiCorrige/);
  // Figé à la création du lien (vu au navigateur) : la page relue après l'envoi ne le dit plus « corrigé ».
  assert.match(envoi, /texteDuLien\(devis\.numero, total, lien \?\? "", \{ corrige: lienCorrige \?\? corrige\(\) \}\)/);
  assert.match(envoi, /const etaitCorrige = corrige\(\);\n\s*const r = await auReseau\(\(\) => shareQuoteAction/);
  assert.match(envoi, /setLienCorrige\(etaitCorrige\);\n\s*setLien\(r\.url \?\? null\);/);
});
