import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";
import { lienPrevenirLeClient } from "@/quotes/prevenir-client";
import { startChoices } from "@/today/rules";
import type { DebutVu, Prevenu } from "@/app/(app)/_outils/debut-travaux";

// Le début des travaux d'une lettre signée ou d'une offre gagnée, sans devis (le dernier manque de la nouvelle interface :
// l'ancienne page /gagne/envoi/… le posait seule). Mêmes règles que l'ancienne page (gagne/[kind]/[id]/page.tsx, envoiWin) et
// que l'écriture (today/debut-travaux.ts, ecrireDebut « envoi ») : seule la ligne de l'entreprise signataire d'un envoi parti
// (status « envoye », pas un membre d'une lettre commune), gagnée, porte la date. « Prévenir le client » : le même e-mail, au
// même destinataire que l'ancienne page (le destinataire du message commun de la lettre, sinon celui de la lettre ou de
// l'offre), le même titre (le chantier, sinon « Projet ») et la même signature (le signataire de l'entreprise, sinon son nom).

type Client = SupabaseClient<Database>;

export type EnvoiPourLeDebut = {
  /** « offre » ou « prise_de_contact ». */
  kind: string;
  status: string;
  /** Une offre déposée (simap, poste, en main propre) : le moment du dépôt ; null sinon. */
  depose_le?: string | null;
  group_member: boolean;
  outcome: string | null;
  works_start_on: string | null;
  recipient_email: string | null;
  recipient_kind?: string | null;
  projects: { architect?: string | null; title?: string | null; description?: string | null; nature?: string | null; project_analyses?: { summary: string | null } | { summary: string | null }[] | null } | null;
  companies: { name: string; signatory_name: string | null } | null;
  project_contacts: { recipient_email: string | null; recipient_kind?: string | null } | null;
};

/**
 * Celui qu'on prévient : l'adjudicateur d'une offre ; pour une lettre, l'architecte (ou son bureau) quand le destinataire en
 * est un (la règle de la page de la lettre : « architecte », ou rien de dit et un architecte sur le chantier), sinon « le
 * destinataire ». Le destinataire est celui dont l'adresse est prise (le message commun d'abord, sinon la lettre).
 */
export function prevenuDeLEnvoi(d: Pick<EnvoiPourLeDebut, "kind" | "recipient_kind" | "projects" | "project_contacts">): Prevenu {
  if (d.kind === "offre") return "adjudicateur";
  const sorte = d.project_contacts?.recipient_email?.trim() ? d.project_contacts.recipient_kind : d.recipient_kind;
  return sorte === "architecte" || (!sorte && d.projects?.architect?.trim()) ? "architecte" : "destinataire";
}

/**
 * Une offre déposée et gagnée sans être partie par l'application (déposée sur simap) porte-t-elle la date ? Pas encore :
 * l'écriture (ecrireDebut) et les Délais ne lisent qu'un envoi parti. Le développeur les élargit (branche
 * debut-travaux-serveur) ; quand elles le liront, ce réglage passe à true (et la condition suit le champ qu'elles lisent).
 */
export const OFFRES_DEPOSEES_PORTENT_LE_DEBUT = false;

/**
 * La ligne porte-t-elle le début des travaux ? Gagnée, l'entreprise signataire (pas un membre d'une lettre commune), et partie
 * (status « envoye ») ; une offre déposée aussi, quand le serveur l'accepte (OFFRES_DEPOSEES_PORTENT_LE_DEBUT).
 */
export function porteLeDebut(
  d: Pick<EnvoiPourLeDebut, "kind" | "status" | "depose_le" | "group_member" | "outcome">,
  deposees = OFFRES_DEPOSEES_PORTENT_LE_DEBUT,
): boolean {
  if (d.group_member || d.outcome !== "gagne") return false;
  return d.status === "envoye" || (deposees && d.kind === "offre" && Boolean(d.depose_le));
}

/** La carte « Début des travaux » d'un envoi gagné, ou null quand il ne porte pas la date (porteLeDebut). */
export function debutVuDeLEnvoi(d: EnvoiPourLeDebut | null, aujourdhui: string, deposees = OFFRES_DEPOSEES_PORTENT_LE_DEBUT): DebutVu | null {
  if (!d?.companies || !porteLeDebut(d, deposees)) return null;
  const email = d.project_contacts?.recipient_email?.trim() || d.recipient_email?.trim() || null;
  const prevenir = d.works_start_on
    ? lienPrevenirLeClient(email, { titre: projectHeading(d.projects, "Projet"), debut: d.works_start_on, aujourdhui, entreprise: d.companies })
    : null;
  return { debut: d.works_start_on, prevenir, choix: startChoices(aujourdhui), qui: prevenuDeLEnvoi(d) };
}

/** La même chose, lue pour un envoi ; null si la lecture manque (l'écran ne propose alors rien). */
export async function lireDebutDeLEnvoi(supabase: Client, draftId: string, aujourdhui: string): Promise<DebutVu | null> {
  const { data, error } = await supabase
    .from("offer_drafts")
    .select("kind, status, depose_le, group_member, outcome, works_start_on, recipient_email, recipient_kind, projects(architect, title, description, nature, project_analyses(summary)), companies(name, signatory_name), project_contacts(recipient_email, recipient_kind)")
    .eq("id", draftId)
    .maybeSingle();
  if (error) return null;
  return debutVuDeLEnvoi(data as EnvoiPourLeDebut | null, aujourdhui);
}
