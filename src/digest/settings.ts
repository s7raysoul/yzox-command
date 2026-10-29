import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { isEmail, UUID_RE } from "@/lib/validation";

// Réglages du récapitulatif du matin : ligne unique de app_settings, lue et écrite seulement avec le client admin.

type Admin = SupabaseClient<Database>;

export const MAX_DIGEST_RECIPIENTS = 20;

export type DigestSettings = {
  digest_enabled: boolean;
  digest_recipients: string[];
  digest_sender_company_id: string | null;
  digest_last_sent_at: string | null;
};

const EMPTY: DigestSettings = { digest_enabled: false, digest_recipients: [], digest_sender_company_id: null, digest_last_sent_at: null };

/** Réglages actuels (valeurs par défaut si la ligne unique manque). */
export async function getAppSettings(admin: Admin): Promise<DigestSettings> {
  const { data, error } = await admin
    .from("app_settings")
    .select("digest_enabled, digest_recipients, digest_sender_company_id, digest_last_sent_at")
    .eq("id", true)
    .maybeSingle();
  if (error) throw new Error(`Lecture des réglages impossible : ${error.message}`);
  return data ?? EMPTY;
}

/** Enregistre les réglages saisis (sans toucher au jeton de l'agenda ni à la date du dernier envoi). */
export async function saveDigestSettings(
  admin: Admin,
  values: Pick<DigestSettings, "digest_enabled" | "digest_recipients" | "digest_sender_company_id">,
) {
  const { error } = await admin.from("app_settings").upsert({ id: true, ...values }, { onConflict: "id" });
  if (error) throw new Error(`Enregistrement des réglages impossible : ${error.message}`);
}

/** Destinataires saisis (un par ligne, ou séparés par des virgules) : en minuscules, sans doublon. */
export function parseRecipients(input: string) {
  return [...new Set(input.split(/[\s,;]+/).map((v) => v.trim().toLowerCase()).filter(Boolean))];
}

/**
 * Contrôle du formulaire de la page Paramètres. `withMail` : entreprises dont l'envoi d'e-mails est configuré.
 * Activer le récapitulatif demande au moins un destinataire et une boîte d'envoi.
 */
export function checkDigestSettings(
  input: { enabled: boolean; recipients: string; senderId: string },
  withMail: Set<string>,
): { error: string } | { values: Pick<DigestSettings, "digest_enabled" | "digest_recipients" | "digest_sender_company_id"> } {
  const recipients = parseRecipients(input.recipients);
  const senderId = input.senderId.trim() || null;

  const invalid = recipients.find((r) => r.length > 254 || !isEmail(r));
  if (invalid) return { error: `Adresse e-mail invalide : ${invalid.slice(0, 80)}` };
  if (recipients.length > MAX_DIGEST_RECIPIENTS) return { error: `${MAX_DIGEST_RECIPIENTS} destinataires au maximum.` };
  if (senderId && (!UUID_RE.test(senderId) || !withMail.has(senderId))) {
    return { error: "Choisissez une entreprise dont l'envoi d'e-mails est configuré." };
  }
  if (input.enabled && recipients.length === 0) return { error: "Indiquez au moins un destinataire pour activer le récapitulatif." };
  if (input.enabled && !senderId) return { error: "Choisissez la boîte d'envoi pour activer le récapitulatif." };
  return { values: { digest_enabled: input.enabled, digest_recipients: recipients, digest_sender_company_id: senderId } };
}
