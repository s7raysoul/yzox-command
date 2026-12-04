import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";
import { lienPrevenirLeClient } from "@/quotes/prevenir-client";
import { startChoices } from "@/today/rules";
import { devisGagneSurLeChantier, porteLeDebutDesTravaux } from "./envoi-gagne";
import type { DebutVu, Prevenu } from "@/app/(app)/_outils/debut-travaux";

// Le début des travaux d'une lettre signée ou d'une offre gagnée, sans devis (le dernier manque de la nouvelle interface :
// l'ancienne page /gagne/envoi/… le posait seule). Mêmes règles que l'ancienne page (gagne/[kind]/[id]/page.tsx, envoiWin) et
// que l'écriture (today/debut-travaux.ts, ecrireDebut « envoi ») : seule la ligne de l'entreprise signataire d'un envoi parti ou
// déposé (porteLeDebutDesTravaux : une offre déposée sur simap compte), pas un membre d'une lettre commune, gagnée, porte la date. « Prévenir le client » : le même e-mail, au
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
  projects: {
    architect?: string | null;
    title?: string | null;
    description?: string | null;
    nature?: string | null;
    project_analyses?: { summary: string | null } | { summary: string | null }[] | null;
    /** La fiche de l'architecte du chantier : marquée « ne plus contacter », on ne la prévient pas. */
    architects?: { ne_plus_contacter?: boolean | null } | null;
  } | null;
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
 * La carte « Début des travaux » d'un envoi gagné, ou null quand il ne porte pas la date (pas gagné, ni parti ni déposé, membre
 * d'une lettre commune : porteLeDebutDesTravaux, la règle de l'écriture et des Délais).
 */
export function debutVuDeLEnvoi(d: EnvoiPourLeDebut | null, aujourdhui: string, { devisGagne = false }: { devisGagne?: boolean } = {}): DebutVu | null {
  // Un devis gagné de l'entreprise sur ce chantier porte le début des travaux : pas de carte sur la lettre ni sur l'offre.
  if (!d?.companies || !porteLeDebutDesTravaux(d, { devisGagne })) return null;
  const email = d.project_contacts?.recipient_email?.trim() || d.recipient_email?.trim() || null;
  const qui = prevenuDeLEnvoi(d);
  // « Ne plus contacter » : pas de lien pour prévenir un architecte marqué.
  const marque = qui === "architecte" && d.projects?.architects?.ne_plus_contacter === true;
  const prevenir = d.works_start_on && !marque
    ? lienPrevenirLeClient(email, { titre: projectHeading(d.projects, "Projet"), debut: d.works_start_on, aujourdhui, entreprise: d.companies })
    : null;
  return { debut: d.works_start_on, prevenir, choix: startChoices(aujourdhui), qui };
}

/** La même chose, lue pour un envoi ; null si la lecture manque (l'écran ne propose alors rien). */
export async function lireDebutDeLEnvoi(supabase: Client, draftId: string, aujourdhui: string): Promise<DebutVu | null> {
  const { data, error } = await supabase
    .from("offer_drafts")
    .select("kind, status, depose_le, group_member, outcome, works_start_on, project_id, company_id, recipient_email, recipient_kind, projects(architect, title, description, nature, project_analyses(summary), architects(ne_plus_contacter)), companies(name, signatory_name), project_contacts(recipient_email, recipient_kind)")
    .eq("id", draftId)
    .maybeSingle();
  if (error) return null;
  const d = data as (EnvoiPourLeDebut & { project_id: string; company_id: string }) | null;
  const devisGagne = d ? await devisGagneSurLeChantier(supabase, d.project_id, d.company_id) : false;
  if (devisGagne === null) return null;
  return debutVuDeLEnvoi(d, aujourdhui, { devisGagne });
}
