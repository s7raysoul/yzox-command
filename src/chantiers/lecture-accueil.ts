import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { pourLeJournal } from "@/lib/journal";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { enDernier } from "@/lib/supabase/file-lectures";
import { lireAttestationsARenouveler, lireLettresEtOffres, type AttestationARenouveler } from "@/lettres/lecture";
import type { LigneLettres } from "@/lettres/vos-lettres";
import {
  FONCTION_ABSENTE,
  lancerAujourdhui,
  LIGNES_MAX,
  listeDeLaReponse,
  pageDeLaReponse,
  type ChoixEntreprises,
  type LecturesAujourdhui,
  type ListeLue,
  type PageChantiers,
} from "./lecture";
import { lireNombresDuBouton, nombresDuBouton, TOUR_MAL_NOTES_DEFAUT, tourDeLaReponse } from "./lecture-tour";
import type { Liste } from "./rail";

// L'accueil en une seule lecture (fonction SQL accueil, migration 20261119100000) : tout ce que l'écran Aujourd'hui lisait en
// huit à seize appels (« À trier » et les nombres, les listes, le tour, les lettres, les choses à faire, les attestations, les
// décomptes) vient d'un seul calcul du rail. Les nombres par entreprise (la rangée « Par entreprise ») ont leur propre lecture. La base de production fait passer les lectures
// lourdes une par une : chaque lecture économisée compte en entier.
//
// Chaque partie de la réponse est ce que rendait l'appel qu'elle remplace : elle passe par le même lecteur, avec les mêmes
// garde-fous (réponse incomplète, liste coupée). Si la base ne connaît pas encore la fonction (code à la mise en ligne avant
// la migration, liste des fonctions pas encore relue), l'écran retombe sur ses lectures d'avant, une par une, et le journal
// du serveur le dit.

type Client = SupabaseClient<Database>;

/** Les étapes après Nouveau, dans l'ordre du rail. */
const ETAPES_SUIVANTES = ["garde", "contacte", "devis", "signe"] as const;

/** Une ligne de day_gestures, telle que la base la rend. */
export type LigneDuJour = Database["public"]["Functions"]["day_gestures"]["Returns"][number];

/** Les décomptes et les choses à faire du jour, tels que l'accueil les rend (day_counts et day_gestures pour son jour et son entreprise). */
export type DuJour = { jour: string; dayCounts: Json; dayGestures: LigneDuJour[] };

/** L'accueil lu : chaque partie comme la rendait sa lecture d'avant. */
export type AccueilLu = {
  /** « À trier » (ses premières lignes) et les nombres du jour (chiffresBruts : tels que la base les rend). */
  trier: PageChantiers & { chiffresBruts: unknown };
  /** Les appels d'offres qui ferment bientôt ; null : les nombres disent qu'il n'y en a aucun. */
  decider: ListeLue | null;
  /** Tout le rail de l'écran, comme lireAujourdhui : « À trier », les appels d'offres à décider, Gardé à Signé. */
  tout: PageChantiers & { chiffresBruts: unknown };
  /** Les nombres du bouton « Faire le tour » : les bons (douze au plus), les mal notés. */
  tour: { bons: number; malNotes: number };
  lettres: LigneLettres[];
  attestations: AttestationARenouveler[];
  duJour: DuJour;
};

const tableau = (v: unknown, quoi: string): unknown[] => {
  if (!Array.isArray(v)) throw new Error(`Lecture de l'accueil impossible : ${quoi} absent de la réponse.`);
  return v;
};

/**
 * La réponse de la fonction accueil, lue partie par partie avec les lecteurs des appels qu'elle remplace. Une partie absente
 * ou coupée lève (jamais un écran rempli à moitié sans le dire). aTrier : les lignes demandées pour « À trier ».
 */
export function accueilDeLaReponse(data: unknown, aTrier: number): AccueilLu {
  const a = (data ?? {}) as Record<string, unknown>;
  const { page: trier, chiffresBruts } = pageDeLaReponse(a.a_trier, { liste: "a_trier", parPage: aTrier, depart: 0 });
  const listes = (a.listes && typeof a.listes === "object" ? a.listes : {}) as Record<string, unknown>;
  const c = trier.chiffres;
  // Une liste que les nombres disent vide n'est pas rendue (null) : la règle de lireAujourdhui. Une liste attendue et absente lève.
  const lire = (liste: Liste, nombre: number): ListeLue | null => {
    const brute = listes[liste];
    if (brute === null || brute === undefined) {
      if (nombre > 0) throw new Error(`Lecture de l'accueil impossible : la liste « ${liste} » compte ${nombre} chantiers et n'est pas rendue.`);
      return null;
    }
    return listeDeLaReponse(brute, { liste, parPage: LIGNES_PAR_LISTE, depart: 0 });
  };
  const decider = lire("offres_a_decider", c.offresADecider);
  const suivantes = ETAPES_SUIVANTES.map((liste) => lire(liste, c.etapes[liste]));
  const vues = new Set<string>();
  const lignes = [...trier.lignes, ...[decider, ...suivantes].flatMap((l) => l?.lignes ?? [])].filter((l) => !vues.has(l.cle) && vues.add(l.cle));
  const tour = tourDeLaReponse(a.tour, { plafond: 0, depuis: 0, plafondMal: TOUR_MAL_NOTES_DEFAUT });
  // Le jour de Zurich du calcul, AAAA-MM-JJ : le même contrôle que pour une page (pageDeLaReponse).
  if (typeof a.jour !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(a.jour)) throw new Error("Lecture de l'accueil impossible : jour absent ou illisible dans la réponse.");
  if (a.day_counts === null || typeof a.day_counts !== "object") throw new Error("Lecture de l'accueil impossible : décomptes absents de la réponse.");
  return {
    trier: { ...trier, chiffresBruts },
    decider,
    tout: { ...trier, liste: null, total: lignes.length, apres: 0, lignes, suite: true, chiffresBruts },
    tour: nombresDuBouton({ bons: tour.total, malNotes: tour.malNotes.total }),
    // Les types générés disent toutes les colonnes non nulles : la ligne est relue telle que la base la rend (LigneLettres).
    lettres: tableau(a.lettres_et_offres, "lettres et offres") as LigneLettres[],
    attestations: tableau(a.attestations_a_renouveler, "attestations") as AttestationARenouveler[],
    duJour: { jour: a.jour, dayCounts: a.day_counts as Json, dayGestures: tableau(a.day_gestures, "choses à faire") as LigneDuJour[] },
  };
}

/** L'erreur dit-elle que la base ne connaît pas la fonction accueil ? */
export function accueilAbsent(erreur: unknown): boolean {
  return Boolean(erreur && typeof erreur === "object" && (erreur as { code?: unknown }).code === FONCTION_ABSENTE);
}

/**
 * Le nombre de lignes demandé pour chacune des cinq listes de l'accueil (la fonction n'a qu'une limite pour les cinq) : le
 * plus que la base rende. L'écran ne montre que quelques lignes de chaque étape (quatre tuiles sur le grand écran), mais il
 * tire aussi de ces listes toutes les lignes qui demandent un geste, où qu'elles soient dans la liste (rangée par note, puis
 * par échéance) : les offres gardées à rendre (carte « À rendre » et phrase du matin), les questions et les relances (« À
 * relire et envoyer », avec leur nombre), les lettres bloquées (« Dont 5 offres qui attendent vos coordonnées »), le devis à
 * finir ou le client à qui répondre que la phrase nomme. Une limite plus basse les retirerait sans le dire : essai du
 * 19.11.2026 (transaction annulée, une entreprise qui garde tout : 1 605 gardés), les 12 offres à rendre sont aux rangs 207
 * à 233 de Gardé ; à 100 lignes ou moins, la carte « À rendre » n'en reçoit plus aucune. Pour demander moins, il faut que la
 * base rende ces lignes dans leurs propres listes.
 */
export const LIGNES_PAR_LISTE = LIGNES_MAX;

/**
 * L'accueil en une lecture, pour ces entreprises (null ou vide : toutes). Les nombres par entreprise ne sont pas demandés
 * (p_par_entreprise => false) : en « Toutes », ils doublaient le temps de la lecture pour une rangée que le téléphone et le
 * grand écran ne montrent pas ; la rangée a sa propre lecture, après le reste (lireNouveauParEntreprise). Si la base ne
 * connaît pas encore ce paramètre (PGRST202), la même lecture est redemandée sans lui. Une erreur lève, avec le code de la
 * base (PGRST202 : fonction absente).
 */
export async function lireAccueil(client: Client, entreprises: ChoixEntreprises, aTrier = 8): Promise<AccueilLu> {
  const demande = {
    p_companies: entreprises && entreprises.length > 0 ? [...entreprises] : undefined,
    p_a_trier: aTrier,
    p_limite: LIGNES_PAR_LISTE,
  };
  let { data, error } = await client.rpc("accueil", { ...demande, p_par_entreprise: false });
  if (error?.code === FONCTION_ABSENTE) ({ data, error } = await client.rpc("accueil", demande));
  if (error) throw erreurDeLecture("Lecture de l'accueil impossible", error);
  return accueilDeLaReponse(data, aTrier);
}

/** Ce que l'écran Aujourd'hui attend de ses lectures, d'où qu'elles viennent (l'accueil en une lecture, ou les lectures d'avant). */
export type LecturesAccueil = LecturesAujourdhui & {
  /** « Vos lettres et offres » ; null : lecture manquée. */
  lettres: Promise<LigneLettres[] | null>;
  /** Les nombres du bouton « Faire le tour » ; null : lecture manquée (pas de bouton). */
  tour: Promise<{ bons: number; malNotes: number } | null>;
  /** Les attestations à renouveler ; null : lecture manquée. */
  attestations: Promise<AttestationARenouveler[] | null>;
  /** Les décomptes et les choses à faire du jour, quand l'accueil les a rendus ; null : à lire à part (repli) ou lecture manquée. */
  duJour: Promise<DuJour | null>;
  /** L'écran est-il retombé sur ses lectures d'avant (la base ne connaît pas la fonction accueil) ? */
  repli: Promise<boolean>;
};

/** Les lectures d'avant l'accueil en une lecture, lancées dans l'ordre de l'écran (le chemin de f33cd662, tel quel). */
function lancerLesLecturesDAvant(client: Client, entreprises: ChoixEntreprises, aTrier: number) {
  const choix = entreprises && entreprises.length > 0 ? entreprises : null;
  // 1. « À trier » et les nombres ; dès qu'ils sont là, les listes non vides. 2. Les lettres. 3. Après les listes : le tour.
  // 4. En dernier dans la file : les attestations (« Aussi à faire »). Les rappels se lisent à part (getRappels).
  const rail = lancerAujourdhui(client, entreprises, aTrier);
  const lettres = lireLettresEtOffres(client, choix);
  const tour = rail.listesLancees.then(() => lireNombresDuBouton(client, entreprises));
  const attestations = enDernier(() => lireAttestationsARenouveler(client, choix));
  return { rail, lettres, tour, attestations };
}

/** Une promesse dont l'échec est attendu ailleurs : ne passe jamais pour un rejet oublié dans les journaux du serveur. */
function tenue<T>(promesse: Promise<T>): Promise<T> {
  promesse.catch(() => undefined);
  return promesse;
}

/**
 * Les lectures de l'écran Aujourd'hui : l'accueil en une lecture, d'où tout est tiré. Si la base ne connaît pas la fonction
 * (PGRST202), les lectures d'avant sont lancées à sa place, une fois, et le journal du serveur le dit. Une autre erreur de
 * l'accueil est un échec : « À trier » lève (l'écran dit son message avec « Réessayer »), le reste est null, sans relancer de
 * lectures lourdes derrière une base qui ne répond pas.
 */
export function lancerAccueil(client: Client, entreprises: ChoixEntreprises, aTrier = 8): LecturesAccueil {
  const accueil = tenue(lireAccueil(client, entreprises, aTrier));
  let avant: ReturnType<typeof lancerLesLecturesDAvant> | null = null;
  /** Les lectures d'avant si la fonction manque (lancées une seule fois) ; null : l'accueil a échoué pour une autre raison. */
  const secours = (erreur: unknown) => {
    if (!accueilAbsent(erreur)) return null;
    if (!avant) {
      console.error("Aujourd'hui : la base ne connaît pas la fonction accueil, l'écran lit ses lectures d'avant", pourLeJournal(erreur));
      avant = lancerLesLecturesDAvant(client, entreprises, aTrier);
    }
    return avant;
  };
  /** Une partie de l'écran : tirée de l'accueil ; des lectures d'avant si la fonction manque ; sinon l'échec de l'accueil. */
  const partie = <T>(deLAccueil: (a: AccueilLu) => T, dAvant: (l: NonNullable<typeof avant>) => Promise<T>): Promise<T> =>
    tenue(
      accueil.then(deLAccueil, (erreur: unknown) => {
        const l = secours(erreur);
        if (!l) throw erreur;
        return dAvant(l);
      }),
    );
  /** Une partie qui ne lève pas : `manque` quand l'accueil a échoué. */
  const partieSure = <T>(deLAccueil: (a: AccueilLu) => T, dAvant: (l: NonNullable<typeof avant>) => Promise<T>, manque: T): Promise<T> =>
    accueil.then(deLAccueil, (erreur: unknown) => {
      const l = secours(erreur);
      return l ? dAvant(l) : manque;
    });
  return {
    trier: partie((a) => a.trier, (l) => l.rail.trier),
    decider: partie((a) => a.decider, (l) => l.rail.decider),
    tout: partie((a) => a.tout, (l) => l.rail.tout),
    listesLancees: accueil.then(
      () => undefined,
      (erreur: unknown) => secours(erreur)?.rail.listesLancees,
    ),
    lettres: partieSure<LigneLettres[] | null>((a) => a.lettres, (l) => l.lettres, null),
    tour: partieSure<{ bons: number; malNotes: number } | null>((a) => a.tour, (l) => l.tour, null),
    attestations: partieSure<AttestationARenouveler[] | null>((a) => a.attestations, (l) => l.attestations, null),
    duJour: partieSure<DuJour | null>((a) => a.duJour, () => Promise.resolve(null), null),
    repli: accueil.then(
      () => false,
      (erreur: unknown) => accueilAbsent(erreur),
    ),
  };
}
