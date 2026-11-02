import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { ACCEPT_COMPANY_COLUMNS, companyCard, quoteDetail, readChosenOptions, type OpenAcceptView } from "./accept";
import { isAcceptedVersion } from "./amounts";
import { loadCompanyPresign, pngDataUrl } from "./presign";
import { pickQuoteSite } from "./site";

// Aperçu « Voir comme le client » : l'espace client construit pour la version courante du devis, comme s'il partait
// maintenant. Lu avec la session de l'équipe (RLS) ; rien n'est écrit ni compté. Serveur seulement. Un devis accepté
// montre ses montants acceptés, comme la page du client.

export type QuotePreview = { view: OpenAcceptView; quoteId: string; companyId: string };

/**
 * Vue du client pour un devis prêt : version courante, validité à partir d'aujourd'hui, signature d'avance active de
 * l'entreprise et lieu des travaux. Null pour un identifiant inconnu ou un devis encore en lecture des plans.
 */
export async function previewView(supabase: SupabaseClient<Database>, quoteId: string): Promise<QuotePreview | null> {
  if (!UUID_RE.test(quoteId)) return null;
  const { data: quote } = await supabase
    .from("quotes")
    .select(
      `id, company_id, status, number, title, version, positions, total, outcome_amount, accepted_at, accepted_version, accepted_net, accepted_gross, client_name, client_address, site_lat, site_lon, site_label, show_site, projects(lat, lon, address, commune, canton), companies(${ACCEPT_COMPANY_COLUMNS}, quote_validity_days)`,
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote?.companies || quote.status !== "done") return null;

  const now = new Date();
  const validity = quote.companies.quote_validity_days;
  const [company, presign, { data: proof }] = await Promise.all([
    companyCard(supabase, quote.companies),
    loadCompanyPresign(supabase, quote.company_id),
    // Options choisies à la signature : elles désignent les lignes qui font le HT accepté (displayPositions).
    isAcceptedVersion(quote)
      ? supabase.from("quote_acceptances").select("chosen_options").eq("quote_id", quote.id).eq("quote_version", quote.version).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const detail = quoteDetail(quote, new Set(readChosenOptions(proof?.chosen_options).map((o) => o.index)));
  const view: OpenAcceptView = {
    state: "open",
    company,
    number: quote.number,
    title: quote.title,
    clientName: quote.client_name?.trim() || null,
    clientAddress: quote.client_address?.trim() || null,
    // Date imprimée et validité d'un envoi fait maintenant (même calcul que le PDF envoyé).
    sentAt: now.toISOString(),
    gross: detail.totals.gross,
    validUntil: addDays(todayZurich(now), validity),
    daysLeft: validity,
    acceptedAt: null,
    acceptedName: null,
    chosenOptions: [],
    confirmationSent: false,
    pdf: true,
    detail,
    paymentTerms: quote.companies.quote_payment_terms?.trim() || null,
    site: pickQuoteSite({ project: quote.projects, quote }),
    presign: presign ? { src: pngDataUrl(presign.png), name: presign.name, role: presign.role, at: presign.at } : null,
  };
  return { view, quoteId: quote.id, companyId: quote.company_id };
}
