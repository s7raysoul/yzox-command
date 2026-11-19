import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TOUR_LIMITE_DEFAUT } from "@/chantiers/lecture-tour";
import { annulerLeGroupe, lireLeTour, nombreDuTour } from "./tour-du-jour";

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
  // 20261117510000 : la lettre qui a pu partir, sur la ligne et sur chaque note.
  lettre_a_pu_partir: false,
  notes: [],
});

test("lot 6 : l'écran garde l'ordre de la base, douze au plus, et sait ce qui reste à décider", async () => {
  const appels: Rpc[] = [];
  const lignes = Array.from({ length: 15 }, (_, i) => brute(`p:[Essai] ${String(i).padStart(2, "0")}`, i === 0 ? "appel_offres" : "enquete"));
  const mal = [brute("p:[Essai] m1"), brute("p:[Essai] m2")];
  const reponse = { jour: "2026-11-17", total: 15, lignes, suite: 0, sans_note: 0, presses: 68, a_trier: 1248, offres_a_decider: 7, mal_notes: { total: 2, lignes: mal, empreinte: "e2" } };
  const tour = await lireLeTour(client(() => reponse, appels), ["A"]);
  assert.equal(appels[0].nom, "tour_du_jour");
  assert.deepEqual(appels[0].args.p_companies, ["A"]);
  assert.equal(tour.total, 15);
  // Les lignes de la base, dans son ordre (le tour s'y compose sur l'appareil, sans les passées du jour).
  assert.deepEqual(tour.lignes.slice(0, 2).map((l) => l.cle), ["p:[Essai] 00", "p:[Essai] 01"]);
  assert.equal(tour.lignes.length, 15);
  assert.deepEqual([tour.lignes[0].lettreAPuPartir, tour.lignes[0].lettresAPuPartirPour], [false, []]);
  // La carte groupée de la base : son nombre vrai, ses premières lignes, son empreinte (renvoyée au geste).
  assert.deepEqual([tour.malNotes.total, tour.malNotes.lignes.length, tour.malNotes.empreinte], [2, 2, "e2"]);
  // Les nombres de la fin, ceux de la phrase du matin.
  assert.deepEqual([tour.aTrier, tour.offresADecider, tour.suite], [1248, 7, 0]);
  assert.equal(tour.encore.length, 15);
});

test("lot 6 : le bouton lit le total seul (douze au plus, le nombre que l'écran montrera) ; lecture manquée : pas de bouton", async () => {
  const appels: Rpc[] = [];
  const nombres = (total: number, mal: number) => ({ jour: "2026-11-17", total, lignes: [], suite: 0, sans_note: 0, presses: total + mal, a_trier: 0, offres_a_decider: 0, mal_notes: { total: mal, lignes: [], empreinte: "e" } });
  assert.deepEqual(await nombreDuTour(client(() => nombres(30, 53), appels), null), { bons: TOUR_LIMITE_DEFAUT, malNotes: 53 });
  assert.equal(appels[0].args.p_limite, 0);
  assert.deepEqual(await nombreDuTour(client(() => nombres(4, 0)), null), { bons: 4, malNotes: 0 });
  // Aucun bon, des mal notés : le tour existe (la seule carte groupée).
  assert.deepEqual(await nombreDuTour(client(() => nombres(0, 53)), null), { bons: 0, malNotes: 53 });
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
  // 19.11.2026 : le nombre du tour vient de la lecture de l'accueil, la seule de l'écran (aucune attente ajoutée après coup) ;
  // le bouton garde sa place réservée (dans le repli sur les lectures d'avant, il arrive à son tour).
  assert.match(accueil, /const rail = await getAccueil\(\);/);
  assert.match(accueil, /const tourLu = rail\.tour;/);
  assert.doesNotMatch(accueil, /nombreDuTour\(|lireTourDuJour\(/);
  assert.match(accueil, /<Bloc\s+lecture=\{tourLu\}/);
  assert.match(accueil, /<BoutonTour nombre=\{nombreTour \?\? \{ bons: 0, malNotes: 0 \}\} jour=/);
  const tour = readFileSync("src/app/(app)/(plein-ecran)/tour/page.tsx", "utf8");
  assert.match(tour, /lireLeTour\(supabase, pour\)/);
});

// Décision du patron (17.11.2026) : le tour ne prend que ce qui ferme d'ici après-demain ; la même fenêtre partout où il lit et
// où il écrit (l'empreinte de la carte groupée en dépend).
test("lot 6 : la fenêtre d'ici après-demain, la même pour la lecture, la suite, le nombre de l'accueil et l'écart groupé", async () => {
  const { TOUR_JOURS_DEFAUT } = await import("@/chantiers/lecture-tour");
  assert.equal(TOUR_JOURS_DEFAUT, 2);
  // Une seule constante : celle de la base (lecture-tour.ts), plus d'autre fenêtre côté écran.
  for (const f of ["src/chantiers/tour.ts", "src/app/(app)/_tour/tour-du-jour.ts", "src/app/(app)/_tour/actions.ts"]) assert.ok(!/FENETRE_DU/.test(readFileSync(f, "utf8")), f);
  const tour = readFileSync("src/app/(app)/_tour/tour-du-jour.ts", "utf8");
  const actions = readFileSync("src/app/(app)/_tour/actions.ts", "utf8");
  assert.match(tour, /lireTourDuJour\(client, \{ entreprises, jours: TOUR_JOURS_DEFAUT,/);
  // Le nombre du bouton de l'accueil : lu avec la même fenêtre (lecture-tour.ts), et rendu avec elle par la lecture de l'accueil
  // (la fonction accueil de la base appelle le tour pour 2 jours, sans ligne, 50 mal notés au plus).
  assert.match(readFileSync("src/chantiers/lecture-tour.ts", "utf8"), /nombresDuBouton\(await lireNombresDuTour\(client, entreprises, TOUR_JOURS_DEFAUT\)\)/);
  assert.match(readFileSync("supabase/migrations/20261119100000_lecture_de_l_accueil.sql", "utf8"), /v_tour := public\.tour_du_jour_sur\(v_rail, p_companies, 2, 0, 0, 50\);/);
  assert.match(actions, /ecarterLesMalNotes\(supabase, \{ entreprises: choix, jours: TOUR_JOURS_DEFAUT,/);
  assert.match(actions, /lireTourDuJour\(supabase, \{ entreprises: choix, jours: TOUR_JOURS_DEFAUT,/);
  // Aucun appel du tour sans sa fenêtre, passée en clair (tri_ecarter_mal_notes n'a pas de défaut).
  for (const source of [tour, actions]) {
    for (const appel of source.match(/(lireTourDuJour|ecarterLesMalNotes)\([^)]*\)/g) ?? []) assert.match(appel, /TOUR_JOURS_DEFAUT/, appel);
  }
  // Une lecture simulée reçoit bien p_jours = 2.
  const appels: Rpc[] = [];
  await nombreDuTour(client(() => ({ jour: "2026-11-17", total: 0, lignes: [], suite: 0, sans_note: 0, presses: 0, a_trier: 0, offres_a_decider: 0, mal_notes: { total: 0, lignes: [], empreinte: "e" } }), appels), null);
  assert.equal(appels[0].args.p_jours, 2);
});

// Le dernier tour de corrections, branché à l'écran (les phrases sont testées dans src/chantiers/tour.test.ts).
test("écran du tour : les corrections du relecteur et de l'ergonome sont branchées", () => {
  const ecran = readFileSync("src/app/(app)/(plein-ecran)/tour/ecran-tour.tsx", "utf8");
  // 2. Le tour vide après des passées : « Revoir les chantiers passés » reste offert.
  assert.match(ecran, /revoirPassees=\{passesDuJour\.size > 0 \?/);
  // 5. La carte groupée montre la note de l'entreprise choisie.
  assert.match(ecran, /noteDansLaGroupee\(notesADecider\(l\), choix\)/);
  // 6. Ses lignes ouvrent le chantier, avec retour au tour.
  assert.match(ecran, /href=\{`\/chantiers\/\$\{l\.projectId\}\?depuis=tour`\}/);
  // 7. Les lettres annoncées sous la question, avant l'appui.
  assert.match(ecran, /lettresAnnoncees\(enCours\.sorte, pourQui\)/);
  // 8. « Passer » d'un chantier qui ferme aujourd'hui ; la fin compte ceux qui ne reviendront pas.
  assert.match(ecran, /montrer\(textePasseDuTour\(ligne, lieuDuTour\(ligne\), jour\)\)/);
  assert.match(ecran, /passeesSansRetour: sansRetour/);
  // 9. « Annuler » de l'écart groupé dit ce qui est de nouveau à trier.
  assert.match(ecran, /montrer\(messageAnnulationGroupe\(suite\.ecartes, a\)\)/);
  // La fin compte les chantiers rendus à trier par la base, jamais tous ceux de l'écart (relecteur).
  assert.match(ecran, /fini\(\{ ecartes: 0, laisses: a\.chantiers \}\)/);
  assert.doesNotMatch(ecran, /laisses: suite\.ecartes/);
  // La carte groupée n'est pas « 12 sur 12 ».
  assert.match(ecran, /libelle="Pour finir"/);
});

// Raccord final (ergonome 2, N6 et N9) : l'accueil reprend un tour commencé ; dans le tour, les raisons tiennent à 360 × 640.
test("l'accueil dit « Reprendre le tour » ; les raisons du tour sur deux colonnes", () => {
  const bouton = readFileSync("src/app/(app)/_tour/bouton-tour.tsx", "utf8");
  const libelle = readFileSync("src/app/(app)/_tour/libelle-tour.tsx", "utf8");
  const accueil = readFileSync("src/app/(app)/(coque)/page.tsx", "utf8");
  assert.match(bouton, /<LibelleTour jour=\{jour\} choix=\{choix\} \/>/);
  // Lu après l'arrivée de la page (le serveur ne voit pas l'onglet) : d'abord « Faire le tour ».
  assert.match(libelle, /useSyncExternalStore\(\s*rien,\s*\(\) => lireOnglet\(cleEnCours\(jour, choix\)\),\s*\(\) => null,?\s*\)/);
  assert.match(libelle, /texteBoutonReprise\(lireEnCours\(brut\)\) \?\? "Faire le tour"/);
  assert.match(accueil, /jour=\{todayZurich\(\)\} choix=\{choix\?\.id \?\? null\} \/>/);
  const decisions = readFileSync("src/app/(app)/_decisions/decisions.tsx", "utf8");
  // Contrôle d'ensemble (G1) : les deux colonnes partout, plus seulement dans le tour.
  assert.match(decisions, /<div className="grid grid-cols-2 gap-2">\s*\{RAISONS/);
});

// « Annuler » de l'écart groupé (relecteur) : la fin compte les chantiers que la base a rendus à trier (`chantiers`), pas ceux
// de l'écart entier ; une réponse sans `chantiers` en compte 0 ; un refus passe tel quel.
test("« Annuler » de l'écart groupé rend les chantiers que la base a remis à trier", async () => {
  const appels: Rpc[] = [];
  const enPartie = await annulerLeGroupe(
    client(() => ({ n: 9, deja: 2, gestes_annules: 4, gestes_deja: 1, brouillons_rendus: 0, chantiers: ["p1", "p2", "p3"] }), appels),
    ["g1", "g2"],
  );
  assert.equal(appels[0].nom, "tri_annuler_gestes");
  assert.deepEqual(appels[0].args.p_gestes, ["g1", "g2"]);
  assert.deepEqual(enPartie, { n: 9, gestesAnnules: 4, gestesDeja: 1, deja: 2, chantiers: 3 });
  const rien = await annulerLeGroupe(client(() => ({ n: 0, deja: 0, gestes_annules: 0, gestes_deja: 5, brouillons_rendus: 0, chantiers: [] })), ["g1"]);
  assert.equal("error" in rien ? -1 : rien.chantiers, 0);
  const sans = await annulerLeGroupe(client(() => ({ n: 2, deja: 0, gestes_annules: 1, gestes_deja: 0 })), ["g1"]);
  assert.equal("error" in sans ? -1 : sans.chantiers, 0);
  const refus = await annulerLeGroupe(
    { rpc: async () => ({ data: null, error: { message: "réservé à l'équipe" } }) } as unknown as Parameters<typeof annulerLeGroupe>[0],
    ["g1"],
  );
  assert.deepEqual(refus, { error: "Annulation impossible : réservé à l'équipe" });
});
