import assert from "node:assert/strict";
import { test } from "node:test";
import { ETAPES, HORS_RAIL, LISTES, appartient, libelleBlocage, lireChiffres, lireLigne, type LigneBrute, type Liste } from "./rail";

const BRUTE: LigneBrute = {
  cle: "p:00000000-0000-4000-8000-000000000001",
  project_id: "00000000-0000-4000-8000-000000000001",
  quote_id: null,
  etape: "garde",
  hors_rail: null,
  rang: 2,
  sous_etat: "a_completer",
  blocage: "infos_manquantes",
  company_ids: ["e6a3ea0c-4aeb-4835-b278-89026ceae0ee"],
  sorte: "enquete",
  canton: "VD",
  commune: "Renens",
  titre: "Construction d'une villa",
  architecte: "P18 architecture",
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
  en_attente_infos: true,
  devis_a_envoyer: false,
  relance_a_faire: false,
};

const CHIFFRES = {
  offres_a_rendre: 6,
  offres_a_decider: 6,
  a_trier: 68,
  en_bloc: 80,
  groupes: 1,
  en_bloc_autre_metier: 0,
  en_bloc_sans_contact: 80,
  a_relire: 0,
  en_attente_infos: 9,
  devis_a_envoyer: 1,
  relances: 0,
  etapes: { nouveau: 154, garde: 10, contacte: 0, devis: 1, signe: 0 },
  hors_rail: { perdu: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, clos: 175, reserve: 815 },
};

test("les cinq étapes, dans l'ordre du rail", () => {
  assert.deepEqual(ETAPES.map((e) => e.libelle), ["Nouveau", "Gardé", "Contacté", "Devis", "Signé"]);
  assert.deepEqual(ETAPES.map((e) => e.rang), [1, 2, 3, 4, 5]);
});

test("lireLigne : noms en français, nuls gardés, échéance groupée", () => {
  const l = lireLigne(BRUTE);
  assert.equal(l.etape, "garde");
  assert.equal(l.horsRail, null);
  assert.equal(l.blocage, "infos_manquantes");
  assert.deepEqual(l.echeance, { type: "fin_enquete", jour: "2026-11-26", instant: null });
  assert.equal(l.enAttenteInfos, true);
  assert.equal(l.aRelire, false);
  assert.equal(l.trous, 3);
  assert.deepEqual(l.entreprises, ["e6a3ea0c-4aeb-4835-b278-89026ceae0ee"]);
});

test("lireLigne : hors du rail, sans échéance ni entreprise", () => {
  const l = lireLigne({ ...BRUTE, etape: null, hors_rail: "clos", rang: 0, blocage: null, echeance_type: null, echeance_on: null, company_ids: null });
  assert.equal(l.horsRail, "clos");
  assert.equal(l.echeance, null);
  assert.deepEqual(l.entreprises, []);
});

test("lireLigne : un code inconnu ou une ligne sans état lève une erreur", () => {
  assert.throws(() => lireLigne({ ...BRUTE, etape: "termine" }), /étape inconnu/);
  assert.throws(() => lireLigne({ ...BRUTE, blocage: "autre" }), /blocage inconnu/);
  assert.throws(() => lireLigne({ ...BRUTE, tri: "vite" }), /tri inconnu/);
  assert.throws(() => lireLigne({ ...BRUTE, etape: null }), /étape ou un état/);
  assert.throws(() => lireLigne({ ...BRUTE, hors_rail: "perdu" }), /étape ou un état/);
  // Un nom qui existe sur Object.prototype n'est pas un code.
  assert.throws(() => lireLigne({ ...BRUTE, etape: null, hors_rail: "toString" }), /hors du rail inconnu/);
});

test("lireChiffres : toutes les clés, en entiers", () => {
  const c = lireChiffres(CHIFFRES);
  assert.equal(c.aTrier, 68);
  assert.equal(c.etapes.nouveau, 154);
  assert.equal(c.horsRail.reserve, 815);
  assert.equal(c.etapes.nouveau, c.offresADecider + c.aTrier + c.enBloc, "partition du Nouveau");
});

test("lireChiffres : une clé absente ou abîmée lève une erreur", () => {
  const sans: Record<string, unknown> = { ...CHIFFRES };
  delete sans.a_trier;
  assert.throws(() => lireChiffres(sans), /a_trier manquant/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, relances: -1 }), /relances manquant/);
  assert.throws(() => lireChiffres({ ...CHIFFRES, etapes: { ...CHIFFRES.etapes, signe: "0" } }), /etapes.signe manquant/);
  assert.throws(() => lireChiffres(null), /manquant/);
});

test("les listes : une par nombre, et chaque ligne dans la liste de son étape ou de son état", () => {
  const nombres = Object.keys(CHIFFRES).filter((k) => !["etapes", "hors_rail", "groupes", "en_bloc_autre_metier", "en_bloc_sans_contact"].includes(k));
  for (const n of nombres) assert.ok(n in LISTES, `liste de ${n}`);
  for (const e of ETAPES) assert.ok(e.code in LISTES, `liste de l'étape ${e.code}`);
  for (const h of Object.keys(HORS_RAIL)) assert.ok(h in LISTES, `liste de ${h}`);

  const lignes = [
    lireLigne(BRUTE),
    lireLigne({ ...BRUTE, cle: "p:2", etape: "nouveau", rang: 1, tri: "offre_urgente", a_rendre: true, sorte: "appel_offres", blocage: null, en_attente_infos: false }),
    lireLigne({ ...BRUTE, cle: "p:3", etape: "nouveau", rang: 1, tri: "en_bloc", liasse_regle: "sans_contact", blocage: null, en_attente_infos: false }),
    lireLigne({ ...BRUTE, cle: "q:4", etape: "devis", rang: 4, blocage: "prix_manquant", prix_manquants: 1, devis_a_envoyer: true, en_attente_infos: false }),
    lireLigne({ ...BRUTE, cle: "p:5", etape: null, hors_rail: "reserve", rang: 0, blocage: null, en_attente_infos: false }),
  ];
  const dans = (liste: Liste) => lignes.filter((l) => appartient(l, liste)).map((l) => l.cle);
  assert.deepEqual(dans("garde"), [BRUTE.cle]);
  assert.deepEqual(dans("en_attente_infos"), [BRUTE.cle]);
  assert.deepEqual(dans("offres_a_rendre"), ["p:2"]);
  assert.deepEqual(dans("offres_a_decider"), ["p:2"]);
  assert.deepEqual(dans("en_bloc"), ["p:3"]);
  assert.deepEqual(dans("a_trier"), []);
  assert.deepEqual(dans("devis_a_envoyer"), ["q:4"]);
  assert.deepEqual(dans("reserve"), ["p:5"]);
  // Chaque ligne est dans exactement une liste d'étape ou d'état.
  const etats = [...ETAPES.map((e) => e.code), ...(Object.keys(HORS_RAIL) as (keyof typeof HORS_RAIL)[])] as Liste[];
  for (const l of lignes) assert.equal(etats.filter((liste) => appartient(l, liste)).length, 1, l.cle);
});

test("libelleBlocage : le nombre de trous ou de prix manquants", () => {
  assert.equal(libelleBlocage({ blocage: "infos_manquantes", trous: 3, prixManquants: 0 }), "Informations manquantes (3)");
  assert.equal(libelleBlocage({ blocage: "prix_manquant", trous: 0, prixManquants: 1 }), "Prix manquant (1)");
  assert.equal(libelleBlocage({ blocage: "sans_destinataire", trous: 2, prixManquants: 0 }), "Destinataire à trouver");
  assert.equal(libelleBlocage({ blocage: null, trous: 0, prixManquants: 0 }), null);
});
