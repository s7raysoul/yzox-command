import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";
import { quoteDetail, readChosenOptions } from "@/quotes/accept";
import { displayPositions, isAcceptedVersion } from "@/quotes/amounts";
import { dateDuDevis } from "@/quotes/date-du-devis";
import { COLONNES_D_ESSAI_DU_DEVIS } from "@/quotes/garde-envoi";
import { QUOTE_COMPANY_COLUMNS, quoteDocument, quoteFileName, type QuoteDocument } from "@/quotes/document";
import { loadLogo } from "@/quotes/logo";
import { optionsNet } from "@/quotes/positions";
import { loadCompanyPresign, type Presign } from "@/quotes/presign";

/**
 * Version acceptée : postes et totaux du document repris de l'acceptation (displayPositions), jamais un recalcul qui diffère
 * d'un centime (MS 2026-002 : 18'980.25 HT, 20'517.65 TTC). Totaux du devis de base, options à part, comme quoteDocument.
 * `frozen` : l'Excel écrit ces montants en valeurs (une formule recalculerait 1283.35 au lieu du 1283.34 enregistré).
 */
function withAcceptedAmounts(doc: QuoteDocument, quote: Parameters<typeof displayPositions>[0], chosen: ReadonlySet<number>): QuoteDocument {
  const shown = displayPositions(quote, chosen);
  return {
    ...doc,
    positions: shown.filter((p) => !p.option),
    options: shown.filter((p) => p.option),
    optionsNet: optionsNet(shown),
    totals: quoteDetail(quote, chosen).totals,
    frozen: true,
  };
}

/**
 * Devis prêt (lecture des plans terminée), lu avec le client donné (RLS de l'équipe) et mis en forme pour l'export.
 * Date imprimée : `date` (envoi en cours), sinon celle de l'envoi de cette version, sinon aujourd'hui (dateDuDevis). Version acceptée : les montants acceptés (withAcceptedAmounts).
 * Signature d'avance : celle donnée, aucune par défaut, ou « auto » pour celle de l'entreprise aujourd'hui (export interne,
 * envoi signé), datée de `date` s'il y en a une ; elle est renvoyée avec le document pour être figée avec l'envoi.
 */
export async function readQuoteDocument(
  supabase: SupabaseClient<Database>,
  quoteId: string,
  options: { date?: Date; presign?: Presign | null | "auto" } = {},
) {
  const { data: quote } = await supabase
    .from("quotes")
    .select(
      // Les colonnes de la garde d'essai (COLONNES_D_ESSAI_DU_DEVIS) : l'envoi et le lien relisent ce devis avant refusAuDepart.
      `id, company_id, status, version, number, ${COLONNES_D_ESSAI_DU_DEVIS}, total, created_at, discount_kind, discount_value, cash_discount_percent, cash_discount_days, validity_days, sent_at, sent_version, sent_channel, accept_token_hash, accept_until, outcome, outcome_amount, quoted_at, accepted_at, signed_on_paper_on, accepted_version, accepted_net, accepted_gross, companies(${QUOTE_COMPANY_COLUMNS}, signature)`,
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote?.companies || quote.status !== "done") return { error: "Devis introuvable." } as const;

  const company = quote.companies;
  const accepted = isAcceptedVersion(quote);
  const [logo, active, { data: proof }] = await Promise.all([
    loadLogo(supabase, company.logo_path),
    options.presign === "auto" ? loadCompanyPresign(supabase, quote.company_id) : (options.presign ?? null),
    // Options choisies à la signature : elles désignent les lignes qui font le HT accepté.
    accepted
      ? supabase.from("quote_acceptances").select("chosen_options").eq("quote_id", quote.id).eq("quote_version", quote.version).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  // Date du devis (accord du patron du 17.11.2026) : `date` pour un envoi en cours, sinon le jour de l'envoi de cette version
  // (e-mail, lien ou main propre), sinon aujourd'hui ; la même que l'aperçu (src/quotes/preview.ts), jamais la création.
  const date = options.date ?? dateDuDevis(quote);
  const presign = active ? { ...active, at: date.toISOString() } : active;
  const printed = quoteDocument(company, quote, logo, date, presign);
  const doc = accepted ? withAcceptedAmounts(printed, quote, new Set(readChosenOptions(proof?.chosen_options).map((o) => o.index))) : printed;
  return { doc, fileName: (extension: "pdf" | "xlsx") => quoteFileName(doc.number, doc.companyName, doc.chantier, extension), quote, company, presign };
}

/**
 * Devis prêt à exporter, lu avec la session de l'utilisateur (RLS de l'équipe) ; sinon la réponse d'erreur à renvoyer.
 * Le PDF porte la signature d'avance active de l'entreprise, comme un envoi signé fait maintenant ; le tableur n'en a pas l'usage.
 * `date` : date imprimée d'un envoi fait maintenant (PDF de l'aperçu « Voir comme le client »).
 */
export async function loadQuoteDocument(quoteId: string, { presign = "auto", date }: { presign?: "auto" | null; date?: Date } = {}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { response: NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 }) };
  if (!UUID_RE.test(quoteId)) return { response: NextResponse.json({ error: "Devis introuvable." }, { status: 404 }) };

  const loaded = await readQuoteDocument(supabase, quoteId, { presign, date });
  if ("error" in loaded) return { response: NextResponse.json({ error: loaded.error }, { status: 404 }) };
  return { doc: loaded.doc, fileName: loaded.fileName };
}

/** Réponse de téléchargement : nom de fichier en UTF-8, jamais mise en cache (nom et adresse du client). */
export function download(body: Buffer, contentType: string, fallbackName: string, fileName: string) {
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": contentType,
      // ' ( ) * encodés aussi : sinon le navigateur ignore le nom (« L'Atelier » → « devis.pdf »).
      "Content-Disposition": `attachment; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
