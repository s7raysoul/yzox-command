import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultatRecherche } from "@/chantiers/lecture";
import { adresseChercher, cantonCherche, detailEnClair, famillePleine, garderPour, lienResultat, objetLettre, nomsEntreprises, ouverture, proposerPlus, texteAReprendre, rienTrouve, sorteLettre, texteCherche } from "./resultats";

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
  assert.equal(detailEnClair(null), null);
});

test("une famille pleine propose d'en voir plus ; rien trouvé quand toutes sont vides", () => {
  const vide = { chantier: [], architecte: [], client: [], lettre: [], devis: [] };
  assert.equal(rienTrouve(vide), true);
  assert.equal(proposerPlus(vide, 6), false);
  const pleine = { ...vide, architecte: [1, 2, 3, 4, 5, 6] };
  assert.equal(famillePleine(pleine.architecte, 6), true);
  assert.equal(proposerPlus(pleine, 6), true);
  assert.equal(rienTrouve(pleine), false);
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

test("avec une entreprise : clients, lettres et devis des autres retirés, chantiers gardés ; une famille lue jusqu'au bout est pleine", () => {
  const groupes = {
    chantier: [r("chantier", { id: "c1" }), r("chantier", { id: "c2" })],
    architecte: [r("architecte")],
    client: [r("client", { id: "k1", entreprises: ["e1", "e2"] }), r("client", { id: "k2", entreprises: ["e2"] })],
    lettre: [r("lettre", { id: "l1", entreprises: ["e2"] })],
    devis: Array.from({ length: 20 }, (_, i) => r("devis", { id: `d${i}`, entreprises: [i % 2 ? "e1" : "e2"] })),
  };
  const pour = garderPour(groupes, "e1", 6, 20);
  assert.deepEqual(pour.groupes.client.map((x) => x.id), ["k1"]);
  assert.deepEqual(pour.groupes.lettre, []);
  assert.equal(pour.groupes.chantier.length, 2);
  assert.equal(pour.groupes.devis.length, 6);
  assert.deepEqual([...pour.pleines], ["devis"]);
  // Toutes : rien n'est retiré.
  const toutes = garderPour(groupes, null, 6, 6);
  assert.equal(toutes.groupes.lettre.length, 1);
  assert.deepEqual([...toutes.pleines].sort(), ["devis"]);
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

test("une commune garde son canton : Cressier NE n'est pas Cressier FR", () => {
  assert.equal(adresseChercher("Cressier", false, "NE"), "/chercher?q=Cressier&canton=NE");
  assert.equal(adresseChercher("Cressier", true, "NE"), "/chercher?q=Cressier&canton=NE&plus=1");
  assert.equal(cantonCherche("ne", ["VD", "FR", "GE", "NE"]), "NE");
  assert.equal(cantonCherche("ZH", ["VD", "FR", "GE", "NE"]), null);
  const groupes = {
    chantier: [r("chantier", { id: "ne", canton: "NE" }), r("chantier", { id: "fr", canton: "FR" })],
    architecte: [],
    client: [],
    lettre: [],
    devis: [],
  };
  assert.deepEqual(garderPour(groupes, null, 6, 20, "NE").groupes.chantier.map((x) => x.id), ["ne"]);
  assert.equal(garderPour(groupes, null, 6, 20).groupes.chantier.length, 2);
});
