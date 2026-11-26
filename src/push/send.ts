import type { SupabaseClient } from "@supabase/supabase-js";
import webpush, { WebPushError } from "web-push";
import { NOM_APPLICATION } from "@/brand/nom";
import type { Database } from "@/lib/database.types";
import {
  DEPUIS_LA_COLLECTE_DU_MATIN,
  depuisLaCollecteDe,
  lireNombresDeLaPastille,
  lireNombresDuMatin,
  pastilleDuJour,
  phraseCollecteDuMatin,
  phraseNouveautes,
  type Depuis,
  type NombresDuMatin,
} from "@/today/nombres-du-matin";
import { computeDayPlan } from "@/today/plan";
import { alertLabels } from "@/today/rules";
import type { DayPlan } from "@/today/types";
import { pourLeJournal } from "@/lib/journal";
import { phraseSourcesIncompletes, sourcesEnTriAilleursDe, sourcesIncompletesDe, type CollecteDuLot } from "@/jobs/sources-incompletes";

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
  return site?.startsWith("https://") ? site : `mailto:alertes@${NOM_APPLICATION.toLowerCase()}.invalid`;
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
    // Jamais le titre : il peut nommer un client (« Devis accepté : M. … »).
    console.error(`Alerte (${message.tag ?? "équipe"}) non envoyée`, pourLeJournal(e));
    return null;
  }
}

// Une tâche de fond est arrêtée par l'hébergeur à 15 minutes sans changer de statut : une collecte lancée depuis plus
// longtemps et toujours « en cours » est perdue, elle ne retient plus l'alerte de son lot.
export const COLLECT_LOST_MS = 16 * 60_000;

// Titre d'une alerte : au-delà, le système le coupe lui-même, souvent au milieu d'un mot.
const ALERT_TITLE_MAX = 60;

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

const pluriel = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;

/**
 * Alerte des nouveautés (lot 13) : « 37 nouveaux avis ce matin, dont 12 notés 4 ou 5. » (collecte du matin) ou « 3 nouveaux
 * avis depuis la collecte de 15 h, dont 1 noté 4 ou 5. » (collecte lancée à la main) en titre ; dans la phrase, les appels
 * d'offres notés 4 ou 5 qui finissent dans 7 jours sans décision, puis les deux premières choses à faire du plan (l'ancien
 * Tri n'en fait plus partie : les nouveautés le remplacent) ; ouverte sur l'accueil ; sur l'icône, `badge` : la pastille du jour (pastilleDuJour,
 * depuis minuit, le même nombre que la mise en page). null : aucun nouvel avis, pas d'alerte de nouveautés. `incompletes` : les
 * sources du lot qui n'ont pas fini (sourcesIncompletesDe) ; la phrase vient en tête : « La collecte de Vaud n'a pas fini : la
 * suite viendra à la prochaine collecte. » Une source dont seules des communes manquent n'en fait pas partie : l'alerte n'en
 * dit rien (tous ses avis sont là), les Réglages et l'accueil disent « Collecte partielle ». `enTriAilleurs` : les sources dont
 * une autre collecte trie encore des avis (« Vaud : des avis sont encore en cours de tri par une autre collecte. »).
 */
export function alerteDuMatin(
  n: NombresDuMatin,
  plan: Pick<DayPlan, "gestures" | "counts">,
  depuis: Depuis = DEPUIS_LA_COLLECTE_DU_MATIN,
  badge?: number,
  incompletes: readonly string[] = [],
  enTriAilleurs: readonly string[] = [],
): PushMessage | null {
  const title = phraseNouveautes(n, depuis);
  if (!title) return null;
  const suite = alertLabels(plan.gestures, 0);
  const body = [
    phraseSourcesIncompletes(incompletes, enTriAilleurs),
    n.finProcheADecider > 0
      ? `${pluriel(n.finProcheADecider, "appel d'offres noté 4 ou 5 finit", "appels d'offres notés 4 ou 5 finissent")} dans 7 jours.`
      : null,
    suite.length > 0 ? `Aussi : ${suite.join(" et ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");
  return { title: clip(title, ALERT_TITLE_MAX), body, url: "/", tag: "plan", ...(badge !== undefined ? { badge } : {}) };
}

/**
 * La collecte de ce matin a échoué : l'alerte le dit (« Pas de collecte ce matin : elle a échoué. »), au lieu de se taire ou
 * d'annoncer les avis de la veille ; ouverte sur les Réglages, où elle se relance.
 */
export function alerteCollecteEnErreur(badge?: number): PushMessage {
  return {
    title: clip(phraseCollecteDuMatin("en_erreur")!, ALERT_TITLE_MAX),
    body: "Aucun nouvel avis n'a été cherché. Vous pouvez la relancer depuis les Réglages.",
    url: "/parametres#collecte-du-matin",
    tag: "plan",
    ...(badge !== undefined ? { badge } : {}),
  };
}

const champsDe = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Depuis quand l'alerte d'un lot compte : la collecte de ce matin pour le lot planifié (payload.matin), sinon le début du lot
 * lancé à la main (« depuis la collecte de 15 h ») : elle ne recompte jamais le matin.
 */
export function depuisDuLot(lot: { created_at: string; payload: unknown }): Depuis {
  return champsDe(lot.payload).matin === true ? DEPUIS_LA_COLLECTE_DU_MATIN : depuisLaCollecteDe(lot.created_at);
}

/**
 * Après la collecte du matin (une tâche par source) : la dernière collecte terminée du lot lit les nombres du matin (les mêmes
 * que l'écran et la pastille) ; s'il y a de nouveaux avis, elle les annonce à chaque abonné de l'équipe.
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

  // Les nombres d'abord, la marque « alertée » ensuite : une lecture manquée ne perd pas l'alerte. Le lot reste sans marque, le
  // rattrapage de 6 h 15 (alertMissedBatches) le reprend s'il a moins de 3 heures, et l'échec est écrit dans le résultat de
  // la tâche du lot (les Réglages le montrent). Toutes les entreprises, comme la pastille : aucun avis n'est écarté par un seuil
  // de pertinence. Depuis : la collecte de ce matin (lot planifié, comptée seulement si elle est faite), ou le début de ce lot.
  const { data: lot, error: lotError } = await admin.from("jobs").select("created_at, payload").eq("id", dailyJobId).maybeSingle();
  if (lotError) throw new Error(lotError.message);
  if (!lot) return null;
  const depuis = depuisDuLot(lot);
  const matin = depuis.sorte === "collecte_du_matin";
  let nombres: NombresDuMatin;
  let plan: DayPlan | null = null;
  let badge: number | undefined;
  let incompletes: string[] = [];
  let enTriAilleurs: string[] = [];
  try {
    nombres = await lireNombresDuMatin(admin, null, depuis);
    // Lot du matin : la marque « alertée » seulement pour une collecte faite ou en erreur (l'alerte dit alors quelque chose
    // de vrai). Pas encore partie ou encore en cours : pas de marque, le rattrapage le reprendra. État inconnu : jamais traité
    // comme « faite » ; ni alerte ni marque, et c'est écrit dans le résultat du lot (les Réglages le montrent).
    if (matin && nombres.collecte !== "faite" && nombres.collecte !== "en_erreur") {
      if (nombres.collecte === null) await noterEchecAlerte(admin, dailyJobId, new Error(ETAT_INCONNU));
      return null;
    }
    const enErreur = matin && nombres.collecte === "en_erreur";
    if (nombres.nouveauxDuMatin > 0 || enErreur) {
      const [p, pastille] = await Promise.all([computeDayPlan(admin), lireNombresDeLaPastille(admin)]);
      plan = p;
      badge = pastilleDuJour(p.counts, pastille);
      ({ incompletes, enTriAilleurs } = await sourcesIncompletesDuLot(admin, dailyJobId));
    }
  } catch (e) {
    await noterEchecAlerte(admin, dailyJobId, e as Error);
    throw e;
  }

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
  if (matin && nombres.collecte === "en_erreur") {
    const targets = await teamTargets(admin);
    return { count: 0, collecte: "en_erreur", ...(await sendPush(admin, targets, alerteCollecteEnErreur(badge))) };
  }
  if (!plan || nombres.nouveauxDuMatin === 0) return { count: 0 };

  const message = alerteDuMatin(nombres, plan, depuis, badge, incompletes, enTriAilleurs);
  if (!message) return { count: 0 };
  const targets = await teamTargets(admin);
  const result = await sendPush(admin, targets, message);
  return {
    count: nombres.nouveauxDuMatin,
    forts: nombres.nouveauxDuMatinForts,
    badge: message.badge,
    ...(incompletes.length > 0 ? { incompletes } : {}),
    ...result,
  };
}

/**
 * Les sources du lot qui n'ont pas fini (collectes en échec ou partielles), pour la phrase de l'alerte : une lecture légère des
 * collectes du lot. Illisible : aucune source nommée (l'alerte part quand même, l'erreur est écrite dans le journal du serveur).
 */
async function sourcesIncompletesDuLot(admin: Admin, dailyJobId: string): Promise<{ incompletes: string[]; enTriAilleurs: string[] }> {
  try {
    const { data, error } = await admin.from("jobs").select("payload, status, result").eq("type", "collect").eq("payload->>daily", dailyJobId);
    if (error) throw error;
    const collectes = (data ?? []) as CollecteDuLot[];
    // enTriAilleurs : les sources dont une autre collecte trie encore des avis (leur phrase à elles).
    return { incompletes: sourcesIncompletesDe(collectes), enTriAilleurs: sourcesEnTriAilleursDe(collectes) };
  } catch (e) {
    console.error("Alerte du matin : collectes du lot illisibles", pourLeJournal(e));
    return { incompletes: [], enTriAilleurs: [] };
  }
}

/**
 * Trace d'une alerte du matin qui n'a pas pu partir (lecture des nombres manquée) : écrite dans le résultat de la tâche du lot
 * (alerte_en_echec, alerte_en_echec_le), lue par les Réglages ; le rattrapage la reprend tant que le lot n'est pas marqué.
 */
async function noterEchecAlerte(admin: Admin, dailyJobId: string, e: Error) {
  try {
    const { data } = await admin.from("jobs").select("result").eq("id", dailyJobId).maybeSingle();
    const avant = data?.result && typeof data.result === "object" && !Array.isArray(data.result) ? data.result : {};
    await admin
      .from("jobs")
      .update({ result: { ...avant, alerte_en_echec: e.message, alerte_en_echec_le: new Date().toISOString() } })
      .eq("id", dailyJobId);
  } catch (trace) {
    console.error("Alerte du matin : échec non noté :", (trace as Error).message);
  }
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
  await noterLotsSansAlerte(admin, now);
  return results;
}

/** La trace d'une alerte retenue parce que la base a rendu un état de la collecte que ce code ne connaît pas. */
export const ETAT_INCONNU = "état de la collecte inconnu : l'alerte attend";

/** Ce que les Réglages disent d'un lot plus ancien que le rattrapage, resté sans alerte. */
export const ALERTE_PERDUE = "la collecte s'est arrêtée en route ou l'alerte n'a pas pu partir, et elle est trop ancienne pour être reprise";

/**
 * Les lots trop anciens pour le rattrapage (plus de 3 heures, moins de 24) restés sans alerte : souvent une collecte lancée à la
 * main l'après-midi dont la dernière collecte a été arrêtée en route. Leur alerte ne part plus (elle serait périmée), mais
 * l'échec ne reste pas invisible : il est écrit dans le résultat du lot (alerte_en_echec), que les Réglages montrent. Un lot
 * qui a déjà sa trace la garde.
 */
async function noterLotsSansAlerte(admin: Admin, now: number) {
  const { data: anciens, error } = await admin
    .from("jobs")
    .select("id, result")
    .eq("type", "daily")
    .is("alerted_at", null)
    .lte("created_at", new Date(now - 3 * 3600_000).toISOString())
    .gt("created_at", new Date(now - 24 * 3600_000).toISOString());
  if (error) {
    console.error("Rattrapage des alertes : lots anciens illisibles :", error.message);
    return;
  }
  for (const lot of anciens ?? []) {
    if (typeof champsDe(lot.result).alerte_en_echec === "string") continue;
    await noterEchecAlerte(admin, lot.id, new Error(ALERTE_PERDUE));
  }
}
