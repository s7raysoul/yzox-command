import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TOUR_LIMITE_DEFAUT } from "@/chantiers/lecture-tour";
import { lireLeTour, nombreDuTour } from "./tour-du-jour";

// Lot 6 : un seul nombre, celui de la base (tour_du_jour). Le bouton de l'accueil lit le total, l'écran les lignes.
// Client simulé : aucune base n'est lue ni écrite ici.
type Rpc = { nom: string; args: Record<string, unknown> };
function client(reponse: (args: Record<string, unknown>) => unknown, appels: Rpc[] = []) {
  return {
    rpc: async (nom: string, args: Record<string, unknown>) => {
      appels.push({ nom, args });
      return { data: reponse(args), error: null };
    },
  } as unknown as Parameters<typeof lireLeTour>[0];
}
// Une ligne de la forme de chantiers_page (mêmes champs que lecture-tour.test.ts), simulée.
const brute = (cle: string, sorte = "enquete") => ({
  cle,
  project_id: null,
  quote_id: null,
  etape: "nouveau",
  hors_rail: null,
  rang: 1,
  sous_etat: "propose",
  blocage: null,
  company_ids: [],
  sorte,
  canton: "VD",
  commune: "[Essai]",
  titre: "[Essai] Transformation",
  architecte: null,
  client: null,
  echeance_type: sorte === "enquete" ? "fin_enquete" : "offre",
  echeance_on: "2026-11-18",
  echeance_at: null,
  inquiry_end: sorte === "enquete" ? "2026-11-18" : null,
  offer_deadline: sorte === "enquete" ? null : "2026-11-18T11:00:00+00:00",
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
  listes: [sorte === "enquete" ? "a_trier" : "offres_a_decider", "nouveau"],
  note_tri: 3,
});

test("lot 6 : l'écran garde l'ordre de la base, douze au plus, et sait ce qui reste à décider", async () => {
  const appels: Rpc[] = [];
  const lignes = Array.from({ length: 15 }, (_, i) => brute(`p:[Essai] ${String(i).padStart(2, "0")}`, i === 0 ? "appel_offres" : "enquete"));
  const tour = await lireLeTour(client(() => ({ jour: "2026-11-17", total: 15, lignes }), appels), ["A"]);
  assert.equal(appels[0].nom, "tour_du_jour");
  assert.deepEqual(appels[0].args.p_companies, ["A"]);
  assert.equal(tour.total, 15);
  // Les lignes de la base, dans son ordre (le tour s'y compose sur l'appareil, sans les passées du jour).
  assert.deepEqual(tour.lignes.slice(0, 2).map((l) => l.cle), ["p:[Essai] 00", "p:[Essai] 01"]);
  assert.equal(tour.lignes.length, 15);
  // La carte groupée attend la base (migration 20261117470000) : rien d'inventé.
  assert.equal(tour.malNotes, null);
  assert.equal(tour.encore.length, 15);
});

test("lot 6 : le bouton lit le total seul (douze au plus, le nombre que l'écran montrera) ; lecture manquée : pas de bouton", async () => {
  const appels: Rpc[] = [];
  assert.equal(await nombreDuTour(client(() => ({ jour: "2026-11-17", total: 30, lignes: [] }), appels), null), TOUR_LIMITE_DEFAUT);
  assert.equal(appels[0].args.p_limite, 0);
  assert.equal(await nombreDuTour(client(() => ({ jour: "2026-11-17", total: 4, lignes: [] })), null), 4);
  const panne = { rpc: async () => ({ data: null, error: { message: "panne simulée" } }) } as unknown as Parameters<typeof nombreDuTour>[0];
  const erreur = console.error;
  console.error = () => undefined;
  try {
    assert.equal(await nombreDuTour(panne, null), null);
  } finally {
    console.error = erreur;
  }
});

test("lot 6 : l'accueil revient à ses huit lignes et lit le nombre du tour en même temps que le reste", () => {
  const accueil = readFileSync("src/app/(app)/(coque)/page.tsx", "utf8");
  assert.match(accueil, /lireAujourdhui\(supabase, choix \? \[choix\.id\] : null\)\.catch/);
  // Dans le même Promise.all que les autres lectures (aucune attente ajoutée après coup).
  const debut = accueil.indexOf("const [rail, sante");
  const lectures = accueil.slice(debut, accueil.indexOf("  ]);", debut));
  assert.match(lectures, /nombreDuTour\(supabase, entreprisesLues\)/);
  assert.match(accueil, /<BoutonTour nombre=\{nombreTour \?\? 0\} \/>/);
  const tour = readFileSync("src/app/(app)/(plein-ecran)/tour/page.tsx", "utf8");
  assert.match(tour, /lireLeTour\(supabase, pour\)/);
});
