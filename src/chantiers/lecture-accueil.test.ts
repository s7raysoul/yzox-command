import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { lireAujourdhui } from "./lecture";
import { accueilAbsent, accueilDeLaReponse, lancerAccueil, lireAccueil } from "./lecture-accueil";

// L'accueil en une lecture : les mêmes blocs qu'avec les lectures d'avant ; le repli si la base ne connaît pas la fonction.

const CHIFFRES = {
  offres_a_rendre: 0,
  offres_a_decider: 2,
  a_trier: 1245,
  a_relire: 0,
  questions_a_envoyer: 0,
  questions_prochain_delai: null,
  en_attente_infos: 0,
  devis_a_envoyer: 0,
  devis_a_completer: 0,
  relances: 0,
  offres_gardees_a_rendre: 0,
  messages_clients: 0,
  messages_clients_depuis: null,
  en_bloc: 0,
  groupes: 0,
  groupes_detail: [],
  etapes: { nouveau: 1247, garde: 1, contacte: 0, devis: 0, signe: 0 },
  hors_rail: { perdu: 0, delai_passe: 0, mis_de_cote: 0, ecarte: 0, plus_tard: 0, en_bloc: 0, hors_metier: 0, clos: 0, reserve: 0 },
};

const ligne = (cle: string, liste: string, etape: string) => ({
  cle,
  project_id: null,
  quote_id: cle.slice(2),
  etape,
  hors_rail: null,
  rang: 1,
  sous_etat: null,
  blocage: null,
  company_ids: [],
  sorte: "appel_offres",
  canton: "VD",
  commune: "Borex",
  titre: "Chantier",
  architecte: null,
  client: null,
  echeance_type: null,
  echeance_on: null,
  echeance_at: null,
  inquiry_end: null,
  offer_deadline: null,
  questions_on: null,
  relance_on: null,
  sent_via: null,
  entre_le: "2026-11-18T09:00:00+00:00",
  trous: 0,
  prix_manquants: 0,
  liasse_regle: null,
  tri: null,
  a_rendre: false,
  a_relire: false,
  questions_a_envoyer: false,
  en_attente_infos: false,
  devis_a_envoyer: false,
  devis_a_completer: false,
  relance_a_faire: false,
  listes: [liste],
});

const page = (liste: string, etape: string, avecNombres: boolean) => {
  const lignes = liste === "a_trier" ? [ligne("q:00000000-0000-4000-8000-0000000000a1", "a_trier", "nouveau")] : [ligne(`q:00000000-0000-4000-8000-0000000000${liste === "garde" ? "b1" : "c1"}`, liste, etape)];
  return { jour: "2026-11-19", ...(avecNombres ? { chiffres: CHIFFRES } : {}), liste, total: lignes.length, apres: 0, suite: false, lignes };
};
const TOUR = { jour: "2026-11-19", total: 30, lignes: [], suite: 30, sans_note: 0, presses: 30, a_trier: 1245, offres_a_decider: 2, mal_notes: { total: 53, lignes: [], empreinte: "e" } };
const LETTRES = [{ famille: "lettres_a_relire", famille_ordre: 1, rang: 1, draft_id: "d1", project_id: "p1" }];
const ATTESTATIONS = [{ entreprise: "e1", document: "doc" }];
const GESTES = [{ kind: "mise_en_route", id: "g1", ref: "entreprise", company_id: null }];

/** La réponse de la fonction accueil pour ces nombres : chaque partie telle que la rend l'appel qu'elle remplace. */
const REPONSE = {
  jour: "2026-11-19",
  a_trier: page("a_trier", "nouveau", true),
  listes: { offres_a_decider: page("offres_a_decider", "nouveau", false), garde: page("garde", "garde", false), contacte: null, devis: null, signe: null },
  tour: TOUR,
  par_entreprise: null,
  lettres_et_offres: LETTRES,
  day_counts: { drafts_letters_ready: 2 },
  day_gestures: GESTES,
  attestations_a_renouveler: ATTESTATIONS,
};

type Appel = { fn: string; args: Record<string, unknown> };

/** Faux client : la fonction accueil répond (ou manque, ou tombe en panne) ; les lectures d'avant répondent comme la base. */
function client(accueil: "repond" | "sans_parametre" | "absente" | "panne") {
  const appels: Appel[] = [];
  const c = {
    async rpc(fn: string, args: Record<string, unknown> = {}) {
      appels.push({ fn, args });
      if (fn === "accueil") {
        if (accueil === "absente" || (accueil === "sans_parametre" && "p_par_entreprise" in args)) {
          return { data: null, error: { code: "PGRST202", message: "Could not find the function public.accueil in the schema cache" } };
        }
        if (accueil === "panne") return { data: null, error: { code: "57014", message: "canceling statement due to statement timeout" } };
        return { data: REPONSE, error: null };
      }
      if (fn === "chantiers_page") {
        const liste = String(args.p_liste);
        return { data: page(liste, liste === "garde" ? "garde" : "nouveau", args.p_chiffres !== false), error: null };
      }
      if (fn === "tour_du_jour") return { data: TOUR, error: null };
      if (fn === "lettres_et_offres") return { data: LETTRES, error: null };
      if (fn === "attestations_a_renouveler") return { data: ATTESTATIONS, error: null };
      return { data: null, error: { code: "X", message: `fonction inattendue : ${fn}` } };
    },
  } as unknown as SupabaseClient<Database>;
  return { client: c, appels };
}

/** Le journal du serveur pendant un essai. */
async function avecJournal<T>(f: () => Promise<T>): Promise<{ rendu: T; journal: string[] }> {
  const journal: string[] = [];
  const erreur = console.error;
  console.error = (...args: unknown[]) => void journal.push(String(args[0]));
  try {
    return { rendu: await f(), journal };
  } finally {
    console.error = erreur;
  }
}

test("l'accueil en UNE lecture : toutes les parties de l'écran en sont tirées, pour le choix d'entreprises demandé", async () => {
  const { client: c, appels } = client("repond");
  const lu = lancerAccueil(c, ["00000000-0000-4000-8000-0000000000e1"]);
  const [trier, decider, tout, lettres, tour, attestations, duJour, repli] = await Promise.all([lu.trier, lu.decider, lu.tout, lu.lettres, lu.tour, lu.attestations, lu.duJour, lu.repli]);
  await lu.listesLancees;
  // Une seule lecture, sans les nombres par entreprise (ils ont leur propre lecture, après le reste de l'écran).
  assert.deepEqual(appels, [{ fn: "accueil", args: { p_companies: ["00000000-0000-4000-8000-0000000000e1"], p_a_trier: 8, p_limite: 500, p_par_entreprise: false } }]);
  assert.equal(repli, false);
  assert.equal(trier.jour, "2026-11-19");
  assert.equal(trier.chiffres.etapes.nouveau, 1247);
  assert.equal(trier.chiffresBruts, REPONSE.a_trier.chiffres, "les nombres tels que la base les rend (les nombres du matin y sont lus)");
  assert.deepEqual(decider?.lignes.map((l) => l.cle), ["q:00000000-0000-4000-8000-0000000000c1"]);
  assert.deepEqual(tout.lignes.map((l) => l.cle), ["q:00000000-0000-4000-8000-0000000000a1", "q:00000000-0000-4000-8000-0000000000c1", "q:00000000-0000-4000-8000-0000000000b1"]);
  // Le bouton du tour : douze bons au plus, et les mal notés.
  assert.deepEqual(tour, { bons: 12, malNotes: 53 });
  assert.equal(lettres, LETTRES);
  assert.equal(attestations, ATTESTATIONS);
  assert.deepEqual(duJour, { jour: "2026-11-19", dayCounts: { drafts_letters_ready: 2 }, dayGestures: GESTES });
  // « Toutes » : aucune entreprise passée à la base.
  const toutes = client("repond");
  await lireAccueil(toutes.client, null);
  assert.equal(toutes.appels[0].args.p_companies, undefined);
});

test("l'accueil rend le même rail que les lectures d'avant (mêmes lignes, même ordre, mêmes nombres)", async () => {
  const avant = await lireAujourdhui(client("absente").client, null);
  const apres = accueilDeLaReponse(REPONSE, 8).tout;
  assert.deepEqual(apres, avant);
});

test("une réponse de l'accueil incomplète lève : jamais un écran rempli à moitié sans le dire", () => {
  assert.throws(() => accueilDeLaReponse({ ...REPONSE, a_trier: null }, 8), /réponse incomplète/);
  // Une liste que les nombres disent non vide et qui n'est pas rendue.
  assert.throws(() => accueilDeLaReponse({ ...REPONSE, listes: { ...REPONSE.listes, garde: null } }, 8), /« garde » compte 1 chantiers et n'est pas rendue/);
  assert.throws(() => accueilDeLaReponse({ ...REPONSE, tour: null }, 8), /Lecture du tour impossible/);
  assert.throws(() => accueilDeLaReponse({ ...REPONSE, lettres_et_offres: null }, 8), /lettres et offres absent/);
  assert.throws(() => accueilDeLaReponse({ ...REPONSE, day_counts: null }, 8), /décomptes absents/);
  // Le jour : AAAA-MM-JJ, comme pour une page.
  assert.throws(() => accueilDeLaReponse({ ...REPONSE, jour: null }, 8), /jour absent ou illisible/);
  assert.throws(() => accueilDeLaReponse({ ...REPONSE, jour: "19.11.2026" }, 8), /jour absent ou illisible/);
  // Un compte qui ne voit rien (pas membre de l'équipe) : tout à zéro, aucune liste, et la réponse se lit sans erreur.
  const zero = { ...CHIFFRES, offres_a_decider: 0, a_trier: 0, etapes: { nouveau: 0, garde: 0, contacte: 0, devis: 0, signe: 0 } };
  const vide = accueilDeLaReponse(
    {
      jour: "2026-11-19",
      a_trier: { jour: "2026-11-19", chiffres: zero, liste: "a_trier", total: 0, apres: 0, suite: false, lignes: [] },
      listes: { offres_a_decider: null, garde: null, contacte: null, devis: null, signe: null },
      tour: { ...TOUR, total: 0, suite: 0, presses: 0, a_trier: 0, offres_a_decider: 0, mal_notes: { total: 0, lignes: [], empreinte: "" } },
      par_entreprise: {},
      lettres_et_offres: [],
      day_counts: {},
      day_gestures: [],
      attestations_a_renouveler: [],
    },
    8,
  );
  assert.deepEqual([vide.tout.lignes.length, vide.tour, vide.lettres.length], [0, { bons: 0, malNotes: 0 }, 0]);
});

test("repli : la base ne connaît pas la fonction accueil (PGRST202) : les lectures d'avant, dans l'ordre de l'écran, et le journal le dit", async () => {
  const { client: c, appels } = client("absente");
  const { rendu, journal } = await avecJournal(async () => {
    const lu = lancerAccueil(c, null);
    return Promise.all([lu.trier, lu.decider, lu.tout, lu.lettres, lu.tour, lu.attestations, lu.duJour, lu.repli, lu.listesLancees]);
  });
  const [trier, decider, tout, lettres, tour, attestations, duJour, repli] = rendu;
  assert.equal(repli, true);
  // Les lectures d'avant : « À trier » et les nombres d'abord, les lettres, puis les listes non vides, le tour, les attestations.
  assert.deepEqual(appels.map((a) => (a.fn === "chantiers_page" ? `chantiers_page:${a.args.p_liste}` : a.fn)).sort(), [
    "accueil",
    "accueil",
    "attestations_a_renouveler",
    "chantiers_page:a_trier",
    "chantiers_page:garde",
    "chantiers_page:offres_a_decider",
    "lettres_et_offres",
    "tour_du_jour",
  ]);
  // La fonction est demandée avec le paramètre, puis sans lui, et pas une fois de plus.
  assert.deepEqual(appels.slice(0, 2).map((a) => [a.fn, "p_par_entreprise" in a.args]), [["accueil", true], ["accueil", false]]);
  assert.equal(appels[2].args.p_liste, "a_trier", "la première lecture de l'écran d'abord");
  // Les mêmes blocs qu'avec l'accueil.
  assert.deepEqual(tout, accueilDeLaReponse(REPONSE, 8).tout);
  assert.equal(trier.chiffres.etapes.nouveau, 1247);
  assert.equal(decider?.lignes.length, 1);
  assert.deepEqual(tour, { bons: 12, malNotes: 53 });
  assert.equal(lettres, LETTRES);
  assert.equal(attestations, ATTESTATIONS);
  // Les choses à faire du jour ne viennent pas de l'accueil : lues à part.
  assert.equal(duJour, null);
  assert.equal(journal.length, 1, "dit une fois au journal du serveur");
  assert.match(journal[0], /la base ne connaît pas la fonction accueil, l'écran lit ses lectures d'avant/);
});

test("échec de l'accueil (autre que la fonction absente) : « À trier » lève, le reste manque, aucune lecture lourde relancée derrière", async () => {
  const { client: c, appels } = client("panne");
  const { journal } = await avecJournal(async () => {
    const lu = lancerAccueil(c, null);
    await assert.rejects(lu.trier, /Lecture de l'accueil impossible : canceling statement/);
    await assert.rejects(lu.decider, /Lecture de l'accueil impossible/);
    await assert.rejects(lu.tout, /Lecture de l'accueil impossible/);
    assert.deepEqual(await Promise.all([lu.lettres, lu.tour, lu.attestations, lu.duJour, lu.repli]), [null, null, null, null, false]);
    await lu.listesLancees;
  });
  assert.deepEqual(appels.map((a) => a.fn), ["accueil"]);
  assert.deepEqual(journal, []);
  assert.equal(accueilAbsent(Object.assign(new Error("x"), { code: "PGRST202" })), true);
  assert.equal(accueilAbsent(Object.assign(new Error("x"), { code: "57014" })), false);
  assert.equal(accueilAbsent(null), false);
});

test("la base connaît la fonction accueil mais pas encore le paramètre p_par_entreprise : la même lecture, redemandée sans lui", async () => {
  // PostgREST répond PGRST202 à un paramètre nommé inconnu (vérifié sur la base locale le 19.11.2026).
  const { client: c, appels } = client("sans_parametre");
  const { rendu, journal } = await avecJournal(async () => {
    const lu = lancerAccueil(c, null);
    return Promise.all([lu.tout, lu.tour, lu.repli]);
  });
  assert.deepEqual(appels.map((a) => [a.fn, a.args.p_par_entreprise]), [["accueil", false], ["accueil", undefined]]);
  assert.deepEqual(rendu[0], accueilDeLaReponse(REPONSE, 8).tout);
  assert.deepEqual(rendu[1], { bons: 12, malNotes: 53 });
  assert.equal(rendu[2], false, "pas de repli sur les lectures d'avant : l'accueil a répondu");
  assert.deepEqual(journal, []);
});
