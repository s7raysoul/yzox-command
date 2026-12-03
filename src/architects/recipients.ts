import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { jamaisTouchee, reecritureEnFile, type LettreLue } from "@/offers/reecriture";
import { decisionPour, lireLignesTri } from "@/triage/decisions-lues";
import { isEmail } from "@/lib/validation";
import { refusNePlusContacter } from "./ne-plus-contacter";

const CHUNK = 200;

/** Ce qu'il faut lire d'une lettre pour savoir si elle a jamais été modifiée (la règle de reecriture.ts). */
const COLONNES =
  "id, project_id, company_id, status, created_at, updated_at, content, sent_at, send_error, outcome, next_action_on, assigned_to, contact_id, group_member, depose_le, ouverte_messagerie_le, exportee_le, repris_de_la_carte, destinataire_corrige_le";

/**
 * Reporte l'e-mail d'un architecte sur les prises de contact encore à valider de ses projets, sans destinataire.
 * Un destinataire déjà saisi n'est jamais remplacé. Seulement les lettres qui partent par e-mail (ou d'avant, sans canal) :
 * une lettre par la poste ou par téléphone, parfois adressée à un requérant, ne reçoit jamais l'e-mail de l'architecte.
 * Une lettre que la réécriture au « Garder » réécrira (jamaisTouchee) n'est pas touchée : chantier pas gardé pour son
 * entreprise (le « Garder » recalcule son destinataire), ou gardé avec sa réécriture en file (le passage suivant l'écrira).
 * Une lettre dont le patron a corrigé le destinataire à la main n'est jamais touchée, ni le matin ni à son geste. Toute autre
 * lettre (touchée, ou de la consigne actuelle) reçoit l'e-mail comme avant.
 * Renvoie le nombre de brouillons complétés.
 */
export async function fillDraftRecipients(client: SupabaseClient<Database>, architectId: string, options: { max?: number } = {}): Promise<number> {
  return (await reporterDansLesLettres(client, architectId, options)).filled;
}

/**
 * fillDraftRecipients, avec ce qui n'a pas été changé exprès : corriges, les lettres encore sans destinataire dont le patron a
 * corrigé le destinataire à la main (destinataire_corrige_le, 20261116250000) — jamais écrites, ni le matin ni à son geste
 * (il a retiré cette adresse exprès ; il la remet par « Modifier » sur la lettre).
 */
export async function reporterDansLesLettres(
  client: SupabaseClient<Database>,
  architectId: string,
  {
    max = Number.POSITIVE_INFINITY,
  }: {
    /** Au plus, ce nombre de lettres écrites (le plafond du passage du matin). */
    max?: number;
  } = {},
): Promise<{ filled: number; corriges: number }> {
  const { data: architect } = await client.from("architects").select("email, ne_plus_contacter").eq("id", architectId).maybeSingle();
  const email = architect?.email;
  // « Ne plus contacter » : son e-mail n'est jamais reporté dans une lettre (la base le refuserait d'ailleurs : YZ020).
  if (!isEmail(email) || architect?.ne_plus_contacter === true) return { filled: 0, corriges: 0 };

  const { data: projects, error } = await client.from("projects").select("id").eq("architect_id", architectId).limit(1000);
  if (error) throw new Error(error.message);
  const projectIds = (projects ?? []).map((p) => p.id);

  let filled = 0;
  let corriges = 0;
  for (let i = 0; i < projectIds.length && filled < max; i += CHUNK) {
    const tranche = projectIds.slice(i, i + CHUNK);
    const candidates = client
      .from("offer_drafts")
      .select(COLONNES)
      .eq("kind", "prise_de_contact")
      .in("status", ["brouillon", "pret"])
      .is("recipient_email", null)
      .or("channel.is.null,channel.eq.email")
      .in("project_id", tranche);
    const { data: lues, error: lecture } = await candidates;
    if (lecture) throw new Error(lecture.message);
    // Le destinataire corrigé à la main : jamais réécrit (comptées, pour le dire au patron).
    const lettres = (lues ?? []).filter((l) => !l.destinataire_corrige_le);
    corriges += (lues ?? []).length - lettres.length;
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
    const ids = (lettres ?? []).map((l) => l.id).filter((id) => !ecartees.has(id)).slice(0, Number.isFinite(max) ? Math.max(0, max - filled) : undefined);
    // Par tranches d'identifiants : une adresse de requête trop longue pour un architecte qui a beaucoup de lettres.
    for (let j = 0; j < ids.length; j += IDS_PAR_ECRITURE) {
      const ecriture = client
        .from("offer_drafts")
        .update({ recipient_email: email })
        .eq("kind", "prise_de_contact")
        .in("status", ["brouillon", "pret"])
        .is("recipient_email", null)
        .or("channel.is.null,channel.eq.email")
        .in("id", ids.slice(j, j + IDS_PAR_ECRITURE));
      // Une correction à la main arrivée entre la lecture et l'écriture garde aussi la lettre telle quelle.
      const { data, error: updateError } = await ecriture.is("destinataire_corrige_le", null).select("id");
      // Fiche marquée entre la lecture et l'écriture : la base refuse (YZ020) ; rien de plus n'est écrit, sans faire échouer
      // le reste (le passage du matin continue avec les autres bureaux).
      if (refusNePlusContacter(updateError)) return { filled, corriges };
      if (updateError) throw new Error(updateError.message);
      filled += data?.length ?? 0;
    }
  }
  return { filled, corriges };
}

/** Au plus, par écriture (36 caractères chacun dans l'adresse de la requête). */
export const IDS_PAR_ECRITURE = 100;

/**
 * Le message après l'enregistrement de l'e-mail quand le report dans les lettres a échoué (l'e-mail, lui, est enregistré). Le
 * passage du matin le refait : il écrit là où le destinataire est vide, sauf dans une lettre dont le patron a corrigé le
 * destinataire à la main (destinataire_corrige_le).
 */
export const REPORT_RATE = "E-mail enregistré ; le report dans les lettres a échoué : il sera refait demain matin.";

/**
 * fillDraftRecipients, pour une action de l'écran : une erreur ne fait pas planter la page (l'e-mail est déjà enregistré) ;
 * elle est notée au journal (le code seulement) et dite : { rate: true }.
 */
export async function reporterLEmail(client: SupabaseClient<Database>, architectId: string): Promise<{ filled: number; corriges: number; rate: boolean }> {
  try {
    return { ...(await reporterDansLesLettres(client, architectId)), rate: false };
  } catch (e) {
    console.error("Report de l'e-mail de l'architecte dans les lettres impossible", { architectId, classe: e instanceof Error ? e.constructor.name : typeof e });
    return { filled: 0, corriges: 0, rate: true };
  }
}

/** « 2 lettres dont vous aviez corrigé le destinataire à la main n'ont pas été changées. » ; null : aucune. */
export function phraseCorriges(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? "1 lettre dont vous aviez corrigé le destinataire à la main n'a pas été changée."
    : `${n} lettres dont vous aviez corrigé le destinataire à la main n'ont pas été changées.`;
}
