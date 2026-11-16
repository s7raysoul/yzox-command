"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isEmail } from "@/lib/validation";
import { accesReglagesEnvoi } from "@/mail/reglages-acces";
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

  const { data: existing } = await admin.from("company_mail_settings").select("company_id").eq("company_id", companyId).maybeSingle();
  if (!existing && !password) return { error: "Indiquez le mot de passe de la boîte e-mail." };

  const row = {
    company_id: companyId,
    smtp_user: smtpUser,
    smtp_host: host,
    smtp_port: port,
    from_name: fromName,
    verified_at: null,
    // Mot de passe vide = on garde celui déjà enregistré.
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

export async function deleteMailSettings(companyId: string) {
  const { supabase, user } = await requireUser();
  if (!(await accesReglagesEnvoi(supabase, user.id, companyId)).ok) return;
  await createAdminClient().from("company_mail_settings").delete().eq("company_id", companyId);
  revalidatePath(`/entreprises/${companyId}`);
}
