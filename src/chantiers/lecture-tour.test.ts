import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { lireNombreDuTour, lireTourDuJour, TOUR_LIMITE_DEFAUT } from "./lecture-tour";

// Faux client : enregistre l'appel (fonction, arguments) et rend la réponse donnée.
function fauxClient(reponse: { data: unknown; error: { message: string } | null }) {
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

test("lireTourDuJour : appelle tour_du_jour avec le choix, la fenêtre et le plafond, et lit les lignes", async () => {
  const { client, appels } = fauxClient({ data: { jour: "2026-11-17", total: 3, lignes: [LIGNE] }, error: null });
  const tour = await lireTourDuJour(client, { entreprises: ["00000000-0000-4000-8000-00000000f8a0"], limite: 1 });
  assert.deepEqual(appels, [{ fn: "tour_du_jour", args: { p_companies: ["00000000-0000-4000-8000-00000000f8a0"], p_jours: 7, p_limite: 1 } }]);
  assert.equal(tour.jour, "2026-11-17");
  assert.equal(tour.total, 3);
  assert.equal(tour.lignes.length, 1);
  assert.equal(tour.lignes[0].cle, LIGNE.cle);
  assert.equal(tour.lignes[0].deposant, "[Essai] Commune de Nyon");
  assert.equal(tour.lignes[0].deposantQualite, "maitre_ouvrage");
});

test("lireTourDuJour : qui a déposé, null quand l'avis ne le dit pas ; une qualité inconnue ne passe pas", async () => {
  const lignes = [
    { ...LIGNE, cle: "p:1", deposant: null, deposant_qualite: null },
    { ...LIGNE, cle: "p:2", deposant: "[Essai] Ville", deposant_qualite: "autre" },
    { ...LIGNE, cle: "p:3", deposant: "  ", deposant_qualite: "requerant" },
    { ...LIGNE, cle: "p:4", deposant: undefined, deposant_qualite: undefined },
  ];
  const tour = await lireTourDuJour(fauxClient({ data: { jour: "2026-11-17", total: 4, lignes }, error: null }).client);
  assert.deepEqual(tour.lignes.map((l) => [l.deposant, l.deposantQualite]), [
    [null, null],
    ["[Essai] Ville", null],
    [null, null],
    [null, null],
  ]);
});

test("lireTourDuJour : « Toutes » (choix vide) n'envoie pas d'entreprises ; douze par défaut ; bornes de la base", async () => {
  const { client, appels } = fauxClient({ data: { jour: "2026-11-17", total: 0, lignes: [] }, error: null });
  await lireTourDuJour(client, { entreprises: [] });
  await lireTourDuJour(client, { jours: 90, limite: 500 });
  await lireTourDuJour(client, { jours: -3, limite: -1 });
  assert.deepEqual(appels.map((a) => a.args), [
    { p_companies: undefined, p_jours: 7, p_limite: TOUR_LIMITE_DEFAUT },
    { p_companies: undefined, p_jours: 60, p_limite: 100 },
    { p_companies: undefined, p_jours: 0, p_limite: 0 },
  ]);
});

test("lireNombreDuTour : le total seul (aucune ligne lue)", async () => {
  const { client, appels } = fauxClient({ data: { jour: "2026-11-17", total: 17, lignes: [] }, error: null });
  assert.equal(await lireNombreDuTour(client, null), 17);
  assert.equal(appels[0].args.p_limite, 0);
});

test("lireTourDuJour : une réponse incomplète, coupée ou en erreur lève une erreur", async () => {
  await assert.rejects(lireTourDuJour(fauxClient({ data: { total: 1, lignes: [] }, error: null }).client), /réponse incomplète/);
  await assert.rejects(lireTourDuJour(fauxClient({ data: { jour: "2026-11-17", total: 2, lignes: [LIGNE] }, error: null }).client), /coupée : 1 lignes reçues sur 2/);
  await assert.rejects(lireTourDuJour(fauxClient({ data: null, error: { message: "refusé" } }).client), /Lecture du tour impossible : refusé/);
});
