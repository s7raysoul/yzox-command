import type { SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";
import { QUOTE_COMPANY_COLUMNS, quoteDocument, quoteFileName } from "@/quotes/document";
import { loadLogo } from "@/quotes/logo";

/**
 * Devis prêt (lecture des plans terminée), lu avec le client donné (RLS de l'équipe) et mis en forme pour l'export.
 * Date imprimée : `date` (envoi en cours), sinon celle du dernier envoi par e-mail si cette version est celle envoyée,
 * sinon la création du devis.
 */
export async function readQuoteDocument(supabase: SupabaseClient<Database>, quoteId: string, options: { date?: Date } = {}) {
  const { data: quote } = await supabase
    .from("quotes")
    .select(
      `id, company_id, status, version, number, title, client_name, client_address, client_email, positions, total, created_at, sent_at, sent_version, sent_message_id, outcome, quoted_at, companies(${QUOTE_COMPANY_COLUMNS}, signature)`,
    )
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote?.companies || quote.status !== "done") return { error: "Devis introuvable." } as const;

  const company = quote.companies;
  const logo = await loadLogo(supabase, company.logo_path);
  // Un devis marqué à la main ou modifié depuis l'envoi n'a pas de date d'envoi connue pour ce contenu.
  const sentDate = quote.sent_message_id !== null && quote.sent_version === quote.version ? quote.sent_at : null;
  const doc = quoteDocument(company, quote, logo, options.date ?? sentDate ?? undefined);
  return { doc, fileName: (extension: "pdf" | "xlsx") => quoteFileName(doc.number, doc.companyName, doc.title, extension), quote, company };
}

/**
 * Devis prêt à exporter, lu avec la session de l'utilisateur (RLS de l'équipe) ; sinon la réponse d'erreur à renvoyer.
 */
export async function loadQuoteDocument(quoteId: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { response: NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 }) };
  if (!UUID_RE.test(quoteId)) return { response: NextResponse.json({ error: "Devis introuvable." }, { status: 404 }) };

  const loaded = await readQuoteDocument(supabase, quoteId);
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
