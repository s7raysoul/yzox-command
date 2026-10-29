"use server";

import { revalidatePath } from "next/cache";
import { checkDigestSettings, saveDigestSettings as storeDigestSettings } from "@/digest/settings";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { companiesWithMail } from "@/mail/send";

type FormState = { error?: string; message?: string } | null;

/** Réglages du récapitulatif du matin (table réservée au serveur : client admin après le contrôle de session). */
export async function saveDigestSettings(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireUser();

  const checked = checkDigestSettings(
    {
      enabled: formData.get("digest_enabled") === "on",
      recipients: String(formData.get("digest_recipients") ?? ""),
      senderId: String(formData.get("digest_sender_company_id") ?? ""),
    },
    await companiesWithMail(),
  );
  if ("error" in checked) return { error: checked.error };

  try {
    await storeDigestSettings(createAdminClient(), checked.values);
  } catch {
    return { error: "Enregistrement impossible. Réessayez." };
  }
  revalidatePath("/parametres");
  const { digest_enabled: enabled, digest_recipients: recipients } = checked.values;
  return {
    message: enabled
      ? `Enregistré : le récapitulatif partira chaque matin à ${recipients.length} destinataire${recipients.length > 1 ? "s" : ""}.`
      : "Enregistré. Le récapitulatif est désactivé.",
  };
}
