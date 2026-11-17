import assert from "node:assert/strict";
import { test } from "node:test";
import { ETAPES, GROUPES, HORS_RAIL, LISTES, NON_COCHEES, appartient, decidableEnBloc, libelleBlocage, lireChiffres, lireLigne, lireLignes, type LigneBrute } from "./rail";

const BRUTE: LigneBrute = {
  cle: "p:00000000-0000-4000-8000-000000000001",
  project_id: "00000000-0000-4000-8000-000000000001",
  quote_id: null,
  etape: "garde",
  hors_rail: null,
  rang: 2,
  sous_etat: "a_completer",
  blocage: "infos_manquantes",
  company_ids: ["00000000-0000-4000-8000-0000000000e1"],
  sorte: "enquete",
  canton: "VD",
  commune: "[Essai] Commune",
  titre: "[Essai] Construction d'une villa",
  architecte: "[Essai] Bureau",
  client: null,
  echeance_type: "fin_enquete",
  echeance_on: "2026-11-26",
  echeance_at: null,
  inquiry_end: "2026-11-26",
  offer_deadline: null,
  questions_on: null,
  relance_on: null,
  sent_via: null,
  entre_le: "2026-11-10T08:00:00+00:00",
  trous: 3,
  prix_manquants: 0,
  liasse_regle: null,
  tri: null,
  a_rendre: false,
  a_relire: false,
  questions_a_envoyer: false,
  en_attente_infos: true,
  devis_a_envoyer: false,
  devis_a_completer: false,
  relance_a_faire: false,
  listes: ["en_attente_infos", "garde"],
};

const CHIFFRES = {
  offres_a_rendre: 4,
  offres_a_decider: 4,
  a_trier: 68,
  a_relire: 0,
  questions_a_envoyer: 1,
  questions_prochain_delai: "2026-11-17",
  en_attente_infos: 9,
  devis_a_envoyer: 0,
  devis_a_completer: 1,
  relances: 0,
  offres_gardees_a_rendre: 0,
  messages_clients: 0,
  messages_clients_depuis: null,
  en_bloc: 82,
  groupes: 2,
  groupes_detail: [
    { groupe: "autre_metier", n: 2, prochaine_echeance: "2026-11-16" },
    { groupe: "sans_contact", n: 80, prochaine_echeance: "2026-11-15" },
  ],
  etapes: { nouveau: 72, garde: 9, contacte: 0, devis: 1, signe: 0 },
  hors_rail: { perdu: 0, delai_passe: 1, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 82, hors_metier: 0, clos: 175, reserve: 815 },
};

test("les cinq étapes, dans l'ordre du rail", () => {
  assert.deepEqual(ETAPES.map((e) => e.libelle), ["Nouveau", "Gardé", "Contacté", "Devis", "Signé"]);
  assert.deepEqual(ETAPES.map((e) => e.rang), [1, 2, 3, 4, 5]);
});

test("libellés visibles : aucun ancien mot (liasse, trou, visa, réserve)", () => {
  const visibles = [...Object.values(HORS_RAIL), ...Object.values(GROUPES), ...ETAPES.flatMap((e) => [e.libelle, e.pluriel])];
  for (const l of visibles) assert.doesNotMatch(l, /liasse|trou|visa|réserve|du jour/i, l);
  assert.equal(HORS_RAIL.reserve, "Pas encore à trier");
});

test("lireLigne : noms en français, nuls gardés, échéance groupée, listes", () => {
  const l = lireLigne(BRUTE);
  assert.equal(l.etape, "garde");
  assert.equal(l.horsRail, null);
  assert.equal(l.blocage, "infos_manquantes");
  assert.deepEqual(l.echeance, { type: "fin_enquete", jour: "2026-11-26", instant: null });
  assert.equal(l.enAttenteInfos, true);
  assert.equal(l.aCompleter, 3);
  assert.deepEqual(l.listes, ["en_attente_infos", "garde"]);
  assert.ok(appartient(l, "garde") && appartient(l, "en_attente_infos") && !appartient(l, "a_relire"));
});

test("lireLigne : hors du rail, sans échéance ni entreprise", () => {
  const l = lireLigne({
    ...BRUTE, etape: null, hors_rail: "en_bloc", rang: 0, blocage: null, echeance_type: null, echeance_on: null, company_ids: null,
    liasse_regle: "sans_contact", listes: ["en_bloc"],
  });
  assert.equal(l.horsRail, "en_bloc");
  assert.equal(l.groupe, "sans_contact");
  assert.equal(l.echeance, null);
  assert.deepEqual(l.entreprises, []);
});

test("lireLigne : une étape inconnue ou une ligne sans état lève une erreur ; un code de détail inconnu est neutre", () => {
  assert.throws(() => lireLigne({ ...BRUTE, etape: "termine" }), /étape inconnu/);
  // Un mot que ce module ne connaît pas encore ne fait plus tomber la ligne (ni la page) : il est neutre et journalisé.
  assert.equal(lireLigne({ ...BRUTE, blocage: "autre" }).blocage, null);
  assert.equal(lireLigne({ ...BRUTE, tri: "en_bloc" }).tri, null);
  assert.deepEqual(lireLigne({ ...BRUTE, listes: ["inconnue", "devis_a_envoyer"] }).listes, ["devis_a_envoyer"]);
  assert.throws(() => lireLigne({ ...BRUTE, etape: null }), /étape ou un état/);
  assert.throws(() => lireLigne({ ...BRUTE, hors_rail: "perdu" }), /étape ou un état/);
  assert.throws(() => lireLigne({ ...BRUTE, etape: null, hors_rail: "toString" }), /hors du rail inconnu/);
});

test("lireChiffres : toutes les clés, en entiers, groupes et délai de questions", () => {
  const c = lireChiffres(CHIFFRES);
  assert.equal(c.aTrier, 68);
  assert.equal(c.etapes.nouveau, c.offresADecider + c.aTrier, "Nouveau = offres + à trier");
  assert.equal(c.enBloc, c.horsRail.en_bloc);
  assert.deepEqual(c.groupes[0], { groupe: "autre_metier", n: 2, prochaineEcheance: "2026-11-16" });
  assert.equal(c.questionsProchainDelai, "2026-11-17");
  assert.equal(lireChiffres({ ...CHIFFRES, questions_prochain_delai: null }).questionsProchainDelai, null);
});

test("lireChiffres : une clé absente ou abîmée lève une erreur", () => {
  const sans: Record<string, unknown> = { ...CHIFFRES };
  delete sans.a_trier;
  assert.throws(() => lireChiffres(sans), /a_trier manquant/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, relances: -1 }), /relances manquant/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, etapes: { ...CHIFFRES.etapes, signe: "0" } }), /etapes.signe manquant/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, hors_rail: { ...CHIFFRES.hors_rail, delai_passe: undefined } }), /delai_passe manquant/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, groupes_detail: undefined }), /groupes_detail manquant/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, questions_prochain_delai: "demain" }), /abîmé/);
  assert.throws(() => lireChiffres(null), /manquant/);
});

test("les listes : une par nombre, chaque étape et chaque état hors du rail", () => {
  for (const k of ["offres_a_rendre", "offres_a_decider", "a_trier", "a_relire", "questions_a_envoyer", "en_attente_infos", "devis_a_envoyer", "devis_a_completer", "relances"]) {
    assert.ok((LISTES as readonly string[]).includes(k), k);
    assert.ok(k in CHIFFRES, `nombre de ${k}`);
  }
  for (const e of ETAPES) assert.ok((LISTES as readonly string[]).includes(e.code));
  for (const h of Object.keys(HORS_RAIL)) assert.ok((LISTES as readonly string[]).includes(h));
});

test("libelleBlocage : le nombre d'informations ou de prix manquants", () => {
  assert.equal(libelleBlocage({ blocage: "infos_manquantes", aCompleter: 3, prixManquants: 0 }), "Informations manquantes (3)");
  assert.equal(libelleBlocage({ blocage: "prix_manquant", aCompleter: 0, prixManquants: 1 }), "Prix manquant (1)");
  assert.equal(libelleBlocage({ blocage: "sans_destinataire", aCompleter: 2, prixManquants: 0 }), "Destinataire à trouver");
  assert.equal(libelleBlocage({ blocage: null, aCompleter: 0, prixManquants: 0 }), null);
});

test("décision en bloc : seulement les groupes du Tri, jamais un lot d'une autre entreprise", () => {
  const groupe = lireLigne({ ...BRUTE, etape: null, hors_rail: "en_bloc", rang: 0, blocage: null, liasse_regle: "autre_metier", listes: ["en_bloc"] });
  const autre = lireLigne({ ...BRUTE, etape: null, hors_rail: "hors_metier", rang: 0, blocage: null, sous_etat: "hors_metier", listes: ["hors_metier"] });
  assert.equal(decidableEnBloc(groupe), true);
  assert.equal(decidableEnBloc(autre), false);
  assert.equal(decidableEnBloc(lireLigne(BRUTE)), false);
  assert.equal(HORS_RAIL.hors_metier, "Lot d'une autre entreprise");
  assert.throws(() => lireChiffres({ ...CHIFFRES, hors_rail: { ...CHIFFRES.hors_rail, hors_metier: undefined } }), /hors_metier manquant/);
});

test("lot 1c : délai d'offre en jour et heure, titre court, lots, devis, lettre et entreprises du chantier", () => {
  const l = lireLigne({
    ...BRUTE,
    sorte: "appel_offres",
    offer_deadline: "2026-12-08T10:00:00+00:00",
    offre_gardee: true,
    delai_offre_jour: "2026-12-08",
    delai_offre_heure: "11:00",
    prochain_delai: "questions",
    titre_court: "[Essai] Travaux de ventilation",
    lots: ["244 Installations de ventilation"],
    taille: "grand",
    logements: 53,
    quote_id: "00000000-0000-4000-8000-0000000001b1",
    devis_numero: "2026-001",
    devis_statut: "a_completer",
    devis_ht: "136.80",
    devis_ttc: null,
    devis_prix_manquants: 1,
    lettre_id: "00000000-0000-4000-8000-0000000001d1",
    lettre_sorte: "prise_de_contact",
    manque_destinataire: true,
    manque_fiche: 0,
    manque_texte: 2,
    entreprises_chantier: [
      { id: "e", score: 3, pertinence: "tres_pertinent", active: true, cochee: true, non_cochee: null, objet: false },
      { id: "g", score: null, pertinence: null, active: false, cochee: false, non_cochee: "inactive", objet: true },
    ],
    pertinence_max: 3,
  });
  assert.equal(l.delaiOffre, "2026-12-08T10:00:00+00:00", "l'heure complète reste un instant");
  assert.equal(l.delaiOffreJour, "2026-12-08");
  assert.equal(l.delaiOffreHeure, "11:00");
  assert.equal(l.prochainDelai, "questions");
  assert.equal(l.offreGardee, true);
  assert.equal(l.titreCourt, "[Essai] Travaux de ventilation");
  assert.deepEqual(l.lots, ["244 Installations de ventilation"]);
  assert.equal(l.taille, "grand");
  assert.equal(l.logements, 53);
  assert.deepEqual(l.devis, { numero: "2026-001", statut: "a_completer", ht: 136.8, ttc: null, prixManquants: 1 });
  assert.deepEqual(l.lettre, { id: "00000000-0000-4000-8000-0000000001d1", sorte: "prise_de_contact", manques: { destinataire: true, fiche: 0, texte: 2 } });
  assert.equal(l.entreprisesChantier.length, 2);
  assert.equal(l.entreprisesChantier[0].pertinence, "tres_pertinent");
  assert.equal(l.entreprisesChantier[1].cochee, false);
  assert.equal(l.pertinenceMax, 3);
});

test("lot 1c : une ligne sans ces champs (lecture du rail seul) reste lisible ; un champ abîmé lève une erreur", () => {
  const l = lireLigne(BRUTE);
  assert.equal(l.devis, null);
  assert.equal(l.lettre, null);
  assert.deepEqual(l.entreprisesChantier, []);
  assert.deepEqual(l.lots, []);
  assert.equal(l.offreGardee, false);
  assert.equal(lireLigne({ ...BRUTE, prochain_delai: "demain" }).prochainDelai, null);
  assert.throws(() => lireLigne({ ...BRUTE, entreprises_chantier: [{ id: 1 }] }), /entreprise concernée abîmée/);
  assert.throws(() => lireLigne({ ...BRUTE, devis_numero: "2026-001", devis_statut: "pret", devis_ht: "abc" }), /montant abîmé/);
});

test("lot 1c : offres à décider et offres gardées, deux nombres dont la somme est offres à rendre", () => {
  const c = lireChiffres({ ...CHIFFRES, offres_a_rendre: 5, offres_a_decider: 4, offres_gardees_a_rendre: 1 });
  assert.equal(c.offresADecider + c.offresGardeesARendre, c.offresARendre);
  assert.ok((LISTES as readonly string[]).includes("offres_gardees_a_rendre"));
});

test("suite du lot 1c : raison de non-cochage, messages de clients, minuit", () => {
  const l = lireLigne({
    ...BRUTE,
    sorte: "appel_offres",
    delai_offre_jour: "2026-12-15",
    delai_offre_heure: "24:00",
    message_client: true,
    messages_clients: 2,
    message_client_depuis: "2026-11-12T08:00:00+00:00",
    message_client_devis: "00000000-0000-4000-8000-0000000001b1",
    entreprises_chantier: [
      { id: "f", score: 2, pertinence: "pertinent", active: true, cochee: false, non_cochee: "hors_metier", objet: false },
      { id: "e", score: 3, pertinence: "tres_pertinent", active: true, cochee: false, non_cochee: "deja_envoye", objet: true },
    ],
  });
  assert.equal(l.delaiOffreHeure, "24:00");
  assert.deepEqual(l.messageClient, { nombre: 2, depuis: "2026-11-12T08:00:00+00:00", devisId: "00000000-0000-4000-8000-0000000001b1" });
  assert.equal(l.entreprisesChantier[0].nonCochee, "hors_metier");
  assert.equal(NON_COCHEES[l.entreprisesChantier[1].nonCochee!], "Déjà contacté par elle");
  assert.equal(lireLigne(BRUTE).messageClient, null);
  const c = lireChiffres({ ...CHIFFRES, messages_clients: 1, messages_clients_depuis: "2026-11-12T08:00:00+00:00" });
  assert.equal(c.messagesClients, 1);
  assert.equal(c.messagesClientsDepuis, "2026-11-12T08:00:00+00:00");
  assert.ok((LISTES as readonly string[]).includes("messages_clients"));
});

test("suite du lot 1c : la lecture refuse ce qu'elle ne sait pas lire, sans rien deviner", () => {
  const devis = { devis_numero: "2026-001", devis_ht: 10 };
  assert.equal(lireLigne({ ...BRUTE, ...devis, devis_statut: "inconnu" }).devis?.statut, null);
  assert.equal(lireLigne({ ...BRUTE, ...devis, devis_statut: "lu" }).devis?.statut, "lu");
  assert.throws(() => lireLigne({ ...BRUTE, lettre_id: "00000000-0000-4000-8000-0000000001d1", lettre_sorte: null }), /lettre sans sorte/);
  assert.throws(() => lireLigne({ ...BRUTE, lettre_id: "00000000-0000-4000-8000-0000000001d1", lettre_sorte: "fax" }), /lettre inconnu/);
  assert.throws(() => lireLigne({ ...BRUTE, entreprises_chantier: [null] }), /entreprise concernée abîmée/);
  assert.throws(() => lireLigne({ ...BRUTE, entreprises_chantier: ["x"] }), /entreprise concernée abîmée/);
  assert.throws(
    () => lireLigne({ ...BRUTE, entreprises_chantier: [{ id: "e", active: true, cochee: false, objet: false, non_cochee: "fatiguee" }] }),
    /raison de non-cochage inconnu/,
  );
  assert.throws(() => lireLigne({ ...BRUTE, lots: "271" as unknown as string[] }), /lots abîmés/);
  assert.throws(() => lireLigne({ ...BRUTE, lots: [271] as unknown as string[] }), /lots abîmés/);
  assert.throws(() => lireLigne({ ...BRUTE, logements: 2.5 }), /logements abîmés/);
  assert.throws(() => lireLigne({ ...BRUTE, logements: 0 }), /logements abîmés/);
  assert.throws(() => lireLigne({ ...BRUTE, message_client: true, messages_clients: 1 }), /messages de clients abîmés/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, messages_clients_depuis: "hier" }), /messages_clients_depuis abîmé/);
});

test("statuts de devis de la migration 20261117210000 : « a_renvoyer » et « envoi_en_suspens » se lisent, avec leur mot", async () => {
  const { etatDevis } = await import("./chantiers");
  const devis = { etape: "devis", rang: 4, sous_etat: "a_renvoyer", blocage: "devis_non_envoye", devis_numero: "2026-001", devis_ht: 10 };
  const corrige = lireLigne({ ...BRUTE, ...devis, devis_statut: "a_renvoyer" });
  assert.equal(corrige.devis?.statut, "a_renvoyer");
  assert.deepEqual(etatDevis(corrige, "2026-11-17"), { texte: "Corrigé, à renvoyer", ton: "presse" });
  const suspens = lireLigne({ ...BRUTE, ...devis, sous_etat: "envoi_en_suspens", blocage: null, devis_statut: "envoi_en_suspens" });
  assert.deepEqual(etatDevis(suspens, "2026-11-17"), { texte: "Envoi à confirmer", ton: "presse" });
});

test("un statut inventé ne fait jamais tomber la page : la ligne se montre neutre, l'erreur est journalisée ; une ligne illisible est écartée seule", async () => {
  const { etatDevis } = await import("./chantiers");
  const journal: string[] = [];
  const avant = console.error;
  console.error = (...m: unknown[]) => void journal.push(m.join(" "));
  try {
    const devis = { etape: "devis", rang: 4, devis_numero: "2026-001", devis_ht: 10 };
    const lignes = lireLignes([
      { ...BRUTE, ...devis, cle: "p:un", sous_etat: "statut_invente", devis_statut: "statut_invente", blocage: "blocage_invente" },
      { ...BRUTE, cle: "p:deux", etape: "etape_inventee" },
      { ...BRUTE, cle: "p:trois" },
    ]);
    assert.deepEqual(lignes.map((l) => l.cle), ["p:un", "p:trois"]);
    assert.equal(lignes[0].devis?.statut, null);
    assert.equal(lignes[0].blocage, null);
    assert.deepEqual(etatDevis(lignes[0], "2026-11-17"), { texte: "Devis en cours", ton: "neutre" });
    assert.ok(journal.some((m) => m.includes("statut de devis inconnu « statut_invente »")));
    assert.ok(journal.some((m) => m.includes("ligne p:deux écartée")));
  } finally {
    console.error = avant;
  }
});

test("devis sans chantier dont le titre redit le client : un titre de repli « Devis n° … », jamais le client deux fois", async () => {
  const { nomLigne } = await import("./chantiers");
  const { titreAffiche } = await import("./aujourdhui");
  const devis: LigneBrute = {
    ...BRUTE, cle: "q:essai", project_id: null, quote_id: "q1", etape: "devis", sorte: "devis_plans", commune: null, canton: null,
    titre: "[Essai] Marie Exemple", titre_court: "[Essai] Marie Exemple -", client: "[Essai] Marie Exemple", devis_numero: "2026-007", devis_statut: "pret",
  } as LigneBrute;
  const l = lireLigne(devis);
  assert.equal(nomLigne(l), "[Essai] Marie Exemple");
  assert.equal(titreAffiche(l), "Devis n° 2026-007");
  // Un vrai titre reste ; sans numéro, « Devis ».
  assert.equal(titreAffiche(lireLigne({ ...devis, titre: "[Essai] Salle de bains", titre_court: null })), "[Essai] Salle de bains");
  assert.equal(lireLigne({ ...devis, devis_numero: null, devis_statut: null }).titre, "Devis");
});

test("signe_ht (20261117460000) : lu comme devis_ht (nombre ou texte), nul s'il manque, abîmé refusé", () => {
  assert.equal(lireLigne({ ...BRUTE, signe_ht: "85000.50" }).signeHt, 85000.5);
  assert.equal(lireLigne({ ...BRUTE, signe_ht: 12 }).signeHt, 12);
  assert.equal(lireLigne(BRUTE).signeHt, null);
  assert.throws(() => lireLigne({ ...BRUTE, signe_ht: "abc" }), /montant abîmé/);
});

// Migration 20261117510000 : les plans d'un devis se préparent avant la lecture, ou leur préparation a échoué. Sans ces mots,
// la recherche et le rail montraient les codes bruts.
test("rail : les plans qui se préparent, et leur préparation qui a échoué", () => {
  const prepare = lireLigne({ ...BRUTE, blocage: "preparation_en_cours", devis_numero: "2026-001", devis_statut: "preparation" });
  assert.equal(prepare.blocage, "preparation_en_cours");
  assert.equal(prepare.devis?.statut, "preparation");
  assert.equal(libelleBlocage({ blocage: "preparation_en_cours", aCompleter: 0, prixManquants: 0 }), "Les plans se préparent");
  const echec = lireLigne({ ...BRUTE, blocage: "erreur_preparation", devis_numero: "2026-001", devis_statut: "erreur_preparation" });
  assert.equal(echec.blocage, "erreur_preparation");
  assert.equal(echec.devis?.statut, "erreur_preparation");
  assert.equal(libelleBlocage({ blocage: "erreur_preparation", aCompleter: 0, prixManquants: 0 }), "La préparation des plans a échoué");
});
