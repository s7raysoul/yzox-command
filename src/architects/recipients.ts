import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { isEmail } from "@/lib/validation";

const CHUNK = 200;

/**
 * Reporte l'e-mail d'un architecte sur les prises de contact encore à valider de ses projets, sans destinataire.
 * Un destinataire déjà saisi n'est jamais remplacé. Seulement les lettres qui partent par e-mail (ou d'avant, sans canal) :
 * une lettre par la poste ou par téléphone, parfois adressée à un requérant, ne reçoit jamais l'e-mail de l'architecte.
 * Renvoie le nombre de brouillons complétés.
 */
export async function fillDraftRecipients(client: SupabaseClient<Database>, architectId: string) {
  const { data: architect } = await client.from("architects").select("email").eq("id", architectId).maybeSingle();
  const email = architect?.email;
  if (!isEmail(email)) return 0;

  const { data: projects, error } = await client.from("projects").select("id").eq("architect_id", architectId).limit(1000);
  if (error) throw new Error(error.message);
  const projectIds = (projects ?? []).map((p) => p.id);

  let filled = 0;
  for (let i = 0; i < projectIds.length; i += CHUNK) {
    const { data, error: updateError } = await client
      .from("offer_drafts")
      .update({ recipient_email: email })
      .eq("kind", "prise_de_contact")
      .in("status", ["brouillon", "pret"])
      .is("recipient_email", null)
      .or("channel.is.null,channel.eq.email")
      .in("project_id", projectIds.slice(i, i + CHUNK))
      .select("id");
    if (updateError) throw new Error(updateError.message);
    filled += data?.length ?? 0;
  }
  return filled;
}
