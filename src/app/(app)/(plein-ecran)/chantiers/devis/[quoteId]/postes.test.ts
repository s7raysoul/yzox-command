import assert from "node:assert/strict";
import { test } from "node:test";
import { aEnregistrer, depuisServeur, gesteBibliotheque, photoInitiale, posteVide, prixPris, prixTape, probleme, quantiteEnClair, refusDuPrix, totaux } from "./postes";

// Le devis 2026-001 de la base locale (lecture seule) : 2 postes, le premier sans prix, la plinthe à 17.10 × 8 m.
const SERVEUR = [
  { cfc: "281.6", designation: "Carrelage extérieur de balcon", quantity: 20, unit: "m2", unitPrice: null, option: false, ia: true, confiance: "faible", source: "plan", note: null, modifie: false, lie: false, prixBibliotheque: null, question: null },
  { cfc: "281.6", designation: "Plinthe carrelée h env. 8 cm", quantity: 8, unit: "m", unitPrice: 17.1, option: false, ia: true, confiance: "faible", source: "plan", note: null, modifie: false, lie: true, prixBibliotheque: 17.1, question: null },
];
const CLIENT = { nom: "Jean-Pierre Kuntzer", adresse: "2525 Le Landeron", email: "", telephone: "" };

test("le devis chargé n'a rien à enregistrer ; les prix s'écrivent à deux décimales", () => {
  const postes = depuisServeur(SERVEUR);
  assert.equal(postes[1].prix, "17.10");
  assert.equal(postes[0].prix, "");
  const a = aEnregistrer(postes, CLIENT, "Balcons");
  assert.equal(a.photo, photoInitiale(postes, CLIENT, "Balcons"));
  assert.equal(a.bloquant, null);
  assert.deepEqual(a.positions.map((p) => p.origin), [0, 1]);
});

test("un seul total : options hors total, poste sans prix compté à part (même règle que le serveur)", () => {
  const postes = depuisServeur(SERVEUR);
  const t = totaux(postes);
  assert.equal(t.net, 136.8);
  assert.equal(t.vat, 11.1);
  assert.equal(t.gross, 147.9);
  assert.equal(t.missing, 1);
});

test("un poste neuf incomplet attend ; un poste enregistré devenu incomplet bloque (sans lui, il serait supprimé)", () => {
  const postes = [...depuisServeur(SERVEUR), posteVide()];
  const a = aEnregistrer(postes, CLIENT, "Balcons");
  assert.equal(a.bloquant, null);
  assert.equal(a.positions.length, 2);
  const vide = depuisServeur(SERVEUR).map((p, i) => (i === 1 ? { ...p, quantite: "" } : p));
  assert.equal(aEnregistrer(vide, CLIENT, "Balcons").bloquant?.cle, vide[1].cle);
});

test("ordre changé et poste retiré : les rangs d'origine partent avec, la photo change", () => {
  const postes = depuisServeur(SERVEUR);
  const a = aEnregistrer([postes[1], postes[0]], CLIENT, "Balcons");
  assert.deepEqual(a.positions.map((p) => p.origin), [1, 0]);
  assert.notEqual(a.photo, photoInitiale(postes, CLIENT, "Balcons"));
});

test("contrôles d'un poste en mots simples", () => {
  const p = { ...posteVide(), designation: "Chape", quantite: "12,5", prix: "45.50" };
  assert.equal(probleme(p), null);
  assert.match(probleme({ ...p, quantite: "0" }) ?? "", /quantité/);
  assert.match(probleme({ ...p, prix: "abc" }) ?? "", /Prix illisible/);
  assert.match(probleme({ ...p, prix: "", option: true }) ?? "", /option/);
  assert.equal(quantiteEnClair({ quantite: "1250", unite: "m2" }), "1'250 m²");
});

test("le bouton de la bibliothèque seulement quand le serveur l'accepterait (sa confirmation en deux temps reste)", () => {
  const [p] = depuisServeur([{ cfc: "281.6", designation: "Plinthe", quantity: 8, unit: "m", unitPrice: 17.1, option: false, ia: false, confiance: null, source: null, note: null, modifie: true, lie: false, prixBibliotheque: null, question: null }]);
  assert.equal(gesteBibliotheque(p, true), "ajout");
  assert.equal(gesteBibliotheque(p, false), null, "pas encore enregistré");
  assert.equal(gesteBibliotheque({ ...p, modifie: false }, true), null, "pas corrigé à la main");
  assert.equal(gesteBibliotheque({ ...p, origin: null }, true), null, "poste neuf pas encore écrit");
  assert.equal(gesteBibliotheque({ ...p, designation: "  " }, true), null, "sans désignation");
  assert.equal(gesteBibliotheque({ ...p, unite: "x".repeat(21) }, true), null, "unité trop longue");
  assert.equal(gesteBibliotheque({ ...p, prix: "" }, true), null, "sans prix");
  assert.equal(gesteBibliotheque({ ...p, lie: true, prixBibliotheque: 17.1 }, true), null, "déjà le prix de l'article");
  assert.equal(gesteBibliotheque({ ...p, lie: true, prixBibliotheque: 16 }, true), "maj");
});

test("prix par unité : au-delà de 10 000 000 CHF, la phrase du serveur sous le champ, et le poste ne part pas", () => {
  const [p] = depuisServeur([{ cfc: null, designation: "Forfait", quantity: 1, unit: "forfait", unitPrice: 100, option: false, ia: false, confiance: null, source: null, note: null, modifie: true, lie: false, prixBibliotheque: null, question: null }]);
  assert.equal(refusDuPrix({ ...p, prix: "10000000" }), null);
  const trop = { ...p, prix: "10000001" };
  assert.equal(refusDuPrix(trop), "Prix trop élevé : 10 000 000 CHF au plus par unité. Vérifiez le montant.");
  assert.equal(probleme(trop), refusDuPrix(trop));
  // Un poste enregistré devenu trop cher bloque l'enregistrement au lieu d'être refusé par le serveur ; ni la bibliothèque.
  assert.ok(aEnregistrer([trop], { nom: "", adresse: "", email: "", telephone: "" }, "Balcons").bloquant);
  assert.equal(gesteBibliotheque(trop, true), null);
});

test("« Prendre 97.40 » (l'aide devant un poste sans prix) : exactement une frappe ; ce qui part au serveur, donc le PDF, l'Excel et la page du client, est le même", () => {
  // Le PDF, l'Excel, l'e-mail et la page du client lisent les postes enregistrés par saveQuote (aEnregistrer) : si ce qui part
  // est identique, ce qu'ils montrent l'est aussi. Ni l'origine du prix, ni un prix d'achat, ni un mot de l'aide.
  assert.deepEqual(Object.keys(prixPris("97.40")).sort(), ["depuisBibliotheque", "prix"]);
  assert.deepEqual(prixPris("97.40"), prixTape("97.40"));
  const avant = depuisServeur(SERVEUR);
  const tape = avant.map((p, i) => (i === 0 ? { ...p, ...prixTape("97.40") } : p));
  const pris = avant.map((p, i) => (i === 0 ? { ...p, ...prixPris("97.40") } : p));
  const a = aEnregistrer(tape, CLIENT, "Balcons");
  const b = aEnregistrer(pris, CLIENT, "Balcons");
  assert.deepEqual(b.positions, a.positions);
  assert.equal(b.photo, a.photo);
  assert.deepEqual(totaux(pris), totaux(tape));
  // La désignation et les notes restent celles du poste.
  assert.equal(pris[0].designation, avant[0].designation);
  assert.equal(pris[0].note, avant[0].note);
  assert.equal(b.positions[0].unit_price, "97.40");
});

test("deux prix proposés : « Prendre 97.40 » et « Prendre 111.95 » écrivent chacun exactement une frappe de leur prix", () => {
  for (const p of ["97.40", "111.95"]) {
    const avant = depuisServeur(SERVEUR);
    const tape = aEnregistrer(avant.map((x, i) => (i === 0 ? { ...x, ...prixTape(p) } : x)), CLIENT, "Balcons");
    const pris = aEnregistrer(avant.map((x, i) => (i === 0 ? { ...x, ...prixPris(p) } : x)), CLIENT, "Balcons");
    assert.deepEqual(pris.positions, tape.positions);
    assert.equal(pris.positions[0].unit_price, p);
  }
});
