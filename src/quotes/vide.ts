import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";
import { isEmail, UUID_RE } from "@/lib/validation";
import { clientACreer, poserClientDuDevis, preparerClientDuDevis, retirerFicheCreee, type ClientSaisi } from "./carnet";
import { titreDuDevis } from "./ecriture";

// Devis sans plans (décision du patron du 17.11.2026) : le patron part d'un devis vide et tape ou dicte ses postes ; les
// plans et l'IA restent une aide. Aucun appel à l'IA, aucun plan, aucune ligne inventée : le devis naît prêt (« done »),
// sans poste, avec un total nul. Écrit avec la session de l'équipe (RLS).

export type DevisVide = {
  companyId: string;
  /** Le chantier tel qu'il figure en titre ; à défaut celui du chantier relié, sinon le nom du client. */
  title?: string;
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientAddress?: string;
  /** Chantier de l'application auquel le devis est relié (facultatif). */
  projectId?: string;
  /** Client du carnet : ses nom, e-mail, téléphone et adresse sont copiés sur le devis, qui lui est rattaché. */
  clientId?: string;
  /** Nouveau client tapé en créant le devis : sa fiche est créée dans le carnet, puis comme clientId. */
  nouveauClient?: ClientSaisi;
  /** « Le mettre dans mon carnet de clients » (cochée d'avance à l'écran) : le nom tapé entre au carnet (clientACreer). */
  auCarnet?: boolean;
};

/**
 * « Partir des plans » dont la préparation a échoué : le devis qui venait de naître (vide, jamais envoyé, de cet utilisateur)
 * est supprimé, et la fiche du carnet créée pour lui. Son numéro reste pris (le compteur ne revient pas en arrière).
 */
export async function supprimerDevisNe(supabase: SupabaseClient<Database>, quoteId: string, ficheCreee?: string) {
  const { error } = await supabase.from("quotes").delete().eq("id", quoteId).eq("status", "done").is("sent_at", null).eq("total", 0);
  if (error) console.error(`Devis ${quoteId} né pour des plans dont la préparation a échoué : non supprimé`, error.message);
  else if (ficheCreee) await retirerFicheCreee(supabase, ficheCreee);
}

/** Le dossier de plans est déjà tenu par un autre devis. */
export const DOSSIER_DEJA_PRIS = "Ces plans sont déjà pris par un autre devis : rien de nouveau n'est créé.";

function texte(value: unknown) {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

/**
 * Crée le devis vide ; rend son identifiant et son entreprise, ou le refus. `depot` (« Partir des plans » seulement, jamais
 * repris de ce que l'écran envoie) : le devis naît avec son dossier de plans (réservé sous l'index unique
 * quotes_plans_folder_key) et l'identifiant du dépôt (group_id) ; `dejaPris` : un autre devis tient déjà ce dossier.
 */
export async function creerDevisVide(
  supabase: SupabaseClient<Database>,
  userId: string,
  input: DevisVide,
  depot?: { plansFolder: string; groupId: string },
): Promise<{ error: string; dejaPris?: boolean } | { quoteId: string; companyId: string; projectId: string | null; ficheCreee?: string }> {
  const companyId = texte(input?.companyId);
  if (!UUID_RE.test(companyId)) return { error: "Choisissez l'entreprise qui fait le devis." };
  // Client du carnet, choisi ou à poser : préparé ici sans rien écrire ; la fiche à poser ne l'est qu'après les contrôles,
  // juste avant le devis (jamais une fiche orpheline pour un devis refusé). Sa fiche est la copie que portera le devis.
  const prepare = await preparerClientDuDevis(supabase, { clientId: input.clientId, nouveauClient: clientACreer(input) });
  if (prepare && "error" in prepare) return prepare;
  const fiche = prepare ? ("clientId" in prepare ? prepare.fiche : { name: prepare.aPoser.name!, email: prepare.aPoser.email ?? null, phone: prepare.aPoser.phone ?? null, address: prepare.aPoser.address ?? null }) : null;
  if (fiche) input = { ...input, clientName: fiche.name, clientEmail: fiche.email ?? "", clientPhone: fiche.phone ?? "", clientAddress: fiche.address ?? "" };
  const clientName = texte(input.clientName).replace(/\s+/g, " ");
  const clientEmail = texte(input.clientEmail);
  const clientPhone = texte(input.clientPhone).replace(/\s+/g, " ");
  const clientAddress = texte(input.clientAddress);
  const projectId = texte(input.projectId) || null;
  if (clientName.length > 200) return { error: "Le nom du client est trop long (200 caractères au maximum)." };
  if (clientEmail && (clientEmail.length > 320 || !isEmail(clientEmail))) return { error: "L'e-mail du client n'est pas valide." };
  if (clientPhone && (clientPhone.length < 3 || clientPhone.length > 40 || !/\d/.test(clientPhone))) return { error: "Numéro de téléphone non valable." };
  if (clientAddress.length > 500) return { error: "L'adresse du client est trop longue (500 caractères au maximum)." };
  if (projectId && !UUID_RE.test(projectId)) return { error: "Chantier introuvable." };

  const [{ data: company }, { data: project }] = await Promise.all([
    supabase.from("companies").select("id").eq("id", companyId).maybeSingle(),
    projectId
      ? supabase.from("projects").select("id, title, description, nature, project_analyses(summary)").eq("id", projectId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!company) return { error: "Entreprise introuvable." };
  if (projectId && !project) return { error: "Chantier introuvable." };

  const title = (texte(input.title) || (project ? projectHeading(project, "") : "") || clientName).replace(/\s+/g, " ").slice(0, 200).trim();
  if (!title) return { error: "Indiquez le client ou le chantier." };

  // Tous les contrôles sont passés : la fiche est posée (réutilisée si elle concorde, sinon créée), dans le même geste.
  const pose = prepare ? await poserClientDuDevis(supabase, userId, prepare) : null;
  if (pose && "error" in pose) return pose;
  const clientId = pose?.clientId ?? null;

  const { data: quote, error } = await supabase
    .from("quotes")
    .insert({
      company_id: companyId,
      title: titreDuDevis(title) || title,
      client_name: clientName || null,
      client_email: clientEmail || null,
      client_phone: clientPhone || null,
      client_address: clientAddress || null,
      // Aucune description inventée : un devis sans plans n'a pas de travaux décrits pour l'IA.
      description: "",
      files: [],
      positions: [],
      total: 0,
      status: "done",
      project_id: project ? project.id : null,
      client_id: clientId,
      created_by: userId,
      ...(depot ? { plans_folder: depot.plansFolder, group_id: depot.groupId } : {}),
    })
    .select("id")
    .single();
  if (error || !quote) {
    if (pose?.cree) await retirerFicheCreee(supabase, pose.clientId);
    // Le dossier est déjà tenu par un autre devis (second appui, autre onglet) : rien n'est créé, aucun numéro n'est pris
    // (le compteur des numéros est écrit dans la même instruction, annulée avec elle).
    if (depot && error?.code === "23505" && (error.message ?? "").includes("quotes_plans_folder_key")) return { error: DOSSIER_DEJA_PRIS, dejaPris: true };
    return { error: "Création du devis impossible. Réessayez." };
  }
  return { quoteId: quote.id, companyId, projectId: project ? project.id : null, ...(pose?.cree ? { ficheCreee: pose.clientId } : {}) };
}
