"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { addDays } from "@/documents/status";
import { startJob } from "@/jobs/run";
import { requireUser } from "@/lib/auth";
import type { Database } from "@/lib/database.types";
import { clockLabel, todayZurich, zurichNowTime } from "@/lib/format";
import { UUID_RE, isIsoDay } from "@/lib/validation";
import { phraseErreurTri } from "@/triage/erreurs";
import {
  annulerGesteTri,
  deciderTri,
  mettreDeCoteTri,
  attenduDe,
  retirerDecisionTri,
  sansEcraserDe,
  texteLettresRendues,
  texteToutLaisse,
  type Decide,
  type OptionsGeste,
} from "@/triage/gestes";
import { shortCompanyName } from "@/app/(app)/tri/labels";
import { messageAnnulation, messageVisa } from "@/triage/liasses";
import { decisionPour, type LigneTri } from "@/triage/decisions-lues";
import { depuisDeLaChaine, lettresDuGarder, planLettres, redactionsEnCours, resumeLettres, type Reprise } from "@/triage/lettres";
import { suiteDesLettres, texteSuiteGarde, type SuiteGarde } from "../../_decisions/suite-garde";
import { jamaisTouchee } from "@/offers/reecriture";

// Décisions du tri des chantiers, une par entreprise (décision du patron, 15.11.2026) : garder, écarter, plus tard, pour les
// entreprises données, et annuler un geste. Toutes passent par les fonctions de la base (src/triage/gestes.ts : tri_decider,
// tri_annuler_geste, tri_mettre_de_cote, tri_retirer_decision) : plus aucune écriture directe dans project_triage, même pour
// une décision de l'ancien chemin (prise avant la v4.0), que tri_retirer_decision retire. Chaque geste rend de quoi l'annuler (undo) :
// l'identifiant du geste, rendu tel quel à tri_annuler_geste, jamais une décision reconstruite depuis le navigateur.
//
// Une lettre par entreprise, jamais de lettre commune : garder une mise à l'enquête prépare la lettre de chaque entreprise
// gardée qui n'en a pas encore (un brouillon à son nom, rédigé en arrière-plan) ; les messages communs déjà créés restent tels
// quels, lisibles et envoyables.

export type TriageReason = "trop_petit" | "trop_loin" | "pas_notre_metier" | "deja_attribue" | "carnet_plein" | "delai_trop_court" | "autre";

/** De quoi annuler un geste : son identifiant et ce que l'application a fait autour (lettres reprises, message mis de côté). */
export type TriageUndo = {
  projectId: string;
  /** Le geste rendu par tri_decider : tri_annuler_geste le défait en entier. */
  geste: string;
  /** decided_at écrit par ce geste (ISO). */
  writtenAt: string;
  /**
   * Lettres mises de côté que « Garder » a remises en préparation, avec la date de modification que la reprise leur a donnée :
   * de nouveau mises de côté à l'annulation, seulement si elles n'ont pas été retouchées depuis (même date).
   */
  repris: Reprise[];
  /** Message commun encore modifiable mis de côté en écartant ou en reportant le chantier, avec son statut d'avant. */
  shelvedContact: { id: string; status: string } | null;
  /**
   * « Changer » : l'heure du premier « Garder » de la ligne. Les lettres gardées par « Changer » sont nées avant ce geste-ci ;
   * « Annuler » les défait aussi (écrites par une rédaction de « Garder » depuis cette heure, jamais retouchées). Bornée par le
   * serveur à deux heures avant l'heure du geste lue en base (depuisDeLaChaine).
   */
  lettresDepuis?: string;
};

export type TriageResult = {
  error?: string;
  message?: string;
  undo?: TriageUndo;
  /** Appel d'offres gardé : aucune lettre, l'offre se prépare depuis la page du chantier. */
  tender?: boolean;
  /** Les entreprises pour qui le geste s'est écrit (celles de « ecrites »). */
  entreprises?: string[];
  /**
   * Geste pour plusieurs entreprises (« Toutes ») : il n'écrase jamais une décision prise entre-temps. ecrites : les entreprises
   * pour qui il s'est écrit ; laissees : celles qui avaient déjà décidé (rien n'a changé pour elles). Pour une seule entreprise
   * visée : ecrites = elle, laissees = [].
   */
  ecrites?: string[];
  laissees?: string[];
  /** Ce qui suit un « Garder » (lettres qui se préparent, déjà là…), pour le message. */
  suite?: SuiteGarde;
};

type Client = SupabaseClient<Database>;

const REASON_LABELS: Record<TriageReason, string> = {
  trop_petit: "trop petit",
  trop_loin: "trop loin",
  pas_notre_metier: "pas notre métier",
  deja_attribue: "entreprise ou installateur déjà choisi",
  carnet_plein: "carnet de commandes plein",
  delai_trop_court: "délai trop court",
  autre: "autre motif",
};
// Règles des liasses qui ont une réponse proposée ; installateur n'en a pas. Jamais de « Garder » en liasse.
const DECISION_DU_VISA: Record<string, string> = { autre_metier: "ecarter", sans_contact: "plus_tard" };
const LIASSES_A_VISER = Object.keys(DECISION_DU_VISA);
// Même borne que tri_mettre_de_cote.
const MAX_LIASSE = 300;
// Même borne que tri_decider.
const MAX_COMPANIES = 20;
const MAX_NOTE = 500;
const MAX_SNOOZE_DAYS = 180;
// Une décision d'un autre membre plus récente que ce délai est signalée : deux personnes trient peut-être en même temps.
const CONCURRENT_MS = 10 * 60_000;
// Messages encore modifiables : écarter ou reporter le chantier pour toutes leurs entreprises les met de côté (« ignore »).
const OPEN_CONTACT = ["preparation", "pret", "a_imprimer", "erreur"];
// Un second « Annuler » sur un geste déjà défait (ou remplacé depuis).
const DEJA_ANNULE = "Déjà annulé.";
// Un geste qui en défait d'autres sur le même chantier (« Annuler la décision ») s'arrête là : au-delà, c'est une boucle.
const MAX_GESTES = 12;

// /projets : le registre (onglets d'état, visas du jour) suit chaque décision et chaque annulation.
function revalidateTriage(projectId: string) {
  for (const path of ["/tri", "/", "/projets", "/a-valider", "/agenda", `/projets/${projectId}`, "/chantiers", `/chantiers/${projectId}`]) revalidatePath(path);
}

const dayMonth = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", timeZone: "UTC" });
const dayMonthYear = new Intl.DateTimeFormat("fr-CH", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** « 9 novembre », « 1er décembre », avec l'année si ce n'est pas celle d'aujourd'hui. */
function longDay(day: string, today: string) {
  const date = new Date(`${day}T12:00:00Z`);
  return (day.slice(0, 4) === today.slice(0, 4) ? dayMonth : dayMonthYear).format(date).replace(/^1 /, "1er ");
}

async function readProject(supabase: Client, projectId: string) {
  const { data } = await supabase.from("projects").select("id, kind, source, architect_id").eq("id", projectId).maybeSingle();
  return data;
}

/** Le mot explicite d'un geste pour tout le groupe (toutes les entreprises actives, lues ici, côté serveur). */
export type ToutLeGroupe = "tout_le_groupe";

/**
 * Les entreprises d'un geste : celles données (identifiants vérifiés), ou, sur le mot explicite « tout_le_groupe », toutes les
 * entreprises actives lues ici. Jamais « absent = tout le groupe » : une action appelée sans liste est refusée.
 */
async function entreprisesDuGeste(supabase: Client, companyIds: readonly string[] | ToutLeGroupe): Promise<{ ids: string[] } | { error: string }> {
  if (companyIds !== "tout_le_groupe") {
    if (!Array.isArray(companyIds)) return { error: "Choisissez au moins une entreprise." };
    const ids = Array.isArray(companyIds) ? [...new Set(companyIds.map((id) => String(id).toLowerCase()))] : [];
    if (ids.length === 0) return { error: "Choisissez au moins une entreprise." };
    if (ids.length > MAX_COMPANIES || ids.some((id) => !UUID_RE.test(id))) return { error: "Entreprise introuvable." };
    return { ids };
  }
  const { data, error } = await supabase.from("companies").select("id").eq("is_active", true);
  if (error) return { error: "Lecture des entreprises impossible : réessayez." };
  const ids = (data ?? []).map((c) => c.id);
  return ids.length === 0 ? { error: "Aucune entreprise active." } : { ids };
}

/** « Déjà trié par Paul à 7 h 12. » quand un autre membre a décidé de ce chantier (pour une de ces entreprises) il y a moins de 10 minutes. */
async function concurrentNotice(supabase: Client, r: Decide, userId: string) {
  const autre = r.lignes
    .map((l) => l.avant)
    .find((a) => a?.decidedBy && a.decidedBy !== userId && a.decidedAt && Date.now() - Date.parse(a.decidedAt) <= CONCURRENT_MS);
  if (!autre) return null;
  const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", autre.decidedBy!).maybeSingle();
  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  return `Déjà trié par ${firstName || "un autre membre"} à ${clockLabel(zurichNowTime(new Date(autre.decidedAt!)))}.`;
}

/**
 * Rien n'a été écrit : toutes les entreprises visées avaient déjà décidé (sans écraser). « Plâtrerie avait déjà décidé : rien
 * n'a changé. » pour une seule entreprise visée, « Toutes avaient déjà décidé : rien n'a changé. » sinon ; pas d'« Annuler ».
 */
async function toutLaisse(supabase: Client, projectId: string, visees: readonly string[], laissees: string[]): Promise<TriageResult> {
  revalidateTriage(projectId);
  let noms: string[] = [];
  if (visees.length === 1) {
    const { data } = await supabase.from("companies").select("name").in("id", laissees);
    noms = (data ?? []).map((c) => shortCompanyName(c.name));
  }
  return { entreprises: [], ecrites: [], laissees, message: texteToutLaisse(visees.length, noms) };
}

/** L'annulation de départ d'un geste écrit. */
function undoDe(projectId: string, r: Decide): TriageUndo {
  return { projectId, geste: r.geste, writtenAt: r.decidedAt, repris: [], shelvedContact: null };
}

/**
 * « Garder » pour ces entreprises (une seule si une entreprise est choisie à l'écran ; les cochées sinon). Un appel d'offres :
 * l'offre se prépare depuis la page du chantier. Une mise à l'enquête : chaque entreprise gardée a sa propre lettre, à son nom
 * (jamais de lettre commune) ; celle qui en a déjà une la garde telle quelle, celle dont la lettre avait été mise de côté la
 * retrouve, celle qui a déjà écrit n'écrit pas une seconde fois, et une entreprise déjà couverte par un ancien message commun
 * encore à envoyer n'a pas de seconde lettre.
 */
export async function keepProject(projectId: string, companyIds: string[], options?: OptionsGeste): Promise<TriageResult> {
  const { supabase, user } = await requireUser();
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const choix = await entreprisesDuGeste(supabase, Array.isArray(companyIds) ? companyIds : []);
  if ("error" in choix) return { error: choix.error };

  const project = await readProject(supabase, projectId);
  if (!project) return { error: "Projet introuvable." };

  // La vue de l'écran (entreprise choisie, « Changer ») : contrôlée par la base sous les verrous (p_attendu, YZ002).
  const vue = attenduDe(options, choix.ids);
  if ("error" in vue) return { error: vue.error };
  const d = await deciderTri(supabase, { projectId, companyIds: choix.ids, decision: "garder", sansEcraser: sansEcraserDe(options), attendu: vue.attendu });
  if (!d.ok) return { error: d.error };
  if ("toutLaisse" in d) return toutLaisse(supabase, projectId, choix.ids, d.laissees);
  const r = d;
  // Les lettres ne se rédigent que pour les entreprises écrites.
  const ids = r.ecrites;
  const portee = { entreprises: ids, ecrites: ids, laissees: r.laissees };
  const undo = undoDe(projectId, r);
  const notice = await concurrentNotice(supabase, r, user.id);

  if (project.kind === "appel_offres") {
    // Une offre jamais relue de l'ancienne version, déjà là pour l'entreprise : réécrite une fois (décision du 16.11.2026).
    const reecrites = r.inchange ? 0 : await reecrireLesJamaisRelues(supabase, projectId, ids, user.id);
    revalidateTriage(projectId);
    const suite: SuiteGarde = reecrites > 0 ? "offre_reecrite" : "offre";
    return { tender: true, undo, ...portee, suite, message: notice ?? `Gardé : ${reecrites > 0 ? texteSuiteGarde(suite)!.replace(/^L/, "l") : "l'offre est à préparer."}` };
  }

  const [{ data: brouillons, error: brouillonsError }, { data: message, error: messageError }, architecte] = await Promise.all([
    supabase.from("offer_drafts").select("id, company_id, kind, status, sent_at").eq("project_id", projectId).in("company_id", ids),
    supabase.from("project_contacts").select("company_ids, status").eq("project_id", projectId).maybeSingle(),
    project.architect_id ? supabase.from("architects").select("email").eq("id", project.architect_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (brouillonsError || messageError) {
    // Gardé, mais on ne sait pas quelles lettres existent : rien n'est lancé à l'aveugle (pas de seconde lettre).
    revalidateTriage(projectId);
    return { undo, ...portee, suite: "echec", message: notice ?? `Gardé. ${texteSuiteGarde("echec")}` };
  }
  const plan = planLettres(ids, brouillons ?? [], message ?? null);

  // Lettres mises de côté, jamais parties : elles reviennent (l'annulation les remet de côté).
  const aReprendre = (brouillons ?? []).filter((b) => plan.get(b.company_id) === "reprise").map((b) => b.id);
  if (aReprendre.length > 0) {
    const { data: repris } = await supabase
      .from("offer_drafts")
      .update({ status: "brouillon" })
      .in("id", aReprendre)
      .eq("project_id", projectId)
      .eq("status", "ignore")
      .is("sent_at", null)
      .select("id, updated_at");
    undo.repris = (repris ?? []).map((b) => ({ id: b.id, updatedAt: b.updated_at }));
  }

  // Une rédaction par entreprise sans lettre : un brouillon à son nom, seulement s'il n'en existe toujours aucun et si le
  // chantier est encore gardé pour elle quand la rédaction finit (une annulation entre-temps l'arrête).
  let lancees = 0;
  let echecs = 0;
  // Une rédaction déjà en cours pour une entreprise (« Changer » juste après « Garder », avant la fin de sa lettre) : elle n'est
  // pas relancée (elle écrira la lettre, le chantier étant de nouveau gardé pour elle).
  // Seules les tâches récentes comptent : une tâche restée « en cours » après une coupure ne bloque jamais la lettre.
  const { data: enCours } = await supabase
    .from("jobs")
    .select("payload, created_at, started_at")
    .eq("type", "draft")
    .in("status", ["queued", "running"])
    .eq("payload->>projectId", projectId);
  const redigees = redactionsEnCours(enCours ?? [], Date.now());
  for (const companyId of ids.filter((id) => plan.get(id) === "a_preparer")) {
    // Le même geste redemandé à la suite (rien de réécrit), ou sa rédaction déjà en cours : rien n'est relancé.
    if (r.inchange || redigees.has(companyId)) {
      lancees++;
      continue;
    }
    try {
      await startJob("draft", { projectId, companyId, nouveau: true }, user.id);
      lancees++;
    } catch (e) {
      console.error("Garder : rédaction de la lettre impossible", { projectId, companyId, erreur: (e as Error).message });
      echecs++;
    }
  }
  // Une lettre jamais relue de l'ancienne version, déjà là pour l'entreprise : réécrite une fois avec la consigne actuelle
  // (décision du patron du 16.11.2026), par la même tâche de rédaction ; une lettre touchée n'est jamais réécrite.
  const existantes = ids.filter((id) => plan.get(id) === "existe" && !redigees.has(id));
  const reecrites = r.inchange || existantes.length === 0 ? 0 : await reecrireLesJamaisRelues(supabase, projectId, existantes, user.id);
  const resume = suiteDesLettres(resumeLettres(plan, lancees, echecs, Boolean(architecte.data?.email)));
  const suite: SuiteGarde = reecrites > 0 && resume === "existe" ? "reecrite" : resume;
  revalidateTriage(projectId);
  return { undo, ...portee, suite, message: notice ?? `Gardé. ${texteSuiteGarde(suite)}` };
}

/**
 * Met de côté (« ignore ») le message commun encore modifiable du chantier, seulement si toutes ses entreprises sont dans le
 * geste (sinon il reste, pour les autres) ; rend son statut d'avant, ou null.
 */
async function shelveContact(supabase: Client, projectId: string, ids: readonly string[]) {
  const { data: contact } = await supabase.from("project_contacts").select("id, status, company_ids").eq("project_id", projectId).in("status", OPEN_CONTACT).maybeSingle();
  if (!contact || !contact.company_ids.every((id) => ids.includes(id))) return null;
  const { data: shelved } = await supabase
    .from("project_contacts")
    .update({ status: "ignore" })
    .eq("id", contact.id)
    .in("status", OPEN_CONTACT)
    .select("id");
  return shelved?.length ? { id: contact.id, status: contact.status } : null;
}

/**
 * « Écarter » avec son motif, pour ces entreprises (ou « tout_le_groupe », dit explicitement). Les brouillons non envoyés de ces entreprises
 * sur ce chantier passent à « ignore » (la base s'en charge et les rend à l'annulation), comme un ancien message commun encore
 * modifiable dont toutes les entreprises sont écartées.
 */
export async function discardProject(
  projectId: string,
  reason: TriageReason,
  note: string | null,
  companyIds: string[] | ToutLeGroupe,
  options?: OptionsGeste,
): Promise<TriageResult> {
  const { supabase, user } = await requireUser();
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  if (!Object.hasOwn(REASON_LABELS, reason)) return { error: "Choisissez un motif." };
  const text = String(note ?? "").trim();
  if (text.length > MAX_NOTE) return { error: `La précision est trop longue (${MAX_NOTE} caractères au maximum).` };
  const choix = await entreprisesDuGeste(supabase, companyIds);
  if ("error" in choix) return { error: choix.error };

  // La vue de l'écran (entreprise choisie, « Changer ») : contrôlée par la base sous les verrous (p_attendu, YZ002).
  const vue = attenduDe(options, choix.ids);
  if ("error" in vue) return { error: vue.error };
  const r = await deciderTri(supabase, { projectId, companyIds: choix.ids, decision: "ecarter", reason, note: text || null, sansEcraser: sansEcraserDe(options), attendu: vue.attendu });
  if (!r.ok) return { error: r.error };
  if ("toutLaisse" in r) return toutLaisse(supabase, projectId, choix.ids, r.laissees);
  const undo = undoDe(projectId, r);
  const notice = await concurrentNotice(supabase, r, user.id);
  // Le message commun n'est mis de côté que si toutes ses entreprises sont parmi celles écrites.
  if (!r.inchange) undo.shelvedContact = await shelveContact(supabase, projectId, r.ecrites);

  revalidateTriage(projectId);
  return { undo, entreprises: r.ecrites, ecrites: r.ecrites, laissees: r.laissees, message: notice ?? (reason === "autre" ? "Écarté." : `Écarté : ${REASON_LABELS[reason]}.`) };
}

/** « Plus tard » : à une date (de demain à +180 jours) ou, pour Vaud, quand le permis sera délivré ; pour ces entreprises (ou « tout_le_groupe »). */
export async function snoozeProject(
  projectId: string,
  { until, permit }: { until?: string; permit?: boolean },
  companyIds: string[] | ToutLeGroupe,
  options?: OptionsGeste,
): Promise<TriageResult> {
  const { supabase, user } = await requireUser();
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const today = todayZurich();
  const day = permit === true ? null : String(until ?? "");
  if (day !== null && (!isIsoDay(day) || day < addDays(today, 1) || day > addDays(today, MAX_SNOOZE_DAYS))) {
    return { error: `Choisissez une date entre demain et dans ${MAX_SNOOZE_DAYS} jours.` };
  }
  const choix = await entreprisesDuGeste(supabase, companyIds);
  if ("error" in choix) return { error: choix.error };

  // La vue de l'écran (entreprise choisie, « Changer ») : contrôlée par la base sous les verrous (p_attendu, YZ002).
  const vue = attenduDe(options, choix.ids);
  if ("error" in vue) return { error: vue.error };
  const r = await deciderTri(supabase, {
    projectId,
    companyIds: choix.ids,
    decision: "plus_tard",
    snoozeUntil: day,
    permit: permit === true,
    sansEcraser: sansEcraserDe(options),
    attendu: vue.attendu,
  });
  if (!r.ok) return { error: r.error };
  if ("toutLaisse" in r) return toutLaisse(supabase, projectId, choix.ids, r.laissees);
  const undo = undoDe(projectId, r);
  const notice = await concurrentNotice(supabase, r, user.id);
  // Un message commun encore ouvert est mis de côté, comme en écartant : sinon le chantier ne reviendrait jamais dans le tri.
  if (!r.inchange) undo.shelvedContact = await shelveContact(supabase, projectId, r.ecrites);

  revalidateTriage(projectId);
  return { undo, entreprises: r.ecrites, ecrites: r.ecrites, laissees: r.laissees, message: notice ?? (day ? `Plus tard : le ${longDay(day, today)}.` : "Plus tard : au permis délivré.") };
}

/** Une annulation venue du navigateur, relue champ par champ ; null si un champ n'est pas valable. */
function lireUndo(value: unknown): TriageUndo | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const u = value as Record<string, unknown>;
  if (typeof u.projectId !== "string" || !UUID_RE.test(u.projectId)) return null;
  if (typeof u.geste !== "string" || !UUID_RE.test(u.geste)) return null;
  if (typeof u.writtenAt !== "string" || Number.isNaN(Date.parse(u.writtenAt))) return null;
  const repris = u.repris ?? [];
  const repriseValide = (r: unknown) => {
    const x = (r ?? {}) as Record<string, unknown>;
    return typeof x.id === "string" && UUID_RE.test(x.id) && typeof x.updatedAt === "string" && !Number.isNaN(Date.parse(x.updatedAt));
  };
  if (!Array.isArray(repris) || repris.length > MAX_COMPANIES || !repris.every(repriseValide)) return null;
  const shelved = (u.shelvedContact ?? null) as Record<string, unknown> | null;
  if (shelved !== null && (typeof shelved !== "object" || typeof shelved.id !== "string" || !UUID_RE.test(shelved.id) || !OPEN_CONTACT.includes(String(shelved.status)))) {
    return null;
  }
  // Bornée plus tard par l'heure du geste lue en base (depuisDeLaChaine), jamais par writtenAt, qui vient aussi du navigateur.
  const depuis = typeof u.lettresDepuis === "string" ? Date.parse(u.lettresDepuis) : NaN;
  const lettresDepuis = Number.isNaN(depuis) ? undefined : new Date(depuis).toISOString();
  return {
    projectId: u.projectId,
    geste: u.geste,
    writtenAt: u.writtenAt,
    lettresDepuis,
    repris: (repris as Reprise[]).map((r) => ({ id: r.id, updatedAt: r.updatedAt })),
    shelvedContact: shelved ? { id: shelved.id as string, status: String(shelved.status) } : null,
  };
}

/**
 * Les entreprises qu'un « Garder » a gardées, avec l'heure du geste lue en base, et les lettres que la décision d'avant de chacune
 * avait mises de côté (candidates à une reprise par ce geste) : leurs lettres nées de lui ou reprises par lui se défont avec lui.
 * Lu avant l'annulation (après, les lignes du geste n'existent plus).
 */
async function lettresDuGeste(supabase: Client, projectId: string, geste: string) {
  const { data } = await supabase
    .from("project_company_triage")
    .select("company_id, decided_at, avant")
    .eq("project_id", projectId)
    .eq("geste", geste)
    .eq("origine", "entreprise")
    .eq("decision", "garder");
  const candidates = new Set<string>();
  for (const l of data ?? []) {
    const brouillons = (l.avant as { brouillons?: unknown } | null)?.brouillons;
    if (Array.isArray(brouillons)) for (const b of brouillons) if (b && typeof b === "object" && typeof (b as { id?: unknown }).id === "string") candidates.add((b as { id: string }).id);
  }
  return {
    gardees: (data ?? []).flatMap((l) => (l.company_id ? [{ companyId: l.company_id, depuis: l.decided_at }] : [])),
    candidates,
  };
}

/**
 * « Garder » : les lettres et offres de ces entreprises sur ce chantier qui n'ont jamais été touchées et sont de l'ancienne
 * version (jamaisTouchee) sont réécrites, chacune par une tâche « draft » (reecrire, avec la date d'enregistrement lue ici) ;
 * la tâche revérifie tout avant d'écrire. Une lecture manquée : rien n'est lancé. Rend le nombre de réécritures lancées.
 */
async function reecrireLesJamaisRelues(supabase: Client, projectId: string, companyIds: readonly string[], userId: string): Promise<number> {
  if (companyIds.length === 0) return 0;
  const [{ data, error }, { data: enCours }] = await Promise.all([
    supabase.from("offer_drafts").select("*").eq("project_id", projectId).in("company_id", [...companyIds]),
    supabase.from("jobs").select("payload, created_at, started_at").eq("type", "draft").in("status", ["queued", "running"]).eq("payload->>projectId", projectId),
  ]);
  if (error) return 0;
  const redigees = redactionsEnCours(enCours ?? [], Date.now());
  let n = 0;
  for (const b of data ?? []) {
    if (!jamaisTouchee(b) || redigees.has(b.company_id)) continue;
    try {
      await startJob("draft", { projectId, companyId: b.company_id, reecrire: true, lu: b.updated_at }, userId);
      n++;
    } catch (e) {
      console.error("Garder : réécriture de la lettre impossible", { projectId, companyId: b.company_id, erreur: (e as Error).message });
    }
  }
  return n;
}

/**
 * Les lettres de ce chantier écrites par une rédaction lancée par « Garder » (tâche « draft » nouveau, qui rend draftId),
 * lancée depuis cette heure, pour ces entreprises. Une lettre préparée autrement n'en fait jamais partie.
 */
async function lettresNeesDeGarder(supabase: Client, projectId: string, companyIds: readonly string[], depuis: string): Promise<Set<string>> {
  const { data } = await supabase
    .from("jobs")
    .select("payload, result")
    .eq("type", "draft")
    .eq("payload->>projectId", projectId)
    .eq("payload->>nouveau", "true")
    .gte("created_at", depuis);
  const ids = new Set<string>();
  for (const j of data ?? []) {
    const p = j.payload as { companyId?: unknown } | null;
    const r = j.result as { draftId?: unknown } | null;
    if (p && typeof p.companyId === "string" && companyIds.includes(p.companyId) && r && typeof r.draftId === "string") ids.add(r.draftId);
  }
  return ids;
}

/**
 * Défait les lettres d'un « Garder » annulé (lettresDuGarder) : nées de lui et jamais retouchées, supprimées ; reprises par lui
 * et jamais retouchées, remises de côté. Chaque écriture vise la lettre à la date de modification lue : une lettre retouchée,
 * partie ou réservée entre-temps ne bouge pas. Une rédaction encore en cours s'arrête d'elle-même (createDraft, siGarde).
 */
async function defaireLettresDuGeste(
  supabase: Client,
  projectId: string,
  gardees: { companyId: string; depuis: string }[],
  options: { garderPour?: readonly string[]; repris?: readonly Reprise[]; candidates?: ReadonlySet<string> } = {},
) {
  if (gardees.length === 0) return;
  const ids = gardees.map((g) => g.companyId);
  const debut = gardees.reduce((min, g) => (Date.parse(g.depuis) < Date.parse(min) ? g.depuis : min), gardees[0].depuis);
  const [{ data }, issues] = await Promise.all([
    supabase.from("offer_drafts").select("id, company_id, kind, status, sent_at, send_error, created_at, updated_at").eq("project_id", projectId).in("company_id", ids),
    lettresNeesDeGarder(supabase, projectId, ids, debut),
  ]);
  const { aSupprimer, aRemettreDeCote } = lettresDuGarder(data ?? [], gardees, { ...options, issues });
  for (const d of aSupprimer) {
    await supabase.from("offer_drafts").delete().eq("id", d.id).eq("updated_at", d.updated_at).is("sent_at", null).is("send_error", null).in("status", ["brouillon", "pret"]);
  }
  for (const d of aRemettreDeCote) {
    await supabase.from("offer_drafts").update({ status: "ignore" }).eq("id", d.id).eq("updated_at", d.updated_at).eq("status", "brouillon").is("sent_at", null).is("send_error", null);
  }
}

/** Ce qu'un geste a fait autour de la décision, défait : lettres créées ou reprises, message commun mis de côté. */
async function defaireAutour(supabase: Client, undo: TriageUndo, gardees: { companyId: string; depuis: string }[], garderPour: readonly string[]) {
  await defaireLettresDuGeste(supabase, undo.projectId, gardees, { garderPour, repris: undo.repris });
  const shelved = undo.shelvedContact;
  if (shelved) {
    // Une rédaction interrompue par l'écartement ne reprend pas seule : le message revient en échec, avec « Réessayer ».
    const back = shelved.status === "preparation" ? { status: "erreur", error: "Rédaction interrompue : réessayez." } : { status: shelved.status };
    await supabase.from("project_contacts").update(back).eq("id", shelved.id).eq("project_id", undo.projectId).eq("status", "ignore");
  }
}

/** Annule un geste (barre « Annuler », touche Z, ou fiche du projet juste après la décision) : exactement ce geste, par son identifiant. */
export async function undoDecision(value: TriageUndo, options?: { garderLettresDe?: string[] }): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  const undo = lireUndo(value);
  if (!undo) return { error: "Annulation impossible." };
  // « Changer » : les entreprises qui restent cochées gardent leur lettre (elle n'est ni supprimée ni rédigée une seconde fois).
  const garder = Array.isArray(options?.garderLettresDe) ? options.garderLettresDe.map((id) => String(id).toLowerCase()).filter((id) => UUID_RE.test(id)) : [];
  // Après « Changer », les lettres gardées depuis le premier « Garder » de la ligne se défont aussi avec ce geste (heure bornée
  // par celle du geste lue en base).
  const lu = await lettresDuGeste(supabase, undo.projectId, undo.geste);
  const gardees = lu.gardees.map((g) => ({ ...g, depuis: depuisDeLaChaine(g.depuis, undo.lettresDepuis) }));
  const r = await annulerGesteTri(supabase, undo.geste);
  if (!r.ok) {
    revalidateTriage(undo.projectId);
    return { error: r.code === "P0002" ? DEJA_ANNULE : r.error };
  }
  await defaireAutour(supabase, undo, gardees, garder);
  revalidateTriage(undo.projectId);
  return { message: r.deja > 0 ? "Décision annulée ; une entreprise avait décidé autrement depuis : sa décision reste." : "Décision annulée." };
}

/**
 * « Changer » qui échoue à moitié : la décision d'avant a été défaite en gardant les lettres des entreprises restées cochées
 * (garderLettresDe), puis le nouveau « Garder » n'a pas pu s'écrire. Ces lettres n'ont plus de décision : elles sont défaites
 * comme par une annulation ordinaire (nées d'une rédaction de « Garder » depuis le premier geste de la ligne, jamais retouchées,
 * supprimées ; reprises, remises de côté à leur date exacte), seulement pour une entreprise qui n'est plus gardée. pile : les
 * annulations de la ligne (pour l'heure du premier geste et les reprises), bornée à deux heures avant maintenant.
 */
export async function defaireLettresGardees(projectId: string, pile: TriageUndo[], companyIds: string[]): Promise<{ error?: string }> {
  const { supabase } = await requireUser();
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Chantier introuvable." };
  const undos = (Array.isArray(pile) ? pile : []).slice(0, MAX_GESTES).flatMap((u) => {
    const lu = lireUndo(u);
    return lu && lu.projectId === projectId ? [lu] : [];
  });
  const ids = Array.isArray(companyIds) ? [...new Set(companyIds.map((id) => String(id).toLowerCase()).filter((id) => UUID_RE.test(id)))].slice(0, MAX_COMPANIES) : [];
  if (undos.length === 0 || ids.length === 0) return {};
  const maintenant = new Date().toISOString();
  const premier = undos.map((u) => u.lettresDepuis ?? u.writtenAt).sort()[0];
  // Jamais plus de deux heures en arrière, quelle que soit l'heure venue du navigateur.
  const depuis = depuisDeLaChaine(maintenant, premier);
  const { data: lignes, error } = await supabase.from("project_company_triage").select("project_id, company_id, decision, cochees").eq("project_id", projectId);
  if (error) return { error: "Lecture impossible : réessayez." };
  const plusGardees = ids.filter((id) => decisionPour((lignes ?? []) as LigneTri[], id)?.decision !== "garder");
  await defaireLettresDuGeste(
    supabase,
    projectId,
    plusGardees.map((companyId) => ({ companyId, depuis })),
    { repris: undos.flatMap((u) => u.repris) },
  );
  revalidateTriage(projectId);
  return {};
}
/**
 * « Annuler pour ce chantier » (registre) : retire la décision de ce chantier pour l'entreprise montrée (null : pour tout le
 * groupe), même s'il a été mis de côté en bloc avec d'autres (tri_retirer_decision) : il redevient à trier pour elle, le visa
 * garde ses autres chantiers. Le message dit les lettres remises en préparation ; un refus (lettre partie, message commun,
 * devis) se dit en clair.
 */
export async function retirerDecision(projectId: string, entreprise: string | null): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (typeof projectId !== "string" || !UUID_RE.test(projectId)) return { error: "Chantier introuvable." };
  if (entreprise !== null && (typeof entreprise !== "string" || !UUID_RE.test(entreprise))) return { error: "Entreprise introuvable." };
  const r = await retirerDecisionTri(supabase, projectId, entreprise);
  revalidateTriage(projectId);
  if (!r.ok) return { error: r.error };
  let pour = "pour tout le groupe";
  if (entreprise) {
    const { data } = await supabase.from("companies").select("name").eq("id", entreprise).maybeSingle();
    pour = data?.name ? `pour ${data.name}` : "pour cette entreprise";
  }
  return { message: [`Remis à trier ${pour}.`, texteLettresRendues(r.brouillonsRendus)].filter(Boolean).join(" ") };
}

// Pages qui comptent les chantiers du Tri : la pile et ses liasses, la pastille, le registre de Projets, les choses à faire.
function revalidateLiasses() {
  for (const path of ["/tri", "/", "/projets", "/a-valider", "/agenda", "/chantiers"]) revalidatePath(path);
}

/**
 * Visa d'une liasse (« Écarter les 2 », « Plus tard pour les 76 ») : une écriture atomique (tri_mettre_de_cote) des chantiers
 * donnés encore dans ce groupe, pour ces entreprises (« tout_le_groupe » : toutes celles du chantier encore dans le groupe) ; ceux
 * décidés ou sortis du groupe entre-temps sont laissés tels quels et comptés dans le message. liasse : le visa, à passer à
 * undoLiasse ; absent si rien n'a été visé.
 */
export async function decideLiasse(
  regle: "autre_metier" | "sans_contact",
  projectIds: string[],
  companyIds: string[] | ToutLeGroupe,
): Promise<{ error?: string; message?: string; liasse?: string; n?: number }> {
  const { supabase } = await requireUser();
  if (typeof regle !== "string" || !LIASSES_A_VISER.includes(regle)) return { error: "Cette liasse n'a pas de réponse proposée." };
  const ids = Array.isArray(projectIds) ? projectIds.map((id) => String(id).toLowerCase()) : [];
  if (ids.length === 0 || ids.length > MAX_LIASSE || ids.some((id) => !UUID_RE.test(id)) || new Set(ids).size !== ids.length) {
    return { error: "Liasse introuvable." };
  }
  // « tout_le_groupe », dit explicitement : toutes les entreprises des chantiers encore dans ce groupe (tri_mettre_de_cote, null).
  if (companyIds !== "tout_le_groupe" && !Array.isArray(companyIds)) return { error: "Choisissez au moins une entreprise." };
  const entreprises = companyIds === "tout_le_groupe" ? null : [...new Set(companyIds.map((id) => String(id).toLowerCase()))];
  if (entreprises && (entreprises.length === 0 || entreprises.length > MAX_COMPANIES || entreprises.some((id) => !UUID_RE.test(id)))) {
    return { error: "Entreprise introuvable." };
  }

  const r = await mettreDeCoteTri(supabase, regle, ids, entreprises);
  if (!r.ok) return { error: r.error };
  revalidateLiasses();
  return { message: messageVisa(regle, r.n, r.ignores), liasse: r.liasse ?? undefined, n: r.n };
}

/**
 * « Annuler » d'un visa (barre du Tri, registre de Projets, message de la nouvelle interface) : undo_liasse défait le visa
 * (par tri_annuler_geste pour un visa de la v4.0, à l'ancienne pour un visa d'avant) ; ce qui a été retrié depuis reste, et le
 * message le compte. Le visa reste, marqué annulé.
 */
export async function undoLiasse(liasse: string): Promise<{ error?: string; message?: string; n?: number }> {
  const { supabase } = await requireUser();
  if (typeof liasse !== "string" || !UUID_RE.test(liasse)) return { error: "Liasse introuvable." };

  const { data, error } = await supabase.rpc("undo_liasse", { p_liasse: liasse });
  if (error) return { error: error.code === "P0002" ? "Liasse introuvable." : phraseErreurTri(error, "annuler") };
  const result = (data ?? {}) as { n?: unknown; deja?: unknown };
  const n = Number(result.n) || 0;

  revalidateLiasses();
  return { message: messageAnnulation(n, Number(result.deja) || 0), n };
}
