import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { jamaisTouchee, reecritureEnFile, type LettreLue } from "@/offers/reecriture";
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
 * Une lettre que la réécriture au « Garder » réécrira (jamaisTouchee) n'est pas touchée : chantier pas gardé pour son
 * entreprise (le « Garder » recalcule son destinataire), ou gardé avec sa réécriture en file (le passage suivant l'écrira).
 * Toute autre lettre (touchée, ou de la consigne actuelle) reçoit l'e-mail comme avant.
 * Renvoie le nombre de brouillons complétés.
 */
export async function fillDraftRecipients(
  client: SupabaseClient<Database>,
  architectId: string,
  {
    matin = false,
    max = Number.POSITIVE_INFINITY,
  }: {
    /**
     * Le passage du matin (aucun geste du patron) : seulement les lettres jamais écrites depuis leur rédaction (même date
     * d'enregistrement que la création). Une lettre dont le patron a effacé l'adresse à la main a été écrite : l'adresse ne
     * revient jamais d'elle-même. Chaque lettre n'est écrite que si elle est encore telle qu'elle a été lue.
     */
    matin?: boolean;
    /** Au plus, ce nombre de lettres écrites (le plafond du passage). */
    max?: number;
  } = {},
) {
  const { data: architect } = await client.from("architects").select("email").eq("id", architectId).maybeSingle();
  const email = architect?.email;
  if (!isEmail(email)) return 0;

  const { data: projects, error } = await client.from("projects").select("id").eq("architect_id", architectId).limit(1000);
  if (error) throw new Error(error.message);
  const projectIds = (projects ?? []).map((p) => p.id);

  let filled = 0;
  for (let i = 0; i < projectIds.length && filled < max; i += CHUNK) {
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
    // La même règle que la réécriture au « Garder » (jamaisTouchee) : une lettre qu'elle réécrira n'est pas touchée ici.
    const intactes = (lettres ?? []).filter((l) => jamaisTouchee(l as unknown as LettreLue));
    const tri = intactes.length > 0 ? await lireLignesTri(client, intactes.map((l) => l.project_id)) : [];
    const ecartees = new Set<string>();
    for (const l of intactes) {
      const garde = decisionPour(tri.filter((t) => t.project_id === l.project_id), l.company_id)?.decision === "garder";
      // Pas gardé : elle sera réécrite au « Garder » (qui recalcule son destinataire). Gardé, réécriture en file : elle attend
      // (écrire maintenant ferait échouer la réécriture) ; le passage suivant écrira le destinataire.
      if (!garde || (await reecritureEnFile(client, l.project_id, l.company_id))) ecartees.add(l.id);
    }
    if (matin) {
      // Le matin : jamais une lettre écrite depuis sa rédaction (l'adresse effacée à la main ne revient pas), une par une, et
      // seulement si elle n'a pas changé depuis la lecture.
      for (const l of lettres ?? []) {
        if (filled >= max) break;
        if (ecartees.has(l.id) || l.updated_at !== l.created_at) continue;
        const { data, error: updateError } = await client
          .from("offer_drafts")
          .update({ recipient_email: email })
          .eq("id", l.id)
          .eq("updated_at", l.updated_at)
          .is("recipient_email", null)
          .select("id");
        if (updateError) throw new Error(updateError.message);
        filled += data?.length ?? 0;
      }
      continue;
    }
    const ids = (lettres ?? []).map((l) => l.id).filter((id) => !ecartees.has(id)).slice(0, Number.isFinite(max) ? Math.max(0, max - filled) : undefined);
    // Par tranches d'identifiants : une adresse de requête trop longue pour un architecte qui a beaucoup de lettres.
    for (let j = 0; j < ids.length; j += IDS_PAR_ECRITURE) {
      const { data, error: updateError } = await client
        .from("offer_drafts")
        .update({ recipient_email: email })
        .eq("kind", "prise_de_contact")
        .in("status", ["brouillon", "pret"])
        .is("recipient_email", null)
        .or("channel.is.null,channel.eq.email")
        .in("id", ids.slice(j, j + IDS_PAR_ECRITURE))
        .select("id");
      if (updateError) throw new Error(updateError.message);
      filled += data?.length ?? 0;
    }
  }
  return filled;
}

/** Au plus, par écriture (36 caractères chacun dans l'adresse de la requête). */
export const IDS_PAR_ECRITURE = 100;

/**
 * Le message après l'enregistrement de l'e-mail quand le report dans les lettres a échoué (l'e-mail, lui, est enregistré). Le
 * passage du matin ne complète que les lettres jamais écrites depuis leur rédaction : il ne refait pas tout ce report.
 */
export const REPORT_RATE = "E-mail enregistré ; le report dans les lettres a échoué : enregistrez-le à nouveau pour réessayer.";

/**
 * fillDraftRecipients, pour une action de l'écran : une erreur ne fait pas planter la page (l'e-mail est déjà enregistré) ;
 * elle est notée au journal (le code seulement) et dite : { rate: true }.
 */
export async function reporterLEmail(client: SupabaseClient<Database>, architectId: string): Promise<{ filled: number; rate: boolean }> {
  try {
    return { filled: await fillDraftRecipients(client, architectId), rate: false };
  } catch (e) {
    console.error("Report de l'e-mail de l'architecte dans les lettres impossible", { architectId, classe: e instanceof Error ? e.constructor.name : typeof e });
    return { filled: 0, rate: true };
  }
}
