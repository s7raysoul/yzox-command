import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { annulerLesEcarts, ecarterLesMalNotes, LISTE_CHANGEE, lireNombreDuTour, lireNombresDuTour, lireTourDuJour, TOUR_LIMITE_DEFAUT, TOUR_MAL_NOTES_DEFAUT } from "./lecture-tour";

// Faux client : enregistre l'appel (fonction, arguments) et rend la réponse donnée.
function fauxClient(reponse: { data: unknown; error: { message: string; code?: string } | null }) {
  const appels: { fn: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc(fn: string, args: Record<string, unknown>) {
      appels.push({ fn, args });
      return Promise.resolve(reponse);
    },
  };
  return { client: client as unknown as SupabaseClient<Database>, appels };
}

// Une ligne de la forme de chantiers_page (une mise à l'enquête à trier qui ferme demain).
const LIGNE = {
  cle: "p:00000000-0000-4000-8000-0000000f8001",
  project_id: "00000000-0000-4000-8000-0000000f8001",
  quote_id: null,
  etape: "nouveau",
  hors_rail: null,
  rang: 1,
  sous_etat: "propose",
  blocage: null,
  company_ids: ["00000000-0000-4000-8000-00000000f8a0"],
  sorte: "enquete",
  canton: "VD",
  commune: "Nyon",
  titre: "[Essai] Transformation",
  architecte: null,
  client: null,
  echeance_type: "fin_enquete",
  echeance_on: "2026-11-18",
  echeance_at: null,
  inquiry_end: "2026-11-18",
  offer_deadline: null,
  questions_on: null,
  relance_on: null,
  sent_via: null,
  entre_le: "2026-11-14T09:00:00+00:00",
  trous: 0,
  prix_manquants: 0,
  liasse_regle: null,
  tri: "un_par_un",
  a_rendre: false,
  a_relire: false,
  questions_a_envoyer: false,
  en_attente_infos: false,
  devis_a_envoyer: false,
  devis_a_completer: false,
  relance_a_faire: false,
  listes: ["a_trier", "nouveau"],
  note_tri: 1,
  deposant: "[Essai] Commune de Nyon",
  deposant_qualite: "maitre_ouvrage",
};

// Une réponse de tour_du_jour (20261117470000) : les bons, la carte groupée, les nombres de la fin.
function tour(plus: Record<string, unknown> = {}, mal: Record<string, unknown> = {}) {
  return {
    jour: "2026-11-17", total: 0, lignes: [], decalage: 0, suite: 0, sans_note: 0, presses: 0, a_trier: 0, offres_a_decider: 0,
    ...plus,
    mal_notes: { total: 0, lignes: [], empreinte: "0123456789abcdef0123456789abcdef", ...mal },
  };
}

test("lireTourDuJour : appelle tour_du_jour avec le choix, la fenêtre, les plafonds et le décalage, et lit tout", async () => {
  const MAL = { ...LIGNE, cle: "p:00000000-0000-4000-8000-0000000f8002", note_tri: 1 };
  const { client, appels } = fauxClient({
    data: tour({ total: 30, lignes: [LIGNE], decalage: 12, suite: 17, sans_note: 2, presses: 39, a_trier: 120, offres_a_decider: 4 }, { total: 9, lignes: [MAL] }),
    error: null,
  });
  const lu = await lireTourDuJour(client, { entreprises: ["00000000-0000-4000-8000-00000000f8a0"], limite: 1, decalage: 12, limiteMalNotes: 1 });
  assert.deepEqual(appels, [{
    fn: "tour_du_jour",
    args: { p_companies: ["00000000-0000-4000-8000-00000000f8a0"], p_jours: 2, p_limite: 1, p_decalage: 12, p_limite_mal_notes: 1 },
  }]);
  assert.deepEqual([lu.jour, lu.total, lu.decalage, lu.suite, lu.sansNote, lu.presses, lu.aTrier, lu.offresADecider], ["2026-11-17", 30, 12, 17, 2, 39, 120, 4]);
  assert.equal(lu.lignes[0].cle, LIGNE.cle);
  assert.equal(lu.lignes[0].deposant, "[Essai] Commune de Nyon");
  assert.equal(lu.lignes[0].deposantQualite, "maitre_ouvrage");
  assert.deepEqual([lu.malNotes.total, lu.malNotes.lignes.map((l) => l.cle), lu.malNotes.empreinte], [9, [MAL.cle], "0123456789abcdef0123456789abcdef"]);
});

test("lireTourDuJour : si une lettre a pu partir, sur la ligne et par entreprise ; absent : faux", async () => {
  const notes = [
    { entreprise: "00000000-0000-4000-8000-00000000f8a0", nom_court: "T", note: 1, raison: null, hors_zone: false, hors_choix: false, choisie: true, lettre_a_pu_partir: true },
    { entreprise: "00000000-0000-4000-8000-00000000f8b0", nom_court: "U", note: 1, raison: null, hors_zone: false, hors_choix: false, choisie: true, lettre_a_pu_partir: false },
  ];
  const lignes = [{ ...LIGNE, cle: "p:1", notes, lettre_a_pu_partir: true }, { ...LIGNE, cle: "p:2" }];
  const lu = await lireTourDuJour(fauxClient({ data: tour({ total: 2, lignes }), error: null }).client);
  assert.deepEqual(lu.lignes.map((l) => [l.lettreAPuPartir, l.lettresAPuPartirPour]), [
    [true, ["00000000-0000-4000-8000-00000000f8a0"]],
    [false, []],
  ]);
});

test("lireTourDuJour : qui a déposé, null quand l'avis ne le dit pas ; une qualité inconnue ne passe pas", async () => {
  const lignes = [
    { ...LIGNE, cle: "p:1", deposant: null, deposant_qualite: null },
    { ...LIGNE, cle: "p:2", deposant: "[Essai] Ville", deposant_qualite: "autre" },
    { ...LIGNE, cle: "p:3", deposant: "  ", deposant_qualite: "requerant" },
    { ...LIGNE, cle: "p:4", deposant: undefined, deposant_qualite: undefined },
  ];
  const lu = await lireTourDuJour(fauxClient({ data: tour({ total: 4, lignes }), error: null }).client);
  assert.deepEqual(lu.lignes.map((l) => [l.deposant, l.deposantQualite]), [
    [null, null],
    ["[Essai] Ville", null],
    [null, null],
    [null, null],
  ]);
});

test("lireTourDuJour : « Toutes » (choix vide) n'envoie pas d'entreprises ; douze et cinquante par défaut ; bornes de la base", async () => {
  const { client, appels } = fauxClient({ data: tour(), error: null });
  await lireTourDuJour(client, { entreprises: [] });
  await lireTourDuJour(client, { jours: 90, limite: 500, decalage: 20_000, limiteMalNotes: 500 });
  await lireTourDuJour(client, { jours: -3, limite: -1, decalage: -5, limiteMalNotes: -1 });
  assert.deepEqual(appels.map((a) => a.args), [
    { p_companies: undefined, p_jours: 2, p_limite: TOUR_LIMITE_DEFAUT, p_decalage: 0, p_limite_mal_notes: TOUR_MAL_NOTES_DEFAUT },
    { p_companies: undefined, p_jours: 60, p_limite: 100, p_decalage: 10_000, p_limite_mal_notes: 100 },
    { p_companies: undefined, p_jours: 0, p_limite: 0, p_decalage: 0, p_limite_mal_notes: 0 },
  ]);
});

test("lireNombreDuTour, lireNombresDuTour : les bons, et les mal notés (aucune ligne lue)", async () => {
  const { client, appels } = fauxClient({ data: tour({ total: 7, presses: 16 }, { total: 9 }), error: null });
  assert.equal(await lireNombreDuTour(client, null), 7);
  assert.deepEqual(await lireNombresDuTour(client, null), { bons: 7, malNotes: 9 });
  assert.equal(appels[0].args.p_limite, 0);
});

test("lireTourDuJour : une réponse incomplète, coupée ou en erreur lève une erreur", async () => {
  await assert.rejects(lireTourDuJour(fauxClient({ data: { jour: "2026-11-17", total: 1, lignes: [] }, error: null }).client), /réponse incomplète/);
  await assert.rejects(lireTourDuJour(fauxClient({ data: tour({ total: 2, lignes: [LIGNE] }), error: null }).client), /coupée : 1 lignes reçues sur 2/);
  // Avec un décalage, on attend ce qui reste après lui.
  await assert.rejects(lireTourDuJour(fauxClient({ data: tour({ total: 13, lignes: [] }), error: null }).client, { decalage: 12 }), /coupée : 0 lignes reçues sur 1/);
  await assert.rejects(lireTourDuJour(fauxClient({ data: tour({}, { total: 3, lignes: [LIGNE] }), error: null }).client), /1 chantiers mal notés reçus sur 3/);
  await assert.rejects(lireTourDuJour(fauxClient({ data: null, error: { message: "refusé" } }).client), /Lecture du tour impossible : refusé/);
});

test("ecarterLesMalNotes, annulerLesEcarts : le nombre et l'empreinte de la carte ; la vue périmée dite ; Annuler avec les gestes", async () => {
  const { client, appels } = fauxClient({ data: { n: 9, paires: 9, gestes: ["g1"], brouillons_ecartes: 0 }, error: null });
  const malNotes = { total: 9, empreinte: "0123456789abcdef0123456789abcdef" };
  assert.deepEqual(await ecarterLesMalNotes(client, { entreprises: ["00000000-0000-4000-8000-00000000f8a0"], malNotes }), { n: 9, gestes: ["g1"] });
  assert.deepEqual(appels[0], {
    fn: "tri_ecarter_mal_notes",
    args: { p_companies: ["00000000-0000-4000-8000-00000000f8a0"], p_jours: 2, p_nombre: 9, p_empreinte: malNotes.empreinte },
  });
  // « Toutes » : null (toutes les entreprises actives).
  const toutes = fauxClient({ data: { n: 1, gestes: ["g1", "g2"] }, error: null });
  await ecarterLesMalNotes(toutes.client, { entreprises: [], malNotes });
  assert.equal(toutes.appels[0].args.p_companies, null);
  assert.deepEqual(await ecarterLesMalNotes(fauxClient({ data: null, error: { message: LISTE_CHANGEE, code: "YZ001" } }).client, { malNotes }),
    { error: LISTE_CHANGEE, perimee: true });
  // 20261117500000 : un geste déjà défait est compté à part (« 1 écart annulé, 1 l'était déjà »).
  const annule = fauxClient({ data: { n: 9, deja: 1, gestes_annules: 1, gestes_deja: 1, brouillons_rendus: 0, chantiers: [] }, error: null });
  assert.deepEqual(await annulerLesEcarts(annule.client, ["g1", "g2"]), { n: 9, gestesAnnules: 1, gestesDeja: 1, deja: 1 });
  assert.deepEqual(annule.appels[0], { fn: "tri_annuler_gestes", args: { p_gestes: ["g1", "g2"] } });
  assert.deepEqual(await annulerLesEcarts(annule.client, []), { n: 0, gestesAnnules: 0, gestesDeja: 0, deja: 0 });
  // Une réponse d'avant la migration (sans les gestes déjà défaits) : incomplète, rien n'est inventé.
  assert.deepEqual(await annulerLesEcarts(fauxClient({ data: { n: 9 }, error: null }).client, ["g1"]), { error: "Annulation impossible : réponse incomplète." });
});
