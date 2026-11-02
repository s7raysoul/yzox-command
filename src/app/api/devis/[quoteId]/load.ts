import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";
import { quoteDetail, readChosenOptions } from "@/quotes/accept";
import { displayPositions, isAcceptedVersion } from "@/quotes/amounts";
import { hasClientLink } from "@/quotes/channel";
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
 * Date imprimée : `date` (envoi en cours), sinon celle du dernier envoi par e-mail ou par un lien si cette version est celle
 * envoyée, sinon la création du devis. Version acceptée : les montants acceptés (withAcceptedAmounts).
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
      `id, company_id, status, version, number, title, client_name, client_address, client_email, positions, total, created_at, sent_at, sent_version, sent_channel, accept_token_hash, accept_until, outcome, outcome_amount, quoted_at, accepted_at, accepted_version, accepted_net, accepted_gross, companies(${QUOTE_COMPANY_COLUMNS}, signature)`,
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
  const presign = active && options.date ? { ...active, at: options.date.toISOString() } : active;
  // Un devis remis en main propre ou modifié depuis l'envoi n'a pas de date d'envoi connue pour ce contenu ; un lien partagé
  // porte, comme un e-mail, le PDF figé à la date de l'envoi.
  const sentDate = hasClientLink(quote) && quote.sent_version === quote.version ? quote.sent_at : null;
  const printed = quoteDocument(company, quote, logo, options.date ?? sentDate ?? undefined, presign);
  const doc = accepted ? withAcceptedAmounts(printed, quote, new Set(readChosenOptions(proof?.chosen_options).map((o) => o.index))) : printed;
  return { doc, fileName: (extension: "pdf" | "xlsx") => quoteFileName(doc.number, doc.companyName, doc.title, extension), quote, company, presign };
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
