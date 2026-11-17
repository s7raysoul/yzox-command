import assert from "node:assert/strict";
import { test } from "node:test";
import { etatDuDevis, lireLesDevisParEtat, MOTS_DES_ETATS } from "./par-etat";

// Devis par état : la règle (miroir du rail) et la lecture complète, sur une fausse base ; aucune donnée réelle.

const JOUR = "2026-11-17";
const base = { status: "done", created_at: "2026-11-01T10:00:00Z", version: 2, sent_at: null as string | null, sent_version: null as number | null, outcome: null as string | null, accepted_at: null as string | null, accepted_version: null as number | null, next_action_on: null as string | null };
const envoye = { ...base, sent_at: "2026-11-10T10:00:00Z", sent_version: 2, outcome: "devis", next_action_on: "2026-11-20" };

test("état d'un devis : un seul mot par état, les règles du rail", () => {
  assert.equal(etatDuDevis(base, JOUR), "a_finir");
  assert.equal(etatDuDevis({ ...base, status: "processing" }, JOUR), "a_finir");
  assert.equal(etatDuDevis(envoye, JOUR), "envoye");
  assert.equal(etatDuDevis({ ...envoye, next_action_on: JOUR }, JOUR), "a_relancer");
  assert.equal(etatDuDevis(envoye, JOUR, { relanceAValider: true }), "a_relancer");
  // Corrigé depuis l'envoi : à renvoyer, donc À finir ; un e-mail en suspens aussi.
  assert.equal(etatDuDevis({ ...envoye, version: 3 }, JOUR), "a_finir");
  assert.equal(etatDuDevis(envoye, JOUR, { reserve: true }), "a_finir");
  assert.equal(etatDuDevis({ ...envoye, accepted_at: "2026-11-12T10:00:00Z", accepted_version: 2, outcome: "gagne" }, JOUR), "signe");
  assert.equal(etatDuDevis({ ...envoye, outcome: "gagne" }, JOUR), "signe");
  assert.equal(etatDuDevis({ ...base, outcome: "perdu" }, JOUR), "perdu");
  assert.deepEqual(Object.values(MOTS_DES_ETATS), ["À finir", "À relancer", "Envoyés", "Signés", "Perdus"]);
});

type Ligne = Record<string, unknown>;
function fausseBase(tables: Record<string, Ligne[]>) {
  const lus: string[] = [];
  const client = {
    from(table: string) {
      const filtres: ((l: Ligne) => boolean)[] = [];
      const b = {
        select: () => b,
        order: () => b,
        range: () => b,
        eq: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        is: (k: string, v: unknown) => (filtres.push((l) => l[k] === v), b),
        in: (k: string, v: unknown[]) => (filtres.push((l) => v.includes(l[k])), b),
        insert: () => assert.fail("aucune écriture"),
        update: () => assert.fail("aucune écriture"),
        then: (r: (x: unknown) => unknown) => {
          lus.push(table);
          return Promise.resolve({ data: (tables[table] ?? []).filter((l) => filtres.every((f) => f(l))), error: null }).then(r);
        },
      };
      return b;
    },
  } as never;
  return { client, lus };
}

const poste = (unit_price: number | null) => ({ cfc: null, designation: "Poste (Essai)", quantity: 10, unit: "m2", matched_item_id: null, item_label: null, unit_price, total: unit_price === null ? null : unit_price * 10, confidence: null, source: null, note: null });
const devis = (id: string, companyId: string, plus: Ligne = {}): Ligne => ({
  id, company_id: companyId, number: `2026-00${id.slice(-1)}`, title: "Balcons (Essai).", client_name: "(Essai) Client -", client_address: "2525 Le Landeron",
  status: "done", created_at: "2026-11-01T10:00:00Z", version: 1, positions: [poste(100)], total: 1000, sent_at: null, sent_version: null, sent_channel: null,
  outcome: null, outcome_updated_at: null, outcome_amount: null, accepted_at: null, accepted_version: null, accepted_name: null, accepted_net: null, accepted_gross: null,
  next_action_on: null, first_viewed_at: null, lost_reason: null, discount_kind: null, discount_value: null, cash_discount_percent: null, cash_discount_days: null, projects: null, ...plus,
});

test("lecture par état : listes et nombres d'une seule lecture, par entreprise ou toutes, sans rien écrire", async () => {
  const C1 = "11111111-1111-4111-8111-111111111111";
  const C2 = "22222222-2222-4222-8222-222222222222";
  const sent = { sent_at: "2026-11-10T10:00:00Z", sent_version: 1, sent_channel: "email", outcome: "devis" };
  const tables = {
    quotes: [
      devis("q1", C1, { positions: [poste(100), poste(null)] }),
      devis("q2", C1, { ...sent, next_action_on: "2026-11-15", first_viewed_at: "2026-11-11T10:00:00Z" }),
      devis("q3", C1, { ...sent, next_action_on: "2026-11-30", projects: { commune: "Corcelles (Essai)" } }),
      devis("q4", C2, { ...sent, outcome: "gagne", accepted_at: "2026-11-12T10:00:00Z", accepted_version: 1, accepted_name: "(Essai) Client", accepted_net: 1000, accepted_gross: 1081.0 }),
      devis("q5", C2, { outcome: "perdu", outcome_updated_at: "2026-11-13T10:00:00Z", lost_reason: "Le client a choisi un autre carreleur (Essai)" }),
      devis("q6", C2, { ...sent, version: 2 }),
      devis("q7", C2, { ...sent }),
      // À relancer et avec une question : un seul devis à traiter, pas deux.
      devis("q8", C2, { ...sent, next_action_on: "2026-11-16" }),
    ],
    quote_send_reservations: [{ quote_id: "q7", reserved_at: "2026-11-17T08:00:00Z" }],
    follow_ups: [],
    quote_messages: [{ quote_id: "q3", handled_at: null }, { quote_id: "q3", handled_at: null }, { quote_id: "q8", handled_at: null }],
  };
  const { client } = fausseBase(tables);
  const r = await lireLesDevisParEtat(client, { maintenant: new Date("2026-11-17T09:00:00Z") });
  // aTraiter : q1, q6, q7 (À finir), q2, q8 (À relancer, q8 avec une question, compté une fois), q3 (envoyé avec une question).
  assert.deepEqual(r.nombres, { a_finir: 3, a_relancer: 2, envoye: 1, signe: 1, perdu: 1, aTraiter: 6, questions: 2, envoisAConfirmer: 1 });
  assert.deepEqual(
    r.listes.a_finir.map((l) => [l.id, l.aFinir]).sort(),
    [["q1", "prix_manquant"], ["q6", "a_renvoyer"], ["q7", "envoi_non_confirme"]],
  );
  // La voie de l'envoi à confirmer : un e-mail (réservation sans canal lu comme e-mail), rien pour les autres.
  assert.deepEqual(r.listes.a_finir.map((l) => [l.id, l.envoiPar]).sort(), [["q1", null], ["q6", null], ["q7", "email"]]);
  const q3 = r.listes.envoye[0];
  assert.deepEqual([q3.id, q3.titre, q3.client, q3.lieu, q3.questions, q3.montantTTC], ["q3", "Balcons (Essai)", "(Essai) Client", "Corcelles (Essai)", 2, 1081]);
  assert.deepEqual(r.listes.a_relancer.map((l) => l.lieu), ["Le Landeron", "Le Landeron"]);
  assert.deepEqual([r.listes.signe[0].signePar, r.listes.signe[0].montantTTC], ["(Essai) Client", 1081]);
  // La raison d'un abandon est rendue avec le devis perdu (et seulement lui).
  assert.equal(r.listes.perdu[0].raisonPerte, "Le client a choisi un autre carreleur (Essai)");
  assert.equal(r.listes.envoye[0].raisonPerte, null);

  const seule = await lireLesDevisParEtat(fausseBase(tables).client, { companyId: C1, maintenant: new Date("2026-11-17T09:00:00Z") });
  assert.deepEqual(seule.nombres, { a_finir: 1, a_relancer: 1, envoye: 1, signe: 0, perdu: 0, aTraiter: 3, questions: 1, envoisAConfirmer: 0 });
});

test("lecture par état : une lecture manquée est dite (erreur), jamais prise pour « aucun devis »", async () => {
  const enPanne = {
    from() {
      const b = {
        select: () => b,
        order: () => b,
        range: () => b,
        eq: () => b,
        in: () => b,
        is: () => b,
        then: (r: (x: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "panne (Essai)" } }).then(r),
      };
      return b;
    },
  } as never;
  const r = await lireLesDevisParEtat(enPanne, { maintenant: new Date("2026-11-17T09:00:00Z") });
  assert.equal(r.erreur, "Les devis n'ont pas pu être lus en entier : rechargez la page.");
  assert.equal(r.nombres.a_finir, 0);
  const { client } = fausseBase({ quotes: [] });
  assert.equal((await lireLesDevisParEtat(client)).erreur, null);
});

test("une question du client attend : le devis n'est plus « à relancer », la date de la question revient, une seule ligne", async () => {
  const C1 = "11111111-1111-4111-8111-111111111111";
  const sent = { sent_at: "2026-11-10T10:00:00Z", sent_version: 1, sent_channel: "email", outcome: "devis" };
  // Relance due aujourd'hui, mais le client a posé une question le 16 : on lui répond, on ne le relance pas.
  const tables = {
    quotes: [devis("q1", C1, { ...sent, next_action_on: "2026-11-15" })],
    quote_send_reservations: [],
    follow_ups: [],
    quote_messages: [{ quote_id: "q1", kind: "question", handled_at: null, created_at: "2026-11-16T09:00:00Z" }],
  };
  const r = await lireLesDevisParEtat(fausseBase(tables).client, { maintenant: new Date("2026-11-17T09:00:00Z") });
  assert.deepEqual([r.listes.a_relancer.length, r.listes.envoye.length], [0, 1]);
  assert.deepEqual([r.listes.envoye[0].questionLe, r.listes.envoye[0].questions], ["2026-11-16T09:00:00Z", 1]);
  // « Vos devis » : un seul nombre pour ce devis (à traiter, par sa question), jamais deux lignes.
  assert.equal(r.nombres.aTraiter, 1);
  assert.equal(etatDuDevis({ ...base, ...sent, version: 1, next_action_on: "2026-11-15" }, JOUR, { questionEnAttente: true }), "envoye");
  // Traitée : le devis redevient « à relancer » si sa relance est due.
  const traitee = { ...tables, quote_messages: [{ quote_id: "q1", kind: "question", handled_at: "2026-11-16T12:00:00Z", created_at: "2026-11-16T09:00:00Z" }] };
  const r2 = await lireLesDevisParEtat(fausseBase(traitee).client, { maintenant: new Date("2026-11-17T09:00:00Z") });
  assert.equal(r2.listes.a_relancer.length, 1);
  assert.equal(r2.listes.a_relancer[0].questionLe, null);
});

test("la colonne « Chantier » : le chantier tapé, la ville du client seulement à défaut", async () => {
  const { chantierDuDevis } = await import("./par-etat");
  assert.equal(chantierDuDevis("Villa Dupont, Pully", "(Essai) M. Dupont", "Lausanne"), "Villa Dupont, Pully");
  // Un titre qui ne redit que le client (devis vide créé avec le client seul) : la ville.
  assert.equal(chantierDuDevis("(Essai) M. Dupont", "(essai) m.  dupont", "Lausanne"), "Lausanne");
  assert.equal(chantierDuDevis("", "(Essai) M. Dupont", "Lausanne"), "Lausanne");
  assert.equal(chantierDuDevis(null, null, null), null);
  const C1 = "11111111-1111-4111-8111-111111111111";
  const tables = {
    quotes: [
      devis("q1", C1, { title: "Villa Dupont, Pully", client_name: "(Essai) M. Dupont", client_address: "Rue de l'Essai 1\n1003 Lausanne" }),
      devis("q2", C1, { title: "Garage, Pully", client_name: "(Essai) M. Dupont", client_address: "Rue de l'Essai 1\n1003 Lausanne" }),
    ],
    quote_send_reservations: [],
    follow_ups: [],
    quote_messages: [],
  };
  const r = await lireLesDevisParEtat(fausseBase(tables).client, { maintenant: new Date("2026-11-17T09:00:00Z") });
  assert.deepEqual(r.listes.a_finir.map((l) => [l.chantier, l.lieu]).sort(), [["Garage, Pully", "Lausanne"], ["Villa Dupont, Pully", "Lausanne"]]);
});

test("un devis né pour « Partir des plans », en préparation : dans la liste « lecture en cours », jamais « prêt »", async () => {
  const C1 = "11111111-1111-4111-8111-111111111111";
  const tables = {
    quotes: [devis("q1", C1, { status: "processing", version: 0, positions: [], total: 0, updated_at: "2026-11-17T08:59:50Z", created_at: "2026-11-17T08:59:50Z" })],
  };
  const r = await lireLesDevisParEtat(fausseBase(tables).client, { maintenant: new Date("2026-11-17T09:00:00Z") });
  assert.deepEqual(r.listes.a_finir.map((l) => [l.id, l.aFinir]), [["q1", "lecture"]]);
});

test("les listes disent la préparation comme la page : « Les plans se préparent », « La préparation des plans a échoué », « … a été interrompue »", async () => {
  const { etatLigneDevis } = await import("./etat-devis");
  const C1 = "11111111-1111-4111-8111-111111111111";
  const maintenant = new Date("2026-11-17T09:00:00Z");
  const ne = { version: 0, positions: [], total: 0, created_at: "2026-11-17T08:00:00Z" };
  const tables = {
    quotes: [
      devis("q1", C1, { ...ne, status: "processing", description: "", updated_at: "2026-11-17T08:59:50Z" }),
      devis("q2", C1, { ...ne, status: "error", description: "", error: "Plan publié introuvable (Essai)", updated_at: "2026-11-17T08:30:00Z" }),
      devis("q3", C1, { ...ne, status: "processing", description: "", updated_at: "2026-11-17T08:00:00Z" }),
      devis("q4", C1, { ...ne, status: "processing", description: "Faïence (Essai)", updated_at: "2026-11-17T08:59:50Z" }),
      devis("q5", C1, { ...ne, status: "error", description: "Faïence (Essai)", error: "Plan illisible (Essai)", updated_at: "2026-11-17T08:30:00Z" }),
      devis("q6", C1, { ...ne, status: "processing", description: "Faïence (Essai)", updated_at: "2026-11-17T08:00:00Z" }),
    ],
  };
  const r = await lireLesDevisParEtat(fausseBase(tables).client, { maintenant });
  const texte = (id: string) => etatLigneDevis(r.listes.a_finir.find((l) => l.id === id)!, "2026-11-17").texte;
  assert.deepEqual(
    ["q1", "q2", "q3", "q4", "q5", "q6"].map(texte),
    [
      "Les plans se préparent",
      "La préparation des plans a échoué",
      "La préparation des plans a été interrompue",
      "Lecture des plans en cours",
      "La lecture des plans a échoué",
      "La lecture des plans a été interrompue",
    ],
  );
  // Une seule règle avec la page du devis.
  const { lectureDuDevis } = await import("./lecture-plans");
  assert.deepEqual(r.listes.a_finir.find((l) => l.id === "q2")!.lecture, lectureDuDevis({ status: "error", updated_at: "2026-11-17T08:30:00Z", error: "x", description: "" }, maintenant.getTime()));
});

test("une relance de devis à valider (préparée, ou ouverte dans la messagerie sans être notée partie) : le devis est « à relancer », compté une fois", async () => {
  const C1 = "11111111-1111-4111-8111-111111111111";
  const sent = { sent_at: "2026-11-01T10:00:00Z", sent_version: 1, sent_channel: "email", outcome: "devis" };
  const tables = {
    quotes: [
      // Date arrivée et relance préparée : un seul devis à relancer.
      devis("q1", C1, { ...sent, next_action_on: "2026-11-17" }),
      // Relance préparée (le matin, ou « Relancer »), date à venir : à relancer aussi.
      devis("q2", C1, { ...sent, next_action_on: "2026-11-30" }),
      // Rien de préparé, date à venir : envoyé.
      devis("q3", C1, { ...sent, next_action_on: "2026-11-30" }),
    ],
    quote_send_reservations: [],
    // Une relance ouverte dans la messagerie sans être notée partie reste « à valider » dans la base (relance-retour.ts : seul
    // l'onglet garde l'ouverture) : le même cas que la relance préparée.
    follow_ups: [{ quote_id: "q1", status: "a_valider" }, { quote_id: "q2", status: "a_valider" }],
    quote_messages: [],
  };
  const r = await lireLesDevisParEtat(fausseBase(tables).client, { maintenant: new Date("2026-11-17T09:00:00Z") });
  assert.deepEqual(r.listes.a_relancer.map((l) => l.id).sort(), ["q1", "q2"]);
  assert.equal(r.nombres.a_relancer, 2, "une ligne par devis : la carte « Vos devis », Chantiers › Devis et l'e-mail du matin (devisARelancer)");
  assert.deepEqual(r.listes.envoye.map((l) => l.id), ["q3"]);
});
