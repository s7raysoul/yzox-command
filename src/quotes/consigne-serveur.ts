import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { refusHorsEquipe } from "@/lib/equipe";
import { UUID_RE } from "@/lib/validation";
import { parseSwissNumber } from "@/estimates/numbers";
import {
  appliquerLesChangements,
  articlesDesChangements,
  choisirLesChangements,
  lireLaConsigne,
  lireLaPortee,
  postesApresLaSelection,
  prixToujoursLesMemes,
  type Changement,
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
export const PROPOSITION_INTROUVABLE = "Cette proposition n'existe plus : redonnez votre consigne.";
export const PROPOSITION_REMPLACEE = "Une consigne plus récente a été donnée pour ce devis : cette proposition ne vaut plus.";
export const PROPOSITION_PAS_PRETE = "Cette proposition n'est pas prête : attendez-la, ou redonnez votre consigne.";
export const PROPOSITION_DEJA_APPLIQUEE = "Cette proposition est déjà appliquée au devis.";
export const PROPOSITION_ANNULEE = "Cette proposition a été annulée : redonnez votre consigne.";
export const DEVIS_CHANGE_DEPUIS = "Le devis a été modifié depuis la proposition : redonnez la consigne. Rien n'a été changé.";
export const PRIX_CHANGES = "Des prix de votre bibliothèque ont changé depuis la proposition : redonnez la consigne. Rien n'a été changé.";
export const BIBLIOTHEQUE_ILLISIBLE = "La bibliothèque de prix n'a pas pu être lue : réessayez. Rien n'a été changé.";
export const RIEN_A_DEFAIRE = "Il n'y a rien à défaire : cette consigne n'a pas été appliquée.";
export const DEFAIRE_IMPOSSIBLE = "Le devis a changé depuis la consigne : ses changements ne peuvent plus être défaits d'un coup. Corrigez les postes un par un.";
export const DEJA_DEFAITE = "Les changements de cette consigne sont déjà défaits.";
export const QUESTION_INTROUVABLE = "Cette question de l'IA n'existe plus : redonnez votre consigne en entier.";
export const NOTE_IMPOSSIBLE = "Le devis est écrit, mais la proposition n'a pas pu être notée appliquée : rechargez la page.";

/** Une préparation plus longue que ceci (la tâche s'est arrêtée) est dite interrompue : la tâche de fond est coupée à 15 minutes. */
export const CONSIGNE_PERIMEE_MS = 16 * 60_000;
export const CONSIGNE_INTERROMPUE = "La préparation de la proposition a été interrompue : redonnez la consigne.";

/**
 * Ce que porte chaque état d'une consigne donnée : la tâche, le texte, la portée (tout le devis, le poste visé par son rang,
 * ou ajout seulement : même après un rechargement, l'écran dit « pour le poste 6 » et offre « Réessayer ») et, pour un poste,
 * sa désignation au moment de la consigne (null : tâche d'avant, ou une autre portée).
 */
export type DemandeDonnee = { jobId: string; consigne: string; portee: Portee; posteVise: string | null };

/** Où en est la consigne d'un devis (la dernière donnée), pour l'écran. */
export type EtatConsigne =
  | { etat: "aucune" }
  | ({ etat: "en_cours"; depuis: string } & DemandeDonnee)
  /** `devisChange` : le devis a changé depuis la proposition ; « Appliquer » sera refusé, l'écran le dit d'avance. */
  | ({ etat: "prete"; proposition: Proposition; devisChange: boolean } & DemandeDonnee)
  /** `choix` : 2 à 4 réponses courtes à toucher (lireLesChoix) ; vide : la question se répond librement. */
  | ({ etat: "question"; question: string; choix: string[]; resume: string; nonFait: string[] } & DemandeDonnee)
  | ({ etat: "sans_effet"; resume: string; nonFait: string[] } & DemandeDonnee)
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
  };
  const etat = etatSansLaMarque(t, r, d, devis, maintenant);
  // « Fermer » sur un échec ou « rien à changer » : vu, sur cet appareil comme sur les autres. Une proposition arrivée entre
  // temps (une tâche qu'on croyait interrompue) reste montrée.
  if (charge?.ecarteeLe && (etat.etat === "echec" || etat.etat === "sans_effet")) return { etat: "annulee", ...d };
  return etat;
}

function etatSansLaMarque(t: Tache, r: ResultatConsigne | null, d: DemandeDonnee, devis: { version: number; positions: unknown } | null, maintenant: number): EtatConsigne {
  if (r?.etat === "appliquee" && r.proposition) {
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
  if (t.status === "error") return { etat: "echec", ...d, erreur: t.error ?? "La proposition n'a pas pu être préparée : réessayez." };
  if (r?.etat === "prete" && r.proposition) {
    const devisChange = !devis || devis.version !== r.proposition.version || empreinteDeLaConsigne(devis.positions) !== r.proposition.empreinte;
    return { etat: "prete", ...d, proposition: r.proposition, devisChange };
  }
  if (r?.etat === "question") {
    const choix = Array.isArray(r.choix) ? r.choix.filter((c): c is string => typeof c === "string") : [];
    return { etat: "question", ...d, question: r.question ?? "", choix, resume: r.resume ?? "", nonFait: r.nonFait ?? [] };
  }
  if (r?.etat === "sans_effet") return { etat: "sans_effet", ...d, resume: r.resume ?? "", nonFait: r.nonFait ?? [] };
  return { etat: "echec", ...d, erreur: "La proposition est illisible : redonnez la consigne." };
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
 * `suiteDe` : la tâche dont l'IA a posé une question, à laquelle cette consigne répond. Rien n'est écrit dans le devis.
 */
export async function demanderUneProposition(
  supabase: Client,
  userId: string,
  quoteId: string,
  input: { version: number; consigne: string; suiteDe?: string | null; portee?: Portee | null },
  lancer: (charge: { quoteId: string; consigne: ChargeConsigne }) => Promise<string>,
  maintenant = Date.now(),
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
  if (input.suiteDe) {
    if (!tache || tache.id !== input.suiteDe || avant?.etat !== "question") return { error: QUESTION_INTROUVABLE };
    suite = { consigne: avant.consigne, question: avant.question };
    // La réponse à une question garde la portée de la consigne qui l'a posée.
    portee = chargeDe(tache)?.portee ?? portee;
  }
  // Un poste : sa désignation telle que l'écran l'a vue (« Réessayer » vérifie qu'il est toujours à ce rang).
  const posteVise = portee.sorte === "poste" ? positions[portee.rang]?.designation : undefined;
  try {
    const jobId = await lancer({
      quoteId,
      consigne: { texte: lu.consigne, version: q.version, empreinte: empreinteDesPostes(positions), portee, ...(posteVise !== undefined ? { posteVise } : {}), ...(suite ? { suite } : {}) },
    });
    return { jobId, message: "L'IA prépare sa proposition. Rien ne change dans le devis tant que vous ne l'appliquez pas." };
  } catch (e) {
    return { error: (e as Error).message || "La proposition n'a pas pu être lancée : réessayez." };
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
  if (etat.etat === "appliquee" || etat.etat === "defaite") return { error: PROPOSITION_DEJA_APPLIQUEE };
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
  let avant: QuotePosition[] | null = null;
  let apres: QuotePosition[] | null = null;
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
    { confirme: input?.confirmeCorrection === true },
  );
  if (ecrit.error) return ecrit.aConfirmer ? { error: ecrit.error, aConfirmer: true } : { error: ecrit.error === DEVIS_CHANGE ? DEVIS_CHANGE_DEPUIS : ecrit.error };
  const version = ecrit.version ?? proposition.version;
  const postesAvant = (avant as QuotePosition[] | null) ?? readPositions(q.positions);
  const postesApres = (apres as QuotePosition[] | null) ?? appliquerLesChangements(postesAvant, changements);
  const note = await noter(admin, t.id, "prete", {
    ...r,
    etat: "appliquee",
    appliqueeLe: new Date().toISOString(),
    versionEcrite: version,
    empreinteEcrite: empreinteDesPostes(postesApres),
    avant: postesAvant,
    selection,
  });
  if (!note) {
    console.error("Consigne appliquée, mais pas notée", { jobId: t.id });
    return { message: NOTE_IMPOSSIBLE, version };
  }
  return { message: ecrit.message ?? "Changements appliqués au devis.", version };
}

/**
 * « Annuler » : la proposition est jetée, rien n'est écrit dans le devis. Pendant la préparation, la proposition qui arrivera
 * ne sera jamais montrée (la consigne porte la marque). Une proposition déjà appliquée ne s'annule pas : « Revenir en arrière ».
 */
export async function annulerUneProposition(supabase: Client, admin: Client, quoteId: string, input: { jobId: string }): Promise<{ error: string } | { message: string }> {
  const lu = await laTache(supabase, quoteId, input?.jobId);
  if ("error" in lu) return lu;
  const t = lu.tache;
  const etat = etatDeLaConsigne(t, null);
  if (etat.etat === "appliquee") return { error: "Cette proposition est déjà appliquée : pour l'enlever, revenez en arrière." };
  if (etat.etat === "annulee" || etat.etat === "defaite" || etat.etat === "echec") return { message: "Proposition annulée : le devis n'a pas changé." };
  const maintenant = new Date().toISOString();
  const r = resultatDe(t);
  if (etat.etat === "en_cours" || !r) {
    const charge = chargeDe(t);
    if (!charge) return { error: PROPOSITION_INTROUVABLE };
    const payload = { ...(t.payload as Record<string, unknown>), consigne: { ...charge, annuleeLe: maintenant } };
    const { error } = await admin.from("jobs").update({ payload: payload as unknown as NonNullable<Json> }).eq("id", t.id);
    if (error) return { error: "Annulation impossible pour le moment : réessayez." };
    return { message: "Proposition annulée : le devis n'a pas changé." };
  }
  if (!(await noter(admin, t.id, r.etat, { ...r, etat: "annulee", annuleeLe: maintenant }))) {
    return { error: "La proposition vient de changer : rechargez la page." };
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
  const etat = etatDeLaConsigne(t, null, maintenant);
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
    (positions) => (empreinteDesPostes(positions) !== r.empreinteEcrite ? { error: DEFAIRE_IMPOSSIBLE } : { positions: avant, message: "Le devis est revenu comme avant la consigne." }),
    { confirme: input?.confirmeCorrection === true },
  );
  if (ecrit.error) return ecrit.aConfirmer ? { error: ecrit.error, aConfirmer: true } : { error: ecrit.error === DEVIS_CHANGE ? DEFAIRE_IMPOSSIBLE : ecrit.error };
  const version = ecrit.version ?? r.versionEcrite!;
  if (!(await noter(admin, t.id, "appliquee", { ...r, etat: "defaite", defaiteLe: new Date().toISOString() }))) {
    console.error("Consigne défaite, mais pas notée", { jobId: t.id });
  }
  return { message: ecrit.message ?? "Le devis est revenu comme avant la consigne.", version };
}
