import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";
import { QUOTE_COMPANY_COLUMNS, quoteDocument, quoteFileName } from "@/quotes/document";
import { loadLogo } from "@/quotes/logo";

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

  const { data: quote } = await supabase
    .from("quotes")
    .select(`status, title, client_name, client_address, positions, created_at, companies(${QUOTE_COMPANY_COLUMNS})`)
    .eq("id", quoteId)
    .maybeSingle();
  if (!quote?.companies || quote.status !== "done") return { response: NextResponse.json({ error: "Devis introuvable." }, { status: 404 }) };

  const logo = await loadLogo(supabase, quote.companies.logo_path);
  const doc = quoteDocument(quote.companies, quote, logo);
  return { doc, fileName: (extension: "pdf" | "xlsx") => quoteFileName(doc.companyName, doc.title, extension) };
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
