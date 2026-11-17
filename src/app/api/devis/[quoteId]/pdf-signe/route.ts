import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { lirePdfSigne } from "@/quotes/pdf-signe";
import { download } from "../load";

// Le PDF signé par le client, pour l'équipe : /api/devis/<id>/pdf-signe (session exigée ; jamais régénéré).
export async function GET(_request: NextRequest, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });
  const r = await lirePdfSigne(supabase, createAdminClient(), quoteId);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.status, headers: { "Cache-Control": "private, no-store" } });
  return download(r.pdf, "application/pdf", "devis-signe.pdf", r.fileName);
}
