import { REDACTION_RECENTE_MS } from "@/triage/lettres";
import { analyzePending } from "@/analysis/analyze";
import { runArchitectsJob } from "@/architects/job";
import { ACTIVE_SOURCES } from "@/collectors";
import { runCollectors } from "@/collectors/run";
import { adresseDesTaches } from "@/jobs/adresse-des-taches";
import { decisionDuMatin, lireCollecteDuMatin, obeitALInterrupteur, type DecisionDuMatin } from "@/jobs/collecte-du-matin";
import { controlerLesNotesDuLot } from "@/jobs/notes-du-matin";
import { LIMITE_HEBERGEUR_MS, collecteIncomplete, heuresDeLaCollecte } from "@/jobs/budget-collecte";
import { rattraperLeMatin } from "@/jobs/rattrapage-du-matin";
import type { SourceCode } from "@/collectors/types";
import { runContactJob } from "@/contacts/job";
import { runDigest } from "@/digest/send";
import { cleanupDossierPlans } from "@/dossiers/plans";
import { libererDossiersBloques, processDossier } from "@/dossiers/process";
import { runEstimate } from "@/estimates/run";
import { nettoyerSeries } from "@/estimates/series";
import { runFollowUps } from "@/followups/run";
import type { Json } from "@/lib/database.types";
import { geocodeMissingCompanies } from "@/lib/geocode";
import { createAdminClient } from "@/lib/supabase/admin";
import { enTacheDeFond } from "@/lib/supabase/base-occupee-reprise";
import { enDernier } from "@/lib/supabase/file-lectures";
import { createDraft, gardePourEntreprise } from "@/offers/create";
import { ACTION_MAX } from "@/kit/durees";
import { alertMissedBatches, alertNewProjects } from "@/push/send";
import { cleanupQuotes } from "@/quotes/cleanup";
import { nettoyerFichiersOrphelins } from "@/companies/fichiers-orphelins";
import { runQuote } from "@/quotes/run";
import { runConsigne, type ChargeConsigne } from "@/quotes/consigne-tache";
import type { demanderALIA } from "@/quotes/consigne-ia";
import { pourLeJournal } from "@/lib/journal";
import { chaineOuverte, effacerNomsDesFichiers, enchainer, nettoyerLeSeau, prochaineEnFile, reprendreAvantLaCollecte, runAchat, type DependancesAchat } from "@/achats/tache";
import { phraseDEchec, resultatApresEchec, sansDonneesApresReussite } from "@/devis-recus/depot";
import { effacerNomsDesDevis, interrompreLesLecturesBloquees, nettoyerLeSeauDesDevis, runDevisRecu, type DependancesDevisRecu } from "@/devis-recus/tache";

/**
 * « achats » : la lecture d'une facture déposée (src/achats/tache.ts), une par fichier ; jobs_type_check l'accepte depuis la
 * migration de la partie base du dépôt des factures.
 * « devis_recu » : un devis à comparer déposé (lu, enregistré, comparé, rapproché), ou une comparaison à rapprocher
 * (src/devis-recus/tache.ts) ; jobs_type_check l'accepte depuis 20261214100000.
 */
export type JobType = "collect" | "dossier" | "draft" | "drafts" | "daily" | "followups" | "architects" | "digest" | "estimate" | "quote" | "contact" | "achats" | "devis_recu";

type Payload = {
  projectId?: string;
  companyId?: string;
  paths?: string[];
  path?: string;
  /** « estimate » d'une série gardée (dossier_series) : lue sans être supprimée. */
  serieId?: string;
  /** « estimate » : la réservation posée avant le départ (la date d'enregistrement du chiffrage « en cours »). */
  reserveLe?: string;
  /** « estimate » lancé tout seul après la lecture du dossier (une fois par entreprise et par série). */
  auto?: boolean;
  sources?: SourceCode[];
  architectId?: string;
  /** « architects » d'une fiche : la recherche complète (« Tout chercher sur ce bureau », v4.13) plutôt que la légère. */
  complet?: boolean;
  quoteId?: string;
  /** « quote » : plans joints à un devis existant (ses postes restent, les nouveaux s'ajoutent). */
  ajout?: boolean;
  /**
   * « quote » d'une consigne pour tout le devis (src/quotes/consigne-tache.ts) : l'IA prépare une proposition, rendue dans le
   * résultat de la tâche ; rien n'est écrit dans le devis. Une tâche « quote » sans migration : jobs_type_check reste la même.
   */
  consigne?: ChargeConsigne;
  test?: boolean;
  /**
   * « draft » lancée par « Garder » (une lettre par entreprise) : seulement si l'entreprise n'a encore aucun brouillon sur ce
   * chantier (jamais un remplacement), et seulement si le chantier est encore gardé pour elle quand la rédaction finit.
   */
  nouveau?: boolean;
  /**
   * « draft » lancée par « Garder » pour réécrire une lettre jamais modifiée de l'ancienne version (lu : sa date d'enregistrement
   * au geste) : seulement si elle n'a toujours pas été touchée, et si le chantier est encore gardé pour l'entreprise.
   */
  reecrire?: boolean;
  lu?: string;
  /**
   * « draft » lancée par « Refaire avec l'IA » (lot 8) : un geste du patron sur une lettre ou une offre encore ouverte ; jamais le
   * remplacement d'une lettre partie, ni d'une offre déposée (relue au moment de rédiger).
   */
  refaire?: boolean;
  /** Collecte lancée par une tâche « daily » : la dernière du lot envoie l'alerte des nouveaux projets. */
  daily?: string;
  /**
   * Tâche lancée par une fonction planifiée du matin (netlify/functions) et non par un bouton : « daily » et « architects »
   * obéissent alors à l'interrupteur de la collecte du matin (Réglages) ; « followups » rattrape les alertes du matin. Une
   * « collect » lancée par le lot du matin la porte aussi : sur l'ancien chemin du tri (sans réservation des avis), son tri ne
   * cède jamais à une collecte à la demande.
   */
  matin?: boolean;
};

/** La tâche à l'identifiant imposé existe déjà : rien n'a été créé ni déclenché. */
export class TacheDejaCreee extends Error {
  constructor(readonly id: string) {
    super("Cette tâche existe déjà.");
    this.name = "TacheDejaCreee";
  }
}

/**
 * Crée une tâche de fond et la déclenche. `id` : un identifiant imposé (le lot du matin) ; déjà pris, TacheDejaCreee.
 * Sur Netlify : appel de la fonction d'arrière-plan (jusqu'à 15 minutes).
 * En local : exécution dans le processus du serveur, sans attendre la fin.
 */
export async function startJob(type: JobType, payload: Payload, userId: string | null, { id }: { id?: string } = {}) {
  const supabase = createAdminClient();
  const { data: job, error } = await supabase
    .from("jobs")
    .insert({ ...(id ? { id } : {}), type, payload: payload as NonNullable<Json>, created_by: userId })
    .select("id")
    .single();
  // Un identifiant imposé déjà pris (clé primaire, 23505) : la tâche existe déjà (le lot du matin, src/jobs/lot-du-matin.ts).
  if (id && error?.code === "23505") throw new TacheDejaCreee(id);
  if (error || !job) throw new Error("Impossible de créer la tâche.");
  await declencherLaTache(job.id, supabase);
  return job.id;
}

/** Le début de l'erreur d'une tâche que la fonction d'arrière-plan n'a pas acceptée (jamais commencée) : elle peut se relancer. */
export const DECLENCHEMENT_IMPOSSIBLE = "Déclenchement impossible";

/**
 * Lance une tâche déjà créée (en file). Sur Netlify : appel de la fonction d'arrière-plan ; une réponse autre que 202 met la
 * tâche en erreur (« Déclenchement impossible (HTTP …) ») et lève ; une erreur réseau lève et laisse la tâche en file. En local :
 * exécution dans le processus du serveur, sans attendre la fin. Relancer le lot du matin passe aussi par ici
 * (src/jobs/lot-du-matin.ts).
 */
export async function declencherLaTache(jobId: string, supabase: ReturnType<typeof createAdminClient> = createAdminClient()) {
  // En production (APP_URL et JOB_SECRET définis sur Netlify) ; en local ces variables sont absentes. L'adresse : TACHES_URL
  // si elle est réglée, sinon APP_URL (src/jobs/adresse-des-taches.ts).
  const siteUrl = adresseDesTaches();
  if (siteUrl && process.env.JOB_SECRET) {
    // Une fonction d'arrière-plan répond toujours 202 ; toute autre réponse (redirection, erreur) signale un problème.
    const res = await fetch(`${siteUrl}/.netlify/functions/jobs-background`, {
      method: "POST",
      redirect: "manual",
      headers: { "content-type": "application/json", "x-job-secret": process.env.JOB_SECRET ?? "" },
      body: JSON.stringify({ jobId }),
    });
    if (res.status !== 202) {
      await supabase.from("jobs").update({ status: "error", error: `${DECLENCHEMENT_IMPOSSIBLE} (HTTP ${res.status}).` }).eq("id", jobId);
      throw new Error(`Déclenchement de la tâche impossible (${res.status}).`);
    }
  } else {
    void executeJob(jobId);
  }
}

/** Ce que le résultat d'une tâche du matin dit de l'interrupteur : arrêtée (skipped), ou réglage illisible (reglage). */
function traceDuMatin(decision: DecisionDuMatin) {
  if (!decision.part) return { skipped: decision.skipped };
  return decision.reglage ? { reglage: decision.reglage } : {};
}

/**
 * Exécute une tâche et enregistre son résultat (ou son erreur). `deps` : le client et le lanceur des tâches suivantes,
 * remplacés seulement par les tests.
 */
/**
 * Le verrou de « Refaire avec l'IA » : une autre tâche de rédaction pour la même lettre, plus ancienne que celle-ci (même
 * instant : le plus petit identifiant), est en file ou en cours, et a commencé (sinon été créée) il y a moins de vingt minutes
 * (REDACTION_RECENTE_MS, la fenêtre de l'action) : une tâche restée « en cours » (fonction arrêtée) ne bloque jamais la lettre
 * plus longtemps. Une lecture manquée : non (la rédaction relit la lettre avant d'écrire, rien n'est écrasé).
 */
export async function uneAutreRedaction(
  supabase: ReturnType<typeof createAdminClient>,
  moi: { id: string; created_at: string },
  projectId: string,
  companyId: string,
  maintenant = Date.now(),
): Promise<boolean> {
  const { data, error } = await supabase
    .from("jobs")
    .select("id, created_at, started_at")
    .eq("type", "draft")
    .in("status", ["queued", "running"])
    .eq("payload->>projectId", projectId)
    .eq("payload->>companyId", companyId)
    .neq("id", moi.id);
  if (error) return false;
  const depuis = maintenant - REDACTION_RECENTE_MS;
  return (data ?? []).some(
    (j) => Date.parse(j.started_at ?? j.created_at) >= depuis && (j.created_at < moi.created_at || (j.created_at === moi.created_at && j.id < moi.id)),
  );
}

/**
 * Combien de temps une lettre née d'un « Garder » attend avant sa rédaction : la durée la plus longue du message « Gardé »
 * quand le patron ne touche rien (ACTION_MAX, src/kit/durees.ts : trente secondes, la même constante que le message), plus une
 * marge. Pendant cette attente, la tâche reste en file : « Annuler » la retire (retirerRedactionsEnFile), et le service d'IA
 * n'est jamais appelé ni payé. Le patron ne voit aucune attente : l'écran dit « La lettre se rédige… » dès « Garder ».
 * Au-delà (le message tenu par le survol, au plus PAUSE_MAX, ou par le panneau « Changer » ouvert ; le tour, qui garde
 * « Annuler » jusqu'au geste suivant), la lettre n'attend pas plus : un « Annuler » tardif la retire encore (createDraft et
 * retirerSiPlusGarde), mais la rédaction a pu être payée. Rare, et accepté (décision du 18.11.2026).
 */
export const MARGE_AVANT_REDACTION_MS = 5_000;
export const DELAI_AVANT_REDACTION_MS = ACTION_MAX + MARGE_AVANT_REDACTION_MS;

/** Une rédaction lancée par « Garder » (une lettre neuve, ou la réécriture d'une lettre jamais touchée) : elle attend. */
function neeDUnGarder(job: { type: string; payload: unknown }): boolean {
  const p = job.payload as Payload | null;
  return job.type === "draft" && Boolean(p && (p.nouveau || p.reecrire));
}

/**
 * « Annuler » d'un « Garder » (ou « Changer » qui retire des entreprises) : les rédactions qu'il a lancées pour ces entreprises
 * et qui attendent encore (en file, pas commencées) sont retirées ; une rédaction déjà commencée s'arrête d'elle-même
 * (createDraft revérifie le chantier gardé avant le service d'IA, avant d'écrire et après). Rend le nombre retiré. Seul le
 * client de service écrit dans les tâches.
 */
export async function retirerRedactionsEnFile(
  supabase: ReturnType<typeof createAdminClient>,
  projectId: string,
  companyIds: readonly string[],
  depuis: string,
): Promise<number> {
  if (companyIds.length === 0) return 0;
  let n = 0;
  for (const sorte of ["nouveau", "reecrire"] as const) {
    const { data, error } = await supabase
      .from("jobs")
      .delete()
      .eq("type", "draft")
      .eq("status", "queued")
      .eq("payload->>projectId", projectId)
      .in("payload->>companyId", [...companyIds])
      .eq(`payload->>${sorte}`, "true")
      .gte("created_at", depuis)
      .select("id");
    if (error) console.error("Annuler : rédaction en file non retirée", { projectId, code: error.code ?? null });
    n += data?.length ?? 0;
  }
  return n;
}

/**
 * La lettre écrite par une rédaction de « Garder », relue après l'enregistrement de son résultat : le chantier n'est plus
 * gardé pour l'entreprise (« Annuler » passé entre-temps), elle est retirée si elle est restée telle quelle (brouillon, jamais
 * partie, jamais retouchée depuis sa création).
 */
async function retirerSiPlusGarde(supabase: ReturnType<typeof createAdminClient>, projectId: string, companyId: string, draftId: string) {
  if (await gardePourEntreprise(supabase, projectId, companyId)) return;
  const { data: lettre } = await supabase.from("offer_drafts").select("id, created_at, updated_at").eq("id", draftId).maybeSingle();
  // Jamais retouchée : la règle d'« Annuler » (lettresDuGarder, src/triage/lettres.ts).
  if (!lettre || Date.parse(lettre.updated_at) !== Date.parse(lettre.created_at)) return;
  const { error } = await supabase
    .from("offer_drafts")
    .delete()
    .eq("id", draftId)
    .eq("updated_at", lettre.updated_at)
    .eq("status", "brouillon")
    .is("sent_at", null)
    .is("send_error", null);
  if (error) console.error("Lettre d'un « Garder » annulé non retirée", { projectId, code: error.code ?? null });
}

/**
 * Combien de temps une tâche « followups » (la préparation des relances) en tient une autre : sa durée la plus longue plus une
 * marge, soit la coupure de l'hébergeur. Le matin, la tâche fait d'abord le filet (collectes perdues, contrôle des notes :
 * NOTES_DU_RATTRAPAGE_MS, deux minutes en tout) et l'alerte rattrapée, puis les relances ; le temps des relances
 * (RELANCES_DUREE_MS, onze minutes) se compte depuis le début de la tâche, filet et alerte compris : plus rien ne commence après
 * 11 minutes, et ce qui est en route (une rédaction, une lecture des décisions vaudoises) finit dans les 4 minutes de marge.
 * Une tâche restée « en cours » (fonction arrêtée) ne bloque jamais plus longtemps.
 */
export const RELANCES_EN_COURS_MS = 15 * 60_000;

/**
 * Une autre préparation des relances, plus ancienne que celle-ci (même instant : le plus petit identifiant), en file ou en
 * cours, commencée (sinon créée) il y a moins de RELANCES_EN_COURS_MS : celle-ci s'arrête sans rien rédiger. Deux préparations
 * en même temps (la tâche du matin et un appui dans les Réglages) choisiraient les mêmes relances et paieraient deux rédactions
 * pour une seule écrite ; relances neuves et relances reprises, une seule fois. Une lecture manquée : non (la plus ancienne n'est
 * pas sûre ; l'écriture, elle, ne double jamais une relance).
 */
export async function uneAutrePreparationDesRelances(
  supabase: ReturnType<typeof createAdminClient>,
  moi: { id: string; created_at: string },
  maintenant = Date.now(),
): Promise<boolean> {
  const { data, error } = await supabase.from("jobs").select("id, created_at, started_at").eq("type", "followups").in("status", ["queued", "running"]).neq("id", moi.id);
  if (error) return false;
  const depuis = maintenant - RELANCES_EN_COURS_MS;
  return (data ?? []).some(
    (j) => Date.parse(j.started_at ?? j.created_at) >= depuis && (j.created_at < moi.created_at || (j.created_at === moi.created_at && j.id < moi.id)),
  );
}

/**
 * Combien de temps une tâche « collect » en file ou en cours en tient une autre : sa durée la plus longue (la coupure de
 * l'hébergeur, src/jobs/budget-collecte.ts) plus une minute. Une collecte restée « en cours » (fonction coupée) ne retient
 * jamais le tri plus longtemps.
 */
export const COLLECTE_VIVANTE_MS = LIMITE_HEBERGEUR_MS + 60_000;

/** Le tri sauté d'une collecte (une autre collecte de la même source s'en occupe) : ce que dit son résultat. */
export const TRI_PAR_UNE_AUTRE_COLLECTE = "Le tri de ces avis est fait par une autre collecte de la même source, déjà en route : rien n'a été trié deux fois.";

/**
 * Une autre collecte vivante (en file ou en cours, commencée, sinon créée, il y a moins de COLLECTE_VIVANTE_MS) s'occupe-t-elle
 * déjà du tri de ces sources ? Sert seulement à l'ancien chemin du tri (la base ne connaît pas encore la réservation des avis,
 * analyse_reserver : analyzePending la demande alors avant de trier). Sans réservation (projects_to_analyze), deux collectes de
 * la même source en même temps (« Lancer la collecte » pendant celle du matin, deux appuis) trieraient et paieraient deux fois
 * les mêmes avis.
 *   - Une collecte du matin ne cède jamais : le matin est toujours trié.
 *   - Une collecte à la demande cède à une collecte du matin de la même source, ou à une collecte à la demande plus ancienne
 *     (même instant : le plus petit identifiant).
 *   - Une collecte sans liste de sources les couvre toutes. Une lecture manquée : non (le tri part, rien n'est perdu).
 */
export async function uneAutreCollecteTrie(
  supabase: ReturnType<typeof createAdminClient>,
  moi: { id: string; created_at: string; sources?: readonly string[]; matin: boolean },
  maintenant = Date.now(),
): Promise<boolean> {
  if (moi.matin) return false;
  const { data, error } = await supabase.from("jobs").select("id, created_at, started_at, payload").eq("type", "collect").in("status", ["queued", "running"]).neq("id", moi.id);
  if (error) return false;
  const depuis = maintenant - COLLECTE_VIVANTE_MS;
  return (data ?? []).some((j) => {
    if (Date.parse(j.started_at ?? j.created_at) < depuis) return false;
    const p = (j.payload ?? {}) as Payload;
    const memeSource = !moi.sources || !p.sources || p.sources.some((s) => moi.sources!.includes(s));
    if (!memeSource) return false;
    return p.matin === true || j.created_at < moi.created_at || (j.created_at === moi.created_at && j.id < moi.id);
  });
}

/**
 * Combien de temps une tâche « architects » en cours (la recherche des e-mails des bureaux) en tient une autre, depuis son
 * début : sa durée la plus longue (11 minutes de recherche, runArchitectsJob) plus une marge, soit la coupure de l'hébergeur ;
 * une tâche restée « en cours » (fonction arrêtée) ne bloque jamais plus longtemps.
 */
export const ARCHITECTES_EN_COURS_MS = 15 * 60_000;

/** Une recherche des architectes sautée (une autre tourne déjà) : ce que dit son résultat ; rien n'a été cherché. */
export const ARCHITECTES_DEJA_EN_COURS = "Une recherche des architectes est déjà en cours : rien de plus n'a été cherché.";

/**
 * Une autre recherche des architectes (tâche « architects » sans architectId) en cours, commencée il y a moins de
 * ARCHITECTES_EN_COURS_MS et avant celle-ci (même début : le plus petit identifiant continue) : celle-ci s'arrête sans rien
 * chercher. Deux recherches en même temps (la tâche du matin et un appui sur « Chercher les coordonnées maintenant ») chercheraient
 * les mêmes bureaux et paieraient deux fois les mêmes recherches.
 *   - Lue après la prise de la tâche (moi.started_at : son début écrit par la prise) : deux tâches prises au même moment se
 *     voient l'une l'autre, et exactement une continue ; celle qui lit avant que l'autre soit prise continue, et l'autre, en
 *     lisant, la voit en cours et cède.
 *   - Une tâche encore en file n'arrête personne (un déclenchement raté ne retient rien) : quand elle démarre, c'est elle qui
 *     voit l'autre en cours et cède.
 *   - Départagées par leur début, pas leur création : une tâche créée avant mais partie après cède à celle qui tourne déjà.
 *   - La recherche d'un seul bureau (bouton « Chercher l'e-mail », architectId) ne compte pas. Une lecture manquée : non (la
 *     recherche part).
 */
export async function uneAutreRechercheDesArchitectes(
  supabase: ReturnType<typeof createAdminClient>,
  moi: { id: string; started_at: string },
  maintenant = Date.now(),
): Promise<boolean> {
  const { data, error } = await supabase.from("jobs").select("id, status, created_at, started_at, payload").eq("type", "architects").eq("status", "running").neq("id", moi.id);
  if (error) return false;
  const monDebut = Date.parse(moi.started_at);
  return (data ?? []).some((j) => {
    if (((j.payload ?? {}) as Payload).architectId) return false;
    // Les dates de la base et celle de la prise ne s'écrivent pas pareil (« +00:00 », « Z ») : comparées en millisecondes.
    const debut = Date.parse(j.started_at ?? j.created_at);
    if (!(debut >= maintenant - ARCHITECTES_EN_COURS_MS)) return false;
    return debut < monDebut || (debut === monDebut && j.id < moi.id);
  });
}

/** Une préparation des relances sautée (une autre tourne déjà) : ce que dit son résultat ; rien n'a été rédigé. */
export const RELANCES_DEJA_EN_COURS = "Une préparation des relances est déjà en cours : rien de plus n'a été rédigé.";

/** Une tâche « Refaire » sautée (une autre rédaction est en cours pour cette lettre) : ce que l'écran dit, rien n'a été lancé. */
export const REDACTION_DEJA_EN_COURS = "Une rédaction est déjà en cours pour cette lettre : rien de nouveau n'a été lancé.";

export type DependancesDeLaTache = {
    supabase?: ReturnType<typeof createAdminClient>;
    startJob?: typeof startJob;
    /** Les tests passent une fausse rédaction (aucun appel à l'IA), une fausse attente et une fausse horloge. */
    rediger?: NonNullable<Parameters<typeof createDraft>[4]>["rediger"];
    attendre?: (ms: number) => Promise<void>;
    maintenant?: () => number;
    /** Le contrôle des notes de fin de lot (les tests le remplacent). */
    controlerLesNotes?: typeof controlerLesNotesDuLot;
    /** La collecte et le tri d'une tâche « collect » (les tests passent des doublures : aucune source, aucune IA). */
    collecter?: typeof runCollectors;
    trier?: typeof analyzePending;
    /** Le rattrapage du matin d'une tâche « followups » du matin (les tests le remplacent). */
    rattraper?: typeof rattraperLeMatin;
    /** L'IA d'une consigne pour tout le devis (les tests passent une réponse enregistrée : aucun appel réel). */
    proposerConsigne?: typeof demanderALIA;
    /** La lecture d'une facture déposée (les tests passent une fausse IA et les noms des entreprises). */
    achats?: DependancesAchat;
    /** Un devis à comparer (les tests passent une fausse IA et le contexte). */
    devisRecus?: DependancesDevisRecu;
    /**
     * « achats » : le début de la chaîne de lectures de cette fonction de fond (elle prend les suivantes en file tant que
     * son temps le permet, CHAINE_MAX_MS) ; absent, la chaîne commence avec cette tâche.
     */
    debutDeLaChaine?: number;
    /** « achats » : la lecture est prise par une chaîne, qui continue elle-même (aucune chaîne de plus). */
    dansLaChaine?: boolean;
    /** « achats » : le déclenchement d'une nouvelle fonction de fond en fin de chaîne (les tests le remplacent). */
    declencher?: (id: string) => Promise<unknown>;
};

/** Ce que dit une tâche qui n'a pas pu démarrer (la prise a échoué) : elle n'a rien fait, elle se relance. */
export const TACHE_NON_DEMARREE = "La tâche n'a pas pu démarrer (base injoignable un instant) : rien n'a été fait, relancez-la.";

type Prise = { etat: "prise" | "refusee" | "erreur"; startedAt: string };

/**
 * Prend la tâche seulement si elle est encore en file : une seule exécution gagne. « refusee » : une autre exécution l'a
 * prise (0 ligne) ; « erreur » : l'écriture elle-même a échoué (réseau, base), on ne sait pas si la tâche est prise.
 */
async function prendreLaTache(supabase: ReturnType<typeof createAdminClient>, jobId: string, type: string): Promise<Prise> {
  const startedAt = new Date().toISOString();
  const { data, error } = await supabase.from("jobs").update({ status: "running", started_at: startedAt }).eq("id", jobId).eq("status", "queued").select("id");
  if (error) {
    console.error("Tâche de fond : la prise de la tâche a échoué", { jobId, type, code: error.code, message: error.message });
    return { etat: "erreur", startedAt };
  }
  return { etat: data?.length ? "prise" : "refusee", startedAt };
}

/**
 * Une prise en échec laisse-t-elle partir la tâche ? Le lot du matin (« daily ») : il ne paie rien lui-même, ses collectes
 * se prennent chacune à leur tour ; mieux vaut un matin collecté qu'un lot resté en file sans que personne le sache. Et la
 * collecte d'un lot (« collect » avec `daily`) : c'est elle qui lit sa source, puis lance l'alerte et le contrôle des notes
 * du lot quand elle finit la dernière ; arrêtée là, sa source ne serait pas lue ce jour-là et, pour une collecte lancée à la
 * main, personne ne rattraperait l'alerte. Si une autre exécution l'avait prise malgré tout, les deux trient sous le même
 * identifiant de tâche : la réservation ne rend jamais à une tâche un avis qu'elle tient, et chacune ne rend que ce qu'elle
 * tient encore (un avis qu'elle a rendu en route, l'autre peut le tenir : elle ne le rend pas une seconde fois à la fin) ; sur
 * l'ancien chemin, son tri céderait à l'autre ; l'alerte ne part qu'une fois (`alerted_at`).
 * Toutes les autres tâches paient l'IA ou envoient un e-mail (récapitulatif) : dans le doute, elles ne font rien.
 */
export function partMalgreLeDoute(type: string, payload?: unknown): boolean {
  if (type === "daily") return true;
  return type === "collect" && Boolean(payload && typeof payload === "object" && (payload as { daily?: unknown }).daily);
}

/**
 * Une prise en échec : la tâche est marquée en échec (TACHE_NON_DEMARREE), qu'elle soit restée en file ou que l'écriture soit
 * passée malgré l'erreur (en cours avec le début écrit par cette exécution) ; jamais une tâche prise par une autre exécution.
 * Si cette écriture échoue aussi, la tâche reste en file ou en cours : chaque écran la tient pour interrompue passé son délai.
 */
async function marquerNonDemarree(supabase: ReturnType<typeof createAdminClient>, jobId: string, startedAt: string) {
  const echec = { status: "error", error: TACHE_NON_DEMARREE, finished_at: new Date().toISOString() };
  const enFile = await supabase.from("jobs").update(echec).eq("id", jobId).eq("status", "queued").select("id");
  if (!enFile.error && enFile.data?.length) return;
  const prise = await supabase.from("jobs").update(echec).eq("id", jobId).eq("status", "running").eq("started_at", startedAt).select("id");
  if (enFile.error || prise.error) console.error("Tâche de fond : échec de la prise non marqué", { jobId, code: (enFile.error ?? prise.error)?.code ?? null });
}

/**
 * Une tâche de fond lit « en dernier » (src/lib/supabase/file-lectures.ts) : ses lectures lourdes passent une par une, après
 * celles d'un écran qui partage le processus (en local, les tâches tournent dans le serveur de Next). Ses gestes (fonctions
 * qui écrivent) gardent leur rang. Et c'est une tâche de fond (enTacheDeFond) : une lecture que la file commune de la base
 * refuse (« base occupée », YZ503) y est relancée une fois après une courte pause (src/lib/supabase/base-occupee-reprise.ts),
 * personne n'étant là pour toucher « Réessayer » (contrôle des notes par tranches, alerte de fin de collecte…).
 */
export function executeJob(jobId: string, deps: DependancesDeLaTache = {}) {
  return enTacheDeFond(() => enDernier(() => executerLaTache(jobId, deps)));
}

async function executerLaTache(jobId: string, deps: DependancesDeLaTache) {
  // Le début de la tâche, au plus près du lancement de la fonction d'arrière-plan : les heures de fin d'une collecte en partent.
  const debut = (deps.maintenant ?? Date.now)();
  // Le même début sur l'horloge réelle : la préparation des relances compare ses heures à Date.now().
  const debutReel = Date.now();
  const supabase = deps.supabase ?? createAdminClient();
  const lancer = deps.startJob ?? startJob;
  const { data: job } = await supabase.from("jobs").select("*").eq("id", jobId).maybeSingle();
  if (!job || job.status !== "queued") return;
  if (neeDUnGarder(job)) {
    // Les dix secondes d'« Annuler » d'abord ; puis la tâche se prend, seulement si elle est encore en file (« Annuler » l'a
    // peut-être retirée : rien n'est rédigé, rien n'est payé).
    const reste = Date.parse(job.created_at) + DELAI_AVANT_REDACTION_MS - (deps.maintenant ?? Date.now)();
    if (reste > 0) await (deps.attendre ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms))))(reste);
  }
  // Toute tâche se prend par une écriture conditionnelle (encore en file) : si l'hébergeur lance deux fois la fonction de fond
  // pour la même tâche, ou si deux appels arrivent ensemble, une seule exécution gagne ; l'autre s'arrête sans rien faire
  // (rien n'est payé ni envoyé deux fois).
  const prise = await prendreLaTache(supabase, jobId, job.type);
  if (prise.etat === "refusee") return;
  if (prise.etat === "erreur" && !partMalgreLeDoute(job.type, job.payload)) {
    // Dans le doute (l'écriture de la prise a échoué : on ne sait pas si elle est passée), une tâche qui paie l'IA ou envoie
    // un e-mail ne fait rien : la tâche est marquée en échec et se relance d'un geste. Ce qu'elle devait traiter (un devis
    // en lecture de plans, un dossier) n'est pas marqué ici : son écran le tient pour interrompu passé son propre délai.
    await marquerNonDemarree(supabase, jobId, prise.startedAt);
    return;
  }

  try {
    const payload = job.payload as Payload;
    let result: unknown;
    switch (job.type as JobType) {
      case "collect": {
        // Chaque étape a son heure de fin (src/jobs/budget-collecte.ts) : la tâche finit toujours avant la coupure de
        // l'hébergeur, avec un résultat qui dit ce qui reste à faire (partielle), repris au passage suivant.
        const heures = heuresDeLaCollecte(debut);
        const summaries = await (deps.collecter ?? runCollectors)(payload.sources ?? ACTIVE_SOURCES, { fin: heures.lectures });
        // Le tri réserve chaque avis pour cette tâche avant l'appel à l'IA (analyse_reserver) : deux collectes de la même source
        // en même temps (celle du matin, un appui sur « Lancer la collecte ») trient toutes deux et se partagent les avis, aucun
        // n'est payé deux fois. Seulement si la base ne connaît pas encore la réservation (ancien chemin), une autre collecte de
        // la même source déjà en route trie ces avis : celle-ci ne les trie pas une seconde fois et le dit (uneAutreCollecteTrie).
        const tri = (deps.trier ? true : Boolean(process.env.ANTHROPIC_API_KEY))
          ? await (deps.trier ?? analyzePending)({
              limit: 600,
              sources: payload.sources,
              debutMax: heures.dernierTri,
              fin: heures.tri,
              tache: jobId,
              // La collecte d'un lot lance l'alerte et le contrôle des notes quand elle finit : elle ne finit pas tant qu'une
              // autre collecte tient encore des avis de sa source (jusqu'à l'heure du dernier envoi).
              attendreLesAutres: Boolean(payload.daily),
              ceder: () => uneAutreCollecteTrie(supabase, { id: jobId, created_at: job.created_at, sources: payload.sources, matin: payload.matin === true }, (deps.maintenant ?? Date.now)()),
            })
          : null;
        const cede = tri?.cede === true;
        const analysis = cede ? null : tri;
        result = { summaries, analysis, ...(cede ? { triSaute: TRI_PAR_UNE_AUTRE_COLLECTE } : {}), ...collecteIncomplete(summaries, analysis) };
        break;
      }
      case "dossier":
        result = await processDossier(payload.projectId!, payload.paths ?? [], job.created_by, {
          chiffrer: (p) => lancer("estimate", p, job.created_by),
        });
        break;
      case "draft": {
        // « Garder » : la lettre de l'entreprise, si elle n'en a pas encore et si le chantier est toujours gardé pour elle.
        if (payload.nouveau) {
          const { error, skipped, id } = await createDraft(supabase, payload.projectId!, payload.companyId!, job.created_by, { onlyNew: true, siGarde: true, ...(deps.rediger ? { rediger: deps.rediger } : {}) });
          if (error) throw new Error(error);
          // draftId : la lettre écrite par cette tâche ; « Annuler » ne retire que les lettres ainsi nées d'un « Garder ».
          result = { projectId: payload.projectId, companyId: payload.companyId, ...(skipped ? { skipped: true } : {}), ...(id ? { draftId: id } : {}) };
          break;
        }
        // « Garder » d'une lettre jamais modifiée de l'ancienne version : réécrite une fois avec la consigne actuelle. Le résultat la
        // nomme lettreReecrite (jamais draftId : « Annuler » ne retire que les lettres nées d'un « Garder », pas celle-ci).
        // Limite connue (relecture du 18.11.2026, sans gravité) : une réécriture déjà en train d'écrire quand « Annuler » passe
        // n'est pas défaite. createDraft revérifie le chantier gardé avant d'écrire, mais un « Annuler » passé juste après laisse
        // le nouveau texte de l'IA à la place de l'ancien (jamais touché), et la lettre est remise de côté par l'annulation.
        if (payload.reecrire) {
          const lu = typeof payload.lu === "string" ? payload.lu : "";
          const { error, skipped, id } = await createDraft(supabase, payload.projectId!, payload.companyId!, job.created_by, { siGarde: true, reecrire: { updatedAt: lu }, ...(deps.rediger ? { rediger: deps.rediger } : {}) });
          if (error) throw new Error(error);
          result = { projectId: payload.projectId, companyId: payload.companyId, ...(skipped ? { skipped: true } : { reecrite: true, lettreReecrite: id }) };
          break;
        }
        // « Refaire avec l'IA » (lot 8) : une seule rédaction à la fois pour cette lettre (deux onglets : la plus ancienne tâche
        // rédige, l'autre s'arrête sans rien écrire) ; createDraft refuse une offre déposée, une lettre partie, mise de côté ou
        // au courrier, avant la rédaction et dans l'écriture.
        if (payload.refaire && (await uneAutreRedaction(supabase, { id: jobId, created_at: job.created_at }, payload.projectId!, payload.companyId!))) {
          result = { projectId: payload.projectId, companyId: payload.companyId, skipped: REDACTION_DEJA_EN_COURS };
          break;
        }
        // Bouton « Préparer » ou « Régénérer » : demande explicite, confirmée dans la page pour un message déjà envoyé.
        const { error } = await createDraft(supabase, payload.projectId!, payload.companyId!, job.created_by, payload.refaire ? { refaire: true } : { replaceSent: true });
        if (error) throw new Error(error);
        result = { projectId: payload.projectId, companyId: payload.companyId };
        break;
      }
      case "drafts":
        // Plus jamais de brouillons d'office (décision du patron, 15.11.2026 : les lettres ne se préparent que lorsqu'il garde
        // un chantier) : le bouton « Préparer les brouillons » d'« À valider » est retiré ; une tâche restée en file ne prépare
        // rien.
        result = { skipped: "Plus de lettres préparées d'office : une lettre se prépare quand on garde un chantier." };
        break;
      case "daily": {
        // Le matin (fonction planifiée), l'interrupteur des Réglages décide ; « Lancer la collecte » collecte toujours. Un
        // réglage illisible ne l'arrête pas : la collecte part, et le résultat le dit.
        const decision = decisionDuMatin(job, obeitALInterrupteur(job) ? await lireCollecteDuMatin(supabase) : null);
        // Factures déposées, en tête du lot : avant que les collectes partent (sinon le rattrapage voit toujours une collecte
        // en cours et n'ose rien relancer). Lectures coupées passées en échec, lectures restées en file redéclenchées. Borné :
        // un échec ou une lenteur ne fait jamais tomber ni attendre la collecte plus de quelques secondes.
        const lectures = await reprendreAvantLaCollecte(supabase, (id) => declencherLaTache(id, supabase));
        let started: string[] = [];
        let alerte: string | null = null;
        if (!decision.part) {
          // Lot sans collecte : il n'annonce jamais d'alerte (le rattrapage des alertes ne le reprend pas). Si la marque n'a pas
          // pu être posée, le résultat le dit : une collecte à la demande pourrait voir partir l'alerte une seconde fois.
          const { error: alerteError } = await supabase.from("jobs").update({ alerted_at: new Date().toISOString() }).eq("id", jobId);
          if (alerteError) {
            console.error("Lot du matin arrêté : marque « sans alerte » non posée :", alerteError.message);
            alerte = `Marque « sans alerte » non posée : ${alerteError.message}`;
          }
        } else {
          // Une tâche de collecte par source, pour rester sous les 15 minutes d'une tâche de fond. Celles du matin portent sa
          // marque : sur l'ancien chemin du tri, leur tri ne cède jamais à une collecte à la demande (uneAutreCollecteTrie).
          started = await Promise.all(ACTIVE_SOURCES.map((s) => lancer("collect", { sources: [s], daily: jobId, ...(payload.matin === true ? { matin: true } : {}) }, null)));
        }
        // Le ménage continue même collecte arrêtée : localités de base, devis interrompus, plans gardés trop longtemps.
        // Position des localités de base encore inconnues (rayon d'intervention), sans bloquer la collecte.
        const geocoded = await geocodeMissingCompanies(supabase).catch(() => null);
        // Devis sur plans : lectures interrompues passées en échec et plans abandonnés supprimés du stockage.
        const quotes = await cleanupQuotes(supabase).catch(() => null);
        // Plans gardés des dossiers d'appel d'offres : supprimés après 120 jours, ou dès que leur projet n'existe plus.
        const dossierPlans = await cleanupDossierPlans(supabase).catch(() => null);
        // Dossiers d'appel d'offres restés « en lecture » (tâche coupée) : passés en échec, l'écran dit de les redéposer.
        const dossiersBloques = await libererDossiersBloques(supabase).catch((e) => (console.error("Rattrapage : dossiers en lecture", (e as Error).message), null));
        // Séries de prix gardées depuis plus de 120 jours (sauf celle d'une offre encore en préparation) : lignes puis fichiers.
        const series = await nettoyerSeries(supabase).catch(() => null);
        // Fichiers (documents, logos) d'une entreprise supprimée, restés quand sa fiche est partie.
        const fichiersOrphelins = await nettoyerFichiersOrphelins(supabase).catch((e) => (console.error("Rattrapage : fichiers orphelins", (e as Error).message), null));
        // Factures déposées : noms d'origine effacés des tâches après un jour, fichiers sans document ni lecture récente
        // retirés du seau (la reprise des lectures est faite en tête du lot).
        const nomsEffaces = await effacerNomsDesFichiers(supabase).catch((e) => (console.error("Rattrapage : noms des fichiers déposés", (e as Error).message), null));
        const seauAchats = await nettoyerLeSeau(supabase).catch((e) => (console.error("Rattrapage : seau des factures", (e as Error).message), null));
        // Devis à comparer : lectures coupées passées en échec, noms d'origine et lectures brutes effacés après un jour, fichiers
        // qu'aucune lecture ne cite retirés du seau.
        const devisInterrompus = await interrompreLesLecturesBloquees(supabase).catch((e) => (console.error("Rattrapage : devis à comparer en lecture", (e as Error).message), null));
        const nomsDesDevis = await effacerNomsDesDevis(supabase).catch((e) => (console.error("Rattrapage : noms des devis déposés", (e as Error).message), null));
        const seauDevis = await nettoyerLeSeauDesDevis(supabase).catch((e) => (console.error("Rattrapage : seau des devis à comparer", (e as Error).message), null));
        result = {
          ...traceDuMatin(decision),
          ...(alerte ? { alerte } : {}),
          started,
          geocoded: geocoded?.updated ?? null,
          quotes,
          dossierPlans,
          dossiersBloques,
          series,
          fichiersOrphelins,
          lectures,
          nomsEffaces,
          seauAchats,
          devisInterrompus,
          nomsDesDevis,
          seauDevis,
        };
        break;
      }
      case "followups": {
        // Le matin, 75 minutes après la collecte, d'abord le filet du lot du matin (src/jobs/rattrapage-du-matin.ts) : les
        // collectes coupées par l'hébergeur passent en échec, les notes oubliées sont contrôlées ; puis son alerte, si une
        // collecte arrêtée en route l'a retenue (repris de l'ancienne tâche planifiée des brouillons). Avant la règle « une seule
        // préparation des relances » : le filet ne rédige rien, et chacune de ses écritures ne réussit qu'une fois.
        const rattrapage = payload.matin
          ? await (deps.rattraper ?? rattraperLeMatin)(supabase).catch((e) => void console.error("Rattrapage du matin impossible :", pourLeJournal(e)))
          : undefined;
        const alerts = payload.matin
          ? await alertMissedBatches(supabase).catch((e) => console.error("Rattrapage des alertes impossible :", pourLeJournal(e)))
          : undefined;
        const duMatin = { ...(alerts === undefined ? {} : { alerts }), ...(rattrapage ? { rattrapage } : {}) };
        // Une seule préparation des relances à la fois : la plus ancienne rédige, celle-ci s'arrête (rien n'est payé deux fois).
        if (await uneAutrePreparationDesRelances(supabase, { id: jobId, created_at: job.created_at }, (deps.maintenant ?? Date.now)())) {
          result = { skipped: RELANCES_DEJA_EN_COURS, ...duMatin };
          break;
        }
        // Relances à valider : envois sans réponse et permis délivrés (Vaud). Rien n'est envoyé. Elles continuent même
        // collecte du matin arrêtée.
        // Leur temps se compte depuis le début de la tâche, filet et alerte compris (RELANCES_EN_COURS_MS).
        const followUps = await runFollowUps(supabase, { debut: debutReel });
        result = { ...followUps, ...duMatin };
        break;
      }
      case "architects": {
        // Carnet des architectes : liens projet → bureau et recherche des e-mails manquants. Rien n'est envoyé. Le matin, il
        // s'arrête avec la collecte ; les boutons « Chercher » restent possibles.
        const decision = decisionDuMatin(job, obeitALInterrupteur(job) ? await lireCollecteDuMatin(supabase) : null);
        if (!decision.part) {
          result = traceDuMatin(decision);
          break;
        }
        // Une seule recherche des architectes à la fois (la tâche du matin et « Chercher les coordonnées maintenant ») : celle qui a
        // commencé la première cherche, celle-ci s'arrête sans rien chercher ni payer. Lue après la prise de la tâche (son début
        // est écrit). La recherche d'un seul bureau (architectId) passe.
        if (!payload.architectId && (await uneAutreRechercheDesArchitectes(supabase, { id: jobId, started_at: prise.startedAt }, (deps.maintenant ?? Date.now)()))) {
          result = { skipped: ARCHITECTES_DEJA_EN_COURS, ...traceDuMatin(decision) };
          break;
        }
        result = { ...(await runArchitectsJob(supabase, payload)), ...traceDuMatin(decision) };
        break;
      }
      case "digest":
        // Récapitulatif du matin : e-mail interne à l'équipe (le seul envoi automatique).
        result = await runDigest(supabase, { test: payload.test === true });
        break;
      case "estimate":
        // Aide au chiffrage : série de prix rapprochée de la bibliothèque de prix de l'entreprise.
        result = await runEstimate(
          supabase,
          { projectId: payload.projectId!, companyId: payload.companyId!, path: payload.path, serieId: payload.serieId, reserveLe: payload.reserveLe },
          job.created_by,
        );
        break;
      case "quote":
        // Une consigne pour tout le devis : la proposition de l'IA, rendue comme résultat ; le devis n'est pas écrit.
        if (payload.consigne) {
          result = await runConsigne(supabase, { quoteId: payload.quoteId!, consigne: payload.consigne, jobId }, deps.proposerConsigne ? { demander: deps.proposerConsigne } : {});
          break;
        }
        // Devis sur plans : postes et quantités lus sur les plans, prix repris de la bibliothèque de l'entreprise.
        result = await runQuote(supabase, { quoteId: payload.quoteId!, ajout: payload.ajout === true });
        break;
      case "contact":
        // Tri des chantiers : message commun d'un projet gardé, rédigé (ou repris d'un brouillon). Rien n'est envoyé.
        result = await runContactJob(supabase, payload.projectId!);
        break;
      case "achats":
        // Une facture déposée : lue par l'IA, contrôlée par le code, enregistrée par prix_achat_enregistrer. Le résultat déjà
        // écrit (une relance) porte la lecture déjà payée : elle est reprise, l'IA n'est pas payée deux fois.
        result = await runAchat(supabase, { jobId, payload: job.payload, avant: job.result }, deps.achats);
        break;
      case "devis_recu":
        // Un devis à comparer : lu par l'IA (sur le plafond du mois), contrôlé par le code, enregistré, comparé, rapproché. Le
        // résultat déjà écrit (une relance) porte les lectures déjà payées : elles sont reprises.
        result = await runDevisRecu(supabase, { jobId, payload: job.payload, avant: job.result, auteur: job.created_by }, deps.devisRecus);
        break;
    }
    // Une tâche « devis_recu » réussie ne garde rien du devis : ni nom d'origine, ni lectures brutes (relecture du 11.12.2026).
    const garde = job.type === "devis_recu" ? sansDonneesApresReussite(job.payload, result) : null;
    await supabase
      .from("jobs")
      .update({ status: "done", result: ((garde ? garde.result : result) ?? null) as Json, ...(garde ? { payload: garde.payload as NonNullable<Json> } : {}), finished_at: new Date().toISOString() })
      .eq("id", jobId);
    // Lettre de « Garder », enregistrée : un « Annuler » a pu passer entre sa dernière vérification et l'enregistrement du
    // résultat (il n'a alors pas encore vu la lettre). Relue après : plus gardé pour l'entreprise, la lettre qu'elle a écrite,
    // jamais retouchée ni partie, est retirée. Dans l'autre ordre, « Annuler » voit le résultat et la retire lui-même.
    const ecrite = (result as { draftId?: unknown } | undefined)?.draftId;
    if (job.type === "draft" && (job.payload as Payload).nouveau && typeof ecrite === "string") {
      await retirerSiPlusGarde(supabase, (job.payload as Payload).projectId!, (job.payload as Payload).companyId!, ecrite);
    }
  } catch (e) {
    // Un devis à comparer en échec : le résultat ne garde que les lectures déjà payées (une relance les reprend), jusqu'au
    // ménage du matin ; la phrase d'échec ne porte jamais les détails d'une ligne refusée.
    const devis = job.type === "devis_recu";
    await supabase
      .from("jobs")
      .update({
        status: "error",
        error: devis ? phraseDEchec((e as Error).message) : (e as Error).message,
        ...(devis ? { result: resultatApresEchec((await supabase.from("jobs").select("result").eq("id", jobId).maybeSingle()).data?.result) } : {}),
        finished_at: new Date().toISOString(),
      })
      .eq("id", jobId);
  }

  // Une lecture de facture finie (ou en échec) : la fonction prend la suivante en file, tant que son temps le permet. Trois
  // ou quatre lectures à la fois au plus pour tout le groupe : le dépôt n'en déclenche que ce nombre, les autres attendent
  // ici qu'une place se libère. Deux chaînes qui visent la même tâche : la prise n'en laisse partir qu'une.
  // Une course perdue passe à la suivante ; à la fin de son temps, la chaîne déclenche une nouvelle fonction de fond pour la
  // suivante (enchainer, src/achats/tache.ts) : un gros dépôt est lu jusqu'au bout. Une lecture prise par la chaîne ne
  // relance pas sa propre chaîne (dansLaChaine) : c'est la boucle d'ici qui continue.
  if (job.type === "achats") {
    if (deps.dansLaChaine) return true;
    const debutDeLaChaine = deps.debutDeLaChaine ?? debut;
    await enchainer({
      prochaine: () => prochaineEnFile(supabase),
      executer: async (id) => Boolean(await executerLaTache(id, { ...deps, debutDeLaChaine, dansLaChaine: true })),
      declencher: (id) => (deps.declencher ?? ((x: string) => declencherLaTache(x, supabase)))(id),
      ouverte: () => chaineOuverte(debutDeLaChaine, (deps.maintenant ?? Date.now)()),
    });
    return true;
  }

  // Après l'enregistrement du statut, pour que la dernière collecte du lot se sache la dernière. Une alerte qui échoue
  // ne change rien au résultat de la collecte.
  const daily = (job.payload as Payload).daily;
  if (job.type === "collect" && daily) {
    await alertNewProjects(supabase, daily).catch((e) => console.error("Alerte des nouveaux projets impossible :", pourLeJournal(e)));
    // Après l'alerte (elle ne l'attend pas) : la dernière collecte du lot, la collecte et ses analyses finies, fait contrôler
    // les notes par la base, une fois par lot. Ne lève jamais : la tâche est déjà finie.
    await (deps.controlerLesNotes ?? controlerLesNotesDuLot)(supabase, { collecte: jobId, lot: daily }, { fin: heuresDeLaCollecte(debut).notes });
  }
}
