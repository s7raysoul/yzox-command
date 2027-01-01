import assert from "node:assert/strict";
import { test } from "node:test";
import {
  actionSuivante,
  autresProposees,
  delaiTresCourt,
  depuisAncienFiltre,
  etatContacte,
  etatDevis,
  etatGarde,
  lienChantier,
  lienSuiteEtape,
  lireAutreListe,
  lireEtape,
  phraseEtat,
  progression,
  titreEtat,
} from "./chantiers";
import type { HorsRail, LigneChantier, Liste } from "./rail";
import { lireTypeChantier } from "./type-chantier";

// Valeurs d'essai seulement : aucun nom de client ni de chantier réel.

const JOUR = "2026-11-15";

function ligne(extra: Partial<LigneChantier> = {}, listes: Liste[] = ["nouveau"]): LigneChantier {
  return {
    cle: "p:p1",
    projectId: "p1",
    quoteId: null,
    etape: "nouveau",
    horsRail: null,
    rang: 1,
    sousEtat: null,
    blocage: null,
    entreprises: ["c1"],
    sorte: "enquete",
    canton: "NE",
    commune: "[Essai] Commune",
    titre: "[Essai] Villa",
    architecte: null,
    client: null,
    echeance: null,
    finEnquete: null,
    delaiOffre: null,
    questions: null,
    relance: null,
    envoiPar: null,
    entreLe: null,
    aCompleter: 0,
    prixManquants: 0,
    groupe: null,
    tri: null,
    aRendre: false,
    aRelire: false,
    questionsAEnvoyer: false,
    enAttenteInfos: false,
    devisAEnvoyer: false,
    devisACompleter: false,
    relanceAFaire: false,
    listes,
    offreGardee: false,
    delaiOffreJour: null,
    delaiOffreHeure: null,
    prochainDelai: null,
    titreCourt: null,
    lots: [],
    taille: null,
    logements: null,
    devis: null,
    signeHt: null,
    lettre: null,
    entreprisesChantier: [],
    pertinenceMax: null,
    messageClient: null,
    noteTri: null,
    finProche: false,
    nouveauDuMatin: false,
    decisions: [],
    brouillons: [],
    notes: [],
    ...extra,
  };
}

const MANQUES = { destinataire: false, fiche: 0, texte: 0 };

test("adresses : étapes et listes connues seulement ; anciens filtres de la liste des projets", () => {
  assert.equal(lireEtape("garde"), "garde");
  assert.equal(lireEtape("tri"), null);
  assert.equal(lireAutreListe("plus_tard"), "plus_tard");
  assert.equal(lireAutreListe("en_bloc"), null);
  assert.equal(lireAutreListe(undefined), null);
  assert.deepEqual(depuisAncienFiltre("gardes"), { etape: "garde" });
  assert.deepEqual(depuisAncienFiltre("ecartes"), { liste: "ecarte" });
  assert.deepEqual(depuisAncienFiltre("fermes_sans_decision"), { liste: "clos" });
  assert.equal(depuisAncienFiltre("tout"), null);
});

test("types de chantiers : les deux valeurs exactes, sinon Tout, y compris pour un paramètre répété", () => {
  assert.equal(lireTypeChantier("appel_offres"), "appel_offres");
  assert.equal(lireTypeChantier("enquete"), "enquete");
  for (const valeur of [undefined, null, "", 1, "tout", "devis_plans", "enquete ", "ENQUETE", ["enquete", "appel_offres"], {}, "__proto__"]) {
    assert.equal(lireTypeChantier(valeur), null);
  }
});

test("étapes, autres listes et anciens liens gardent le type, l'entreprise et la note de Nouveau", async () => {
  const { lienListe, adresseDepuisAncienFiltre } = await import("./chantiers");
  assert.equal(lienListe({ etape: "devis", type: "appel_offres", note: 4 }, "toutes"), "/chantiers?etape=devis&type=appel_offres&note=4&entreprise=toutes");
  assert.equal(lienListe({ liste: "clos", type: "enquete", note: 3 }, "e1", 100), "/chantiers?liste=clos&type=enquete&note=3&n=100&entreprise=e1");
  assert.equal(lienListe({ etape: "garde", type: null, note: 3 }, "e1"), "/chantiers?etape=garde&note=3&entreprise=e1");
  assert.equal(adresseDepuisAncienFiltre({ etat: "gardes", type: "enquete", note: "4" }, "e1"), "/chantiers?etape=garde&type=enquete&note=4&entreprise=e1");
  assert.equal(adresseDepuisAncienFiltre({ etat: "ecartes", type: "appel_offres", note: "3" }), "/chantiers?liste=ecarte&type=appel_offres&note=3");
  assert.equal(adresseDepuisAncienFiltre({ etat: "ecartes", type: "plans", note: "1" }), "/chantiers?liste=ecarte");
});

test("autres listes : plus tard, mis de côté et écartés toujours proposés ; les autres seulement quand elles comptent", () => {
  const zero = { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 80, hors_metier: 0, clos: 3, reserve: 0 } satisfies Record<HorsRail, number>;
  assert.deepEqual(
    autresProposees({ horsRail: zero, finProche: 0 }, null).map((l) => [l.code, l.nombre]),
    [
      ["plus_tard", 0],
      ["mis_de_cote", 0],
      ["ecarte", 0],
      ["clos", 3],
    ],
  );
  // La liste ouverte reste proposée, même vide.
  assert.ok(autresProposees({ horsRail: zero, finProche: 0 }, "perdu").some((l) => l.code === "perdu"));
  // Lot 13 : « Finissent dans 7 jours » (lien du récapitulatif du matin), proposée dès qu'elle compte, en tête.
  assert.deepEqual(autresProposees({ horsRail: zero, finProche: 29 }, null)[0], { ...autresProposees({ horsRail: zero, finProche: 29 }, null)[0], code: "fin_proche", nombre: 29 });
  assert.equal(lireAutreListe("fin_proche"), "fin_proche");
});

test("gardé : prêt, ce qui manque, ou ce qui reste à faire, en clair ; le délai n'est pas répété quand il est dit à côté", () => {
  assert.deepEqual(etatGarde(ligne({ etape: "garde", aRelire: true }), JOUR), { texte: "Lettre prête à relire", ton: "pret" });
  assert.equal(etatGarde(ligne({ etape: "garde", lettre: { id: "d", sorte: "prise_de_contact", manques: { ...MANQUES, destinataire: true } } }), JOUR).texte, "Il manque à qui écrire");
  assert.equal(etatGarde(ligne({ etape: "garde", lettre: { id: "d", sorte: "offre", manques: { ...MANQUES, fiche: 2 } } }), JOUR).texte, "Il manque vos coordonnées");
  const offre = ligne({ etape: "garde", sorte: "appel_offres", blocage: "lettre_a_preparer", delaiOffreJour: "2026-11-20", delaiOffreHeure: "12:00" });
  assert.equal(etatGarde(offre, JOUR).texte, "Offre à préparer, à rendre le 20 novembre à 12 h");
  assert.equal(etatGarde(offre, JOUR, false).texte, "Offre à préparer");
  assert.equal(etatGarde({ ...offre, delaiOffreJour: "2026-11-16" }, JOUR).ton, "presse");
  assert.equal(etatGarde(ligne({ etape: "garde", blocage: "en_redaction" }), JOUR).texte, "La lettre se rédige");
});

test("délai très court : relatif jusqu'à après-demain, sinon le jour et le mois abrégé", () => {
  assert.equal(delaiTresCourt({ delaiOffreJour: "2026-11-16", delaiOffreHeure: "12:00" }, JOUR), "Demain 12 h");
  assert.equal(delaiTresCourt({ delaiOffreJour: "2026-12-08", delaiOffreHeure: "12:00" }, JOUR), "8 déc. 12 h");
  assert.equal(delaiTresCourt({ delaiOffreJour: "2026-12-02", delaiOffreHeure: "23:59" }, JOUR), "2 déc. 23 h 59");
  assert.equal(delaiTresCourt({ delaiOffreJour: null, delaiOffreHeure: null }, JOUR), null);
});

test("contacté : ce qui est parti et quand, la relance ; devis : son état", () => {
  const c = etatContacte(ligne({ etape: "contacte", envoiPar: "courrier", entreLe: "2026-11-12T09:00:00+00:00", architecte: "[Essai] Bureau", relance: "2026-12-01" }), JOUR);
  assert.equal(c.parti, "Lettre postée le 12 novembre à [Essai] Bureau");
  assert.deepEqual(c.relance, { texte: "Relancer le 1er décembre", ton: "neutre" });
  assert.deepEqual(etatContacte(ligne({ etape: "contacte", relanceAFaire: true }), JOUR).relance, { texte: "Relance à faire", ton: "presse" });
  const devis = (statut: "pret" | "a_completer" | "lu") => ligne({ etape: "devis", devis: { numero: "2026-001", statut, ht: 100, ttc: null, prixManquants: 2 } });
  assert.equal(etatDevis(devis("pret"), JOUR).texte, "Prêt à envoyer");
  assert.equal(etatDevis(devis("a_completer"), JOUR).texte, "Il manque 2 prix");
  // Lot 4 : une offre déposée attend la décision (jamais « Devis en cours »).
  assert.match(etatDevis({ ...devis("pret"), devis: null, sousEtat: "offre_deposee", entreLe: "2026-01-02T10:00:00Z" } as Parameters<typeof etatDevis>[0], JOUR).texte, /^Offre déposée le .+, en attente de la décision$/);
  assert.equal(etatDevis(devis("lu"), JOUR).texte, "Ouvert par le client");
  const ancien = ligne({ etape: "devis", devis: { numero: "2026-002", statut: "perdu", ht: 100, ttc: null, prixManquants: 0 } });
  assert.equal(etatDevis(ancien, JOUR).texte, "Perdu");
  assert.equal(etatDevis({ ...ancien, sousEtat: "devis_note" }, JOUR).texte, "Devis signalé comme envoyé");
  assert.match(etatDevis({ ...ancien, sousEtat: "offre_deposee" }, JOUR).texte, /^Offre déposée/);
  // Lot 8 : une offre gagnée, une lettre signée sans devis (sous_etat « gagne ») : jamais « Devis en cours » dans Signé.
  const gagne = (sorte: string) => ({ ...devis("pret"), etape: "signe", devis: null, sousEtat: "gagne", sorte, entreLe: "2026-01-02T10:00:00Z" }) as Parameters<typeof etatDevis>[0];
  assert.match(etatDevis(gagne("appel_offres"), JOUR).texte, /^Offre gagnée/);
  assert.match(etatDevis(gagne("enquete"), JOUR).texte, /^Signé/);
  assert.equal(etatDevis(gagne("enquete"), JOUR).ton, "pret");
});

test("page d'un chantier : la phrase d'état, son titre court et sa progression", () => {
  const ao = ligne({ sorte: "appel_offres", delaiOffreJour: "2026-11-16", delaiOffreHeure: "12:00" }, ["offres_a_decider", "nouveau"]);
  assert.equal(phraseEtat(ao, JOUR, "Chauffage"), "Appel d'offres, ferme demain à 12 h, pas encore décidé");
  assert.equal(phraseEtat(ligne({ finEnquete: "2026-11-20" }), JOUR, ""), "Mise à l'enquête, fin de l'enquête le 20 novembre, pas encore trié");
  assert.equal(phraseEtat(ligne({ etape: "garde", aRelire: true }), JOUR, "Charpente"), "Gardé pour Charpente, lettre prête à relire");
  assert.equal(phraseEtat(ligne({ etape: null, horsRail: "ecarte" }), JOUR, "", { decision: "ecarter", raison: "trop_loin", jusqua: null, permis: false }, () => "Trop loin"), "Écarté : trop loin");
  assert.equal(phraseEtat(ligne({ etape: null, horsRail: "plus_tard" }), JOUR, "", { decision: "plus_tard", raison: null, jusqua: null, permis: true }), "Mis à plus tard : revient à trier quand le permis est délivré");
  assert.equal(titreEtat(ligne({ etape: "garde" }), "Charpente"), "Gardé, Charpente");
  assert.equal(titreEtat(ligne(), "Charpente"), "Nouveau");
  assert.equal(titreEtat(ligne({ etape: null, horsRail: "mis_de_cote" }), ""), "Mis de côté");
  assert.deepEqual(progression(ligne({ etape: "contacte" })), { etape: 2, sautees: [] });
  assert.deepEqual(progression(ligne({ etape: null, horsRail: "ecarte" })), { etape: 0, arret: "Écarté", sautees: [] });
  assert.deepEqual(progression(ligne({ etape: null, horsRail: "perdu" })), { etape: 3, arret: "Perdu", sautees: [] });
});

test("page d'un chantier : un seul geste principal, celui de l'étape suivante", () => {
  const o = { lettre: "/l", devis: "/d", aPoster: null, preparer: null };
  assert.deepEqual(actionSuivante(ligne(), o), { sorte: "decider" });
  assert.deepEqual(actionSuivante(ligne({ etape: null, horsRail: "reserve" }), o), { sorte: "decider" });
  assert.deepEqual(actionSuivante(ligne({ etape: null, horsRail: "plus_tard" }), { ...o, reprise: true }), { sorte: "reprendre" });
  // Rien à défaire (pas de décision du Tri) ou quelque chose est parti : pas de geste du tout.
  assert.equal(actionSuivante(ligne({ etape: null, horsRail: "ecarte" }), o), null);
  assert.equal(actionSuivante(ligne({ etape: null, horsRail: "clos" }), o), null);
  assert.deepEqual(actionSuivante(ligne({ etape: "garde", aRelire: true }), o), { sorte: "ouvrir", libelle: "Relire la lettre", href: "/l", icone: "lettre" });
  const incomplete = ligne({ etape: "garde", sorte: "appel_offres", lettre: { id: "d", sorte: "offre", manques: { ...MANQUES, texte: 3 } } });
  assert.equal((actionSuivante(incomplete, o) as { libelle: string }).libelle, "Compléter l'offre");
  assert.deepEqual(actionSuivante(ligne({ etape: "garde", sorte: "appel_offres" }), { ...o, lettre: null, preparer: { companyId: "c1", href: "/o" } }), {
    sorte: "preparer",
    libelle: "Préparer l'offre",
    companyId: "c1",
    href: "/o",
  });
  assert.deepEqual(actionSuivante(ligne({ etape: "garde", sousEtat: "a_poster" }), { ...o, aPoster: "m1" }), { sorte: "poste", contactId: "m1" });
  // L'IA écrit la lettre (après « Garder ») : jamais « Préparer la lettre » pendant ce temps.
  assert.deepEqual(actionSuivante(ligne({ etape: "garde" }), { ...o, lettre: null, enRedaction: true }), { sorte: "redaction", libelle: "La lettre se rédige…" });
  // Une autre entreprise reste à préparer : son bouton passe d'abord.
  assert.equal(actionSuivante(ligne({ etape: "garde" }), { ...o, lettre: null, enRedaction: true, preparer: { companyId: "c2", href: "/o" } })?.sorte, "preparer");
  assert.equal((actionSuivante(ligne({ etape: "contacte", relanceAFaire: true }), o) as { libelle: string }).libelle, "Préparer la relance");
  assert.equal((actionSuivante(ligne({ etape: "devis" }), o) as { libelle: string }).libelle, "Ouvrir le devis");
});

test("lien d'un chantier : sa page, avec d'où l'on vient ; un devis sans chantier ouvre son devis", () => {
  assert.equal(lienChantier(ligne(), "chantiers:garde"), "/chantiers/p1?depuis=chantiers:garde");
  assert.equal(lienChantier(ligne({ projectId: null, quoteId: "q1", entreprises: ["c1"] })), "/chantiers/devis/q1");
});

test("la fiche conserve la liste, le type, la note et l'entreprise, sans transmettre les filtres à un devis indépendant", () => {
  const filtres = { type: "enquete", note: 4 } as const;
  assert.equal(lienChantier(ligne(), "chantiers:garde", "c1", filtres), "/chantiers/p1?depuis=chantiers:garde&type=enquete&note=4&entreprise=c1");
  assert.equal(lienChantier(ligne(), "chantiers:ecarte", null, filtres), "/chantiers/p1?depuis=chantiers:ecarte&type=enquete&note=4");
  assert.equal(lienChantier(ligne(), null, "toutes", { type: "appel_offres" }), "/chantiers/p1?type=appel_offres&entreprise=toutes");
  assert.equal(lienChantier(ligne({ projectId: null, quoteId: "q1" }), null, "c1", filtres), "/chantiers/devis/q1");
});

test("la suite de Gardé emporte la clé de cette colonne, le type, l'entreprise et la note pour le retour", () => {
  const selection = { type: "appel_offres", note: 4, entreprise: "c1" } as const;
  assert.equal(lienSuiteEtape("garde", selection, "abc+/=", 301), "/chantiers?etape=garde&type=appel_offres&note=4&entreprise=c1&apres=abc%2B%2F%3D&p=301");
  assert.equal(lienSuiteEtape("garde", selection, undefined, 301), null);
});

test("la promesse : le nombre d'une étape est le nombre de lignes montrées, pour toutes les entreprises et pour une seule", async () => {
  const { lirePage } = await import("./lecture");
  const { ecartsEtapes, rangerChantiers } = await import("./chantiers");
  // Deux lectures du rail (toutes, puis une entreprise) telles que chantiers_page les rend.
  const brute = (cle: string, etape: string) => ({ cle, project_id: cle, quote_id: null, etape, hors_rail: null, rang: 1, sous_etat: null, blocage: null, company_ids: [], sorte: "enquete", canton: null, commune: null, titre: null, architecte: null, client: null, echeance_type: null, echeance_on: null, echeance_at: null, inquiry_end: null, offer_deadline: null, questions_on: null, relance_on: null, sent_via: null, entre_le: null, trous: 0, prix_manquants: 0, liasse_regle: null, tri: null, a_rendre: false, a_relire: false, questions_a_envoyer: false, en_attente_infos: false, devis_a_envoyer: false, devis_a_completer: false, relance_a_faire: false, listes: [etape] });
  const zero = { offres_a_rendre: 0, offres_a_decider: 0, a_trier: 0, a_relire: 0, questions_a_envoyer: 0, questions_prochain_delai: null, en_attente_infos: 0, devis_a_envoyer: 0, devis_a_completer: 0, relances: 0, offres_gardees_a_rendre: 0, messages_clients: 0, messages_clients_depuis: null, en_bloc: 0, groupes: 0, groupes_detail: [], hors_rail: { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 0, hors_metier: 0, clos: 0, reserve: 0 } };
  const reponse = (lignes: ReturnType<typeof brute>[], etapes: Record<string, number>) => ({
    data: { jour: "2026-11-15", chiffres: { ...zero, etapes }, total: lignes.length, apres: 0, suite: false, lignes },
    error: null,
  });
  const client = (r: unknown) => ({ rpc: () => Promise.resolve(r) }) as never;
  const toutes = await lirePage(client(reponse([{ ...brute("a", "nouveau"), listes: ["offres_a_decider", "nouveau"] }, { ...brute("b", "nouveau"), listes: ["a_trier", "nouveau"] }, brute("c", "garde"), brute("d", "devis")], { nouveau: 2, garde: 1, contacte: 0, devis: 1, signe: 0 })));
  const une = await lirePage(client(reponse([{ ...brute("a", "nouveau"), listes: ["a_trier", "nouveau"] }, brute("c", "garde")], { nouveau: 1, garde: 1, contacte: 0, devis: 0, signe: 0 })), { entreprises: ["e1"] });
  for (const page of [toutes, une]) {
    assert.deepEqual(ecartsEtapes(page), []);
    // Le rangement réel de la page (celui que la liste et les colonnes montrent) : chaque étape a autant de lignes que son nombre,
    // et Nouveau se partage sans perte ni doublon entre « à décider » et « à trier ».
    const rangement = rangerChantiers(page);
    for (const e of ["nouveau", "garde", "contacte", "devis", "signe"] as const) assert.equal(rangement.parEtape[e].length, page.chiffres.etapes[e]);
    const { aDecider, aTrier } = rangement.nouveau;
    assert.equal(aDecider.length + aTrier.length, rangement.parEtape.nouveau.length);
    assert.equal(new Set([...aDecider, ...aTrier].map((l) => l.cle)).size, rangement.parEtape.nouveau.length);
  }
  // Un écart entre la base et l'écran se voit (et la page le signale).
  const fausse = await lirePage(client(reponse([brute("a", "nouveau")], { nouveau: 2, garde: 0, contacte: 0, devis: 0, signe: 0 })));
  assert.deepEqual(ecartsEtapes(fausse), [{ etape: "nouveau", nombre: 2, lignes: 1 }]);
});

test("anciens filtres de la liste des projets : menés à l'adresse de la liste, ?entreprise= gardé", async () => {
  const { adresseDepuisAncienFiltre, lienListe } = await import("./chantiers");
  assert.equal(adresseDepuisAncienFiltre({ etat: "gardes" }), "/chantiers?etape=garde");
  assert.equal(adresseDepuisAncienFiltre({ etat: "ecartes" }, "toutes"), "/chantiers?liste=ecarte&entreprise=toutes");
  assert.equal(adresseDepuisAncienFiltre({ etat: "gardes", etape: "devis" }), null, "l'adresse dit déjà l'étape");
  assert.equal(adresseDepuisAncienFiltre({}), null);
  assert.equal(lienListe({ liste: "clos" }, "e1", 100), "/chantiers?liste=clos&n=100&entreprise=e1");
});

test("progression : une étape franchie qui n'a pas eu lieu est sautée, jamais faite", () => {
  assert.deepEqual(progression(ligne({ etape: "devis" }), null, { garde: false, contacte: false }), { etape: 3, sautees: [1, 2] });
  assert.deepEqual(progression(ligne({ etape: "devis" }), null, { garde: true, contacte: false }), { etape: 3, sautees: [2] });
  assert.deepEqual(progression(ligne({ etape: "contacte" }), null, { garde: true, contacte: true }), { etape: 2, sautees: [] });
});

test("mis de côté : la phrase suit la décision enregistrée (écarté ou reporté)", () => {
  const l = ligne({ etape: null, horsRail: "mis_de_cote" });
  assert.equal(phraseEtat(l, JOUR, "", { decision: "ecarter", raison: "pas_notre_metier", jusqua: null, permis: false }), "Écarté avec d'autres chantiers : pas notre métier");
  assert.match(phraseEtat(l, JOUR, "", { decision: "plus_tard", raison: null, jusqua: null, permis: true }), /quand le permis sera délivré/);
});

test("gardé, forme courte des colonnes : deux lignes au plus", async () => {
  const { etatGarde, manquesCourt } = await import("./chantiers");
  assert.equal(manquesCourt({ destinataire: false, fiche: 2, texte: 6 }), "Manque : coordonnées, informations");
  assert.equal(manquesCourt({ destinataire: true, fiche: 0, texte: 1 }), "Manque : à qui écrire, informations");
  assert.equal(manquesCourt(null), null);
  const l = ligne({ etape: "garde", lettre: { id: "d", sorte: "prise_de_contact", manques: { destinataire: false, fiche: 1, texte: 6 } } });
  assert.equal(etatGarde(l, JOUR, true, true).texte, "Manque : coordonnées, informations");
  assert.equal(etatGarde(l, JOUR).texte, "Il manque vos coordonnées et des informations dans le texte");
});

test("nombre = liste, données sales : une ligne de Nouveau sans liste, une autre dans les deux ; chacune montrée une fois", async () => {
  const { rangerChantiers, ecartsEtapes } = await import("./chantiers");
  const sansListe = ligne({ cle: "p:a", etape: "nouveau" }, ["nouveau"]);
  const deuxListes = ligne({ cle: "p:b", etape: "nouveau" }, ["offres_a_decider", "a_trier", "nouveau"]);
  const normale = ligne({ cle: "p:c", etape: "nouveau" }, ["a_trier", "nouveau"]);
  const page = { suite: false, lignes: [sansListe, deuxListes, normale], chiffres: { etapes: { nouveau: 3, garde: 0, contacte: 0, devis: 0, signe: 0 } } };
  const { parEtape, nouveau } = rangerChantiers(page);
  assert.equal(parEtape.nouveau.length, 3);
  const montrees = [...nouveau.aDecider, ...nouveau.aTrier].map((l) => l.cle);
  assert.equal(montrees.length, 3, "rien de perdu, rien en double");
  assert.equal(new Set(montrees).size, 3);
  assert.deepEqual(nouveau.aDecider.map((l) => l.cle), ["p:b"]);
  assert.deepEqual(ecartsEtapes(page), []);
  // Une ligne en trop (nombre 2 pour 3 lignes) se voit.
  assert.deepEqual(ecartsEtapes({ ...page, chiffres: { etapes: { ...page.chiffres.etapes, nouveau: 2 } } }), [{ etape: "nouveau", nombre: 2, lignes: 3 }]);
});

test("gardé : une lettre imprimée pour la poste dit « à poster », jamais « il manque à qui écrire »", async () => {
  const { etatGarde } = await import("./chantiers");
  const l = ligne({ etape: "garde", sousEtat: "a_poster", lettre: { id: "m", sorte: "message_commun", manques: { destinataire: true, fiche: 0, texte: 0 } } });
  assert.deepEqual(etatGarde(l, JOUR, true, true), { texte: "Lettre imprimée, à poster", ton: "pret" });
});

test("ce qui manque : jamais de nombre, nulle part (la page et l'écran de la lettre ne peuvent pas se contredire) (G2)", async () => {
  const { actionGarde, manquesCourt } = await import("./chantiers");
  const { manquesEnClair, motBlocage } = await import("./aujourdhui");
  const textes: string[] = [];
  for (const destinataire of [false, true])
    for (const fiche of [0, 1, 11])
      for (const texte of [0, 1, 8]) {
        const manques = { destinataire, fiche, texte };
        textes.push(manquesEnClair(manques) ?? "", manquesCourt(manques) ?? "");
        const l = ligne({ etape: "garde", lettre: { id: "d", sorte: "prise_de_contact", manques } });
        textes.push(etatGarde(l, JOUR).texte, etatGarde(l, JOUR, true, true).texte, actionGarde(l, JOUR).texte);
      }
  for (const blocage of ["sans_destinataire", "infos_manquantes", "fiche_incomplete", "texte_vide"] as const) textes.push(motBlocage({ blocage, prixManquants: 0 }) ?? "");
  for (const t of textes) assert.doesNotMatch(t, /\d/, t);
});

test("gardé : l'échéance qui range la ligne est dite ; orange seulement quand elle presse ; l'action en ton neutre (G1, G3)", async () => {
  const { actionGarde, echeanceLigne } = await import("./chantiers");
  const avec = (type: "questions" | "offre" | "fin_enquete" | "relance", jour: string, extra: Partial<LigneChantier> = {}) =>
    ligne({ etape: "garde", echeance: { type, jour, instant: null }, ...extra });
  assert.deepEqual(echeanceLigne(avec("questions", "2026-11-18"), JOUR), { texte: "Questions d'ici mer. 18 nov.", presse: false });
  assert.deepEqual(echeanceLigne(avec("fin_enquete", "2026-11-25"), JOUR), { texte: "Fin d'enquête le mer. 25 nov.", presse: false });
  assert.deepEqual(echeanceLigne(avec("fin_enquete", "2026-11-16"), JOUR), { texte: "Fin d'enquête demain", presse: true });
  assert.equal(echeanceLigne(ligne(), JOUR), null, "sans échéance, rien n'est dit (ces lignes viennent à la fin)");
  const manques = { destinataire: false, fiche: 1, texte: 0 };
  const loin = avec("fin_enquete", "2026-11-25", { lettre: { id: "d", sorte: "prise_de_contact", manques } });
  assert.deepEqual(actionGarde(loin, JOUR), { texte: "Lettre à compléter", ton: "neutre" });
  const proche = avec("questions", "2026-11-16", { sorte: "appel_offres", lettre: { id: "d", sorte: "offre", manques } });
  assert.deepEqual(actionGarde(proche, JOUR), { texte: "Offre à compléter", ton: "presse" });
  assert.deepEqual(actionGarde(ligne({ etape: "garde", aRelire: true }), JOUR), { texte: "Lettre prête à relire", ton: "pret" });
  assert.deepEqual(actionGarde(ligne({ etape: "garde", blocage: "delai_passe" }), JOUR).ton, "presse");
  assert.deepEqual(actionGarde(ligne({ etape: "garde", lettre: { id: "d", sorte: "prise_de_contact", manques: { destinataire: true, fiche: 0, texte: 0 } } }), JOUR).texte, "Trouver à qui écrire");
});

test("gardés : une bannière par entreprise dont les coordonnées manquent ; « se débloquent » seulement si c'est tout ce qui manque (G1)", async () => {
  const { bannieresGarde } = await import("./chantiers");
  const l = (cle: string, c: string, m: { destinataire: boolean; fiche: number; texte: number } | null) =>
    ligne({ cle, etape: "garde", entreprises: [c], lettre: m ? { id: cle, sorte: "prise_de_contact", manques: m } : null });
  assert.deepEqual(
    bannieresGarde([
      l("a", "c1", { destinataire: false, fiche: 2, texte: 0 }),
      l("b", "c2", { destinataire: false, fiche: 1, texte: 3 }),
      l("c", "c1", { destinataire: false, fiche: 2, texte: 0 }),
      l("d", "c3", { destinataire: true, fiche: 0, texte: 0 }),
      l("e", "c3", null),
    ]),
    [
      { companyId: "c1", n: 2, offres: 0, debloque: true },
      { companyId: "c2", n: 1, offres: 0, debloque: false },
    ],
  );
});

test("bannière des coordonnées : l'entreprise de la lettre, jamais la première de la liste ; le mot juste (B3, B4)", async () => {
  const { bannieresGarde, besoinFiche } = await import("./chantiers");
  const m = { destinataire: false, fiche: 1, texte: 0 };
  // company_ids trié par identifiant : « c1 » vient en tête, mais la lettre (l'offre) est celle de c9.
  const multi = ligne({ cle: "a", etape: "garde", sorte: "appel_offres", entreprises: ["c1", "c9"], lettre: { id: "d9", sorte: "offre", manques: m } });
  assert.deepEqual(bannieresGarde([multi], { d9: "c9" }), [{ companyId: "c9", n: 1, offres: 1, debloque: true }]);
  assert.deepEqual(bannieresGarde([multi]), [], "entreprise de la lettre inconnue et plusieurs entreprises : on ne devine pas");
  assert.equal(besoinFiche(5, 5, false), "5 offres attendent vos coordonnées");
  assert.equal(besoinFiche(1, 0, true, "Menuiserie"), "1 lettre attend les coordonnées de Menuiserie, rien d'autre");
  assert.equal(besoinFiche(3, 1, false, "Uniform"), "3 lettres et offres attendent les coordonnées d'Uniform");
});

test("lettres et offres bloquées : la phrase relie le compte d'Aujourd'hui à celui de la bannière (B3)", async () => {
  const { detailBloquees } = await import("./aujourdhui");
  const avec = (sorte: "offre" | "prise_de_contact", destinataire: boolean, fiche: number, texte: number) =>
    ligne({ sorte: sorte === "offre" ? "appel_offres" : "enquete", lettre: { id: "x", sorte, manques: { destinataire, fiche, texte } } });
  assert.equal(
    detailBloquees([avec("offre", false, 1, 0), avec("offre", false, 2, 3), avec("prise_de_contact", true, 0, 0)]),
    "Dont 2 offres qui attendent vos coordonnées ; il manque aussi à qui écrire ou des informations.",
  );
  assert.equal(detailBloquees([avec("offre", false, 1, 0)]), "Dont 1 offre qui attend vos coordonnées.");
  assert.equal(detailBloquees([avec("prise_de_contact", true, 0, 2)]), "Il manque à qui écrire ou des informations.");
});

test("devis : une seule forme, le lieu, puis « devis n° », puis le client (B2)", async () => {
  const { nomDevis, phraseEtat } = await import("./chantiers");
  const devis = { numero: "2026-001", statut: "brouillon", ht: 136.8, ttc: null, prixManquants: 1 } as unknown as LigneChantier["devis"];
  const l = ligne({ etape: "devis", sorte: "devis_plans", commune: "[Essai] Lieu", client: "[Essai] Client", devis });
  // « n° 2026-001 » insécable : espace insécable après « n° », tiret entouré de liants invisibles.
  const visible = (t: string) => t.replace(/\u00a0/g, " ").replace(/\u2060/g, "");
  assert.deepEqual(nomDevis(l), { lieu: "[Essai] Lieu", numero: "devis n°\u00a02026\u2060-\u2060001", client: "[Essai] Client", suite: "devis n°\u00a02026\u2060-\u2060001, [Essai] Client" });
  const { lignesDevis } = await import("./chantiers");
  assert.deepEqual(lignesDevis(l).map(visible), ["Devis n° 2026-001", "[Essai] Client"], "le numéro, puis le client sur sa ligne (C2)");
  assert.equal(visible(nomDevis({ ...l, commune: null }).suite), "devis n° 2026-001");
  assert.equal(nomDevis({ ...l, commune: null }).lieu, "[Essai] Client");
  assert.match(visible(phraseEtat(l, JOUR, "")), /^Devis n° 2026-001, \[Essai\] Client : /);
});

test("écritures propres : commune sans canton recopié, adresse sans commune répétée, téléphones lisibles, devis lieu puis client (M6)", async () => {
  const { adresseEtLieu, communePropre, nomLigne, telephoneLisible, texteSigneVide } = await import("./chantiers");
  const { communeLue } = await import("./rail");
  assert.equal(communePropre("Morrens (VD)"), "Morrens");
  assert.equal(communePropre("  Genève  "), "Genève");
  assert.equal(communePropre(" "), null);
  assert.equal(communeLue("Le  Mont-sur-Lausanne (vd)"), "Le Mont-sur-Lausanne");
  assert.equal(adresseEtLieu("Route de Bourguillon 4 , 1723 Marly", "Marly", "FR"), "Route de Bourguillon 4, 1723 Marly, FR");
  assert.equal(adresseEtLieu("Chemin des Essais 1", "Morrens (VD)", "VD"), "Chemin des Essais 1, Morrens, VD");
  assert.equal(adresseEtLieu(null, "Genève", "GE"), "Genève, GE");
  assert.equal(adresseEtLieu(null, null, null), null);
  assert.equal(telephoneLisible("+41223627948"), "+41 22 362 79 48");
  assert.equal(telephoneLisible("0041 22 362 79 48"), "+41 22 362 79 48");
  assert.equal(telephoneLisible("022/362.79.48"), "022 362 79 48");
  assert.equal(telephoneLisible(" +33 1 23 45 67 89 "), "+33 1 23 45 67 89", "un numéro étranger reste tel quel");
  const devis = ligne({ sorte: "devis_plans", commune: "[Essai] Lieu", client: "[Essai] Client" });
  assert.equal(nomLigne(devis), "[Essai] Lieu", "le lieu d'abord");
  assert.equal(nomLigne({ ...devis, commune: null }), "[Essai] Client");
  assert.equal(texteSigneVide([devis]), "Le plus proche : le devis de [Essai] Lieu, [Essai] Client.");
  assert.equal(texteSigneVide([]), "Un devis accepté fait passer son chantier à Signé.", "sans devis : le texte vide de Signé");
});

test("contacté : pour un appel d'offres, ce qui est parti, ce sont les questions (jamais « Lettre envoyée »)", () => {
  const ao = ligne({ etape: "contacte", sorte: "appel_offres", envoiPar: "app", entreLe: "2026-11-15T08:00:00Z" });
  assert.match(etatContacte(ao, JOUR).parti, /^Questions envoyées par e-mail/);
  assert.match(etatContacte({ ...ao, envoiPar: null }, JOUR).parti, /^Questions envoyées/);
  assert.match(etatContacte({ ...ao, sorte: "enquete" }, JOUR).parti, /^Lettre envoyée par e-mail/);
});

test("gardé à plusieurs entreprises : « prête à relire » seulement si la lettre de la ligne ne manque de rien (B7)", async () => {
  const { actionGarde, pretARelire } = await import("./chantiers");
  const manque = ligne({ etape: "garde", aRelire: true, sorte: "appel_offres", lettre: { id: "d", sorte: "offre", manques: { destinataire: false, fiche: 1, texte: 0 } } });
  assert.equal(pretARelire(manque), false);
  assert.equal(actionGarde(manque, JOUR).texte, "Offre à compléter");
  assert.equal(etatGarde(manque, JOUR).texte.startsWith("Il manque"), true);
  const prete = { ...manque, lettre: { id: "d", sorte: "offre" as const, manques: { destinataire: false, fiche: 0, texte: 0 } } };
  assert.equal(actionGarde(prete, JOUR).texte, "Offre prête à relire");
});

test("adresse et lieu : la commune n'est retirée que si l'adresse la dit en entier, à la fin ou après un code postal (B9)", async () => {
  const { adresseEtLieu } = await import("./chantiers");
  assert.equal(adresseEtLieu("Jaunpassstrasse 26", "Jaun", "FR"), "Jaunpassstrasse 26, Jaun, FR");
  assert.equal(adresseEtLieu("Chemin de Marly 3", "Marly", "FR"), "Chemin de Marly 3, Marly, FR");
  assert.equal(adresseEtLieu("Route de Bourguillon 4, 1723 Marly", "Marly", "FR"), "Route de Bourguillon 4, 1723 Marly, FR");
  assert.equal(adresseEtLieu("1723 Marly, Route de Bourguillon 4", "Marly", "FR"), "1723 Marly, Route de Bourguillon 4, FR");
  assert.equal(adresseEtLieu("Rue du Centre 1, Chavannes-près-Renens", "Renens", "VD"), "Rue du Centre 1, Chavannes-près-Renens, Renens, VD");
  assert.equal(adresseEtLieu("route de la Maladière 38, Chavannes-près-Renens", "Chavannes-près-Renens", "VD"), "Route de la Maladière 38, Chavannes-près-Renens, VD");
});

test("page d'un chantier : le délai déjà en pastille n'est pas répété dans la phrase d'état (B4)", async () => {
  const { phraseEtat } = await import("./chantiers");
  const ao = ligne({ sorte: "appel_offres", delaiOffreJour: "2026-11-16", delaiOffreHeure: "12:00" });
  assert.match(phraseEtat(ao, JOUR, ""), /ferme demain à 12/);
  assert.equal(phraseEtat(ao, JOUR, "", null, () => null, true), "Appel d'offres, pas encore décidé");
});

test("lettre par la poste : « Mettre au courrier à poster », puis « À poster » ; jamais « Relire » ni « Envoyer »", async () => {
  const { actionGarde, lettreParLaPoste } = await import("./chantiers");
  const b = (statut: string, canal: "courrier" | "email" | null = "courrier") => ({ id: "d1", entreprise: "c1", statut, canal, envoiEnCours: false, envoyeLe: null });
  const garde = (statut: string, plus: Partial<LigneChantier> = {}) =>
    ligne({ etape: "garde", aRelire: true, lettre: { id: "d1", sorte: "prise_de_contact", manques: MANQUES }, brouillons: [b(statut)], ...plus });
  const o = { lettre: "/l", devis: null, aPoster: null, preparer: null };
  assert.equal(lettreParLaPoste(garde("brouillon")), "a_mettre");
  assert.equal(actionGarde(garde("brouillon"), "2026-11-16").texte, "Mettre au courrier à poster");
  assert.deepEqual(actionSuivante(garde("brouillon"), o), { sorte: "ouvrir", libelle: "Mettre au courrier à poster", href: "/l", icone: "lettre" });
  assert.equal(etatGarde(garde("pret"), "2026-11-16").texte, "À poster");
  assert.deepEqual(actionSuivante(garde("pret"), o), { sorte: "ouvrir", libelle: "Voir les lettres à imprimer", href: "/lettres-a-imprimer", icone: "lettre" });
  // Il lui manque l'adresse : les mots d'avant (« Trouver à qui écrire »), pas « Mettre au courrier ».
  assert.equal(lettreParLaPoste(garde("brouillon", { lettre: { id: "d1", sorte: "prise_de_contact", manques: { ...MANQUES, destinataire: true } } })), null);
  // Par e-mail : comme avant.
  assert.equal(lettreParLaPoste(ligne({ etape: "garde", lettre: { id: "d1", sorte: "prise_de_contact", manques: MANQUES }, brouillons: [b("pret", "email")] })), null);
  assert.equal((actionSuivante(ligne({ etape: "garde", aRelire: true, lettre: { id: "d1", sorte: "prise_de_contact", manques: MANQUES }, brouillons: [b("pret", "email")] }), o) as { libelle: string }).libelle, "Relire la lettre");
});

test("page d'un chantier : encore dans Nouveau alors qu'une entreprise a décidé, la phrase dit que c'est pour les autres", async () => {
  const { phraseEtat } = await import("./chantiers");
  const l = ligne({ etape: "nouveau", sorte: "enquete" });
  assert.match(phraseEtat(l, "2026-11-16", "", null), /pas encore trié$/);
  assert.match(phraseEtat(l, "2026-11-16", "", { decision: "ecarter", raison: null, jusqua: null, permis: false }), /pas encore trié pour les autres entreprises$/);
});

test("étape 8 : « Personne n'a répondu » se dit « À rappeler le <jour date> », jamais « à relire »", async () => {
  const { texteARappeler } = await import("./chantiers");
  assert.deepEqual(texteARappeler({ relance: "2026-11-17" }, "2026-11-16"), { texte: "À rappeler le mardi 17 novembre", ton: "neutre" });
  assert.deepEqual(texteARappeler({ relance: "2026-11-20" }, "2026-11-16"), { texte: "À rappeler le vendredi 20 novembre", ton: "neutre" });
  assert.deepEqual(texteARappeler({ relance: "2026-11-16" }, "2026-11-16"), { texte: "À rappeler le lundi 16 novembre", ton: "presse" });
  assert.deepEqual(texteARappeler({ relance: null }, "2026-11-16"), { texte: "À rappeler", ton: "neutre" });
});

// Migration 20261117510000 : les mêmes mots que la page du devis (lectureDuDevis), neutre en cours, bloquant en échec.
test("état du devis : les plans se préparent (neutre), leur préparation a échoué (bloquant)", () => {
  const devis = (statut: "preparation" | "erreur_preparation") => ligne({ etape: "devis", devis: { numero: "2026-001", statut, ht: null, ttc: null, prixManquants: 0 } });
  assert.deepEqual(etatDevis(devis("preparation"), JOUR), { texte: "Les plans se préparent", ton: "neutre" });
  assert.deepEqual(etatDevis(devis("erreur_preparation"), JOUR), { texte: "La préparation des plans a échoué", ton: "bloque" });
  // Sans devis lu (le sous-état seul), les mêmes mots.
  assert.deepEqual(etatDevis(ligne({ etape: "devis", sousEtat: "preparation" }), JOUR), { texte: "Les plans se préparent", ton: "neutre" });
  assert.deepEqual(etatDevis(ligne({ etape: "devis", sousEtat: "erreur_preparation" }), JOUR), { texte: "La préparation des plans a échoué", ton: "bloque" });
});

test("G6 : après « Garder », le bouton du bas dit l'état de la lettre (en rédaction, en panne), jamais « Préparer » pour ce qui se prépare", async () => {
  const { etatRedactions } = await import("@/app/(app)/(plein-ecran)/chantiers/[id]/redactions");
  const o = { lettre: null, devis: null, aPoster: null };
  const maintenant = Date.parse("2026-11-18T09:00:10Z");
  const tache = (status: string) => ({ payload: { projectId: "p1", companyId: "c1", nouveau: true }, status, created_at: "2026-11-18T09:00:00Z", started_at: null });
  // Pendant les dix secondes d'« Annuler », la rédaction est en file : elle compte comme en cours.
  const enFile = etatRedactions([tache("queued")], maintenant);
  assert.ok(enFile.enCours.has("c1"));
  assert.deepEqual(actionSuivante(ligne({ etape: "garde" }), { ...o, preparer: null, enRedaction: true }), { sorte: "redaction", libelle: "La lettre se rédige…" });
  // Une panne (la tâche en erreur) : le même geste, dit « Réessayer » ; l'avis de la barre dit que la rédaction n'a pas abouti.
  const panne = etatRedactions([tache("error")], maintenant);
  assert.ok(panne.echouees.has("c1") && !panne.enCours.has("c1"));
  assert.deepEqual(actionSuivante(ligne({ etape: "garde" }), { ...o, preparer: { companyId: "c1", href: "/l" }, redactionEchouee: true }), {
    sorte: "preparer",
    libelle: "Réessayer la lettre",
    companyId: "c1",
    href: "/l",
  });
  const libelle = (a: ReturnType<typeof actionSuivante>) => (a && "libelle" in a ? a.libelle : null);
  assert.equal(libelle(actionSuivante(ligne({ etape: "garde", sorte: "appel_offres" }), { ...o, preparer: { companyId: "c1", href: "/o" }, redactionEchouee: true })), "Réessayer l'offre");
  // Rien de lancé, rien d'échoué : « Préparer la lettre », comme avant.
  assert.equal(libelle(actionSuivante(ligne({ etape: "garde" }), { ...o, preparer: { companyId: "c1", href: "/l" } })), "Préparer la lettre");
});

test("G6 : le message d'un « Garder » dont la rédaction n'a pas démarré ne nomme pas un bouton que la page ne montre pas", async () => {
  const { texteSuiteGarde } = await import("@/app/(app)/_decisions/suite-garde");
  assert.equal(texteSuiteGarde("echec"), "La rédaction de la lettre n'a pas pu démarrer : réessayez depuis la page du chantier.");
  assert.equal(texteSuiteGarde("en_partie"), "Une lettre se rédige, mais une autre n'a pas pu démarrer : réessayez depuis la page du chantier.");
  for (const s of ["echec", "en_partie"] as const) assert.doesNotMatch(texteSuiteGarde(s)!, /Préparer la lettre/);
});
