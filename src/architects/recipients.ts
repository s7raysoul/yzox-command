import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { jamaisModifiee, type LettreLue } from "@/offers/reecriture";
import { decisionPour, lireLignesTri } from "@/triage/decisions-lues";
import { isEmail } from "@/lib/validation";

const CHUNK = 200;

/** Ce qu'il faut lire d'une lettre pour savoir si elle a jamais été modifiée (la règle de reecriture.ts). */
const COLONNES =
  "id, project_id, company_id, status, created_at, updated_at, content, sent_at, send_error, outcome, next_action_on, assigned_to, contact_id, group_member, depose_le, ouverte_messagerie_le, exportee_le, repris_de_la_carte";

/**
 * Reporte l'e-mail d'un architecte sur les prises de contact encore à valider de ses projets, sans destinataire.
 * Un destinataire déjà saisi n'est jamais remplacé. Seulement les lettres qui partent par e-mail (ou d'avant, sans canal) :
 * une lettre par la poste ou par téléphone, parfois adressée à un requérant, ne reçoit jamais l'e-mail de l'architecte.
 * Une lettre jamais modifiée d'un chantier que l'entreprise n'a pas gardé n'est pas touchée (elle reste réécrivable au
 * « Garder », qui recalcule son destinataire) ; sur un chantier gardé, l'e-mail est reporté comme avant.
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
    const tranche = projectIds.slice(i, i + CHUNK);
    const candidates = () =>
      client
        .from("offer_drafts")
        .select(COLONNES)
        .eq("kind", "prise_de_contact")
        .in("status", ["brouillon", "pret"])
        .is("recipient_email", null)
        .or("channel.is.null,channel.eq.email")
        .in("project_id", tranche);
    const { data: lettres, error: lecture } = await candidates();
    if (lecture) throw new Error(lecture.message);
    const intactes = (lettres ?? []).filter((l) => jamaisModifiee(l as unknown as LettreLue));
    const tri = intactes.length > 0 ? await lireLignesTri(client, intactes.map((l) => l.project_id)) : [];
    const ecartees = new Set(
      intactes.filter((l) => decisionPour(tri.filter((t) => t.project_id === l.project_id), l.company_id)?.decision !== "garder").map((l) => l.id),
    );
    const ids = (lettres ?? []).map((l) => l.id).filter((id) => !ecartees.has(id));
    if (ids.length === 0) continue;
    const { data, error: updateError } = await client
      .from("offer_drafts")
      .update({ recipient_email: email })
      .eq("kind", "prise_de_contact")
      .in("status", ["brouillon", "pret"])
      .is("recipient_email", null)
      .or("channel.is.null,channel.eq.email")
      .in("id", ids)
      .select("id");
    if (updateError) throw new Error(updateError.message);
    filled += data?.length ?? 0;
  }
  return filled;
}
