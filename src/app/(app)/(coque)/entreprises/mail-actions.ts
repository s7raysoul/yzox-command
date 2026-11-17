"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmail } from "@/lib/validation";
import { RETAPER_MOT_DE_PASSE, accesReglagesEnvoi, memeConnexion } from "@/mail/reglages-acces";
import { DEFAULT_SMTP, verifyCompanyMail } from "@/mail/send";

export type MailSettingsState = { error?: string; message?: string } | null;

export async function saveMailSettings(companyId: string, _prev: MailSettingsState, formData: FormData): Promise<MailSettingsState> {
  const { supabase, user } = await requireUser();
  // La clé de service passe outre les règles d'accès : l'entreprise est d'abord relue avec la session (accesReglagesEnvoi).
  const acces = await accesReglagesEnvoi(supabase, user.id, companyId);
  if (!acces.ok) return { error: acces.error };
  const admin = createAdminClient();

  const smtpUser = String(formData.get("smtp_user") ?? "").trim();
  const host = String(formData.get("smtp_host") ?? "").trim() || DEFAULT_SMTP.host;
  const port = Number(formData.get("smtp_port") || DEFAULT_SMTP.port);
  const password = String(formData.get("smtp_password") ?? "");
  const fromName = String(formData.get("from_name") ?? "").trim() || null;

  if (!isEmail(smtpUser)) return { error: "Indiquez l'adresse e-mail complète d'envoi." };
  if (!Number.isInteger(port) || port <= 0) return { error: "Port invalide." };

  const { data: existing, error: lecture } = await admin
    .from("company_mail_settings")
    .select("smtp_host, smtp_port, smtp_user")
    .eq("company_id", companyId)
    .maybeSingle();
  if (lecture) return { error: "Lecture impossible : réessayez." };
  if (!existing && !password) return { error: "Indiquez le mot de passe de la boîte e-mail." };
  // Le mot de passe gardé ne sert qu'avec la même connexion : sinon la vérification l'enverrait au nouveau serveur.
  if (existing && !password && !memeConnexion(existing, { smtp_host: host, smtp_port: port, smtp_user: smtpUser })) {
    return { error: RETAPER_MOT_DE_PASSE };
  }

  const row = {
    company_id: companyId,
    smtp_user: smtpUser,
    smtp_host: host,
    smtp_port: port,
    from_name: fromName,
    verified_at: null,
    // Mot de passe vide = on garde celui déjà enregistré (même serveur, même port, même identifiant : vérifié plus haut).
    ...(password ? { password_encrypted: encryptSecret(password) } : {}),
  };
  const { error } = existing
    ? await admin.from("company_mail_settings").update(row).eq("company_id", companyId)
    : await admin.from("company_mail_settings").insert({ ...row, password_encrypted: encryptSecret(password) });
  if (error) return { error: "Enregistrement impossible." };

  try {
    await verifyCompanyMail(companyId);
  } catch (e) {
    revalidatePath(`/entreprises/${companyId}`);
    return { error: `Enregistré, mais la connexion au serveur a échoué : ${(e as Error).message}` };
  }
  revalidatePath(`/entreprises/${companyId}`);
  return { message: "Enregistré et connexion vérifiée." };
}

/** Retire les réglages d'envoi ; un refus ou un échec rend une phrase à afficher (aucun écran n'appelle cette action aujourd'hui). */
export async function deleteMailSettings(companyId: string): Promise<MailSettingsState> {
  const { supabase, user } = await requireUser();
  const acces = await accesReglagesEnvoi(supabase, user.id, companyId);
  if (!acces.ok) return { error: `Réglages d'envoi non retirés : ${acces.error.charAt(0).toLowerCase()}${acces.error.slice(1)}` };
  const { error } = await createAdminClient().from("company_mail_settings").delete().eq("company_id", companyId);
  if (error) return { error: "Réglages d'envoi non retirés : réessayez." };
  revalidatePath(`/entreprises/${companyId}`);
  return { message: "Réglages d'envoi retirés." };
}
