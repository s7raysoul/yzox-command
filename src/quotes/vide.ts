import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { projectHeading } from "@/lib/format";
import { isEmail, UUID_RE } from "@/lib/validation";
import { creerClient, type ClientSaisi } from "./carnet";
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
};

function texte(value: unknown) {
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

/** Crée le devis vide ; rend son identifiant et son entreprise, ou le refus. */
export async function creerDevisVide(
  supabase: SupabaseClient<Database>,
  userId: string,
  input: DevisVide,
): Promise<{ error: string } | { quoteId: string; companyId: string; projectId: string | null }> {
  const companyId = texte(input?.companyId);
  if (!UUID_RE.test(companyId)) return { error: "Choisissez l'entreprise qui fait le devis." };
  // Client du carnet, existant ou créé ici : ce qu'il a dans sa fiche est la copie que portera le devis.
  let clientId: string | null = null;
  if (input.nouveauClient) {
    const cree = await creerClient(supabase, userId, input.nouveauClient);
    if ("error" in cree) return cree;
    clientId = cree.clientId;
  } else if (input.clientId) {
    if (!UUID_RE.test(input.clientId)) return { error: "Client introuvable." };
    clientId = input.clientId;
  }
  if (clientId) {
    const { data: fiche } = await supabase.from("clients").select("name, email, phone, address").eq("id", clientId).maybeSingle();
    if (!fiche) return { error: "Client introuvable." };
    input = { ...input, clientName: fiche.name, clientEmail: fiche.email ?? "", clientPhone: fiche.phone ?? "", clientAddress: fiche.address ?? "" };
  }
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
    })
    .select("id")
    .single();
  if (error || !quote) return { error: "Création du devis impossible. Réessayez." };
  return { quoteId: quote.id, companyId, projectId: project ? project.id : null };
}
