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
  lireAutreListe,
  lireEtape,
  phraseEtat,
  progression,
  titreEtat,
} from "./chantiers";
import type { HorsRail, LigneChantier, Liste } from "./rail";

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
    lettre: null,
    entreprisesChantier: [],
    pertinenceMax: null,
    messageClient: null,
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

test("autres listes : plus tard, mis de côté et écartés toujours proposés ; les autres seulement quand elles comptent", () => {
  const zero = { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 80, hors_metier: 0, clos: 3, reserve: 0 } satisfies Record<HorsRail, number>;
  assert.deepEqual(
    autresProposees(zero, null).map((l) => [l.code, l.nombre]),
    [
      ["plus_tard", 0],
      ["mis_de_cote", 0],
      ["ecarte", 0],
      ["clos", 3],
    ],
  );
  // La liste ouverte reste proposée, même vide.
  assert.ok(autresProposees(zero, "perdu").some((l) => l.code === "perdu"));
});

test("gardé : prêt, ce qui manque, ou ce qui reste à faire, en clair ; le délai n'est pas répété quand il est dit à côté", () => {
  assert.deepEqual(etatGarde(ligne({ etape: "garde", aRelire: true }), JOUR), { texte: "Lettre prête à relire", ton: "pret" });
  assert.equal(etatGarde(ligne({ etape: "garde", lettre: { id: "d", sorte: "prise_de_contact", manques: { ...MANQUES, destinataire: true } } }), JOUR).texte, "Il manque à qui écrire");
  assert.equal(etatGarde(ligne({ etape: "garde", lettre: { id: "d", sorte: "offre", manques: { ...MANQUES, fiche: 2 } } }), JOUR).texte, "Il manque vos coordonnées");
  const offre = ligne({ etape: "garde", sorte: "appel_offres", blocage: "lettre_a_preparer", delaiOffreJour: "2026-11-20", delaiOffreHeure: "12:00" });
  assert.equal(etatGarde(offre, JOUR).texte, "Offre à préparer, à rendre le 20 novembre à 12 h 00");
  assert.equal(etatGarde(offre, JOUR, false).texte, "Offre à préparer");
  assert.equal(etatGarde({ ...offre, delaiOffreJour: "2026-11-16" }, JOUR).ton, "presse");
  assert.equal(etatGarde(ligne({ etape: "garde", blocage: "en_redaction" }), JOUR).texte, "Lettre en rédaction");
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
  assert.equal(etatDevis(devis("pret"), JOUR).texte, "Prêt, pas envoyé");
  assert.equal(etatDevis(devis("a_completer"), JOUR).texte, "2 prix à compléter");
  assert.equal(etatDevis(devis("lu"), JOUR).texte, "Lu par le client");
});

test("page d'un chantier : la phrase d'état, son titre court et sa progression", () => {
  const ao = ligne({ sorte: "appel_offres", delaiOffreJour: "2026-11-16", delaiOffreHeure: "12:00" }, ["offres_a_decider", "nouveau"]);
  assert.equal(phraseEtat(ao, JOUR, "Chauffage"), "Appel d'offres, ferme demain à 12 h 00, pas encore décidé");
  assert.equal(phraseEtat(ligne({ finEnquete: "2026-11-20" }), JOUR, ""), "Mise à l'enquête, fin de l'enquête le 20 novembre, pas encore trié");
  assert.equal(phraseEtat(ligne({ etape: "garde", aRelire: true }), JOUR, "Charpente"), "Gardé pour Charpente, lettre prête à relire");
  assert.equal(phraseEtat(ligne({ etape: null, horsRail: "ecarte" }), JOUR, "", { decision: "ecarter", raison: "trop_loin", jusqua: null, permis: false }, () => "Trop loin"), "Écarté : trop loin");
  assert.equal(phraseEtat(ligne({ etape: null, horsRail: "plus_tard" }), JOUR, "", { decision: "plus_tard", raison: null, jusqua: null, permis: true }), "Mis à plus tard : revient à trier quand le permis est délivré");
  assert.equal(titreEtat(ligne({ etape: "garde" }), "Charpente"), "Gardé, Charpente");
  assert.equal(titreEtat(ligne(), "Charpente"), "Nouveau");
  assert.equal(titreEtat(ligne({ etape: null, horsRail: "mis_de_cote" }), ""), "Mis de côté");
  assert.deepEqual(progression(ligne({ etape: "contacte" })), { etape: 2 });
  assert.deepEqual(progression(ligne({ etape: null, horsRail: "ecarte" })), { etape: 0, arret: "Écarté" });
  assert.deepEqual(progression(ligne({ etape: null, horsRail: "perdu" })), { etape: 3, arret: "Perdu" });
});

test("page d'un chantier : un seul geste principal, celui de l'étape suivante", () => {
  const o = { lettre: "/l", devis: "/d", aPoster: null, preparer: null };
  assert.deepEqual(actionSuivante(ligne(), o), { sorte: "decider" });
  assert.deepEqual(actionSuivante(ligne({ etape: null, horsRail: "reserve" }), o), { sorte: "decider" });
  assert.deepEqual(actionSuivante(ligne({ etape: null, horsRail: "plus_tard" }), o), { sorte: "reprendre" });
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
  assert.equal((actionSuivante(ligne({ etape: "contacte", relanceAFaire: true }), o) as { libelle: string }).libelle, "Préparer la relance");
  assert.equal((actionSuivante(ligne({ etape: "devis" }), o) as { libelle: string }).libelle, "Ouvrir le devis");
});

test("lien d'un chantier : sa page, avec d'où l'on vient ; un devis sans chantier ouvre son devis", () => {
  assert.equal(lienChantier(ligne(), "chantiers:garde"), "/chantiers/p1?depuis=chantiers:garde");
  assert.equal(lienChantier(ligne({ projectId: null, quoteId: "q1", entreprises: ["c1"] })), "/entreprises/c1/devis/q1");
});
