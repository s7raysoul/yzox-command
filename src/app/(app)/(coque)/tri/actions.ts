"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { resolveRecipient } from "@/contacts/resolve";
import { addDays } from "@/documents/status";
import { startJob } from "@/jobs/run";
import { requireUser } from "@/lib/auth";
import type { Database, Json, Tables } from "@/lib/database.types";
import { clockLabel, todayZurich, zurichNowTime } from "@/lib/format";
import { UUID_RE, isIsoDay } from "@/lib/validation";
import { messageAnnulation, messageVisa } from "@/triage/liasses";
import { sansEnvoiEnSuspens } from "@/offers/texte-envoi";

// Décisions du tri des chantiers, partagées par l'équipe (la dernière écriture gagne) : garder, écarter, plus tard, et
// annuler la dernière décision. Chaque décision rend de quoi l'annuler (undo), à renvoyer tel quel à undoDecision ; le
// même undo est enregistré avec la décision pour « Annuler la décision » depuis la fiche du projet. Les visas de liasse
// (decideLiasse) écrivent la même forme de décision, en une fois, avec leur visa (liasse).

export type TriageReason = "trop_petit" | "trop_loin" | "pas_notre_metier" | "deja_attribue" | "carnet_plein" | "delai_trop_court" | "autre";

// liasse et liasse_regle : visa groupé de la décision, nuls pour une décision prise carte par carte. Ils voyagent avec la
// décision d'avant : « Annuler » après un retri rend au chantier son visa (sa date de repli, son absence du Mètre).
type TriageDecision = Pick<
  Tables<"project_triage">,
  "decision" | "company_ids" | "reason" | "note" | "snooze_until" | "snooze_until_permit" | "decided_by" | "decided_at" | "liasse" | "liasse_regle"
>;

/** Ce qu'une décision a changé, sans l'annulation de la décision d'avant. */
type UndoSteps = {
  projectId: string;
  /** Décision d'avant ; null : le projet n'était pas trié. */
  previous: TriageDecision | null;
  /**
   * Brouillons passés à « ignore », avec leur statut d'avant : ceux du projet en l'écartant, ceux des entreprises retenues
   * quand « On y va » crée le message commun.
   */
  drafts: { id: string; status: "brouillon" | "pret" }[];
  /** Message commun créé par « On y va » : supprimé à l'annulation tant qu'il n'est pas parti. */
  createdContactId: string | null;
  /** Message commun mis de côté en écartant ou en reportant le projet, avec son statut d'avant. */
  shelvedContact: { id: string; status: string } | null;
  /** decided_at écrit par cette décision (ISO) : l'annulation ne touche à rien si le projet a été retrié depuis. */
  writtenAt: string;
};

export type TriageUndo = UndoSteps & {
  /**
   * Annulation enregistrée avec la décision d'avant : elle lui est rendue quand celle-ci revient, pour que « Annuler la
   * décision » rende encore ses brouillons et son message (un seul niveau, sans imbrication).
   */
  previousUndo: UndoSteps | null;
};

export type TriageResult = {
  error?: string;
  message?: string;
  undo?: TriageUndo;
  /** Appel d'offres gardé : aucun message, l'offre se prépare depuis la fiche du projet. */
  tender?: boolean;
  /** Message commun du projet gardé (créé, ou déjà là). */
  contact?: { id: string; status: string };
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
const DECISIONS = ["garder", "ecarter", "plus_tard"];
// Règles des liasses qui ont une réponse proposée (decide_liasse), et cette réponse ; installateur n'en a pas. Jamais de
// « Garder » en liasse.
const DECISION_DU_VISA: Record<string, string> = { autre_metier: "ecarter", sans_contact: "plus_tard" };
const LIASSES_A_VISER = Object.keys(DECISION_DU_VISA);
// Même borne que decide_liasse.
const MAX_LIASSE = 300;
const MAX_COMPANIES = 5;
const MAX_NOTE = 500;
const MAX_SNOOZE_DAYS = 180;
// Une décision d'un autre membre plus récente que ce délai est signalée : deux personnes trient peut-être en même temps.
const CONCURRENT_MS = 10 * 60_000;
// Messages encore modifiables : écarter ou reporter le projet les met de côté (« ignore »).
const OPEN_CONTACT = ["preparation", "pret", "a_imprimer", "erreur"];
// Message créé par « On y va » et jamais parti : l'annulation le supprime.
const UNSENT_CONTACT = ["preparation", "pret", "erreur"];
const RETRIED = "Ce chantier a été retrié entre-temps : rien n'a été annulé.";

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
  const { data } = await supabase
    .from("projects")
    .select("id, kind, source, architect, architect_contact, applicant, owner, architect_id")
    .eq("id", projectId)
    .maybeSingle();
  return data;
}

async function readDecision(supabase: Client, projectId: string) {
  const { data } = await supabase.from("project_triage").select("*").eq("project_id", projectId).maybeSingle();
  return data;
}

/** Les seuls champs d'une décision (sans projet ni annulation), d'une ligne lue ou d'une annulation venue du navigateur. */
function decisionOf(row: TriageDecision | null): TriageDecision | null {
  if (!row) return null;
  const { decision, company_ids, reason, note, snooze_until, snooze_until_permit, decided_by, decided_at } = row;
  // Une annulation enregistrée avant les visas (v3.3) n'a ni liasse ni liasse_regle : décision prise carte par carte.
  const liasse = row.liasse ?? null;
  const liasse_regle = row.liasse_regle ?? null;
  return { decision, company_ids, reason, note, snooze_until, snooze_until_permit, decided_by, decided_at, liasse, liasse_regle };
}

/** « Déjà trié par Paul à 7 h 12. » quand un autre membre a décidé de ce projet il y a moins de 10 minutes. */
async function concurrentNotice(supabase: Client, row: Tables<"project_triage"> | null, userId: string) {
  if (!row?.decided_by || row.decided_by === userId) return null;
  // decided_at et non updated_at : une annulation réécrit la décision d'avant telle quelle, sans la rendre récente.
  if (Date.now() - Date.parse(row.decided_at) > CONCURRENT_MS) return null;
  const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", row.decided_by).maybeSingle();
  const firstName = profile?.full_name?.trim().split(/\s+/)[0];
  return `Déjà trié par ${firstName || "un autre membre"} à\u00a0${clockLabel(zurichNowTime(new Date(row.decided_at)))}.`;
}

/** Entreprises proposées sur la carte (pertinentes ou très pertinentes) : gardées avec un écartement ou un report. */
async function matchedCompanies(supabase: Client, projectId: string) {
  const { data } = await supabase.from("project_matches").select("company_id").eq("project_id", projectId).gte("score", 2);
  return [...new Set((data ?? []).flatMap((m) => (m.company_id ? [m.company_id] : [])))];
}

function validDecision(value: unknown): value is TriageDecision {
  if (!value || typeof value !== "object") return false;
  const d = value as Record<string, unknown>;
  return (
    typeof d.decision === "string" &&
    DECISIONS.includes(d.decision) &&
    Array.isArray(d.company_ids) &&
    d.company_ids.length <= 50 &&
    d.company_ids.every((id) => typeof id === "string" && UUID_RE.test(id)) &&
    (d.reason === null || (typeof d.reason === "string" && Object.hasOwn(REASON_LABELS, d.reason))) &&
    (d.note === null || (typeof d.note === "string" && d.note.length <= MAX_NOTE)) &&
    (d.snooze_until === null || (typeof d.snooze_until === "string" && isIsoDay(d.snooze_until))) &&
    typeof d.snooze_until_permit === "boolean" &&
    (d.decided_by === null || (typeof d.decided_by === "string" && UUID_RE.test(d.decided_by))) &&
    typeof d.decided_at === "string" &&
    !Number.isNaN(Date.parse(d.decided_at)) &&
    // Visa et règle vont ensemble (contrainte project_triage_liasse_complete), avec la réponse de la règle ; absents d'une
    // annulation de v3.3.
    ((d.liasse == null && d.liasse_regle == null) ||
      (typeof d.liasse === "string" &&
        UUID_RE.test(d.liasse) &&
        typeof d.liasse_regle === "string" &&
        Object.hasOwn(DECISION_DU_VISA, d.liasse_regle) &&
        DECISION_DU_VISA[d.liasse_regle] === d.decision))
  );
}

/**
 * Annulation de ce projet relue champ par champ (elle revient du navigateur ou de la base), sans l'annulation de la
 * décision d'avant ; null si un champ n'est pas valable.
 */
function readUndoSteps(value: unknown, projectId: string): UndoSteps | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const u = value as Record<string, unknown>;
  if (u.projectId !== projectId) return null;
  if (u.previous !== null && !validDecision(u.previous)) return null;
  if (typeof u.writtenAt !== "string" || Number.isNaN(Date.parse(u.writtenAt))) return null;
  const drafts = u.drafts ?? [];
  if (!Array.isArray(drafts) || drafts.length > 200) return null;
  const steps: UndoSteps["drafts"] = [];
  for (const d of drafts as unknown[]) {
    const { id, status } = (d ?? {}) as Record<string, unknown>;
    if (typeof id !== "string" || !UUID_RE.test(id) || (status !== "brouillon" && status !== "pret")) return null;
    steps.push({ id, status });
  }
  const createdContactId = u.createdContactId ?? null;
  if (createdContactId !== null && (typeof createdContactId !== "string" || !UUID_RE.test(createdContactId))) return null;
  const shelved = (u.shelvedContact ?? null) as Record<string, unknown> | null;
  if (shelved !== null && (typeof shelved.id !== "string" || !UUID_RE.test(shelved.id) || !OPEN_CONTACT.includes(String(shelved.status)))) {
    return null;
  }
  return {
    projectId,
    previous: decisionOf(u.previous as TriageDecision | null),
    drafts: steps,
    createdContactId,
    shelvedContact: shelved ? { id: shelved.id as string, status: String(shelved.status) } : null,
    writtenAt: u.writtenAt,
  };
}

/** Annulation de la décision d'avant, gardée seulement si elle défait bien cette décision-là (même decided_at). */
function previousUndoOf(value: unknown, projectId: string, previous: TriageDecision | null) {
  if (!previous) return null;
  const steps = readUndoSteps(value, projectId);
  return steps && Date.parse(steps.writtenAt) === Date.parse(previous.decided_at) ? steps : null;
}

/**
 * Écrit la décision avec son annulation de départ (la décision d'avant et son annulation, rien d'autre à défaire) ; rend
 * cette annulation, que l'appelant complète puis enregistre avec saveUndo, ou null si l'écriture a échoué.
 */
async function writeDecision(
  supabase: Client,
  projectId: string,
  userId: string,
  row: Tables<"project_triage"> | null,
  fields: Pick<TriageDecision, "decision" | "company_ids" | "reason" | "note" | "snooze_until" | "snooze_until_permit">,
): Promise<TriageUndo | null> {
  const writtenAt = new Date().toISOString();
  const previous = decisionOf(row);
  const undo: TriageUndo = {
    projectId,
    previous,
    previousUndo: previousUndoOf(row?.undo, projectId, previous),
    drafts: [],
    createdContactId: null,
    shelvedContact: null,
    writtenAt,
  };
  const { error } = await supabase
    .from("project_triage")
    .upsert(
      // Une décision prise carte par carte sort le chantier de son visa.
      { project_id: projectId, ...fields, decided_by: userId, decided_at: writtenAt, undo: undo as unknown as Json, liasse: null, liasse_regle: null },
      { onConflict: "project_id" },
    );
  return error ? null : undo;
}

/** Enregistre l'annulation complétée, tant que la décision en base est encore celle qu'elle défait. */
async function saveUndo(supabase: Client, undo: TriageUndo) {
  await supabase
    .from("project_triage")
    .update({ undo: undo as unknown as Json })
    .eq("project_id", undo.projectId)
    .eq("decided_at", undo.writtenAt);
}

/**
 * Remet la décision d'avant avec son annulation enregistrée, ou retire la ligne si le projet n'était pas trié, seulement si
 * la décision en base est encore celle écrite à writtenAt ; changed : false si le projet a été retrié depuis.
 */
async function restoreDecision(supabase: Client, { projectId, previous, previousUndo, writtenAt }: TriageUndo) {
  const { data, error } = previous
    ? await supabase
        .from("project_triage")
        .update({ ...decisionOf(previous), undo: previousUndo as unknown as Json })
        .eq("project_id", projectId)
        .eq("decided_at", writtenAt)
        .select("project_id")
    : await supabase.from("project_triage").delete().eq("project_id", projectId).eq("decided_at", writtenAt).select("project_id");
  return { ok: !error, changed: (data ?? []).length > 0 };
}

/**
 * « On y va » : garde le projet pour les entreprises cochées. Une enquête reçoit son message commun (signé par l'entreprise
 * au meilleur score, puis par ordre alphabétique ; destinataire tiré de l'avis), rédigé en arrière-plan ; un message déjà
 * là est réutilisé. Les entreprises qui ont déjà écrit pour ce chantier n'en font pas partie, et leurs brouillons
 * individuels non envoyés sont mis de côté (« ignore ») au profit du message commun. Un appel d'offres ne crée aucun
 * message (tender).
 */
export async function keepProject(projectId: string, companyIds: string[]): Promise<TriageResult> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const ids = Array.isArray(companyIds) ? [...new Set(companyIds.map(String))] : [];
  if (ids.length === 0) return { error: "Choisissez au moins une entreprise." };
  if (ids.length > MAX_COMPANIES) return { error: `${MAX_COMPANIES} entreprises au maximum par message.` };
  if (ids.some((id) => !UUID_RE.test(id))) return { error: "Entreprise introuvable." };

  const [project, row, { data: companies }, { data: matches }, { data: sentRows, error: sentError }] = await Promise.all([
    readProject(supabase, projectId),
    readDecision(supabase, projectId),
    supabase.from("companies").select("id, name").in("id", ids),
    supabase.from("project_matches").select("company_id, score").eq("project_id", projectId).in("company_id", ids),
    supabase.from("offer_drafts").select("company_id, send_error").eq("project_id", projectId).in("company_id", ids).eq("status", "envoye"),
  ]);
  if (!project) return { error: "Projet introuvable." };
  if ((companies ?? []).length !== ids.length) return { error: "Entreprise introuvable." };
  if (sentError) return { error: "Lecture des envois impossible : réessayez." };

  const notice = await concurrentNotice(supabase, row, user.id);
  const undo = await writeDecision(supabase, projectId, user.id, row, {
    decision: "garder",
    company_ids: ids,
    reason: null,
    note: null,
    snooze_until: null,
    snooze_until_permit: false,
  });
  if (!undo) return { error: "Enregistrement impossible : réessayez." };

  if (project.kind === "appel_offres") {
    revalidateTriage(projectId);
    return { tender: true, undo, message: notice ?? "Gardé : l'offre est à préparer." };
  }

  const { data: existing } = await supabase.from("project_contacts").select("id, status").eq("project_id", projectId).maybeSingle();
  if (existing && existing.status !== "ignore") {
    revalidateTriage(projectId);
    return { contact: existing, undo, message: notice ?? "Gardé : le message commun existe déjà." };
  }

  // Une entreprise qui a déjà écrit pour ce chantier n'écrit pas une seconde fois à l'architecte (le tri ne la coche pas).
  // Une offre seulement réservée (marque « Envoi en cours », jamais confirmée) n'est pas un envoi : l'entreprise n'a pas écrit.
  const sent = new Set(sansEnvoiEnSuspens(sentRows ?? []).map((d) => d.company_id));
  const unsent = ids.filter((id) => !sent.has(id));
  if (unsent.length === 0) {
    revalidateTriage(projectId);
    return { undo, message: notice ?? "Gardé : ces entreprises ont déjà écrit pour ce chantier." };
  }

  // Signataire : le meilleur score, puis l'ordre alphabétique ; les autres suivent dans le même ordre.
  const score = new Map((matches ?? []).map((m) => [m.company_id, m.score ?? 0]));
  const name = new Map((companies ?? []).map((c) => [c.id, c.name]));
  const ordered = [...unsent].sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0) || name.get(a)!.localeCompare(name.get(b)!, "fr"));

  const { data: architect } = project.architect_id
    ? await supabase.from("architects").select("email, phone, address").eq("id", project.architect_id).maybeSingle()
    : { data: null };
  const recipient = resolveRecipient({
    source: project.source,
    architect: project.architect,
    architectContact: project.architect_contact,
    applicant: project.applicant,
    owner: project.owner,
    architectRecord: architect,
  });

  // Un message écarté auparavant laisse la place (un seul message par projet).
  if (existing) await supabase.from("project_contacts").delete().eq("id", existing.id).eq("status", "ignore");
  const { data: created, error } = await supabase
    .from("project_contacts")
    .insert({
      project_id: projectId,
      lead_company_id: ordered[0],
      company_ids: ordered,
      channel: recipient.channel,
      recipient_kind: recipient.kind,
      recipient_name: recipient.name,
      recipient_email: recipient.email,
      recipient_phone: recipient.phone,
      recipient_address: recipient.addressLines.join("\n") || null,
      recipient_source: recipient.source || null,
      status: "preparation",
      created_by: user.id,
    })
    .select("id, status")
    .single();
  if (error?.code === "23505") {
    // Un autre membre vient de garder ce projet : son message est réutilisé.
    const { data: other } = await supabase.from("project_contacts").select("id, status").eq("project_id", projectId).maybeSingle();
    revalidateTriage(projectId);
    if (other) return { contact: other, undo, message: notice ?? "Gardé : le message commun existe déjà." };
  }
  if (error || !created) {
    await restoreDecision(supabase, undo);
    return { error: "Préparation du message impossible : réessayez." };
  }
  undo.createdContactId = created.id;

  // Les brouillons individuels des entreprises retenues cèdent la place au message commun : un seul e-mail par chantier
  // (l'annulation les rend ; la rédaction reprend encore le texte d'un brouillon mis de côté).
  const { data: drafts } = await supabase
    .from("offer_drafts")
    .select("id, status")
    .eq("project_id", projectId)
    .eq("kind", "prise_de_contact")
    .in("company_id", ordered)
    .in("status", ["brouillon", "pret"]);
  if (drafts && drafts.length > 0) {
    const { data: ignored } = await supabase
      .from("offer_drafts")
      .update({ status: "ignore" })
      .in("id", drafts.map((d) => d.id))
      .in("status", ["brouillon", "pret"])
      .select("id");
    const done = new Set((ignored ?? []).map((d) => d.id));
    undo.drafts = drafts.filter((d) => done.has(d.id)).map((d) => ({ id: d.id, status: d.status as "brouillon" | "pret" }));
  }
  await saveUndo(supabase, undo);

  let contact = created;
  try {
    await startJob("contact", { projectId }, user.id);
  } catch (e) {
    // La rédaction n'a pas pu partir : le message reste visible, en échec, avec « Réessayer ».
    await supabase.from("project_contacts").update({ status: "erreur", error: (e as Error).message }).eq("id", created.id);
    contact = { ...created, status: "erreur" };
  }
  revalidateTriage(projectId);
  return { contact, undo, message: notice ?? "Gardé : préparation du message." };
}

/** Met de côté (« ignore ») le message commun encore modifiable du projet ; rend son statut d'avant, ou null. */
async function shelveContact(supabase: Client, projectId: string) {
  const { data: contact } = await supabase.from("project_contacts").select("id, status").eq("project_id", projectId).in("status", OPEN_CONTACT).maybeSingle();
  if (!contact) return null;
  const { data: shelved } = await supabase
    .from("project_contacts")
    .update({ status: "ignore" })
    .eq("id", contact.id)
    .in("status", OPEN_CONTACT)
    .select("id");
  return shelved?.length ? contact : null;
}

/**
 * « Écarter » avec son motif : les brouillons non envoyés du projet passent à « ignore » (et quittent « À valider »),
 * comme un message commun encore modifiable. undo rend à chacun son statut d'avant.
 */
export async function discardProject(projectId: string, reason: TriageReason, note?: string | null): Promise<TriageResult> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  if (!Object.hasOwn(REASON_LABELS, reason)) return { error: "Choisissez un motif." };
  const text = String(note ?? "").trim();
  if (text.length > MAX_NOTE) return { error: `La précision est trop longue (${MAX_NOTE} caractères au maximum).` };

  const [project, row, companyIds] = await Promise.all([
    readProject(supabase, projectId),
    readDecision(supabase, projectId),
    matchedCompanies(supabase, projectId),
  ]);
  if (!project) return { error: "Projet introuvable." };
  const notice = await concurrentNotice(supabase, row, user.id);
  const undo = await writeDecision(supabase, projectId, user.id, row, {
    decision: "ecarter",
    company_ids: companyIds,
    reason,
    note: text || null,
    snooze_until: null,
    snooze_until_permit: false,
  });
  if (!undo) return { error: "Enregistrement impossible : réessayez." };

  const [{ data: drafts }, shelved] = await Promise.all([
    supabase.from("offer_drafts").select("id, status").eq("project_id", projectId).in("status", ["brouillon", "pret"]),
    shelveContact(supabase, projectId),
  ]);
  undo.shelvedContact = shelved;
  if (drafts && drafts.length > 0) {
    const { data: ignored } = await supabase
      .from("offer_drafts")
      .update({ status: "ignore" })
      .in("id", drafts.map((d) => d.id))
      .in("status", ["brouillon", "pret"])
      .select("id");
    const done = new Set((ignored ?? []).map((d) => d.id));
    undo.drafts = drafts.filter((d) => done.has(d.id)).map((d) => ({ id: d.id, status: d.status as "brouillon" | "pret" }));
  }
  if (undo.drafts.length > 0 || undo.shelvedContact) await saveUndo(supabase, undo);

  revalidateTriage(projectId);
  return { undo, message: notice ?? (reason === "autre" ? "Écarté." : `Écarté : ${REASON_LABELS[reason]}.`) };
}

/** « Plus tard » : à une date (de demain à +180 jours) ou, pour Vaud, quand le permis sera délivré. */
export async function snoozeProject(projectId: string, { until, permit }: { until?: string; permit?: boolean }): Promise<TriageResult> {
  const { supabase, user } = await requireUser();
  if (!UUID_RE.test(projectId)) return { error: "Projet introuvable." };
  const today = todayZurich();
  const day = permit === true ? null : String(until ?? "");
  if (day !== null && (!isIsoDay(day) || day < addDays(today, 1) || day > addDays(today, MAX_SNOOZE_DAYS))) {
    return { error: `Choisissez une date entre demain et dans ${MAX_SNOOZE_DAYS} jours.` };
  }

  const [project, row, companyIds] = await Promise.all([
    readProject(supabase, projectId),
    readDecision(supabase, projectId),
    matchedCompanies(supabase, projectId),
  ]);
  if (!project) return { error: "Projet introuvable." };
  // Seul Vaud publie la décision de permis que l'application suit (CAMAC).
  if (permit === true && project.source !== "vd_camac") return { error: "Le report au permis délivré n'existe que pour Vaud." };
  const notice = await concurrentNotice(supabase, row, user.id);
  const undo = await writeDecision(supabase, projectId, user.id, row, {
    decision: "plus_tard",
    company_ids: companyIds,
    reason: null,
    note: null,
    snooze_until: day,
    snooze_until_permit: permit === true,
  });
  if (!undo) return { error: "Enregistrement impossible : réessayez." };
  // Un message commun encore ouvert est mis de côté, comme en écartant : sinon le projet ne reviendrait jamais dans le tri.
  undo.shelvedContact = await shelveContact(supabase, projectId);
  if (undo.shelvedContact) await saveUndo(supabase, undo);

  revalidateTriage(projectId);
  return { undo, message: notice ?? (day ? `Plus tard\u00a0: le ${longDay(day, today)}.` : "Plus tard\u00a0: au permis délivré.") };
}

/**
 * Rejoue une annulation, seulement si la décision en base est encore celle qu'elle défait : décision d'avant remise (avec
 * son annulation) ou retirée, brouillons et message commun rendus à leur statut d'avant, message créé par « On y va »
 * supprimé s'il n'est pas parti (en préparation, prêt ou en échec) ou mis de côté s'il attendait au courrier à poster.
 */
async function replayUndo(supabase: Client, undo: TriageUndo): Promise<{ error?: string; message?: string }> {
  // L'objet revient du navigateur (ou de la base) : chaque champ est contrôlé avant d'être réécrit.
  const projectId = String(undo?.projectId ?? "");
  if (!UUID_RE.test(projectId)) return { error: "Décision introuvable." };
  const steps = readUndoSteps(undo, projectId);
  if (!steps) return { error: "Annulation impossible." };
  const { drafts, createdContactId, shelvedContact: shelved } = steps;

  // La décision d'avant (visa compris) et son annulation sont celles que le serveur a enregistrées avec la décision
  // (writeDecision, saveUndo) : celles du navigateur ne servent qu'à la désigner. Un visa ne s'écrit donc que tel que
  // decide_liasse l'a écrit. Sans annulation enregistrée à writtenAt, la décision rendue sort de tout visa.
  const { data: ligne, error: readError } = await supabase
    .from("project_triage")
    .select("undo")
    .eq("project_id", projectId)
    .eq("decided_at", steps.writtenAt)
    .maybeSingle();
  if (readError) return { error: "Annulation impossible : réessayez." };
  const saved = ligne ? readUndoSteps(ligne.undo, projectId) : null;
  const fromServer = saved && Date.parse(saved.writtenAt) === Date.parse(steps.writtenAt) ? saved : null;
  const previous = fromServer ? fromServer.previous : steps.previous && { ...steps.previous, liasse: null, liasse_regle: null };
  const savedPreviousUndo = fromServer ? (ligne!.undo as { previousUndo?: unknown } | null)?.previousUndo : null;

  const restored = await restoreDecision(supabase, {
    ...steps,
    previous,
    previousUndo: previousUndoOf(savedPreviousUndo, projectId, previous),
  });
  if (!restored.ok) return { error: "Annulation impossible : réessayez." };
  if (!restored.changed) {
    // Un autre membre a décidé depuis (ou l'annulation a déjà eu lieu) : sa décision et ses effets restent.
    revalidateTriage(projectId);
    return { error: RETRIED };
  }
  for (const status of ["brouillon", "pret"] as const) {
    const ids = drafts.filter((d) => d.status === status).map((d) => d.id);
    if (ids.length > 0) {
      await supabase.from("offer_drafts").update({ status }).in("id", ids).eq("project_id", projectId).eq("status", "ignore");
    }
  }
  if (createdContactId) {
    // Une rédaction en cours s'arrête d'elle-même : elle ne trouve plus la ligne à compléter.
    await supabase.from("project_contacts").delete().eq("id", createdContactId).eq("project_id", projectId).in("status", UNSENT_CONTACT);
    await supabase.from("project_contacts").update({ status: "ignore" }).eq("id", createdContactId).eq("project_id", projectId).eq("status", "a_imprimer");
  }
  if (shelved) {
    // Une rédaction interrompue par l'écartement ne reprend pas seule : le message revient en échec, avec « Réessayer ».
    const back = shelved.status === "preparation" ? { status: "erreur", error: "Rédaction interrompue : réessayez." } : { status: shelved.status };
    await supabase.from("project_contacts").update(back).eq("id", shelved.id).eq("project_id", projectId).eq("status", "ignore");
  }

  revalidateTriage(projectId);
  return { message: "Décision annulée." };
}

/** Annule la dernière décision (barre « Annuler », touche Z, ou fiche du projet juste après la décision). */
export async function undoDecision(undo: TriageUndo): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  return replayUndo(supabase, undo);
}

/**
 * « Annuler la décision » depuis la fiche, sans annulation en mémoire (page rechargée, décision prise dans le tri) : rejoue
 * celle enregistrée avec la décision. Une décision sans annulation valable (ligne d'avant la colonne undo) est défaite au
 * plus près, à partir de la base (message encore ouvert mis de côté, brouillons écartés depuis la décision rendus).
 */
export async function undoSavedDecision(projectId: string): Promise<{ error?: string; message?: string }> {
  const { supabase } = await requireUser();
  if (!UUID_RE.test(String(projectId))) return { error: "Décision introuvable." };
  const row = await readDecision(supabase, projectId);
  if (!row) {
    revalidateTriage(projectId);
    return { message: "Décision annulée." };
  }
  const saved = readUndoSteps(row.undo, projectId);
  if (saved && Date.parse(saved.writtenAt) === Date.parse(row.decided_at)) {
    return replayUndo(supabase, row.undo as unknown as TriageUndo);
  }

  const { data: removed, error } = await supabase
    .from("project_triage")
    .delete()
    .eq("project_id", projectId)
    .eq("decided_at", row.decided_at)
    .select("project_id");
  if (error) return { error: "Annulation impossible : réessayez." };
  if (!removed?.length) {
    revalidateTriage(projectId);
    return { error: RETRIED };
  }
  if (row.decision === "garder") {
    await supabase.from("project_contacts").update({ status: "ignore" }).eq("project_id", projectId).in("status", OPEN_CONTACT);
  } else if (row.decision === "ecarter") {
    // La plus ancienne des deux heures : decided_at vient du serveur de l'application, updated_at de la base.
    const since = new Date(Math.min(Date.parse(row.decided_at), Date.parse(row.updated_at))).toISOString();
    await supabase.from("offer_drafts").update({ status: "brouillon" }).eq("project_id", projectId).eq("status", "ignore").gte("updated_at", since);
  }
  revalidateTriage(projectId);
  return { message: "Décision annulée." };
}

// Pages qui comptent les chantiers du Tri : la pile et ses liasses, la pastille, le registre de Projets, les choses à faire.
function revalidateLiasses() {
  for (const path of ["/tri", "/", "/projets", "/a-valider", "/agenda", "/chantiers"]) revalidatePath(path);
}

/**
 * Visa d'une liasse (« Écarter les 2 », « Plus tard pour les 76 ») : une écriture atomique (decide_liasse) des chantiers
 * donnés qui sont encore dans cette liasse ; ceux décidés ou sortis de la liasse entre-temps sont laissés tels quels et
 * comptés dans le message. liasse : le visa, à passer à undoLiasse ; absent si rien n'a été visé.
 */
export async function decideLiasse(
  regle: "autre_metier" | "sans_contact",
  projectIds: string[],
): Promise<{ error?: string; message?: string; liasse?: string; n?: number }> {
  const { supabase } = await requireUser();
  if (typeof regle !== "string" || !LIASSES_A_VISER.includes(regle)) return { error: "Cette liasse n'a pas de réponse proposée." };
  const ids = Array.isArray(projectIds) ? projectIds.map((id) => String(id).toLowerCase()) : [];
  if (ids.length === 0 || ids.length > MAX_LIASSE || ids.some((id) => !UUID_RE.test(id)) || new Set(ids).size !== ids.length) {
    return { error: "Liasse introuvable." };
  }

  const { data, error } = await supabase.rpc("decide_liasse", { p_regle: regle, p_project_ids: ids, p_today: todayZurich() });
  if (error || !data || typeof data !== "object" || Array.isArray(data)) return { error: "Enregistrement impossible : réessayez." };
  const result = data as { liasse?: unknown; n?: unknown; ignores?: unknown };
  const n = Number(result.n) || 0;
  const liasse = typeof result.liasse === "string" ? result.liasse : undefined;

  revalidateLiasses();
  return { message: messageVisa(regle, n, Number(result.ignores) || 0), liasse, n };
}

/**
 * « Annuler » d'un visa (barre du Tri, registre de Projets) : undo_liasse retire les décisions du visa encore intactes ;
 * celles retriées ou annulées un par un depuis restent, et le message les compte. Le visa reste, marqué annulé.
 */
export async function undoLiasse(liasse: string): Promise<{ error?: string; message?: string; n?: number }> {
  const { supabase } = await requireUser();
  if (typeof liasse !== "string" || !UUID_RE.test(liasse)) return { error: "Liasse introuvable." };

  const { data, error } = await supabase.rpc("undo_liasse", { p_liasse: liasse });
  if (error) return { error: error.code === "P0002" ? "Liasse introuvable." : "Annulation impossible : réessayez." };
  const result = (data ?? {}) as { n?: unknown; deja?: unknown };
  const n = Number(result.n) || 0;

  revalidateLiasses();
  return { message: messageAnnulation(n, Number(result.deja) || 0), n };
}
