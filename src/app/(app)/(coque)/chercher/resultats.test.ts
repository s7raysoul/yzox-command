import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultatRecherche } from "@/chantiers/lecture";
import { adresseChercher, adresseDuDetail, compteurFamille, detailEnClair, lienResultat, objetLettre, nomsEntreprises, ouverture, resteAVoir, resteFamille, texteAReprendre, rienTrouve, sorteLettre, texteCherche } from "./resultats";

// Chercher (lot 7a) : textes, adresses et liens des résultats. Aucun total n'est inventé : une famille pleine dit seulement
// qu'il y en a peut-être d'autres.

const r = (famille: ResultatRecherche["famille"], plus: Partial<ResultatRecherche> = {}): ResultatRecherche => ({
  famille,
  id: "id-1",
  projectId: null,
  titre: "Titre",
  detail: null,
  sorte: null,
  canton: null,
  quand: null,
  entreprises: [],
  ...plus,
});

test("le texte de l'adresse : une seule valeur, espaces resserrés, 100 caractères au plus", () => {
  assert.equal(texteCherche("  La   Chaux-de-Fonds "), "La Chaux-de-Fonds");
  assert.equal(texteCherche(["lutz", "autre"]), "lutz");
  assert.equal(texteCherche(undefined), "");
  assert.equal(texteCherche("x".repeat(150)).length, 100);
});

test("l'adresse de l'écran garde le texte ; vide, elle ramène aux outils", () => {
  assert.equal(adresseChercher("Lancy"), "/chercher?q=Lancy");
  assert.equal(adresseChercher("  "), "/chercher");
  assert.equal(adresseChercher("rue du lac", true), "/chercher?q=rue+du+lac&plus=1");
});

test("le détail de la base se lit comme une phrase, sans points médians", () => {
  assert.equal(detailEnClair("Lausanne · Rue du Lac 4 · 2026-0412"), "Lausanne, Rue du Lac 4, 2026-0412");
  assert.equal(detailEnClair(" · "), null);
  assert.equal(detailEnClair("2026-001 · Jean-Pierre Kuntzer -"), "2026-001, Jean-Pierre Kuntzer");
  assert.equal(detailEnClair("Gland · 2026-04-12"), "Gland, 2026-04-12");
  assert.equal(detailEnClair(null), null);
});

test("les noms courts connus seulement, dans l'ordre ; une entreprise inconnue n'est pas devinée", () => {
  const noms = new Map([
    ["a", "Chauffage"],
    ["b", "Charpente"],
    ["c", "Carrelage"],
  ]);
  assert.equal(nomsEntreprises(["a"], noms), "Chauffage");
  assert.equal(nomsEntreprises(["a", "x", "b", "c"], noms), "Chauffage, Charpente et Carrelage");
  assert.equal(nomsEntreprises(["x"], noms), null);
});

test("où mène chaque ligne", () => {
  assert.equal(lienResultat(r("chantier", { id: "p1", projectId: "p1" })), "/chantiers/p1?depuis=recherche");
  assert.equal(lienResultat(r("architecte", { id: "a1" })), "/architectes/a1");
  // Le dernier devis du client : seulement quand son entreprise est lue.
  assert.equal(lienResultat(r("client", { id: "q1" }), "e1"), "/entreprises/e1/devis/q1");
  assert.equal(lienResultat(r("client", { id: "q1" })), null);
  assert.equal(lienResultat(r("lettre", { projectId: "p1", sorte: "offre", entreprises: ["e1"] })), "/chantiers/p1/offre/e1?depuis=recherche");
  assert.equal(lienResultat(r("lettre", { projectId: "p1", sorte: "prise_de_contact", entreprises: ["e1"] })), "/chantiers/p1/lettre/e1?depuis=recherche");
  // Un message commun (plusieurs entreprises) ouvre le chantier.
  assert.equal(lienResultat(r("lettre", { projectId: "p1", sorte: "message_commun", entreprises: ["e1", "e2"] })), "/chantiers/p1?depuis=recherche");
  assert.equal(lienResultat(r("devis", { id: "q2", entreprises: ["e2"] })), "/entreprises/e2/devis/q2");
  assert.equal(lienResultat(r("devis", { id: "q2" })), null);
});

test("la sorte d'une lettre en un mot", () => {
  assert.equal(sorteLettre("offre"), "Offre");
  assert.equal(sorteLettre("prise_de_contact"), "Lettre");
  assert.equal(sorteLettre("message_commun"), "Message commun");
});

test("l'objet d'une lettre sans « Offre – » devant", () => {
  assert.equal(objetLettre("Offre – Rénovation du CID de Malley"), "Rénovation du CID de Malley");
  assert.equal(objetLettre("Lettre : agrandissement"), "Agrandissement");
  assert.equal(objetLettre("Offre"), "Offre");
});

test("le champ reprend le texte de l'adresse quand elle change d'ailleurs, jamais quand elle suit sa propre frappe", () => {
  // Sur « Renens », la recherche rapide mène à « Meyrin » : le champ reprend « Meyrin ».
  assert.equal(texteAReprendre("Meyrin", "Renens"), "Meyrin");
  // L'adresse arrive avec ce que le champ a envoyé : rien à reprendre (la frappe qui a suivi reste).
  assert.equal(texteAReprendre("Renens", "Renens"), null);
  assert.equal(texteAReprendre("Renens", "  Renens "), null);
  // Retour aux outils (adresse vide) depuis une recherche.
  assert.equal(texteAReprendre("", "Renens"), "");
});

test("pas de flèche sans lien : un client dont le devis n'a pas été lu, un devis sans entreprise", () => {
  assert.deepEqual(ouverture(lienResultat(r("client", { id: "q1" }))), { fleche: false });
  assert.deepEqual(ouverture(lienResultat(r("devis", { id: "q2" }))), { fleche: false });
  assert.deepEqual(ouverture("/architectes/a1"), { href: "/architectes/a1", fleche: true });
});

test("chaque famille dit son vrai total : « 6 sur 57 », « Et 51 autres », et « Voir plus » seulement s'il en reste", () => {
  assert.equal(compteurFamille(6, 57), "6 sur 57");
  assert.equal(compteurFamille(4, 4), "4");
  assert.equal(resteFamille(6, 57, false), "Et 51 autres.");
  assert.equal(resteFamille(20, 21, true), "Et 1 autre : ajoutez un mot pour préciser.");
  const vide = { chantier: { lignes: [], total: 0 }, architecte: { lignes: [], total: 0 }, client: { lignes: [], total: 0 }, lettre: { lignes: [], total: 0 }, devis: { lignes: [], total: 0 } };
  assert.equal(rienTrouve(vide), true);
  assert.equal(resteAVoir(vide), false);
  const complet = { ...vide, devis: { lignes: [r("devis"), r("devis")], total: 2 } };
  assert.equal(rienTrouve(complet), false);
  assert.equal(resteAVoir(complet), false);
  assert.equal(resteAVoir({ ...vide, chantier: { lignes: [r("chantier")], total: 57 } }), true);
});

test("L'adresse d'un chantier ne vient que d'un détail complet : jamais un n° de dossier pris pour une adresse", () => {
  assert.equal(adresseDuDetail("Cressier · Rue des Prélards 5E · 124564"), "Rue des Prélards 5E");
  assert.equal(adresseDuDetail("Cressier · 98997592-f14f-4607-baa1-9101fbc71298"), null);
  assert.equal(adresseDuDetail("Cressier"), null);
  assert.equal(adresseDuDetail(null), null);
});
