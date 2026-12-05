import { compterEnAttente } from "./reglages";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sleep } from "@/collectors/http";
import type { Database } from "@/lib/database.types";
import { IA_PAS_BRANCHEE } from "@/lib/ia";
import {
  DUREE_MAX_RECHERCHE_MS,
  EchecPaye,
  coutAuPire,
  RECHECK_DAYS,
  RETRY_FAILED_DAYS,
  SearchUnavailableError,
  SoldeError,
  chercherCoordonnees,
  nomDeCollectivite,
  type MemoSansIA,
  type Declencheur,
  type Dependances,
  type ResultatRecherche,
} from "./coordonnees";
import { chercherToutSurLeBureau, type DependancesCompletes } from "./dossier";
import { linkProjectArchitects } from "./link";
import { PLAFOND_ATTEINT, PLAFOND_A_ZERO, lireBudget, type Budget } from "./plafond";
import { fillDraftRecipients } from "./recipients";

type Admin = SupabaseClient<Database>;

/** Au plus, par passage (le matin, ou « Chercher les coordonnées maintenant ») : des fiches cherchées. */
export const MAX_PER_RUN = 30;
const CONCURRENCY = 3;
const CHUNK = 200;
/**
 * Une fiche déjà lue sans IA (ligne « sans_ia » au registre) il y a moins de REVOIR_SANS_IA_JOURS : le matin ne relit pas
 * son site (l'IA peut encore partir pour elle) ; et quand l'IA ne peut pas partir (plafond), le matin la laisse pour lire
 * d'autres fiches.
 */
export const REVOIR_SANS_IA_JOURS = 30;
/** Fiches demandées à la file : de quoi en garder MAX_PER_RUN après avoir écarté les collectivités. */
const FILE_DEMANDEE = 200;
/**
 * Le temps d'un passage. L'hébergeur coupe une tâche de fond à 15 minutes (src/jobs/run.ts, ARCHITECTES_EN_COURS_MS) ; une
 * minute est gardée pour ce qui précède et suit ce passage (la prise de la tâche, l'écriture de son résultat). Une recherche
 * dure au plus DUREE_MAX_RECHERCHE_MS (7 minutes depuis la v4.13 : l'étape sans IA, puis de la réservation au solde,
 * src/architects/coordonnees.ts) : la dernière recherche part au plus tard 15 − 1 − 7 = 7 minutes après le début du
 * passage, pour être soldée avant la coupure.
 */
export const COUPURE_MS = 15 * 60_000;
export const MARGE_MS = 60_000;
export const DERNIER_DEPART_MS = COUPURE_MS - MARGE_MS - DUREE_MAX_RECHERCHE_MS;

export type FicheEnFile = {
  id: string;
  name: string;
  nature: string | null;
  manque: string[];
  rang: string;
  lettres_en_attente: number;
  /** « avis », « main » ou « annuaire » (rendu par coordonnees_a_chercher). */
  origine?: string;
  /** Le nombre de chantiers reliés à la fiche (rendu par coordonnees_a_chercher). */
  chantiers?: number;
};

/** Les prochaines fiches à chercher (coordonnees_a_chercher : lettre en attente, puis ajoutées à la main, puis par activité). */
export async function fileDesCoordonnees(admin: Admin, limite = FILE_DEMANDEE): Promise<{ total: number; fiches: FicheEnFile[] }> {
  const { data, error } = await admin.rpc("coordonnees_a_chercher", { p_limite: limite, p_revoir_jours: RECHECK_DAYS, p_reessai_jours: RETRY_FAILED_DAYS });
  if (error) throw new Error(`Lecture des fiches à chercher impossible : ${error.message}`);
  const d = (data ?? {}) as { total?: number; fiches?: FicheEnFile[] };
  return { total: d.total ?? 0, fiches: d.fiches ?? [] };
}

/** La file, sans les collectivités (« Commune de … ») : celles-là ne se cherchent pas. */
export function sansCollectivites(fiches: FicheEnFile[]) {
  const gardees = fiches.filter((f) => !nomDeCollectivite(f.name));
  return { gardees, ecartees: fiches.length - gardees.length };
}

/**
 * Le matin ne cherche pas une fiche importée du registre du commerce (origine « annuaire », lot « import-annuaire ») tant
 * qu'aucun chantier ne la cite : sinon les ~1 500 fiches importées d'un coup passeraient sous le plafond, sans les règles de
 * l'ajout un par un (raisons individuelles comprises). Dès qu'un chantier la cite, elle redevient cherchable le matin. Le
 * bouton de la fiche n'est pas concerné. Même règle pour le nombre « en attente » des Réglages (reglages.ts, compterEnAttente).
 */
export function cherchableLeMatin(f: Pick<FicheEnFile, "origine" | "chantiers">): boolean {
  return !(f.origine === "annuaire" && (f.chantiers ?? 0) === 0);
}

/** La file sans les fiches importées qui n'ont aucun chantier (cherchableLeMatin). */
export function sansImporteesSansChantier(fiches: FicheEnFile[]) {
  const gardees = fiches.filter(cherchableLeMatin);
  return { gardees, horsMatin: fiches.length - gardees.length };
}

/**
 * Les bureaux à l'e-mail déjà connu, pas marqués « ne plus contacter », dont une prise de contact à valider attend un
 * destinataire (un report raté la veille, une lettre qui attendait sa réécriture au « Garder ») : le matin reporte leur e-mail.
 */
async function architectesAvecEmailEnAttente(admin: Admin) {
  const draftsByProject = new Map<string, number>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("offer_drafts")
      .select("project_id")
      .eq("kind", "prise_de_contact")
      .in("status", ["brouillon", "pret"])
      .is("recipient_email", null)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const d of data ?? []) draftsByProject.set(d.project_id, (draftsByProject.get(d.project_id) ?? 0) + 1);
    if (!data || data.length < 1000) break;
  }
  const draftsByArchitect = new Map<string, number>();
  const projectIds = [...draftsByProject.keys()];
  for (let i = 0; i < projectIds.length; i += CHUNK) {
    const { data, error } = await admin.from("projects").select("id, architect_id").in("id", projectIds.slice(i, i + CHUNK)).not("architect_id", "is", null);
    if (error) throw new Error(error.message);
    for (const p of data ?? []) draftsByArchitect.set(p.architect_id!, (draftsByArchitect.get(p.architect_id!) ?? 0) + (draftsByProject.get(p.id) ?? 0));
  }
  const architectIds = [...draftsByArchitect.keys()];
  const avecEmail: string[] = [];
  for (let i = 0; i < architectIds.length; i += CHUNK) {
    const { data, error } = await admin
      .from("architects")
      .select("id")
      .in("id", architectIds.slice(i, i + CHUNK))
      .not("email", "is", null)
      .eq("ne_plus_contacter", false);
    if (error) throw new Error(error.message);
    avecEmail.push(...(data ?? []).map((a) => a.id));
  }
  return avecEmail.sort((a, b) => (draftsByArchitect.get(b) ?? 0) - (draftsByArchitect.get(a) ?? 0));
}

/** Au plus, par matin : les bureaux à l'e-mail connu, et les lettres où leur e-mail est reporté. */
const MAX_REPORTS_PAR_MATIN = 200;
export const MAX_LETTRES_PAR_MATIN = 300;

export type BilanRecherches = {
  /** Fiches cherchées (sans IA ou par l'IA), échecs compris. */
  searched: number;
  /** Dont celles faites sans IA, sans aucun appel payant (0 $) : tout trouvé sur le site, ou l'IA n'est pas partie. */
  sansIA: number;
  /** E-mails trouvés et enregistrés. */
  found: number;
  /** Téléphones trouvés et enregistrés. */
  foundPhone: number;
  /** Recherches abouties sans rien de gardé. */
  nothing: number;
  /** Recherches en échec (payées jusqu'à l'erreur). */
  failed: number;
  /** Lettres complétées par un e-mail trouvé. */
  filled: number;
  /** Recherches web faites. */
  searches: number;
  /** Dépensé par ce passage, en dollars (estimé), échecs compris. */
  spentUsd: number;
  /** Le plafond du mois et ce qui reste après ce passage (null : pas lu). */
  budgetUsd: number | null;
  resteUsd: number | null;
  /** Fiches encore en attente après ce passage. */
  remaining: number;
  /** Fiches importées du registre, sans chantier, laissées de côté dans la file lue (cherchableLeMatin). */
  horsMatin?: number;
  /** Collectivités écartées de la recherche dans la file lue. */
  ecartees: number;
  /** Pourquoi le passage s'est arrêté avant la fin (plafond, temps, solde, recherche web), en mots simples. */
  arret?: string;
  errors: string[];
};

/** Les fiches, parmi celles données, lues sans IA (ligne « sans_ia ») il y a moins de REVOIR_SANS_IA_JOURS ; une lecture légère. */
export async function fichesLuesSansIA(admin: Admin, ids: readonly string[]): Promise<Set<string>> {
  const lues = new Set<string>();
  const depuis = new Date(Date.now() - REVOIR_SANS_IA_JOURS * 86_400_000).toISOString();
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await admin
      .from("architectes_recherches")
      .select("architect_id")
      .eq("declenchee_par", "sans_ia")
      .gte("cherche_le", depuis)
      .in("architect_id", ids.slice(i, i + CHUNK));
    if (error) throw new Error(error.message);
    for (const l of data ?? []) if (l.architect_id) lues.add(l.architect_id);
  }
  return lues;
}

/** Le refus de la base qui arrête tout le passage (le plafond) ; « déjà en cours » et « ne plus contacter » ne valent que pour la fiche. */
const refusDuPlafond = (r: ResultatRecherche) => r.refus === "plafond_a_zero" || r.refus === "plafond_atteint";

/**
 * Les recherches d'une liste de fiches, trois à la fois ; chacune est réservée par la base avant de partir et soldée après.
 * S'arrête au plafond (la base refuse : jamais de dépassement), quand il ne reste plus le temps d'en solder une avant la
 * coupure (dernierDepart), ou si un solde échoue.
 */
export async function chercherLaFile(
  admin: Admin,
  ids: string[],
  {
    declencheePar,
    dernierDepart,
    deps,
    pause = 500,
    surResultat,
    iaPermise: iaAuDepart = true,
    dejaLuesSansIA = new Set<string>(),
  }: {
    /** false : le plafond ne couvre pas une recherche payante ; seule l'étape sans IA est faite. */
    iaPermise?: boolean;
    /** Les fiches lues sans IA depuis moins de REVOIR_SANS_IA_JOURS : leur site n'est pas relu. */
    dejaLuesSansIA?: ReadonlySet<string>;
    declencheePar: Declencheur;
    /** Heure (ms) après laquelle plus aucune recherche ne part. */
    dernierDepart: number;
    deps?: Dependances;
    pause?: number;
    surResultat?: (id: string, r: ResultatRecherche | { erreur: string; coutUsd: number }) => void;
  },
): Promise<Omit<BilanRecherches, "budgetUsd" | "resteUsd" | "remaining" | "ecartees"> & { tentees: number }> {
  const file = [...ids];
  const bilan = { searched: 0, sansIA: 0, found: 0, foundPhone: 0, nothing: 0, failed: 0, filled: 0, searches: 0, spentUsd: 0, tentees: 0, errors: [] as string[], arret: undefined as string | undefined };
  const arreter = (raison: string) => {
    bilan.arret ??= raison;
    file.length = 0;
  };
  // Le plafond dans la pratique (essai payant du 4.12.2026 : arrêté avec 1,92 $ de reste, trois réservations refusées ensemble) :
  //   - quand la base refuse faute de reste alors que d'autres recherches de ce passage tournent, on attend que l'UNE d'elles
  //     soit soldée (son coût réel rend le reste de son coût au pire), et on réessaie, autant de fois qu'il le faut ;
  //   - quand le reste passe sous trois fois le coût au pire, le passage continue avec UNE seule recherche à la fois ;
  //   - le passage ne s'arrête au plafond que lorsqu'une réservation SEULE (rien d'autre en cours) est refusée.
  const pire = coutAuPire();
  // Les recherches RÉSERVÉES sur le plafond et pas encore soldées (v4.13) : seules elles rendront du reste en finissant. Une
  // recherche qui fait encore son étape sans IA (avant de réserver) ne compte pas : sinon, plafond sous le coût au pire, trois
  // réservations refusées s'attendaient l'une l'autre sans fin.
  let reservees = 0;
  // L'étape sans IA de chaque fiche, gardée le temps du passage (un nouvel essai après un refus du plafond ne la refait pas).
  const memo: MemoSansIA = new Map();
  // Après un refus du plafond pour une réservation seule, l'IA s'arrête ; la suite de la file est lue sans IA (gratuit).
  let iaPermise = iaAuDepart;
  let actifs = Math.max(1, CONCURRENCY);
  let uneParUne = false;
  let attentes: (() => void)[] = [];
  const reveiller = () => {
    const a = attentes;
    attentes = [];
    for (const r of a) r();
  };
  const uneDeMoins = () => (reservees === 0 ? Promise.resolve() : new Promise<void>((r) => attentes.push(r)));
  const noterLeReste = (reste: number | undefined) => {
    if (reste !== undefined && Number.isFinite(reste) && reste < 3 * pire) uneParUne = true;
  };
  const chercher = async (id: string) => {
    // Une réservation refusée ne réveille pas les autres attentes : seule la fin d'une recherche réellement réservée libère
    // du reste (relecture du 4.12.2026 : sinon deux refusées se relancent sans pause, à trois requêtes par tour).
    let reservee = false;
    const surReservation = () => {
      reservee = true;
      reservees++;
    };
    try {
      return await chercherCoordonnees(admin, id, { declencheePar, deps, surReservation, iaPermise, memo, sansEtapeSansIA: dejaLuesSansIA.has(id) });
    } finally {
      if (reservee) {
        reservees--;
        reveiller();
      } else if (reservees === 0) reveiller();
    }
  };
  const tempsEcoule = () => {
    if (Date.now() < dernierDepart) return false;
    arreter("Le temps du passage est écoulé : la suite au prochain passage.");
    return true;
  };
  await Promise.all(
    Array.from({ length: actifs }, async () => {
      while (file.length > 0) {
        // Une par une : les autres « ouvriers » s'arrêtent, un seul continue.
        if (uneParUne && actifs > 1) {
          actifs--;
          break;
        }
        if (tempsEcoule()) break;
        const id = file.shift()!;
        let r: ResultatRecherche;
        try {
          r = await chercher(id);
          while (r.refus === "plafond_atteint" && reservees > 0) {
            uneParUne = true;
            await uneDeMoins();
            if (tempsEcoule()) break;
            r = await chercher(id);
          }
          noterLeReste(r.resteUsd);
          if (bilan.arret) {
            // Le temps s'est écoulé pendant l'attente : la fiche n'a pas été cherchée.
            if (r.refus) break;
          }
        } catch (e) {
          const message = (e as Error).message;
          bilan.errors.push(message);
          if (e instanceof EchecPaye) {
            // Partie, payée, puis en échec : comptée, avec son coût.
            bilan.tentees++;
            bilan.searched++;
            bilan.failed++;
            bilan.spentUsd += e.coutUsd;
            surResultat?.(id, { erreur: message, coutUsd: e.coutUsd });
          } else {
            surResultat?.(id, { erreur: message, coutUsd: 0 });
          }
          // Recherche web non activée : les fiches suivantes échoueraient de la même façon. Solde impossible : on s'arrête
          // (la réservation reste comptée au pire, c'est sûr).
          if (e instanceof SearchUnavailableError || e instanceof SoldeError) arreter(message);
          continue;
        }
        surResultat?.(id, r);
        if (refusDuPlafond(r) && iaPermise) {
          // Le plafond refuse l'IA (réservation seule) : l'IA s'arrête pour ce passage ; la fiche a eu son étape sans IA (notée
          // sans la marquer « cherchée » : l'IA la reprendra) ; la suite de la file est lue sans IA, gratuitement.
          iaPermise = false;
          bilan.arret ??= `${r.refus === "plafond_a_zero" ? PLAFOND_A_ZERO : PLAFOND_ATTEINT} La suite de la file a été lue sans IA (sans coût).`;
        }
        // Une fiche lue sans IA alors que l'IA n'a pas pu partir reste « en attente » (elle n'est pas marquée cherchée).
        if (!r.iaPasPartie) bilan.tentees++;
        if (r.skipped) continue;
        bilan.searched++;
        if (r.sansIA || r.iaPasPartie) bilan.sansIA++;
        bilan.spentUsd += r.coutUsd;
        bilan.searches += r.searches;
        bilan.filled += r.filled;
        if (r.found) bilan.found++;
        if (r.foundPhone) bilan.foundPhone++;
        if (!r.found && !r.foundPhone) bilan.nothing++;
        if (pause > 0) await sleep(pause);
      }
    }),
  );
  bilan.spentUsd = Math.round(bilan.spentUsd * 1e6) / 1e6;
  return bilan;
}

/**
 * Tâche « architects ».
 * - Avec `architectId` (bouton de la fiche) : une recherche des coordonnées pour cette fiche seulement, réservée par la base
 *   comme les autres (un double appui est refusé : « déjà en cours »).
 * - Sinon (chaque matin, ou « Chercher les coordonnées maintenant ») : relie les projets à leurs architectes, reporte les
 *   e-mails connus dans les lettres en attente, puis cherche l'e-mail et le téléphone des fiches à qui il en manque
 *   (coordonnees_a_chercher : 30 fiches par passage, trois à la fois, dernier départ à 8 minutes), sans dépasser le plafond.
 */
export async function runArchitectsJob(
  admin: Admin,
  { architectId, complet = false }: { architectId?: string; complet?: boolean },
  options: { deps?: DependancesCompletes; pause?: number; maintenant?: () => number } = {},
) {
  // « Tout chercher sur ce bureau » (v4.13) : la recherche complète, seulement par ce bouton.
  if (architectId && complet) {
    try {
      return await chercherToutSurLeBureau(admin, architectId, options.deps);
    } catch (e) {
      if (e instanceof EchecPaye) return { found: false, foundPhone: false, searches: 0, filled: 0, coutUsd: e.coutUsd, complete: true, skipped: `La recherche a échoué : ${e.message}` };
      throw e;
    }
  }
  if (architectId) {
    try {
      return await chercherCoordonnees(admin, architectId, { force: true, declencheePar: "bouton", deps: options.deps });
    } catch (e) {
      // Partie puis en échec : le bouton le dit simplement (le coût est au registre).
      if (e instanceof EchecPaye) return { found: false, foundPhone: false, searches: 0, filled: 0, coutUsd: e.coutUsd, skipped: `La recherche a échoué : ${e.message}` };
      throw e;
    }
  }

  const debut = (options.maintenant ?? Date.now)();
  const dernierDepart = debut + DERNIER_DEPART_MS;
  const { linked, created } = await linkProjectArchitects(admin);
  // D'abord, sans l'IA : l'e-mail déjà connu, reporté dans les lettres encore sans destinataire ; jamais dans une lettre dont
  // le patron a corrigé le destinataire à la main, jamais pour une fiche marquée « ne plus contacter ».
  let reportes = 0;
  const reportsRates: string[] = [];
  for (const id of (await architectesAvecEmailEnAttente(admin)).slice(0, MAX_REPORTS_PAR_MATIN)) {
    if (Date.now() >= dernierDepart || reportes >= MAX_LETTRES_PAR_MATIN) break;
    try {
      reportes += await fillDraftRecipients(admin, id, { max: MAX_LETTRES_PAR_MATIN - reportes });
    } catch (e) {
      reportsRates.push((e as Error).message);
    }
  }
  // L'étape sans IA est gratuite : elle se fait même plafond à 0 ou sans clé de l'IA ; seule l'IA demande le plafond (et la clé).
  const iaBranchee = Boolean(options.deps?.demander || process.env.ANTHROPIC_API_KEY);
  const avant = iaBranchee ? await lireBudget(admin) : null;
  const iaPermise = iaBranchee && (avant === null || (avant.budget_usd > 0 && avant.reste_usd >= coutAuPire()));

  const { total, fiches } = await fileDesCoordonnees(admin);
  const { gardees: sansCollectivite, ecartees } = sansCollectivites(fiches);
  const { gardees: cherchables, horsMatin } = sansImporteesSansChantier(sansCollectivite);
  const dejaLuesSansIA = await fichesLuesSansIA(admin, cherchables.map((f) => f.id));
  // Sans IA possible, une fiche déjà lue sans IA récemment ne donnerait rien de neuf : le matin en lit d'autres.
  const gardees = iaPermise ? cherchables : cherchables.filter((f) => !dejaLuesSansIA.has(f.id));
  const r = await chercherLaFile(
    admin,
    gardees.slice(0, MAX_PER_RUN).map((f) => f.id),
    { declencheePar: "matin", dernierDepart, deps: options.deps, pause: options.pause, iaPermise, dejaLuesSansIA },
  );
  const apres: Budget | null = await lireBudget(admin);
  const bilan: BilanRecherches = {
    searched: r.searched,
    sansIA: r.sansIA,
    found: r.found,
    foundPhone: r.foundPhone,
    nothing: r.nothing,
    failed: r.failed,
    filled: r.filled,
    searches: r.searches,
    spentUsd: r.spentUsd,
    budgetUsd: apres?.budget_usd ?? null,
    resteUsd: apres?.reste_usd ?? null,
    // Les collectivités et les fiches importées sans chantier restent dans la file de la base : elles ne comptent pas comme
    // « en attente ». La file lue entière : ce qu'elle en dit ; plus longue que ce qui a été lu (les fiches importées en
    // nombre) : le compte des Réglages (mêmes règles, toute la table, deux comptes légers), à défaut ce que la file lue en dit.
    remaining: Math.max(0, (fiches.length >= FILE_DEMANDEE ? await compterEnAttente(admin).catch(() => null) : null) ?? total - ecartees - horsMatin - r.tentees),
    ecartees,
    horsMatin,
    ...(r.arret ? { arret: r.arret } : !iaBranchee ? { arret: `${IA_PAS_BRANCHEE} Les fiches ont été lues sans IA (sans coût).` } : !iaPermise ? { arret: `${avant && avant.budget_usd <= 0 ? PLAFOND_A_ZERO : PLAFOND_ATTEINT} Les fiches ont été lues sans IA (sans coût).` } : {}),
    errors: [...reportsRates, ...r.errors].slice(0, 5),
  };
  return { linked, created, reportes, ...bilan };
}
