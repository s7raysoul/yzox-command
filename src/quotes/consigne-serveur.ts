import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { refusHorsEquipe } from "@/lib/equipe";
import { UUID_RE } from "@/lib/validation";
import { parseSwissNumber } from "@/estimates/numbers";
import {
  articlesDesChangements,
  CHANGEMENTS_DEJA_APPLIQUES,
  choisirLesChangements,
  erreurLisible,
  lireLaConsigne,
  lireLaPortee,
  lireLIntention,
  motsDuPatron,
  POSTE_CHANGE,
  postesApresLaSelection,
  prixToujoursLesMemes,
  type Changement,
  type Intention,
  type Portee,
  type Proposition,
  type Selection,
  type SuiteDeConsigne,
  TOUT_LE_DEVIS,
} from "./consigne";
import { empreinteDeLaConsigne, LECTURE_EN_COURS, type ChargeConsigne, type ResultatConsigne } from "./consigne-tache";
import { empreinteDesPostes } from "./empreinte";
import { DEVIS_SIGNE, estSigne } from "./garde-envoi";
import { readPositions, type QuotePosition } from "./positions";
import { corrigerLesPostes, DEVIS_CHANGE, ENVOI_A_CONFIRMER, lirePrix } from "./postes";

// Une consigne pour tout le devis, côté serveur (sans Next) : demander une proposition (une tâche de fond), la lire, l'appliquer,
// l'annuler, et revenir en arrière après « Appliquer ». Les actions (src/app/(app)/_devis/consigne-actions.ts) n'y ajoutent que
// la session et le rafraîchissement des pages.
//
// Où vit la proposition : dans la tâche (jobs.payload pour la consigne, jobs.result pour la proposition), sans migration. Le
// devis n'est écrit qu'au geste « Appliquer » (ou « Revenir en arrière »), par la même écriture que toutes les corrections
// (corrigerLesPostes : version relue, devis signé refusé, envoi en suspens refusé, avertissement d'un devis chez le client).
// Les tâches ne s'écrivent qu'avec la clé de service, toujours après une lecture du devis par la session de l'équipe.

type Client = SupabaseClient<Database>;

export const DEVIS_VIDE = "Ce devis n'a encore aucun poste : l'IA n'a rien à modifier.";
export const CONSIGNE_EN_COURS = "L'IA prépare déjà une proposition pour ce devis : attendez-la, ou annulez-la.";
export const PROPOSITION_INTROUVABLE = "Cette proposition n'existe plus : redonnez votre demande.";
export const PROPOSITION_REMPLACEE = "Une demande plus récente a été donnée pour ce devis : cette proposition ne vaut plus.";
export const PROPOSITION_PAS_PRETE = "Cette proposition n'est pas prête : attendez-la, ou redonnez votre demande.";
export const PROPOSITION_DEJA_APPLIQUEE = "Cette proposition est déjà appliquée au devis.";
export const PROPOSITION_ANNULEE = "Cette proposition a été annulée : redonnez votre demande.";
export const DEVIS_CHANGE_DEPUIS = "Le devis a été modifié depuis la proposition : redonnez la demande. Rien n'a été changé.";
export const PRIX_CHANGES = "Des prix de votre bibliothèque ont changé depuis la proposition : redonnez la demande. Rien n'a été changé.";
export const BIBLIOTHEQUE_ILLISIBLE = "La bibliothèque de prix n'a pas pu être lue : réessayez. Rien n'a été changé.";
export const RIEN_A_DEFAIRE = "Il n'y a rien à défaire : cette demande n'a pas été appliquée.";
export const DEFAIRE_IMPOSSIBLE = "Le devis a changé depuis la demande : ses changements ne peuvent plus être défaits d'un coup. Corrigez les postes un par un.";
export const DEJA_DEFAITE = "Les changements de cette demande sont déjà défaits.";
export const QUESTION_INTROUVABLE = "Cette question de l'IA n'existe plus : redonnez votre demande en entier.";
export const LANCEMENT_IMPOSSIBLE = "L'IA n'a pas pu démarrer : réessayez dans un instant. Votre demande est gardée.";
/** « Arrêter l'IA » avant que la tâche ne commence : l'IA n'est jamais appelée (runConsigne relit la marque avant l'appel). */
export const IA_ARRETEE = "IA arrêtée : le devis n'a pas changé.";
/** « Arrêter l'IA » pendant le travail : l'appel est peut-être déjà parti ; sa réponse ne sera jamais montrée. */
export const DEMANDE_ABANDONNEE = "Demande abandonnée : si l'IA avait déjà commencé, sa réponse sera ignorée. Le devis n'a pas changé.";
export const PROPOSITION_ANNULEE_AILLEURS = "Cette proposition vient d'être annulée : le devis n'a pas changé.";
export const DEJA_APPLIQUEE_A_DEFAIRE = "Cette proposition est déjà appliquée : pour l'enlever, revenez en arrière.";
/** Une proposition notée appliquée dont le devis n'a jamais été écrit (écriture coupée, marque pas retirée). */
export const PAS_ECRITE = "Les changements n'ont pas été écrits dans le devis : redonnez votre demande.";
const PROPOSITION_CHANGEE = "La proposition vient de changer : rechargez la page.";
/** Entre la marque « appliquée » et l'écriture du devis : au-delà, une marque sans écriture est dite « pas écrite ». */
export const ECRITURE_EN_COURS_MS = 60_000;

/** Une préparation plus longue que ceci (la tâche s'est arrêtée) est dite interrompue : la tâche de fond est coupée à 15 minutes. */
export const CONSIGNE_PERIMEE_MS = 16 * 60_000;
export const CONSIGNE_INTERROMPUE = "La préparation de la proposition a été interrompue : redonnez la demande.";

/**
 * Ce que porte chaque état d'une consigne donnée : la tâche, le texte, la portée (tout le devis, le poste visé par son rang,
 * ou ajout seulement : même après un rechargement, l'écran dit « pour le poste 6 » et offre « Réessayer ») et, pour un poste,
 * sa désignation au moment de la consigne (null : tâche d'avant, ou une autre portée).
 */
export type DemandeDonnee = {
  jobId: string;
  consigne: string;
  portee: Portee;
  posteVise: string | null;
  /**
   * Une réponse à une question de l'IA : la demande de départ (`consigne` est alors la réponse). Absent ou null : une demande
   * neuve, `consigne` est la demande.
   */
  depart?: string | null;
  /**
   * « ajout » : la demande vient de « Ajouter avec l'IA » (portée « tout le devis », l'IA le sait comme simple indication) ;
   * l'écran garde le titre de cette entrée. Absent ou null : aucune.
   */
  intention?: Intention | null;
};

/** Où en est la consigne d'un devis (la dernière donnée), pour l'écran. */
export type EtatConsigne =
  | { etat: "aucune" }
  | ({ etat: "en_cours"; depuis: string } & DemandeDonnee)
  /** `devisChange` : le devis a changé depuis la proposition ; « Appliquer » sera refusé, l'écran le dit d'avance. */
  | ({ etat: "prete"; proposition: Proposition; devisChange: boolean } & DemandeDonnee)
  /** `choix` : 2 à 4 réponses courtes à toucher (lireLesChoix) ; vide : la question se répond librement. */
  | ({ etat: "question"; question: string; choix: string[]; resume: string; nonFait: string[] } & DemandeDonnee)
  /** `depasseLaPortee` : rien de fait sur ce poste, la demande allait au-delà (« Le faire sur tout le devis »). */
  | ({ etat: "sans_effet"; resume: string; nonFait: string[]; depasseLaPortee?: boolean } & DemandeDonnee)
  | ({ etat: "echec"; erreur: string } & DemandeDonnee)
  /**
   * `defaisable` : rien n'a changé dans le devis depuis « Appliquer » ; « Revenir en arrière » est possible. `appliqueeLe` :
   * l'instant de « Appliquer » (null : tâche d'avant) ; `nombre` : les changements appliqués (ceux gardés par le patron).
   */
  | ({ etat: "appliquee"; proposition: Proposition; version: number; defaisable: boolean; appliqueeLe: string | null; nombre: number } & DemandeDonnee)
  | ({ etat: "annulee" } & DemandeDonnee)
  | ({ etat: "defaite" } & DemandeDonnee);

type Tache = { id: string; status: string; payload: Json; result: Json | null; error: string | null; created_at: string; started_at: string | null };

function chargeDe(t: Tache): ChargeConsigne | null {
  const p = t.payload as { consigne?: ChargeConsigne } | null;
  return p && p.consigne && typeof p.consigne.texte === "string" ? p.consigne : null;
}

/**
 * La demande de départ d'une réponse à une question : gardée dans la charge ; une tâche d'avant n'a que la demande à laquelle
 * elle répondait (suite.consigne). Une demande neuve : null.
 */
function departDe(charge: ChargeConsigne | null): string | null {
  if (!charge?.suite) return null;
  if (typeof charge.depart === "string" && charge.depart) return charge.depart;
  return typeof charge.suite.consigne === "string" && charge.suite.consigne ? charge.suite.consigne : null;
}

function resultatDe(t: Tache): ResultatConsigne | null {
  const r = t.result as ResultatConsigne | null;
  return r && r.consigne === true ? r : null;
}

/** La dernière consigne donnée pour ce devis (lecture de la session : la règle d'accès des tâches, l'équipe). */
async function derniereConsigne(supabase: Client, quoteId: string): Promise<{ tache: Tache | null; error?: string }> {
  const { data, error } = await supabase
    .from("jobs")
    .select("id, status, payload, result, error, created_at, started_at")
    .eq("type", "quote")
    .eq("payload->>quoteId", quoteId)
    .not("payload->consigne", "is", null)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) return { tache: null, error: "Lecture impossible : réessayez." };
  return { tache: (data?.[0] as Tache | undefined) ?? null };
}

/** L'état d'une tâche de consigne (module pur ; `postes` et `version` : le devis tel qu'il est maintenant). */
export function etatDeLaConsigne(t: Tache, devis: { version: number; positions: unknown } | null, maintenant = Date.now()): EtatConsigne {
  const charge = chargeDe(t);
  const r = resultatDe(t);
  const portee = r?.proposition?.portee ?? charge?.portee ?? TOUT_LE_DEVIS;
  const d: DemandeDonnee = {
    jobId: t.id,
    consigne: charge?.texte ?? "",
    portee,
    posteVise: portee.sorte === "poste" && typeof charge?.posteVise === "string" ? charge.posteVise : null,
    depart: departDe(charge),
    intention: charge?.intention === "ajout" ? "ajout" : null,
  };
  const etat = etatSansLaMarque(t, r, d, devis, maintenant);
  // « Fermer » sur un échec ou « rien à changer » : vu, sur cet appareil comme sur les autres. Une proposition arrivée entre
  // temps (une tâche qu'on croyait interrompue) reste montrée.
  if (charge?.ecarteeLe && (etat.etat === "echec" || etat.etat === "sans_effet")) return { etat: "annulee", ...d };
  return r && estUneTacheDAvant(r, portee) ? filetDeLEtat(etat) : etat;
}

/**
 * Une tâche écrite avant le filet des mots d'aujourd'hui (25.11.2026) : de portée « ajout », ou sans le champ
 * `depasseLaPortee` que pose maintenant chaque réponse lue (calculerLaProposition).
 */
export function estUneTacheDAvant(r: Pick<ResultatConsigne, "depasseLaPortee" | "proposition">, portee: Portee): boolean {
  if (portee.sorte === "ajout") return true;
  return typeof r.depasseLaPortee !== "boolean" && typeof r.proposition?.depasseLaPortee !== "boolean";
}

/**
 * Les textes de l'IA d'une tâche d'avant, tels que le patron les lit : passés au filet des mots des tâches d'avant
 * (motsDuPatron, `ancienne`), sur le résumé, la question, ses choix et « ce que l'IA n'a pas fait » (les messages du code y
 * citent les désignations entre guillemets, jamais touchées) ; jamais les raisons des changements ni les désignations. Pour
 * l'écran seulement : « Appliquer » rejoue la proposition gardée dans la tâche (resultatDe), jamais celle-ci.
 */
export function filetDeLEtat(etat: EtatConsigne): EtatConsigne {
  const mots = (t: string) => motsDuPatron(t, { ancienne: true });
  const liste = (l: string[]) => l.map(mots).filter(Boolean);
  switch (etat.etat) {
    case "question":
      return { ...etat, question: mots(etat.question), choix: etat.choix.map(mots).filter(Boolean), resume: mots(etat.resume), nonFait: liste(etat.nonFait) };
    case "sans_effet":
      return { ...etat, resume: mots(etat.resume), nonFait: liste(etat.nonFait) };
    case "prete":
    case "appliquee":
      return { ...etat, proposition: { ...etat.proposition, resume: mots(etat.proposition.resume ?? ""), nonFait: liste(etat.proposition.nonFait ?? []) } };
    default:
      return etat;
  }
}

function etatSansLaMarque(t: Tache, r: ResultatConsigne | null, d: DemandeDonnee, devis: { version: number; positions: unknown } | null, maintenant: number): EtatConsigne {
  if (r?.etat === "appliquee" && r.proposition) {
    // « Appliquer » note la proposition avant d'écrire le devis, et retire la marque si l'écriture échoue. Marque restée (retrait
    // coupé) et devis tel qu'à la proposition, une minute après : rien n'a été écrit ; la phrase le dit, « Réessayer » et
    // « Fermer » restent possibles (aucun blocage). Moins d'une minute : l'écriture est peut-être en train de se faire.
    const jamaisEcrite =
      devis !== null &&
      r.empreinteEcrite !== r.proposition.empreinte &&
      devis.version === r.proposition.version &&
      empreinteDeLaConsigne(devis.positions) === r.proposition.empreinte &&
      typeof r.appliqueeLe === "string" &&
      maintenant - Date.parse(r.appliqueeLe) > ECRITURE_EN_COURS_MS;
    if (jamaisEcrite) return { etat: "echec", ...d, erreur: PAS_ECRITE };
    const defaisable = Boolean(devis && devis.version === r.versionEcrite && empreinteDeLaConsigne(devis.positions) === r.empreinteEcrite && Array.isArray(r.avant));
    const gardes = r.selection?.gardes;
    const nombre = Array.isArray(gardes) ? gardes.length : Array.isArray(r.proposition.detail) ? r.proposition.detail.length : r.proposition.changements.length;
    return { etat: "appliquee", ...d, proposition: r.proposition, version: r.versionEcrite ?? 0, defaisable, appliqueeLe: typeof r.appliqueeLe === "string" ? r.appliqueeLe : null, nombre };
  }
  if (r?.etat === "defaite") return { etat: "defaite", ...d };
  if (r?.etat === "annulee" || chargeDe(t)?.annuleeLe) return { etat: "annulee", ...d };
  if (t.status === "queued" || t.status === "running") {
    const depuis = t.started_at ?? t.created_at;
    if (maintenant - Date.parse(depuis) > CONSIGNE_PERIMEE_MS) return { etat: "echec", ...d, erreur: CONSIGNE_INTERROMPUE };
    return { etat: "en_cours", ...d, depuis };
  }
  if (t.status === "error") return { etat: "echec", ...d, erreur: t.error ? erreurLisible(t.error) : "La proposition n'a pas pu être préparée : réessayez." };
  if (r?.etat === "prete" && r.proposition) {
    const devisChange = !devis || devis.version !== r.proposition.version || empreinteDeLaConsigne(devis.positions) !== r.proposition.empreinte;
    return { etat: "prete", ...d, proposition: r.proposition, devisChange };
  }
  if (r?.etat === "question") {
    const choix = Array.isArray(r.choix) ? r.choix.filter((c): c is string => typeof c === "string") : [];
    return { etat: "question", ...d, question: r.question ?? "", choix, resume: r.resume ?? "", nonFait: r.nonFait ?? [] };
  }
  if (r?.etat === "sans_effet") return { etat: "sans_effet", ...d, resume: r.resume ?? "", nonFait: r.nonFait ?? [], depasseLaPortee: r.depasseLaPortee === true };
  return { etat: "echec", ...d, erreur: "La proposition est illisible : redonnez la demande." };
}

/** Le devis tel que le lit la session de l'équipe (null : introuvable, ou hors de ses droits). */
async function lireLeDevis(supabase: Client, quoteId: string) {
  const { data } = await supabase
    .from("quotes")
    .select("company_id, status, version, positions, accepted_at, signed_on_paper_on")
    .eq("id", quoteId)
    .maybeSingle();
  return data;
}

/**
 * « Donner la consigne » : contrôle tout ce qui rendrait la proposition inutile (devis introuvable, signé, en lecture de plans,
 * vide, modifié depuis l'écran, envoi en suspens, autre consigne en préparation), puis lance la tâche de fond par `lancer`.
 * `suiteDe` : la tâche dont l'IA a posé une question, à laquelle cette consigne répond. `reprise` : « Refaire avec la même
 * demande » (ou « Réessayer ») de cette tâche ; si elle répondait à une question, la question et la demande de départ suivent.
 * Rien n'est écrit dans le devis.
 */
export async function demanderUneProposition(
  supabase: Client,
  userId: string,
  quoteId: string,
  input: { version: number; consigne: string; suiteDe?: string | null; portee?: Portee | null; reprise?: string | null; intention?: Intention | null },
  lancer: (charge: { quoteId: string; consigne: ChargeConsigne }, id: string) => Promise<string>,
  { admin, maintenant = Date.now() }: { admin: Client; maintenant?: number },
): Promise<{ error: string } | { jobId: string; message: string }> {
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const refus = await refusHorsEquipe(supabase, userId);
  if (refus) return { error: refus };
  const lu = lireLaConsigne(input?.consigne);
  if ("error" in lu) return lu;
  if (!Number.isInteger(input?.version)) return { error: "Devis illisible : rechargez la page." };
  const q = await lireLeDevis(supabase, quoteId);
  if (!q) return { error: "Devis introuvable." };
  if (q.status === "processing") return { error: LECTURE_EN_COURS };
  if (q.status !== "done") return { error: "Le devis n'est pas prêt." };
  if (estSigne(q)) return { error: DEVIS_SIGNE };
  if (q.version !== input.version) return { error: DEVIS_CHANGE };
  const positions = readPositions(q.positions);
  if (positions.length === 0) return { error: DEVIS_VIDE };
  const { data: reservation } = await supabase.from("quote_send_reservations").select("quote_id").eq("quote_id", quoteId).maybeSingle();
  if (reservation) return { error: ENVOI_A_CONFIRMER };
  const { tache, error } = await derniereConsigne(supabase, quoteId);
  if (error) return { error };
  const avant = tache ? etatDeLaConsigne(tache, q, maintenant) : null;
  if (avant?.etat === "en_cours") return { error: CONSIGNE_EN_COURS };
  let portee = lireLaPortee(input.portee, positions.length);
  if ("error" in portee) return portee;
  let suite: SuiteDeConsigne | null = null;
  // La demande de départ d'une suite de questions : l'écran la montre au-dessus de la réponse.
  let depart: string | null = null;
  if (!input.suiteDe && input.reprise && tache && tache.id === input.reprise) {
    // « Refaire avec la même demande » d'une réponse à une question : l'IA relit la même question et la même demande de
    // départ (sinon elle ne recevrait que la réponse, « Les plinthes », sans rien autour).
    const c = chargeDe(tache);
    if (c?.suite && c.texte === lu.consigne) {
      suite = c.suite;
      depart = departDe(c);
    }
  }
  if (input.suiteDe) {
    if (!tache || tache.id !== input.suiteDe || avant?.etat !== "question") return { error: QUESTION_INTROUVABLE };
    suite = { consigne: avant.consigne, question: avant.question };
    depart = avant.depart ?? avant.consigne;
    // La réponse à une question garde la portée de la consigne qui l'a posée ; une question d'une tâche d'avant « ajout
    // seulement » : la réponse part sur tout le devis (avec l'intention « ajout », plus bas), sans l'ancienne limite.
    portee = chargeDe(tache)?.portee ?? portee;
    if (portee.sorte === "ajout") portee = TOUT_LE_DEVIS;
    // Une question sur un poste : la réponse ne part que sur ce poste-là, toujours au même rang avec le même texte (un poste
    // retiré ou ajouté plus haut décale les rangs ; sans le texte d'alors, rien ne le prouve).
    if (portee.sorte === "poste") {
      const vise = chargeDe(tache)?.posteVise;
      if (typeof vise !== "string" || positions[portee.rang]?.designation !== vise) return { error: POSTE_CHANGE };
    }
  }
  // Un poste : sa désignation telle que l'écran l'a vue (« Réessayer » vérifie qu'il est toujours à ce rang).
  const posteVise = portee.sorte === "poste" ? positions[portee.rang]?.designation : undefined;
  // L'entrée « Ajouter avec l'IA » (une indication pour l'IA), seulement sur tout le devis ; une réponse à une question garde
  // celle de la demande qui l'a posée.
  const depuis = input.suiteDe && tache ? chargeDe(tache) : null;
  const intention =
    portee.sorte === "devis" ? (depuis ? (depuis.portee?.sorte === "ajout" ? "ajout" : lireLIntention(depuis.intention)) : lireLIntention(input.intention)) : null;
  // L'identifiant de la tâche est choisi ici : si le lancement échoue, la tâche (jamais commencée) se retrouve et se retire.
  const id = crypto.randomUUID();
  try {
    const jobId = await lancer(
      {
        quoteId,
        consigne: {
          texte: lu.consigne,
          version: q.version,
          empreinte: empreinteDesPostes(positions),
          portee,
          ...(posteVise !== undefined ? { posteVise } : {}),
          ...(intention === "ajout" ? { intention } : {}),
          ...(suite ? { suite } : {}),
          ...(suite && depart ? { depart } : {}),
        },
      },
      id,
    );
    return { jobId, message: "L'IA prépare sa proposition. Rien ne change dans le devis tant que vous ne l'appliquez pas." };
  } catch (e) {
    console.error("Consigne : la tâche n'a pas pu être lancée", { quoteId, jobId: id, message: (e as Error)?.message });
    return (await retirerLaTacheNonLancee(admin, id)) ? { error: LANCEMENT_IMPOSSIBLE } : { jobId: id, message: "L'IA prépare sa proposition. Rien ne change dans le devis tant que vous ne l'appliquez pas." };
  }
}

/**
 * Le lancement a échoué (tâche pas créée, fonction de fond injoignable) : la tâche jamais commencée est retirée, pour qu'aucune
 * préparation fantôme ne bloque le devis (« L'IA prépare déjà… » pendant 16 minutes) et que la consigne d'avant (une question
 * de l'IA à laquelle le patron répondait) redevienne la dernière. Rend false seulement si la tâche a commencé malgré tout
 * (la fonction de fond l'a prise) : la demande est alors partie, l'écran suit cette tâche.
 */
async function retirerLaTacheNonLancee(admin: Client, id: string): Promise<boolean> {
  try {
    const { data, error } = await admin.from("jobs").delete().eq("id", id).in("status", ["queued", "error"]).is("started_at", null).select("id");
    if (!error && data?.length) return true;
    // Rien de retiré, ou le retrait a échoué : la tâche est-elle encore là ? Dans le doute (lecture en échec aussi), on la
    // tient pour partie : l'écran la suit et offre « Arrêter l'IA », au lieu de dire « réessayez » devant une tâche restée
    // en file qui refuserait toute nouvelle demande.
    const { data: reste, error: lecture } = await admin.from("jobs").select("id").eq("id", id).maybeSingle();
    return !lecture && !reste;
  } catch {
    return false;
  }
}

/** Où en est la consigne de ce devis : deux lectures de tables (le devis, la tâche), aucune fonction de la base. */
export async function lireLaConsigneDuDevis(supabase: Client, quoteId: string, maintenant = Date.now()): Promise<{ error: string } | EtatConsigne> {
  if (!UUID_RE.test(String(quoteId))) return { error: "Devis introuvable." };
  const q = await lireLeDevis(supabase, quoteId);
  if (!q) return { error: "Devis introuvable." };
  const { tache, error } = await derniereConsigne(supabase, quoteId);
  if (error) return { error };
  return tache ? etatDeLaConsigne(tache, q, maintenant) : { etat: "aucune" };
}

/** La tâche d'une consigne de ce devis, relue par la session : la dernière, et seulement elle. */
async function laTache(supabase: Client, quoteId: string, jobId: unknown): Promise<{ error: string } | { tache: Tache }> {
  if (!UUID_RE.test(String(quoteId)) || typeof jobId !== "string" || !UUID_RE.test(jobId)) return { error: PROPOSITION_INTROUVABLE };
  const { tache, error } = await derniereConsigne(supabase, quoteId);
  if (error) return { error };
  if (!tache) return { error: PROPOSITION_INTROUVABLE };
  if (tache.id !== jobId) return { error: PROPOSITION_REMPLACEE };
  return { tache };
}

/** Écrit le résultat d'une tâche de consigne (clé de service), seulement s'il est encore dans l'état `attendu`. */
async function noter(admin: Client, jobId: string, attendu: ResultatConsigne["etat"], suivant: ResultatConsigne): Promise<boolean> {
  const { data, error } = await admin.from("jobs").update({ result: suivant as unknown as Json }).eq("id", jobId).eq("result->>etat", attendu).select("id");
  return !error && Boolean(data?.length);
}

/**
 * Ce que l'écran envoie à « Appliquer » : la proposition (`jobId`), les changements gardés (`gardes` : leurs numéros dans
 * proposition.changements ; absent : tous), les quantités données (poste ajouté dont la quantité est à donner) et les prix
 * donnés (poste « prix à donner »), tels que tapés (« 12,5 », « 45.50 ») et rangés par numéro de changement.
 */
export type ChoixAAppliquer = {
  jobId: string;
  confirmeCorrection?: boolean;
  gardes?: number[];
  quantites?: Record<string, string | number>;
  prix?: Record<string, string | number>;
};

/** Les quantités et les prix tapés par le patron, lus comme les autres saisies du devis ; le refus en clair sinon. */
export function lireLaSelection(input: Pick<ChoixAAppliquer, "gardes" | "quantites" | "prix">): Selection | { error: string } {
  const selection: Selection = {};
  if (input?.gardes !== undefined) {
    if (!Array.isArray(input.gardes) || input.gardes.length > 400) return { error: "Cette proposition a changé : rechargez la page." };
    selection.gardes = input.gardes;
  }
  const quantites: Record<string, number> = {};
  for (const [cle, v] of Object.entries(input?.quantites ?? {}).slice(0, 400)) {
    const n = parseSwissNumber(typeof v === "number" ? v : String(v ?? ""));
    if (n === null || !Number.isFinite(n) || n <= 0) return { error: "Quantité invalide : indiquez un nombre, par exemple 12.5." };
    quantites[cle] = n;
  }
  const prix: Record<string, number> = {};
  for (const [cle, v] of Object.entries(input?.prix ?? {}).slice(0, 400)) {
    const lu = lirePrix(v);
    if ("error" in lu) return lu;
    prix[cle] = lu.prix;
  }
  if (Object.keys(quantites).length) selection.quantites = quantites;
  if (Object.keys(prix).length) selection.prix = prix;
  return selection;
}

/**
 * « Appliquer » : les changements de la proposition s'écrivent dans le devis, seulement s'il est tel que l'IA l'a lu (même
 * version, mêmes postes) et si chaque prix retenu est encore celui de la bibliothèque. La même écriture que toute correction ;
 * un devis chez le client demande `confirmeCorrection` (aConfirmer). Rend la version écrite.
 */
export async function appliquerUneProposition(
  supabase: Client,
  admin: Client,
  quoteId: string,
  input: ChoixAAppliquer,
): Promise<{ error: string; aConfirmer?: boolean } | { message: string; version: number }> {
  const lu = await laTache(supabase, quoteId, input?.jobId);
  if ("error" in lu) return lu;
  const t = lu.tache;
  const r = resultatDe(t);
  const etat = etatDeLaConsigne(t, null);
  if (etat.etat === "appliquee") return { error: CHANGEMENTS_DEJA_APPLIQUES };
  if (etat.etat === "defaite") return { error: PROPOSITION_DEJA_APPLIQUEE };
  if (etat.etat === "annulee") return { error: PROPOSITION_ANNULEE };
  if (!r || r.etat !== "prete" || !r.proposition || !Array.isArray(r.proposition.detail) || t.status !== "done") return { error: PROPOSITION_PAS_PRETE };
  const proposition = r.proposition;
  const selection = lireLaSelection(input);
  if ("error" in selection) return selection;
  const choisis = choisirLesChangements(proposition.detail, selection);
  if ("error" in choisis) return choisis;
  const changements: Changement[] = choisis.changements;
  const q = await lireLeDevis(supabase, quoteId);
  if (!q) return { error: "Devis introuvable." };
  // Les prix retenus, relus dans la bibliothèque de l'entreprise du devis (lecture seule) : ce que le patron a vu s'écrit.
  const attendus = articlesDesChangements(changements);
  if (attendus.length > 0) {
    const { data: relus, error } = await supabase.from("price_items").select("id, unit, unit_price").eq("company_id", q.company_id).in("id", attendus.map((a) => a.id));
    if (error || !relus) return { error: BIBLIOTHEQUE_ILLISIBLE };
    if (!prixToujoursLesMemes(attendus, relus)) return { error: PRIX_CHANGES };
  }
  // La marque « appliquée » se pose d'abord, par une écriture qui ne réussit que si la proposition est encore « prête » : un
  // « Annuler » ou un second « Appliquer » (un autre appareil) ne peut plus passer entre la marque et l'écriture du devis. Elle
  // porte déjà ce qu'écrira le devis (la version suivante, l'empreinte des postes écrits, les postes d'avant), donc aucune
  // seconde écriture après le devis. L'écriture du devis échoue ensuite : la marque est retirée (la proposition redevient
  // prête) ; retrait coupé lui aussi : etatDeLaConsigne la dit « pas écrite » d'après le devis (aucun blocage).
  let marque: ResultatConsigne | null = null;
  const marquer = async (positionsAvant: QuotePosition[], positionsApres: QuotePosition[], versionEcrite: number): Promise<{ error: string } | null> => {
    const suivant: ResultatConsigne = {
      ...r,
      etat: "appliquee",
      appliqueeLe: new Date().toISOString(),
      versionEcrite,
      empreinteEcrite: empreinteDesPostes(positionsApres),
      avant: positionsAvant,
      selection,
    };
    if (await noter(admin, t.id, "prete", suivant)) {
      marque = suivant;
      return null;
    }
    return { error: await pourquoiPasAppliquee(supabase, quoteId, t.id) };
  };
  let avant: QuotePosition[] = [];
  let apres: QuotePosition[] = [];
  const ecrit = await corrigerLesPostes(
    supabase,
    quoteId,
    proposition.version,
    (positions) => {
      if (empreinteDesPostes(positions) !== proposition.empreinte) return { error: DEVIS_CHANGE_DEPUIS };
      const choisi = postesApresLaSelection(positions, changements);
      if ("error" in choisi) return choisi;
      avant = positions;
      apres = choisi.positions;
      return { positions: apres, message: changements.length === proposition.detail.length ? "Changements appliqués au devis." : "Changements gardés appliqués au devis." };
    },
    // ecrireLeDevis écrit la version lue plus un, et ne lit que celle de la proposition.
    { confirme: input?.confirmeCorrection === true, avantEcriture: () => marquer(avant, apres, proposition.version + 1) },
  );
  if (ecrit.error) {
    if (marque) {
      // La marque est posée, mais le devis n'est pas écrit : elle est retirée, la proposition redevient prête.
      if (!(await noter(admin, t.id, "appliquee", r))) console.error("Consigne : marque « appliquée » pas retirée après un échec d'écriture", { jobId: t.id });
      return { error: ecrit.error === DEVIS_CHANGE ? DEVIS_CHANGE_DEPUIS : ecrit.error };
    }
    if (ecrit.aConfirmer) return { error: ecrit.error, aConfirmer: true };
    // Le devis a changé entre-temps : peut-être par un « Appliquer » sur un autre appareil (la proposition est alors appliquée).
    if (ecrit.error === DEVIS_CHANGE || ecrit.error === DEVIS_CHANGE_DEPUIS) {
      const pourquoi = await pourquoiPasAppliquee(supabase, quoteId, t.id);
      return { error: pourquoi === PROPOSITION_CHANGEE ? DEVIS_CHANGE_DEPUIS : pourquoi };
    }
    return { error: ecrit.error };
  }
  const version = ecrit.version ?? proposition.version;
  // Rien à écrire (les postes gardés sont déjà tels quels) : la marque se pose seule, le devis garde sa version.
  if (!marque) {
    const refus = await marquer(avant, apres, version);
    if (refus) return refus;
  }
  return { message: ecrit.message ?? "Changements appliqués au devis.", version };
}

/**
 * Pourquoi la marque « appliquée » n'a pas pu se poser (la proposition n'était plus « prête ») : la tâche relue (une lecture
 * de table, seulement dans ce cas) dit si elle vient d'être appliquée, annulée, ou remplacée par une consigne plus récente.
 */
async function pourquoiPasAppliquee(supabase: Client, quoteId: string, jobId: string): Promise<string> {
  const relu = await laTache(supabase, quoteId, jobId);
  if ("error" in relu) return relu.error;
  const etat = etatDeLaConsigne(relu.tache, null);
  if (etat.etat === "appliquee") return CHANGEMENTS_DEJA_APPLIQUES;
  if (etat.etat === "defaite") return PROPOSITION_DEJA_APPLIQUEE;
  if (etat.etat === "annulee") return PROPOSITION_ANNULEE;
  return PROPOSITION_CHANGEE;
}

/**
 * « Annuler » : la proposition est jetée, rien n'est écrit dans le devis. Pendant la préparation, la proposition qui arrivera
 * ne sera jamais montrée (la consigne porte la marque). Une proposition déjà appliquée ne s'annule pas : « Revenir en arrière ».
 */
export async function annulerUneProposition(supabase: Client, admin: Client, quoteId: string, input: { jobId: string }): Promise<{ error: string } | { message: string }> {
  const lu = await laTache(supabase, quoteId, input?.jobId);
  if ("error" in lu) return lu;
  let t = lu.tache;
  let etat = etatDeLaConsigne(t, null);
  const maintenant = new Date().toISOString();
  if (etat.etat === "en_cours") {
    const charge = chargeDe(t);
    if (!charge) return { error: PROPOSITION_INTROUVABLE };
    // La marque se pose seulement tant que la tâche n'a rien rendu : une proposition arrivée entre-temps (peut-être déjà
    // appliquée sur un autre appareil) s'annule comme une proposition prête, plus bas.
    const payload = { ...(t.payload as Record<string, unknown>), consigne: { ...charge, annuleeLe: maintenant } };
    const { data, error } = await admin.from("jobs").update({ payload: payload as unknown as NonNullable<Json> }).eq("id", t.id).is("result", null).select("id");
    if (error) return { error: "Annulation impossible pour le moment : réessayez." };
    // En file : la tâche n'a pas commencé, elle relira la marque avant d'appeler l'IA (runConsigne). Commencée : l'appel est
    // peut-être parti ; sa réponse ne sera jamais montrée.
    if (data?.length) return { message: t.status === "queued" ? IA_ARRETEE : DEMANDE_ABANDONNEE };
    const relu = await laTache(supabase, quoteId, t.id);
    if ("error" in relu) return relu;
    t = relu.tache;
    etat = etatDeLaConsigne(t, null);
  }
  if (etat.etat === "appliquee") return { error: DEJA_APPLIQUEE_A_DEFAIRE };
  if (etat.etat === "annulee" || etat.etat === "defaite" || etat.etat === "echec") return { message: "Proposition annulée : le devis n'a pas changé." };
  const r = resultatDe(t);
  if (!r) return { error: PROPOSITION_CHANGEE };
  // Écriture conditionnelle : un « Appliquer » sur un autre appareil a pu passer d'abord ; la tâche relue dit lequel a gagné.
  if (!(await noter(admin, t.id, r.etat, { ...r, etat: "annulee", annuleeLe: maintenant }))) {
    const relu = await laTache(supabase, quoteId, t.id);
    if ("error" in relu) return relu;
    const apres = etatDeLaConsigne(relu.tache, null);
    if (apres.etat === "appliquee") return { error: DEJA_APPLIQUEE_A_DEFAIRE };
    if (apres.etat === "annulee") return { message: PROPOSITION_ANNULEE_AILLEURS };
    return { error: PROPOSITION_CHANGEE };
  }
  return { message: "Proposition annulée : le devis n'a pas changé." };
}

export const REPONSE_CHANGEE = "Cette réponse de l'IA a changé : rechargez la page.";

/**
 * « Fermer » sur un échec ou sur « rien à changer » : la réponse est marquée vue dans la tâche (sa charge porte `ecarteeLe`),
 * pour que ni cet appareil ni un autre ne la remontre. Rien n'est écrit dans le devis. Une réponse déjà rangée : rien à faire.
 */
export async function ecarterUneReponse(
  supabase: Client,
  admin: Client,
  quoteId: string,
  input: { jobId: string },
  maintenant = Date.now(),
): Promise<{ error: string } | { message: string }> {
  const lu = await laTache(supabase, quoteId, input?.jobId);
  if ("error" in lu) return lu;
  const t = lu.tache;
  // Une proposition notée appliquée mais jamais écrite se montre en échec d'après le devis : relu seulement dans ce cas.
  const devis = resultatDe(t)?.etat === "appliquee" ? await lireLeDevis(supabase, quoteId) : null;
  const etat = etatDeLaConsigne(t, devis, maintenant);
  if (etat.etat === "annulee" || etat.etat === "defaite") return { message: "Réponse fermée." };
  if (etat.etat !== "echec" && etat.etat !== "sans_effet") return { error: REPONSE_CHANGEE };
  const charge = chargeDe(t);
  if (!charge) return { error: PROPOSITION_INTROUVABLE };
  const payload = { ...(t.payload as Record<string, unknown>), consigne: { ...charge, ecarteeLe: new Date(maintenant).toISOString() } };
  const { error } = await admin.from("jobs").update({ payload: payload as unknown as NonNullable<Json> }).eq("id", t.id);
  if (error) return { error: "La réponse n'a pas pu être fermée pour le moment : réessayez." };
  return { message: "Réponse fermée." };
}

/**
 * « Revenir en arrière » après « Appliquer » : les postes reviennent tels qu'ils étaient avant la consigne, seulement si rien
 * n'a changé dans le devis depuis (même version, mêmes postes). La même écriture que toute correction (nouvelle version,
 * avertissement d'un devis chez le client). La bibliothèque de prix n'est jamais écrite.
 */
export async function defaireUneProposition(
  supabase: Client,
  admin: Client,
  quoteId: string,
  input: { jobId: string; confirmeCorrection?: boolean },
): Promise<{ error: string; aConfirmer?: boolean } | { message: string; version: number }> {
  const lu = await laTache(supabase, quoteId, input?.jobId);
  if ("error" in lu) return lu;
  const t = lu.tache;
  const r = resultatDe(t);
  if (r?.etat === "defaite") return { error: DEJA_DEFAITE };
  if (!r || r.etat !== "appliquee" || !Array.isArray(r.avant) || !Number.isInteger(r.versionEcrite)) return { error: RIEN_A_DEFAIRE };
  const avant = r.avant;
  const ecrit = await corrigerLesPostes(
    supabase,
    quoteId,
    r.versionEcrite,
    (positions) => (empreinteDesPostes(positions) !== r.empreinteEcrite ? { error: DEFAIRE_IMPOSSIBLE } : { positions: avant, message: "Le devis est revenu comme avant votre demande." }),
    { confirme: input?.confirmeCorrection === true },
  );
  if (ecrit.error) return ecrit.aConfirmer ? { error: ecrit.error, aConfirmer: true } : { error: ecrit.error === DEVIS_CHANGE ? DEFAIRE_IMPOSSIBLE : ecrit.error };
  const version = ecrit.version ?? r.versionEcrite!;
  if (!(await noter(admin, t.id, "appliquee", { ...r, etat: "defaite", defaiteLe: new Date().toISOString() }))) {
    console.error("Consigne défaite, mais pas notée", { jobId: t.id });
  }
  return { message: ecrit.message ?? "Le devis est revenu comme avant votre demande.", version };
}
