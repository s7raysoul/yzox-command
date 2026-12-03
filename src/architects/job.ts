import type { SupabaseClient } from "@supabase/supabase-js";
import { sleep } from "@/collectors/http";
import type { Database } from "@/lib/database.types";
import { IA_PAS_BRANCHEE } from "@/lib/ia";
import {
  RECHECK_DAYS,
  RETRY_FAILED_DAYS,
  RegistreError,
  SearchUnavailableError,
  chercherCoordonnees,
  coutAuPire,
  nomDeCollectivite,
  type Declencheur,
  type Dependances,
  type ResultatRecherche,
} from "./coordonnees";
import { linkProjectArchitects } from "./link";
import { Plafond, lireBudget, type Budget } from "./plafond";
import { fillDraftRecipients } from "./recipients";

type Admin = SupabaseClient<Database>;

/** Au plus, par passage (le matin, ou « Chercher les coordonnées maintenant ») : des fiches cherchées. */
export const MAX_PER_RUN = 30;
const CONCURRENCY = 3;
const CHUNK = 200;
/** Fiches demandées à la file : de quoi en garder MAX_PER_RUN après avoir écarté les collectivités. */
const FILE_DEMANDEE = 200;
/** Temps de recherche que s'autorise un passage (la tâche de fond est coupée à 15 minutes : src/jobs/run.ts). */
const TEMPS_DE_RECHERCHE_MS = 11 * 60_000;

export type FicheEnFile = {
  id: string;
  name: string;
  nature: string | null;
  manque: string[];
  rang: string;
  lettres_en_attente: number;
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
  /** Fiches dont la recherche est partie (payée). */
  searched: number;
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
  /** Dépensé par ce passage, en dollars (estimé). */
  spentUsd: number;
  /** Le plafond du mois et ce qui reste après ce passage (null : pas lu). */
  budgetUsd: number | null;
  resteUsd: number | null;
  /** Fiches encore en attente après ce passage. */
  remaining: number;
  /** Collectivités écartées de la recherche dans la file lue. */
  ecartees: number;
  /** Pourquoi le passage s'est arrêté avant la fin (plafond, temps, registre, recherche web), en mots simples. */
  arret?: string;
  errors: string[];
};

/**
 * Les recherches d'une liste de fiches, trois à la fois, chacune réservée sur le plafond avant de partir. S'arrête au plafond
 * (sans le dépasser), au temps donné, ou si le registre ne peut pas être écrit.
 */
export async function chercherLaFile(
  admin: Admin,
  ids: string[],
  {
    declencheePar,
    plafond,
    finA,
    deps,
    pause = 500,
    surResultat,
  }: {
    declencheePar: Declencheur;
    plafond: Plafond;
    finA: number;
    deps?: Dependances;
    pause?: number;
    surResultat?: (id: string, r: ResultatRecherche | { erreur: string }) => void;
  },
): Promise<Omit<BilanRecherches, "budgetUsd" | "resteUsd" | "remaining" | "ecartees"> & { tentees: number }> {
  const file = [...ids];
  const bilan = { searched: 0, found: 0, foundPhone: 0, nothing: 0, failed: 0, filled: 0, searches: 0, spentUsd: 0, tentees: 0, errors: [] as string[], arret: undefined as string | undefined };
  const arreter = (raison: string) => {
    bilan.arret ??= raison;
    file.length = 0;
  };
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (file.length > 0) {
        if (Date.now() >= finA) {
          arreter("Le temps du passage est écoulé : la suite au prochain passage.");
          break;
        }
        const id = file.shift()!;
        let r: ResultatRecherche;
        try {
          r = await chercherCoordonnees(admin, id, { declencheePar, reserver: plafond.reserver, deps });
          // Plafond trop court pour une recherche de plus pendant que d'autres tournent : on attend qu'elles finissent (leur
          // coût réel est souvent bien plus bas que le coût au pire réservé), puis on réessaie une fois, seule.
          if (r.plafond && plafond.occupees > 0) {
            await plafond.quandLibre();
            r = await chercherCoordonnees(admin, id, { declencheePar, reserver: plafond.reserver, deps });
          }
        } catch (e) {
          const message = (e as Error).message;
          bilan.tentees++;
          bilan.searched++;
          bilan.failed++;
          bilan.errors.push(message);
          surResultat?.(id, { erreur: message });
          // Recherche web non activée : les fiches suivantes échoueraient de la même façon.
          if (e instanceof SearchUnavailableError) arreter(message);
          if (e instanceof RegistreError) {
            bilan.searched--;
            plafond.bloquer(message);
            arreter(message);
          }
          continue;
        }
        surResultat?.(id, r);
        if (r.plafond) {
          // Le plafond refuse : la fiche n'a pas été cherchée, elle reste en tête de file pour le prochain passage.
          arreter(r.skipped ?? "Plafond atteint.");
          break;
        }
        bilan.tentees++;
        if (r.skipped) continue;
        bilan.searched++;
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
 * - Avec `architectId` (bouton de la fiche) : une recherche des coordonnées pour cette fiche seulement, réservée sur le
 *   plafond comme les autres.
 * - Sinon (chaque matin, ou « Chercher les coordonnées maintenant ») : relie les projets à leurs architectes, reporte les e-mails
 *   connus dans les lettres en attente, puis cherche l'e-mail et le téléphone des fiches à qui il en manque
 *   (coordonnees_a_chercher : 30 fiches par passage, trois à la fois, 11 minutes au plus), sans dépasser le plafond du mois.
 */
export async function runArchitectsJob(
  admin: Admin,
  { architectId }: { architectId?: string },
  options: { deps?: Dependances; lireLeBudget?: () => Promise<Budget | null>; pause?: number } = {},
) {
  const lire = options.lireLeBudget ?? (() => lireBudget(admin));
  if (architectId) {
    const plafond = new Plafond(coutAuPire(), lire);
    return chercherCoordonnees(admin, architectId, { force: true, declencheePar: "bouton", reserver: plafond.reserver, deps: options.deps });
  }

  const finA = Date.now() + TEMPS_DE_RECHERCHE_MS;
  const { linked, created } = await linkProjectArchitects(admin);
  // D'abord, sans l'IA : l'e-mail déjà connu, reporté dans les lettres encore sans destinataire ; jamais dans une lettre dont
  // le patron a corrigé le destinataire à la main, jamais pour une fiche marquée « ne plus contacter ».
  let reportes = 0;
  const reportsRates: string[] = [];
  for (const id of (await architectesAvecEmailEnAttente(admin)).slice(0, MAX_REPORTS_PAR_MATIN)) {
    if (Date.now() >= finA || reportes >= MAX_LETTRES_PAR_MATIN) break;
    try {
      reportes += await fillDraftRecipients(admin, id, { max: MAX_LETTRES_PAR_MATIN - reportes });
    } catch (e) {
      reportsRates.push((e as Error).message);
    }
  }
  if (!options.deps?.demander && !process.env.ANTHROPIC_API_KEY) return { skipped: IA_PAS_BRANCHEE, linked, created, reportes };

  const { total, fiches } = await fileDesCoordonnees(admin);
  const { gardees, ecartees } = sansCollectivites(fiches);
  const plafond = new Plafond(coutAuPire(), lire);
  const r = await chercherLaFile(
    admin,
    gardees.slice(0, MAX_PER_RUN).map((f) => f.id),
    { declencheePar: "matin", plafond, finA, deps: options.deps, pause: options.pause },
  );
  const apres = await lire();
  const bilan: BilanRecherches = {
    searched: r.searched,
    found: r.found,
    foundPhone: r.foundPhone,
    nothing: r.nothing,
    failed: r.failed,
    filled: r.filled,
    searches: r.searches,
    spentUsd: r.spentUsd,
    budgetUsd: (apres ?? plafond.dernier)?.budget_usd ?? null,
    resteUsd: (apres ?? plafond.dernier)?.reste_usd ?? null,
    // Les collectivités restent dans la file de la base : elles ne comptent pas comme « en attente ».
    remaining: Math.max(0, total - ecartees - r.tentees),
    ecartees,
    ...(r.arret ? { arret: r.arret } : {}),
    errors: [...reportsRates, ...r.errors].slice(0, 5),
  };
  return { linked, created, reportes, ...bilan };
}
