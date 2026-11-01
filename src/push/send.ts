import type { SupabaseClient } from "@supabase/supabase-js";
import webpush, { WebPushError } from "web-push";
import { newRelevantMatches } from "@/digest/build";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { DUE_DAYS } from "@/triage/config";

// Alertes (Web Push) : envoi côté serveur avec le client admin. Sans clés VAPID, rien n'est envoyé ni affiché.

type Admin = SupabaseClient<Database>;

/** badge : nombre posé sur l'icône de l'application par le service worker (navigateurs qui le permettent). */
export type PushMessage = { title: string; body: string; url: string; tag?: string; badge?: number };
export type PushTarget = { id: string; endpoint: string; p256dh: string; auth: string };

/** Les deux clés VAPID sont nécessaires : la publique pour l'abonnement du navigateur, la privée pour signer les envois. */
export function pushConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

/** Contact exigé par les services d'envoi : VAPID_SUBJECT, sinon l'adresse du site en https, sinon une adresse neutre. */
function vapidSubject() {
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (subject) return /^(mailto:|https:)/.test(subject) ? subject : `mailto:${subject}`;
  const site = process.env.APP_URL?.trim().replace(/\/+$/, "");
  return site?.startsWith("https://") ? site : "mailto:alertes@yzox-command.invalid";
}

/**
 * Envoie un message à chaque abonnement. Un abonnement expiré (404 ou 410 du service d'envoi) est supprimé ;
 * les autres échecs sont seulement comptés.
 */
export async function sendPush(admin: Admin, targets: PushTarget[], message: PushMessage, { ttl = 12 * 3600 } = {}) {
  const options = {
    vapidDetails: {
      subject: vapidSubject(),
      publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "",
      privateKey: process.env.VAPID_PRIVATE_KEY ?? "",
    },
    TTL: ttl,
    timeout: 10_000,
  };
  const payload = JSON.stringify(message);
  const expired: string[] = [];
  let sent = 0;
  let failed = 0;
  await Promise.all(
    targets.map(async (t) => {
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, options);
        sent++;
      } catch (e) {
        if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) expired.push(t.id);
        else failed++;
      }
    }),
  );
  if (expired.length > 0) await admin.from("push_subscriptions").delete().in("id", expired);
  return { sent, failed, removed: expired.length };
}

/** Abonnements des comptes qui font encore partie de l'équipe (ceux qui ont un profil). */
async function teamTargets(admin: Admin): Promise<PushTarget[]> {
  const [{ data: subscriptions, error: subError }, { data: profiles, error: profileError }] = await Promise.all([
    admin.from("push_subscriptions").select("id, endpoint, p256dh, auth, user_id"),
    admin.from("profiles").select("id"),
  ]);
  if (subError || profileError) throw new Error((subError ?? profileError)!.message);
  const team = new Set((profiles ?? []).map((p) => p.id));
  return (subscriptions ?? []).filter((s) => team.has(s.user_id));
}

/**
 * Alerte à toute l'équipe (devis accepté, question d'un client…). Sans clés VAPID, rien n'est envoyé ; un échec est
 * seulement journalisé : l'alerte accompagne une action du client qui ne doit jamais échouer à cause d'elle.
 */
export async function alertTeam(admin: Admin, message: PushMessage) {
  if (!pushConfigured()) return null;
  try {
    const targets = await teamTargets(admin);
    return targets.length ? await sendPush(admin, targets, message) : null;
  } catch (e) {
    console.error(`Alerte « ${message.title} » non envoyée`, e);
    return null;
  }
}

// Une tâche de fond est arrêtée par l'hébergeur à 15 minutes sans changer de statut : une collecte lancée depuis plus
// longtemps et toujours « en cours » est perdue, elle ne retient plus l'alerte de son lot.
const COLLECT_LOST_MS = 16 * 60_000;

/** File du tri du jour (comme la pastille du menu), dont les chantiers qui ferment dans les 7 jours et ceux déjà joignables. */
export type TriageCounts = { toTriage: number; closingSoon: number; reachable: number };

// Joignable tout de suite : un destinataire est connu (e-mail, téléphone, adresse complète de l'architecte ou du requérant),
// le message peut partir sans chercher de contact.
const REACHABLE = "has_email.is.true,has_phone.is.true,has_architect_address.is.true,has_applicant_address.is.true";

/** Lu dans la vue triage_candidates, avec le client admin (alerte) ou celui de l'utilisateur (phrase de l'accueil). */
export async function triageCounts(client: Admin, today = todayZurich()): Promise<TriageCounts> {
  const due = () => client.from("triage_candidates").select("project_id", { count: "exact", head: true }).eq("due_today", true);
  const [all, closing, reachable] = await Promise.all([
    due(),
    due().gte("window_end", today).lte("window_end", addDays(today, DUE_DAYS)),
    due().or(REACHABLE),
  ]);
  const error = all.error ?? closing.error ?? reachable.error;
  if (error) throw new Error(`Lecture de la file du tri impossible : ${error.message}`);
  return { toTriage: all.count ?? 0, closingSoon: closing.count ?? 0, reachable: reachable.count ?? 0 };
}

/** Alerte du matin : la file du tri en un titre et une phrase, ouverte sur /tri, avec la pastille de l'icône (sans envoi). */
export function triageAlert({ toTriage, closingSoon, reachable }: TriageCounts): PushMessage {
  const one = toTriage === 1;
  const parts = one
    ? // Un seul chantier : « Dont 1 qui ferme » sonnerait faux.
      [closingSoon > 0 && "il ferme cette semaine", reachable > 0 && "il est joignable tout de suite"]
    : [
        closingSoon > 0 && `${closingSoon} qui ${closingSoon > 1 ? "ferment" : "ferme"} cette semaine`,
        reachable > 0 && `${reachable} ${reachable > 1 ? "joignables" : "joignable"} tout de suite`,
      ];
  const said = parts.filter(Boolean).join(" et ");
  const body = !said ? "Un geste par chantier : on y va, écarter ou plus tard." : one ? `${said.charAt(0).toUpperCase()}${said.slice(1)}.` : `Dont ${said}.`;
  return { title: one ? "1 chantier à trier" : `${toTriage} chantiers à trier`, body, url: "/tri", tag: "tri", badge: toTriage };
}

/**
 * Après la collecte du matin (une tâche par source) : la dernière collecte terminée du lot vérifie qu'elle a trouvé de
 * nouveaux projets pertinents depuis le lancement, puis annonce à chaque abonné de l'équipe la file du tri du jour.
 */
export async function alertNewProjects(admin: Admin, dailyJobId: string) {
  if (!pushConfigured()) return null;

  const { count, error } = await admin
    .from("jobs")
    .select("id", { count: "exact", head: true })
    .eq("type", "collect")
    .eq("payload->>daily", dailyJobId)
    .in("status", ["queued", "running"])
    .gt("created_at", new Date(Date.now() - COLLECT_LOST_MS).toISOString());
  if (error) throw new Error(error.message);
  if (count) return null;

  // Une seule alerte par lot, même si deux collectes finissent en même temps.
  const { data: claimed, error: claimError } = await admin
    .from("jobs")
    .update({ alerted_at: new Date().toISOString() })
    .eq("id", dailyJobId)
    .is("alerted_at", null)
    .select("created_at")
    .maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) return null;

  const matches = await newRelevantMatches(admin, new Date(claimed.created_at));
  const n = new Set([...matches.values()].flat().map((m) => m.project_id)).size;
  if (n === 0) return { count: 0 };

  // Les nouveaux projets entrent dans le tri du jour : l'alerte annonce toute la file, comme la pastille du menu.
  const counts = await triageCounts(admin);
  if (counts.toTriage === 0) return { count: n, toTriage: 0 };
  const targets = await teamTargets(admin);
  const result = await sendPush(admin, targets, triageAlert(counts));
  return { count: n, toTriage: counts.toTriage, ...result };
}

/**
 * Rattrapage : un lot dont la dernière collecte a été arrêtée en route n'a envoyé aucune alerte (les autres l'attendaient).
 * Les lots des 3 dernières heures, sans alerte et dont toutes les collectes sont terminées ou perdues, alertent maintenant.
 */
export async function alertMissedBatches(admin: Admin) {
  if (!pushConfigured()) return null;
  const now = Date.now();
  const { data: batches, error } = await admin
    .from("jobs")
    .select("id")
    .eq("type", "daily")
    .is("alerted_at", null)
    .lt("created_at", new Date(now - COLLECT_LOST_MS).toISOString())
    .gt("created_at", new Date(now - 3 * 3600_000).toISOString());
  if (error) throw new Error(error.message);
  const results = [];
  for (const batch of batches ?? []) results.push(await alertNewProjects(admin, batch.id));
  return results;
}
