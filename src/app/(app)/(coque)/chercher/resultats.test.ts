import assert from "node:assert/strict";
import { test } from "node:test";
import type { ResultatRecherche } from "@/chantiers/lecture";
import { adresseChercher, adresseDuDetail, compteurFamille, detailEnClair, lienResultat, objetLettre, nomsEntreprises, ouverture, resteAVoir, resteFamille, frappeEnvoyee, suivreAdresse, rienTrouve, sorteLettre, texteCherche } from "./resultats";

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
  assert.equal(lienResultat(r("client", { id: "q1" }), "e1"), "/chantiers/devis/q1?depuis=recherche");
  assert.equal(lienResultat(r("client", { id: "q1" })), null);
  assert.equal(lienResultat(r("lettre", { projectId: "p1", sorte: "offre", entreprises: ["e1"] })), "/chantiers/p1/offre/e1?depuis=recherche");
  assert.equal(lienResultat(r("lettre", { projectId: "p1", sorte: "prise_de_contact", entreprises: ["e1"] })), "/chantiers/p1/lettre/e1?depuis=recherche");
  // Un message commun (plusieurs entreprises) ouvre le chantier.
  assert.equal(lienResultat(r("lettre", { projectId: "p1", sorte: "message_commun", entreprises: ["e1", "e2"] })), "/chantiers/p1?depuis=recherche");
  assert.equal(lienResultat(r("devis", { id: "q2", entreprises: ["e2"] })), "/chantiers/devis/q2?depuis=recherche");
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

test("le champ reprend le texte d'une adresse venue d'ailleurs, jamais la réponse en retard d'une ancienne frappe", () => {
  const depart = { vu: "Renens", enAttente: [] };
  // Recherche rapide → « Meyrin » : aucune frappe partie, le champ reprend « Meyrin ».
  assert.deepEqual(suivreAdresse(depart, "Meyrin"), { suivi: { vu: "Meyrin", enAttente: [] }, reprendre: "Meyrin" });
  // Même adresse qu'avant : rien.
  assert.equal(suivreAdresse(depart, " Renens "), null);
  // Le croisement : « Lau » part, puis « Lausanne » ; la réponse de « Lau » arrive après : le champ garde « Lausanne ».
  let s = frappeEnvoyee(frappeEnvoyee(depart, "Lau"), "Lausanne");
  const retard = suivreAdresse(s, "Lau")!;
  assert.equal(retard.reprendre, null);
  assert.deepEqual(retard.suivi.enAttente, ["Lausanne"]);
  s = retard.suivi;
  // Puis la réponse de « Lausanne » : plus rien n'attend, toujours rien à reprendre.
  const arrivee = suivreAdresse(s, "Lausanne")!;
  assert.deepEqual(arrivee, { suivi: { vu: "Lausanne", enAttente: [] }, reprendre: null });
  // Une adresse d'ailleurs pendant qu'une frappe attend : la frappe gagne (sa réponse arrive).
  const pendant = suivreAdresse(frappeEnvoyee(depart, "Bex"), "Meyrin")!;
  assert.equal(pendant.reprendre, null);
  assert.deepEqual(pendant.suivi.enAttente, ["Bex"]);
  // Retour aux outils (adresse vide) depuis une recherche, sans frappe en cours.
  assert.equal(suivreAdresse(depart, "")?.reprendre, "");
});

test("un numéro de devis (entier, début, avec le sigle) : la famille des devis passe en premier ; sinon l'ordre de la lecture", async () => {
  const { ordreDesFamilles, ressembleAUnNumeroDeDevis } = await import("./resultats");
  const familles = ["chantier", "architecte", "client", "lettre", "devis"] as const;
  for (const t of ["2026-001", "2026-0", "2026-", " FSC 2026-001 ", "fsc2026-002"]) assert.equal(ressembleAUnNumeroDeDevis(t), true, t);
  for (const t of ["2026", "Kuntzer", "1000 Lausanne", "2026-00001", "Bex 2026", "26-001"]) assert.equal(ressembleAUnNumeroDeDevis(t), false, t);
  assert.deepEqual(ordreDesFamilles("2026-001", familles), ["devis", "chantier", "architecte", "client", "lettre"]);
  assert.deepEqual(ordreDesFamilles("Kuntzer", familles), [...familles]);
  // Seulement l'ordre : la même liste, rien d'ajouté ni d'enlevé.
  assert.deepEqual(ordreDesFamilles("2026-001", ["chantier", "client"]), ["chantier", "client"]);
});
