import { porteLeDebutDesTravaux } from "./envoi-gagne";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";
import { lienPrevenirLeClient } from "@/quotes/prevenir-client";
import { startChoices } from "@/today/rules";
import type { DebutVu } from "@/app/(app)/_outils/debut-travaux";

// Le début des travaux d'une lettre signée ou d'une offre gagnée, sans devis (le dernier manque de la nouvelle interface :
// l'ancienne page /gagne/envoi/… le posait seule). Mêmes règles que l'ancienne page (gagne/[kind]/[id]/page.tsx, envoiWin) et
// que l'écriture (today/debut-travaux.ts, ecrireDebut « envoi ») : seule la ligne de l'entreprise signataire d'un envoi parti ou
// déposé (porteLeDebutDesTravaux : une offre déposée sur simap compte), pas un membre d'une lettre commune, gagnée, porte la date. « Prévenir le client » : le même e-mail, au
// même destinataire que l'ancienne page (le destinataire du message commun de la lettre, sinon celui de la lettre ou de
// l'offre), le même titre (le chantier, sinon « Projet ») et la même signature (le signataire de l'entreprise, sinon son nom).

type Client = SupabaseClient<Database>;

export type EnvoiPourLeDebut = {
  status: string;
  depose_le?: string | null;
  group_member: boolean;
  outcome: string | null;
  works_start_on: string | null;
  recipient_email: string | null;
  projects: { title?: string | null; description?: string | null; nature?: string | null; project_analyses?: { summary: string | null } | { summary: string | null }[] | null } | null;
  companies: { name: string; signatory_name: string | null } | null;
  project_contacts: { recipient_email: string | null } | null;
};

/**
 * La carte « Début des travaux » d'un envoi gagné, ou null quand il ne porte pas la date (pas gagné, ni parti ni déposé, membre
 * d'une lettre commune : porteLeDebutDesTravaux, la règle de l'écriture et des Délais).
 */
export function debutVuDeLEnvoi(d: EnvoiPourLeDebut | null, aujourdhui: string): DebutVu | null {
  if (!d?.companies || !porteLeDebutDesTravaux(d)) return null;
  const email = d.project_contacts?.recipient_email?.trim() || d.recipient_email?.trim() || null;
  const prevenir = d.works_start_on
    ? lienPrevenirLeClient(email, { titre: projectHeading(d.projects, "Projet"), debut: d.works_start_on, aujourdhui, entreprise: d.companies })
    : null;
  return { debut: d.works_start_on, prevenir, choix: startChoices(aujourdhui) };
}

/** La même chose, lue pour un envoi ; null si la lecture manque (l'écran ne propose alors rien). */
export async function lireDebutDeLEnvoi(supabase: Client, draftId: string, aujourdhui: string): Promise<DebutVu | null> {
  const { data, error } = await supabase
    .from("offer_drafts")
    .select("status, depose_le, group_member, outcome, works_start_on, recipient_email, projects(title, description, nature, project_analyses(summary)), companies(name, signatory_name), project_contacts(recipient_email)")
    .eq("id", draftId)
    .maybeSingle();
  if (error) return null;
  return debutVuDeLEnvoi(data as EnvoiPourLeDebut | null, aujourdhui);
}
