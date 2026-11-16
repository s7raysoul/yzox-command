import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { companiesWithMail, sendCompanyEmail } from "@/mail/send";
import { buildDigest, depuisDuRecap } from "./build";
import { etatConnu, type EtatCollecte } from "@/today/nombres-du-matin";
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
 * Tâche « digest ». Chaque matin : rien si le récapitulatif est désactivé ou s'il n'y a rien à signaler. Les nouveaux avis
 * comptent depuis le récapitulatif précédent (depuisDuRecap) : aucun oublié (collecte à la main de la veille comprise), aucun
 * annoncé deux fois, même après plusieurs jours sans récapitulatif (au plus une semaine). L'état de la collecte de ce matin
 * vient de la base (collecte_du_matin) : arrêtée, il le dit et ne part pas s'il n'a rien d'autre ; en erreur ou pas encore
 * faite, il le dit et part.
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
  const plafond = startedAt.getTime() - MAX_LOOKBACK_MS;
  const since = new Date(test || last === null ? startedAt.getTime() - DAY_MS : Math.max(last, plafond));
  // Le plafond s'applique (récapitulatif précédent plus vieux qu'une semaine) : le texte dit « depuis 7 jours ».
  const plafonne = !test && last !== null && last < plafond;
  const depuis = await lireDepuisDuRecap(admin, since, { sansPrecedent: test || last === null, plafonne });
  const digest = await buildDigest(admin, { appUrl: appUrl(), now: startedAt, depuis });
  const suivi = { depuis: depuis.instant, libelle: depuis.libelle, collecte: digest.collecte };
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

/**
 * Le « depuis » du récapitulatif : le récapitulatif précédent, dit « ce matin » quand il ne compte que la collecte de ce matin
 * (collecte_du_matin et chantiers_chiffres de la base, sans lire la table des tâches). Une lecture manquée lève : le récapitulatif
 * passe en erreur (les Réglages le disent) plutôt que d'annoncer de faux nombres.
 */
async function lireDepuisDuRecap(admin: Admin, since: Date, { sansPrecedent, plafonne }: { sansPrecedent: boolean; plafonne: boolean }) {
  const { data: etat, error } = await admin.rpc("collecte_du_matin");
  if (error) throw new Error(`Lecture de la collecte du matin impossible : ${error.message}`);
  const ligne = (Array.isArray(etat) ? etat[0] : etat) as { etat?: string; debut?: string | null } | undefined;
  // Un état inconnu n'est jamais « faite » (le récapitulatif dira « pas terminée »).
  const collecte: EtatCollecte | null = etatConnu(ligne?.etat) ? ligne!.etat : null;
  const debutDuMatin = ligne?.debut ?? null;
  // Seulement la base : les avis entrés depuis le récapitulatif précédent, moins ceux de la collecte de ce matin (depuis son
  // début, lot du matin ou collecte relancée à la main). Aucune lecture de la table des tâches.
  let avisAvant = 0;
  if (collecte === "faite" && debutDuMatin && new Date(debutDuMatin) >= since) {
    const [depuis, duMatin] = await Promise.all([
      admin.rpc("chantiers_chiffres", { p_depuis: since.toISOString() }),
      admin.rpc("chantiers_chiffres", {}),
    ]);
    if (depuis.error || duMatin.error) throw new Error(`Lecture des nombres impossible : ${(depuis.error ?? duMatin.error)!.message}`);
    const n = (c: unknown) => Number((c as { nouveaux_du_matin?: unknown } | null)?.nouveaux_du_matin) || 0;
    avisAvant = Math.max(0, n(depuis.data) - n(duMatin.data));
  }
  return depuisDuRecap({ since, collecte, debutDuMatin, avisAvant, sansPrecedent, plafonne });
}
