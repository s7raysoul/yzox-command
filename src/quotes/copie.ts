import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/database.types";
import { quoteTotals, readPositions, remiseDuDevis } from "./positions";

// Copie d'un devis prêt : le moyen de corriger un devis signé (décision du patron du 17.11.2026 : le client signe la copie)
// et le « Dupliquer » des anciens écrans (une variante). Même contenu, nouveau numéro attribué par la base, sans envoi, sans
// signature, sans suivi ni plans stockés ; le lien avec l'original est gardé (copied_from).

type Client = SupabaseClient<Database>;

const COLONNES =
  "id, company_id, status, title, client_name, client_address, client_email, client_phone, description, files, positions, remarks, project_id, show_site, site_lat, site_lon, site_label, site_located_at, client_id, discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days";

/**
 * Crée la copie avec la session de l'équipe (`supabase`) ; le lieu déjà localisé est recopié avec la clé de service (`admin`,
 * seule à écrire site_*). `suffixe` : ajouté au titre (« (copie) » pour une variante) ; aucun pour une copie à faire signer,
 * dont le titre part chez le client. `aLocaliser` : l'adresse est à localiser après la réponse.
 */
export async function copierDevis(
  supabase: Client,
  admin: Client,
  userId: string,
  quoteId: string,
  { suffixe = "" }: { suffixe?: string } = {},
): Promise<{ error: string } | { quoteId: string; companyId: string; projectId: string | null; aLocaliser: boolean }> {
  const { data: quote } = await supabase.from("quotes").select(COLONNES).eq("id", quoteId).maybeSingle();
  if (!quote) return { error: "Devis introuvable." };
  if (quote.status !== "done") return { error: "Le devis n'est pas prêt." };

  const positions = readPositions(quote.positions);
  const { data: copie, error } = await supabase
    .from("quotes")
    .insert({
      company_id: quote.company_id,
      title: suffixe ? `${quote.title.slice(0, 200 - suffixe.length).trimEnd()}${suffixe}` : quote.title,
      client_name: quote.client_name,
      client_address: quote.client_address,
      client_email: quote.client_email,
      client_phone: quote.client_phone,
      description: quote.description,
      // Noms et notes de lecture des plans, cités par la source des postes (les plans eux-mêmes ne sont pas conservés).
      files: quote.files,
      positions: positions as unknown as NonNullable<Json>,
      remarks: quote.remarks,
      total: quoteTotals(positions, new Set(), remiseDuDevis(quote)).net,
      // Ce que le devis a en propre (rabais, escompte, introduction, conditions, validité) et sa fiche du carnet suivent.
      client_id: quote.client_id,
      discount_kind: quote.discount_kind,
      discount_value: quote.discount_value,
      cash_discount_percent: quote.cash_discount_percent,
      cash_discount_days: quote.cash_discount_days,
      intro_text: quote.intro_text,
      terms_text: quote.terms_text,
      validity_days: quote.validity_days,
      project_id: quote.project_id,
      show_site: quote.show_site,
      copied_from: quote.id,
      status: "done",
      created_by: userId,
    })
    .select("id")
    .single();
  if (error || !copie) return { error: "Copie impossible. Réessayez." };

  const { site_lat, site_lon, site_label, site_located_at } = quote;
  const localise = site_located_at && !(await admin.from("quotes").update({ site_lat, site_lon, site_label, site_located_at }).eq("id", copie.id)).error;
  return { quoteId: copie.id, companyId: quote.company_id, projectId: quote.project_id, aLocaliser: !localise && Boolean(quote.client_address) };
}
