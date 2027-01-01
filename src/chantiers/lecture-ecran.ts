import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { pourLeJournal } from "@/lib/journal";
import { erreurDeLecture } from "@/lib/supabase/base-occupee";
import { enDernier } from "@/lib/supabase/file-lectures";
import {
  depotsDeLaListe,
  FONCTION_ABSENTE,
  garderNombresParEntreprise,
  lancerChantiers,
  LIGNES_MAX,
  lireChiffresDuJour,
  lireNouveauParEntreprise,
  listeDeLaReponse,
  nouveauParEntreprise,
  pageDeLaReponse,
  type ChoixEntreprises,
  type LecturesChantiers,
  type ListeLue,
  type NouveauDUneEntreprise,
  type PageChantiers,
} from "./lecture";
import { lireChiffres, type ChiffresDuJour } from "./rail";
import type { TypeChantier } from "./type-chantier";

// L'écran Chantiers en une seule lecture (fonction SQL chantiers_ecran, migration 20261122100000) : son premier affichage
// lisait Nouveau avec les nombres du jour, puis chaque étape de Gardé à Signé qui n'est pas vide, les nombres sans filtre (avec
// une note minimale) et les nombres par entreprise (en « Toutes ») : jusqu'à sept lectures lourdes l'une après l'autre. La base
// de production les fait passer une par une : chaque lecture économisée compte en entier.
//
// Chaque partie de la réponse est ce que rendait l'appel qu'elle remplace : elle passe par le même lecteur, avec les mêmes
// garde-fous (réponse incomplète, liste coupée). Si la base ne connaît pas encore la fonction (code mis en ligne avant la
// migration, liste des fonctions pas encore relue : PGRST202), l'écran retombe sur ses lectures d'avant, une par une, et le
// journal du serveur le dit. Les décomptes de la coque (day_counts) ne sont pas demandés ici : la mise en page les lit à part.

type Client = SupabaseClient<Database>;

/** Les étapes après Nouveau, dans l'ordre du rail. */
const ETAPES_SUIVANTES = ["garde", "contacte", "devis", "signe"] as const;

/** Lignes lues pour chaque étape de Gardé à Signé (comme lancerChantiers). */
export const LIGNES_PAR_ETAPE = 300;

/** Les réglages de la lecture de l'écran (ceux de lancerChantiers, plus les nombres par entreprise). */
export type OptionsEcran = {
  entreprises?: ChoixEntreprises;
  type?: TypeChantier;
  /** Dans Tout › Devis, le tableau par état lit déjà les devis. Les dépôts et les devis notés depuis une lettre le complètent. */
  devisParEtat?: boolean;
  /** Ancien lien « notés 4 » : la base trouve le départ sur le même ensemble que la page. */
  departNote?: 4 | 3 | 2 | "sans" | null;
  /** Lignes de Nouveau (0 : seulement les nombres, sur une autre étape). */
  limite?: number;
  apres?: number;
  apresCle?: string | null;
  noteMin?: number | null;
  /** Demander les nombres de chaque entreprise active (seulement pour toutes les entreprises). */
  parEntreprise?: boolean;
};

/** Les nombres par entreprise, tels que l'écran les a reçus. */
export type ParEntrepriseLu =
  /** Rendus par la lecture de l'écran ({ "<id>": nombres }, ou null si la base n'en a pas rendu). */
  | { etat: "lu"; valeur: unknown }
  /** Pas demandés (ou la base ne connaît pas la fonction) : à lire à part, comme avant. */
  | { etat: "a_lire" }
  /** Demandés, mais la lecture de l'écran a échoué : rien n'est relu derrière une base qui ne répond pas. */
  | { etat: "manque" };

/** L'écran lu : chaque partie comme la rendait sa lecture d'avant. */
export type EcranLu = {
  /** Nouveau (ses lignes, ou aucune) avec les nombres du jour. */
  nouveau: PageChantiers;
  /** Tout le rail de la page, comme lancerChantiers : Nouveau puis Gardé à Signé ; suite : une de ces étapes dépasse 300 lignes. */
  page: PageChantiers;
  /** Avec une note minimale, les nombres sans filtre ; null sinon. */
  sansFiltre: ChiffresDuJour | null;
  /** Les nombres par entreprise ; undefined : pas demandés. */
  parEntreprise?: unknown;
};

/** Les nombres par entreprise sont-ils demandés ? Seulement pour toutes les entreprises (la base les rend null sinon). */
function demandeParEntreprise({ parEntreprise, entreprises }: OptionsEcran) {
  return Boolean(parEntreprise) && !(entreprises && entreprises.length > 0);
}

function reglages({ limite = 50, apres = 0, apresCle = null, departNote }: OptionsEcran) {
  const parPage = Math.min(Math.max(0, Math.floor(limite)), LIGNES_MAX);
  // Après une clé : la position n'est plus un nombre (p_apres et p_apres_cle ne vont pas ensemble), comme lirePage.
  const depart = apresCle ? 0 : Math.max(0, Math.floor(apres));
  return { parPage, depart, apresCle, departNote: apresCle || depart > 0 ? null : departNote };
}

/**
 * La réponse de chantiers_ecran, lue partie par partie avec les lecteurs des appels qu'elle remplace. Nouveau d'abord ; une
 * étape que les nombres disent vide n'est pas rendue (null) : la règle de lancerChantiers. Une étape attendue et absente, ou
 * coupée, lève (jamais une liste coupée sans le dire).
 */
export function ecranDeLaReponse(data: unknown, options: OptionsEcran): EcranLu {
  const nouveau = nouveauDeLaReponse(data, options);
  return { nouveau, page: pageDeLEcran(data, nouveau, options.devisParEtat), sansFiltre: sansFiltreDeLaReponse(data, options), ...(demandeParEntreprise(options) ? { parEntreprise: champ(data, "par_entreprise") ?? null } : {}) };
}

function champ(data: unknown, cle: string): unknown {
  return data !== null && typeof data === "object" ? (data as Record<string, unknown>)[cle] : undefined;
}

function nouveauDeLaReponse(data: unknown, options: OptionsEcran): PageChantiers {
  const { parPage, depart, apresCle, departNote } = reglages(options);
  const nouveau = champ(data, "nouveau");
  const position = departNote ? champ(nouveau, "apres") : depart;
  if (typeof position !== "number" || !Number.isSafeInteger(position) || position < 0) {
    throw new Error("Lecture des chantiers impossible : position de départ manquante.");
  }
  return pageDeLaReponse(nouveau, { liste: "nouveau", parPage, depart: position, apresCle }).page;
}

function sansFiltreDeLaReponse(data: unknown, { noteMin = null }: OptionsEcran): ChiffresDuJour | null {
  return noteMin ? lireChiffres(champ(data, "sans_filtre")) : null;
}

function pageDeLEcran(data: unknown, nouveau: PageChantiers, devisParEtat = false): PageChantiers {
  const etapes = (champ(data, "etapes") ?? {}) as Record<string, unknown>;
  const suites: NonNullable<PageChantiers["suitesEtapes"]> = {};
  let totalSuivisDevis = 0;
  let depots: Pick<PageChantiers, "offresDeposees"> = {};
  const suivantes: (ListeLue | null)[] = ETAPES_SUIVANTES.map((liste) => {
    const nombre = nouveau.chiffres.etapes[liste];
    const brute = etapes[liste];
    if (brute === null || brute === undefined) {
      if (nombre > 0) throw new Error(`Lecture des chantiers impossible : l'étape « ${liste} » compte ${nombre} chantiers et n'est pas rendue.`);
      return null;
    }
    const page = listeDeLaReponse(brute, { liste, parPage: LIGNES_PAR_ETAPE, depart: 0 });
    if (liste === "devis") {
      depots = depotsDeLaListe(champ(brute, "offres_deposees"), page.total);
      if (devisParEtat) {
        if (champ(brute, "liste") !== "suivis_devis" || page.total > nombre ||
            page.lignes.some((l) => l.sousEtat !== "offre_deposee" && l.sousEtat !== "devis_note")) {
          throw new Error("Lecture des chantiers impossible : suivis de devis incohérents.");
        }
        totalSuivisDevis = page.total;
      }
    }
    if (page.suite) {
      const cle = champ(brute, "suite_cle");
      if (typeof cle !== "string" || !cle) throw new Error(`Lecture des chantiers impossible : suite de l'étape « ${liste} » manquante.`);
      suites[liste] = cle;
    }
    return page;
  });
  // La première lecture contient les clés de chaque colonne. La suite seule sera lue quand on la demandera.
  const suite = Object.keys(suites).length > 0;
  return {
    ...nouveau, liste: null, lignes: [...nouveau.lignes, ...suivantes.flatMap((l) => l?.lignes ?? [])], suite,
    ...(suite ? { suitesEtapes: suites } : {}),
    ...depots,
    ...(devisParEtat ? { totalSuivisDevis } : {}),
  };
}

/**
 * La même absence dite par Postgres lui-même (42883) : PostgREST croit encore la fonction là et la base ne l'a plus, le court
 * instant où il n'a pas relu sa liste (la fonction vient d'être retirée par le script pour défaire, code encore en ligne).
 */
const FONCTION_ABSENTE_DANS_LA_BASE = "42883";

/** L'erreur dit-elle que la base ne connaît pas la fonction chantiers_ecran (PGRST202, ou 42883 pendant ce court instant) ? */
export function ecranAbsent(erreur: unknown): boolean {
  const code = erreur && typeof erreur === "object" ? (erreur as { code?: unknown }).code : null;
  return code === FONCTION_ABSENTE || code === FONCTION_ABSENTE_DANS_LA_BASE;
}

/**
 * L'appel de chantiers_ecran, sa réponse brute. Une erreur lève avec le code de la base (PGRST202 : fonction absente ;
 * cleRefusee : une clé de suite refusée, 22023, comme lirePage).
 */
async function appelerEcran(client: Client, options: OptionsEcran): Promise<unknown> {
  const { parPage, depart, apresCle, departNote } = reglages(options);
  const { entreprises, type, noteMin = null } = options;
  const choix = entreprises && entreprises.length > 0 ? [...entreprises] : undefined;
  const { data, error } = await client.rpc("chantiers_ecran", {
    p_companies: choix,
    p_limite: parPage,
    p_apres: depart,
    p_note_min: noteMin ?? undefined,
    ...(type ? { p_sorte: type } : {}),
    ...(options.devisParEtat ? { p_devis_par_etat: true } : {}),
    ...(departNote ? { p_depart_note: String(departNote) } : {}),
    ...(apresCle ? { p_apres_cle: apresCle } : {}),
    p_limite_etapes: LIGNES_PAR_ETAPE,
    p_par_entreprise: demandeParEntreprise(options),
    p_decomptes: false,
  });
  if (error) throw erreurDeLecture("Lecture des chantiers impossible", error, { cleRefusee: Boolean(apresCle) && error.code === "22023" });
  return data;
}

/** L'écran en une lecture (sans repli) : une erreur lève. */
export async function lireEcranChantiers(client: Client, options: OptionsEcran): Promise<EcranLu> {
  return ecranDeLaReponse(await appelerEcran(client, options), options);
}

/** Ce que Chantiers attend de ses lectures, d'où qu'elles viennent (la lecture de l'écran, ou les lectures d'avant). */
export type LecturesEcran = LecturesChantiers & {
  /** Avec une note minimale, les nombres sans filtre ; null sinon. Lève si la lecture a échoué. */
  sansFiltre: Promise<ChiffresDuJour | null>;
  /** Les nombres par entreprise ; ne lève jamais. */
  parEntreprise: Promise<ParEntrepriseLu>;
  /** L'écran est-il retombé sur ses lectures d'avant (la base ne connaît pas chantiers_ecran) ? */
  repli: Promise<boolean>;
};

/** Une promesse dont l'échec est attendu ailleurs : ne passe jamais pour un rejet oublié dans les journaux du serveur. */
function tenue<T>(promesse: Promise<T>): Promise<T> {
  promesse.catch(() => undefined);
  return promesse;
}

/**
 * Les lectures de l'écran Chantiers : chantiers_ecran, d'où tout est tiré (Nouveau et les nombres du jour, Gardé à Signé, les
 * nombres sans filtre, les nombres par entreprise si demandés). Si la base ne connaît pas la fonction (PGRST202), les lectures
 * d'avant sont lancées à sa place, dans leur ordre d'avant (lancerChantiers, puis les nombres sans filtre), une fois, et le
 * journal du serveur le dit. Une autre erreur est un échec : Nouveau lève (l'écran dit son message), rien n'est relu derrière.
 * Nouveau ne lit que sa partie de la réponse : une étape illisible ne fait échouer que les étapes, comme avant.
 */
export function lancerEcranChantiers(client: Client, options: OptionsEcran): LecturesEcran {
  const brute = tenue(appelerEcran(client, options));
  // Les anciennes lectures ne savent ni filtrer par type ni trouver le départ par note en une fois.
  // Si la migration manque, signaler l'échec plutôt que montrer les chiffres ou les lignes de « Tout ».
  const repliPossible = (erreur: unknown) => !options.type && !options.departNote && !options.devisParEtat && ecranAbsent(erreur);
  let avant: { chantiers: LecturesChantiers; sansFiltre: Promise<ChiffresDuJour | null> } | null = null;
  const secours = (erreur: unknown) => {
    if (!repliPossible(erreur)) return null;
    if (!avant) {
      console.error("Chantiers : la base ne connaît pas la fonction chantiers_ecran, l'écran lit ses lectures d'avant", pourLeJournal(erreur));
      const { entreprises, limite, apres, apresCle, noteMin } = options;
      const chantiers = lancerChantiers(client, { entreprises, limite, apres, apresCle, noteMin });
      avant = { chantiers, sansFiltre: tenue(noteMin ? lireChiffresDuJour(client, { entreprises }) : Promise.resolve(null)) };
    }
    return avant;
  };
  // Nouveau n'est lu qu'une fois dans la réponse : Gardé à Signé s'y ajoutent.
  const lue = tenue(brute.then((data) => ({ data, nouveau: nouveauDeLaReponse(data, options) })));
  const partie = <T>(deLEcran: (l: { data: unknown; nouveau: PageChantiers }) => T, dAvant: (l: NonNullable<typeof avant>) => Promise<T>): Promise<T> =>
    tenue(
      lue.then(deLEcran, (erreur: unknown) => {
        const l = secours(erreur);
        if (!l) throw erreur;
        return dAvant(l);
      }),
    );
  return {
    nouveau: partie((l) => l.nouveau, (l) => l.chantiers.nouveau),
    page: partie((l) => pageDeLEcran(l.data, l.nouveau, options.devisParEtat), (l) => l.chantiers.page),
    sansFiltre: partie((l) => sansFiltreDeLaReponse(l.data, options), (l) => l.sansFiltre),
    parEntreprise: brute.then(
      (d): ParEntrepriseLu => (demandeParEntreprise(options) ? { etat: "lu", valeur: champ(d, "par_entreprise") ?? null } : { etat: "a_lire" }),
      // La base sans la fonction : à lire à part, comme avant ; toute autre panne : rien n'est relu derrière elle.
      (erreur: unknown): ParEntrepriseLu => (repliPossible(erreur) ? { etat: "a_lire" } : { etat: "manque" }),
    ),
    repli: brute.then(
      () => false,
      repliPossible,
    ),
  };
}

/**
 * Nouveau entreprise par entreprise pour la rangée « Par entreprise » de Chantiers (« Toutes »), sans lecture de plus quand
 * c'est possible :
 *   - rendus par la lecture de l'écran : lus là, et gardés une minute pour un membre de l'équipe (lecture.ts, le même cache
 *     qu'avant) ;
 *   - pas demandés parce que déjà gardés (gardes : pris au moment de lancer la lecture, pour un membre seulement) : ceux-là ;
 *   - sinon (pas demandés, base sans la fonction, ou compte hors de l'équipe face à un cache plein) : leur lecture d'avant, en
 *     dernier dans la file (lireNouveauParEntreprise) ;
 *   - la lecture de l'écran a échoué : rien (la rangée manque, comme pour une lecture manquée), sans relire derrière.
 */
export async function nouveauParEntrepriseDeLEcran(
  client: Client,
  ids: readonly string[],
  { membre, deLEcran, gardes, type }: { membre: boolean; deLEcran: Promise<ParEntrepriseLu>; gardes: Promise<unknown> | null; type?: TypeChantier },
): Promise<NouveauDUneEntreprise[]> {
  const lu = await deLEcran;
  if (lu.etat === "manque") return [];
  if (lu.etat === "lu") {
    if (membre && lu.valeur !== null) garderNombresParEntreprise(Promise.resolve(lu.valeur), { type });
    return nouveauParEntreprise(lu.valeur, ids);
  }
  if (membre && gardes) {
    try {
      return nouveauParEntreprise(await gardes, ids);
    } catch (erreur) {
      console.error("Nombres par entreprise : lecture impossible", { code: (erreur as { code?: unknown } | null)?.code ?? null });
      return [];
    }
  }
  // La lecture de secours ne sait compter que « Tout ».
  if (type) return [];
  return enDernier(() => lireNouveauParEntreprise(client, ids, { membre }));
}
