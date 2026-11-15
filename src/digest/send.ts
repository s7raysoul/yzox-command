import type { SupabaseClient } from "@supabase/supabase-js";
import { collecteDuMatinPourLeRecap } from "@/jobs/collecte-du-matin";
import type { Database } from "@/lib/database.types";
import { companiesWithMail, sendCompanyEmail } from "@/mail/send";
import { buildDigest } from "./build";
import { getAppSettings } from "./settings";

// Envoi du récapitulatif du matin : e-mail interne à l'équipe, seul envoi automatique de l'application.

type Admin = SupabaseClient<Database>;

const DAY_MS = 86_400_000;
// Après une longue pause (récapitulatif désactivé), on ne remonte pas plus loin qu'une semaine.
const MAX_LOOKBACK_MS = 7 * DAY_MS;

/** Adresse du site pour les liens : APP_URL en production, le serveur local en développement. */
function appUrl() {
  const url = process.env.APP_URL?.replace(/\/+$/, "");
  if (url) return url;
  return process.env.NODE_ENV === "production" ? "" : "http://localhost:3000";
}

/**
 * Tâche « digest ». Chaque matin : rien si le récapitulatif est désactivé ou s'il n'y a rien à signaler. Collecte du matin
 * arrêtée (la tâche de 5 h n'a rien cherché) : il le dit au lieu d'annoncer « aucun nouveau projet », et ne part pas s'il
 * n'a aucun rappel à donner.
 * Envoi de test (`test`) : toujours envoyé, sur les dernières 24 heures, sans changer la date du dernier envoi.
 */
export async function runDigest(admin: Admin, { test = false }: { test?: boolean } = {}) {
  const startedAt = new Date();
  const settings = await getAppSettings(admin);
  if (!test && !settings.digest_enabled) return { skipped: "désactivé" };

  const recipients = settings.digest_recipients;
  const sender = settings.digest_sender_company_id;
  if (recipients.length === 0) throw new Error("Aucun destinataire pour le récapitulatif : indiquez-les dans les Réglages.");
  if (!sender) throw new Error("Aucune boîte d'envoi choisie pour le récapitulatif : choisissez-la dans les Réglages.");
  if (!(await companiesWithMail()).has(sender)) {
    throw new Error("La boîte d'envoi du récapitulatif n'est plus configurée : vérifiez l'envoi d'e-mails de l'entreprise choisie.");
  }

  const last = settings.digest_last_sent_at ? new Date(settings.digest_last_sent_at).getTime() : null;
  const since = new Date(
    test || last === null ? startedAt.getTime() - DAY_MS : Math.max(last, startedAt.getTime() - MAX_LOOKBACK_MS),
  );
  // Ce que la tâche du matin a fait depuis le récapitulatif précédent (pas la position actuelle de l'interrupteur) ; dans
  // le doute, collectée : le récapitulatif reste celui d'avant, et son résultat garde la trace de ce qui n'a pas été lu.
  const { arretee: collecteArretee, trace } = await collecteDuMatinPourLeRecap(admin, since);
  const suivi = { ...(collecteArretee ? { collecteArretee } : {}), ...(trace ? { reglage: trace } : {}) };
  const digest = await buildDigest(admin, { since, appUrl: appUrl(), now: startedAt, collecteArretee });
  if (digest.isEmpty && !test) return { skipped: "rien à signaler", counts: digest.counts, ...suivi };

  await sendCompanyEmail(sender, {
    to: recipients.join(", "),
    subject: `${test ? "[Test] " : ""}${digest.subject}`,
    text: digest.text,
    html: digest.html,
  });

  if (!test) {
    // Heure de préparation (pas de l'envoi) : rien ne tombe entre deux récapitulatifs.
    const { error } = await admin.from("app_settings").update({ digest_last_sent_at: startedAt.toISOString() }).eq("id", true);
    if (error) throw new Error(`Récapitulatif envoyé, mais la date d'envoi n'a pas été enregistrée : ${error.message}`);
  }
  return { sent: recipients.length, test, counts: digest.counts, ...suivi };
}
