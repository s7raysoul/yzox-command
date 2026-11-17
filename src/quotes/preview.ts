import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays } from "@/documents/status";
import type { Database } from "@/lib/database.types";
import { todayZurich } from "@/lib/format";
import { UUID_RE } from "@/lib/validation";
import { ACCEPT_COMPANY_COLUMNS, companyCard, quoteDetail, readChosenOptions, type OpenAcceptView } from "./accept";
import { isAcceptedVersion } from "./amounts";
import { remiseDuDevis } from "./positions";
import { hasClientLink } from "./channel";
import { dateDuDevis } from "./date-du-devis";
import { loadCompanyPresign, pngDataUrl } from "./presign";
import { pickQuoteSite } from "./site";

// Aperçu « Voir comme le client » : l'espace client construit pour la version courante du devis, comme s'il partait
// maintenant. Lu avec la session de l'équipe (RLS) ; rien n'est écrit ni compté. Serveur seulement. Un devis accepté
// montre ses montants acceptés, comme la page du client.

export type QuotePreview = { view: OpenAcceptView; quoteId: string; companyId: string };

/**
 * Vue du client pour un devis prêt : version courante, date et validité de dateDuDevis, signature d'avance active de
 * l'entreprise et lieu des travaux. Null pour un identifiant inconnu ou un devis encore en lecture des plans.
 */
export async function previewView(supabase: SupabaseClient<Database>, quoteId: string): Promise<QuotePreview | null> {
  if (!UUID_RE.test(quoteId)) return null;
  const { data: quote } = await supabase
    .from("quotes")
    .select(
      `id, company_id, status, number, title, version, sent_at, sent_version, sent_channel, accept_until, positions, total, outcome_amount, accepted_at, accepted_version, accepted_net, accepted_gross, client_name, client_address, site_lat, site_lon, site_label, show_site, discount_kind, discount_value, cash_discount_percent, cash_discount_days, intro_text, terms_text, validity_days, projects(lat, lon, address, commune, canton), companies(${ACCEPT_COMPANY_COLUMNS}, quote_validity_days)`,
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote?.companies || quote.status !== "done") return null;

  // Date du devis et validité (accord du patron du 17.11.2026) : ceux de l'envoi pour une version déjà partie (le lien en
  // garde la fin, accept_until), sinon ceux d'un envoi fait aujourd'hui ; la même date que le PDF (dateDuDevis).
  const now = new Date();
  const date = dateDuDevis(quote, now);
  const sentWithLink = hasClientLink(quote) && quote.sent_version === quote.version && quote.accept_until;
  const validUntil = sentWithLink ? quote.accept_until! : addDays(todayZurich(date), quote.validity_days ?? quote.companies.quote_validity_days);
  const daysLeft = Math.round((Date.parse(`${validUntil}T00:00:00Z`) - Date.parse(`${todayZurich(now)}T00:00:00Z`)) / 86_400_000);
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
    sentAt: date.toISOString(),
    gross: detail.totals.gross,
    validUntil,
    daysLeft,
    acceptedAt: null,
    acceptedName: null,
    chosenOptions: [],
    confirmationSent: false,
    pdf: true,
    detail,
    remise: remiseDuDevis(quote),
    intro: quote.intro_text?.trim() || null,
    terms: quote.terms_text?.trim() || null,
    paymentTerms: quote.companies.quote_payment_terms?.trim() || null,
    site: pickQuoteSite({ project: quote.projects, quote }),
    presign: presign ? { src: pngDataUrl(presign.png), name: presign.name, role: presign.role, at: date.toISOString() } : null,
  };
  return { view, quoteId: quote.id, companyId: quote.company_id };
}
