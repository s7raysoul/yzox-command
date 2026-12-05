import assert from "node:assert/strict";
import { test } from "node:test";
import { adresseNouveauDevis, MOTS_ETAT, remarqueLisible } from "./etat-devis";
import { lienDuDevis } from "./lien-du-devis";
import { MOTS_DES_ETATS } from "./par-etat";

const Q = "11111111-1111-4111-8111-111111111111";

test("adresses : la page d'un devis vit sous Chantiers, jamais sous /devis (pages du client)", () => {
  assert.equal(lienDuDevis(Q), `/chantiers/devis/${Q}`);
  assert.equal(adresseNouveauDevis(), "/chantiers/devis/nouveau");
  assert.equal(adresseNouveauDevis({ projet: "p1", entreprise: "e1" }), "/chantiers/devis/nouveau?projet=p1&entreprise=e1");
  assert.equal(adresseNouveauDevis({ projet: "p1", plans: true }), "/chantiers/devis/nouveau?projet=p1&plans=1");
  assert.equal(adresseNouveauDevis({ client: "c1" }), "/chantiers/devis/nouveau?client=c1");
  assert.ok(!lienDuDevis(Q).startsWith("/devis"));
});

test("un seul mot par état, au singulier et au pluriel", () => {
  assert.deepEqual(
    Object.values(MOTS_ETAT).map((m) => m.un),
    ["À finir", "À relancer", "Envoyé", "Signé", "Perdu"],
  );
  assert.deepEqual(
    Object.values(MOTS_ETAT).map((m) => m.plusieurs),
    ["À finir", "À relancer", "Envoyés", "Signés", "Perdus"],
  );
  for (const [etat, mots] of Object.entries(MOTS_ETAT)) assert.equal(mots.plusieurs, MOTS_DES_ETATS[etat as keyof typeof MOTS_DES_ETATS]);
});

test("remarque de l'IA lisible : sans reste technique", () => {
  assert.equal(remarqueLisible("Vérifier nb d'étages. ```Wait```"), "Vérifier nb d'étages.");
  assert.equal(remarqueLisible(null), "");
});

test("« Corrigé, à renvoyer » et « Envoi à confirmer » : les mêmes mots dans la liste, sur le rail et sur la page d'un chantier", async () => {
  const { etatLigneDevis, motDuDevisDeChantier, MOT_CORRIGE, MOT_ENVOI_A_CONFIRMER } = await import("./etat-devis");
  const { etatDevis } = await import("@/chantiers/chantiers");
  const ligne = (aFinir: string) => ({ etat: "a_finir", aFinir, questions: 0, prixManquants: 0 }) as never;
  assert.equal(etatLigneDevis(ligne("a_renvoyer"), "2026-11-17").texte, MOT_CORRIGE);
  assert.equal(etatLigneDevis(ligne("envoi_non_confirme"), "2026-11-17").texte, MOT_ENVOI_A_CONFIRMER);
  assert.equal(etatLigneDevis(ligne("envoi_en_cours"), "2026-11-17").texte, MOT_ENVOI_A_CONFIRMER);
  const rail = (statut: string) => etatDevis({ devis: { numero: "2026-001", statut, ht: 1, ttc: null, prixManquants: 0 }, sousEtat: statut, entreLe: null, prixManquants: 0, blocage: null } as never, "2026-11-17").texte;
  assert.equal(rail("a_renvoyer"), MOT_CORRIGE);
  assert.equal(rail("envoi_en_suspens"), MOT_ENVOI_A_CONFIRMER);
  const jour = "2026-11-17";
  assert.equal(motDuDevisDeChantier({ status: "done", sent_at: "2026-11-10T09:00:00Z", accepted_at: null, outcome: "devis", version: 2, sent_version: 1 }, jour), MOT_CORRIGE);
  assert.equal(motDuDevisDeChantier({ status: "done", sent_at: null, accepted_at: null, outcome: null }, jour), "À finir");
  // Les mots des listes sur la page d'un chantier aussi : « À relancer » (relance due ou prête), « Envoi à confirmer ».
  const parti = { status: "done", sent_at: "2026-11-10T09:00:00Z", accepted_at: null, outcome: "devis", version: 2, sent_version: 2 };
  assert.equal(motDuDevisDeChantier({ ...parti, next_action_on: "2026-11-16" }, jour), "À relancer");
  assert.equal(motDuDevisDeChantier({ ...parti, relanceAValider: true }, jour), "À relancer");
  assert.equal(motDuDevisDeChantier({ ...parti, next_action_on: "2026-11-20" }, jour), "Envoyé");
  assert.equal(motDuDevisDeChantier({ ...parti, reserve: true }, jour), MOT_ENVOI_A_CONFIRMER);
  assert.equal(motDuDevisDeChantier({ status: "done", sent_at: null, accepted_at: null, outcome: null, reserve: true }, jour), MOT_ENVOI_A_CONFIRMER);
});

test("le message d'un lien de devis partagé (envoi par un lien, lien redonné)", async () => {
  const { texteDuLien } = await import("./etat-devis");
  assert.equal(texteDuLien("2026-001", 147.9, "https://x/devis/accepter/a"), "Bonjour, voici notre devis n° 2026-001 (CHF 147.90 TTC). Vous pouvez le lire et le signer ici : https://x/devis/accepter/a");
});

test("la raison d'un abandon : sur la page du devis perdu et dans la liste", async () => {
  const { phrasePerdu, etatLigneDevis } = await import("./etat-devis");
  assert.equal(phrasePerdu(true, "Trop cher"), "Classé perdu. Raison : Trop cher.");
  assert.equal(phrasePerdu(false, null), "Abandonné : classé perdu.");
  const l = { etat: "perdu", aFinir: null, questions: 0, perduLe: "2026-11-06T10:00:00Z", raisonPerte: "Pas de réponse" } as never;
  assert.equal(etatLigneDevis(l, "2026-11-17").texte, "Perdu le 6 nov. · Pas de réponse");
});

test("relancer sans e-mail : « L'appeler » seulement avec un numéro utilisable", async () => {
  const { lienTelephone } = await import("./etat-devis");
  assert.equal(lienTelephone("032 000 11 22"), "tel:0320001122");
  assert.equal(lienTelephone("+41 79 000 00 00"), "tel:+41790000000");
  assert.equal(lienTelephone(""), null);
  assert.equal(lienTelephone(null), null);
});

test("un seul mot : « Il manque 1 prix » dans la liste des devis, comme sur la page du devis et le rail", async () => {
  const { etatLigneDevis } = await import("./etat-devis");
  const { motBlocage } = await import("@/chantiers/aujourdhui");
  assert.equal(etatLigneDevis({ etat: "a_finir", aFinir: "prix_manquant", questions: 0, prixManquants: 1 } as never, "2026-11-17").texte, "Il manque 1 prix");
  assert.equal(motBlocage({ blocage: "prix_manquant", prixManquants: 2 } as never), "Il manque 2 prix");
});

test("l'onglet Devis compte des chantiers, la liste des devis : la demi-phrase seulement quand les nombres diffèrent", async () => {
  const { phraseDesNombresDevis } = await import("./etat-devis");
  assert.equal(phraseDesNombresDevis(3, 3), null);
  assert.equal(phraseDesNombresDevis(1, 2), "2 devis pour 1 chantier.");
  assert.equal(phraseDesNombresDevis(2, 5), "5 devis pour 2 chantiers.");
});

test("une question du client qui attend se dit dans la liste au lieu de « pas de réponse »", async () => {
  const { etatLigneDevis } = await import("./etat-devis");
  const ligne = (plus: Record<string, unknown>) => ({ etat: "envoye", aFinir: null, questions: 1, prixManquants: 0, envoyeLe: "2026-11-01", questionLe: null, ...plus }) as never;
  assert.equal(etatLigneDevis(ligne({ questionLe: "2026-11-16T09:00:00Z" }), "2026-11-17").texte.startsWith("Question du "), true);
  assert.match(etatLigneDevis(ligne({ questionLe: "2026-11-16T09:00:00Z" }), "2026-11-17").texte, /: répondez-lui$/);
  assert.doesNotMatch(etatLigneDevis(ligne({ questionLe: "2026-11-16T09:00:00Z" }), "2026-11-17").texte, /pas de réponse/);
});
