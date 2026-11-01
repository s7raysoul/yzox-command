import { NextResponse, type NextRequest } from "next/server";
import { readContactContent } from "@/contacts/content";
import { buildLettersPdf, letterDocument, type LetterDocument } from "@/contacts/letters";
import { formatDate, todayZurich } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";
import { loadLogo, type Logo } from "@/quotes/logo";

// Lettres du courrier à poster, en un seul PDF à imprimer : GET /api/courrier?ids=uuid,uuid (messages communs), lus avec
// la session de l'utilisateur (RLS de l'équipe). Affiché dans le navigateur, jamais mis en cache (noms et adresses).

const MAX_LETTERS = 100;
// Messages dont la lettre peut s'imprimer : prête, dans le courrier, ou déjà postée (réimpression).
const PRINTABLE = ["pret", "a_imprimer", "envoye"];

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });

  const ids = [...new Set((request.nextUrl.searchParams.get("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0 || ids.length > MAX_LETTERS || ids.some((id) => !UUID_RE.test(id))) {
    return NextResponse.json({ error: "Lettres introuvables." }, { status: 404 });
  }

  const { data: contacts, error } = await supabase
    .from("project_contacts")
    .select(
      "id, status, recipient_name, recipient_address, content, companies(name, legal_name, address, phone, email, base_locality, signatory_name, signatory_role, logo_path)",
    )
    .in("id", ids)
    .in("status", PRINTABLE);
  if (error) return NextResponse.json({ error: "Lecture des lettres impossible." }, { status: 500 });

  const now = new Date();
  const logos = new Map<string, Promise<Logo | null>>();
  const letters: LetterDocument[] = [];
  // Dans l'ordre demandé : celui de la liste du courrier à poster.
  for (const id of ids) {
    const contact = contacts?.find((c) => c.id === id);
    const coverLetter = readContactContent(contact?.content).cover_letter;
    if (!contact?.companies || !coverLetter.trim()) continue;
    const company = contact.companies;
    const path = company.logo_path ?? "";
    if (!logos.has(path)) logos.set(path, loadLogo(supabase, company.logo_path));
    letters.push(
      letterDocument(company, { name: contact.recipient_name, address: contact.recipient_address }, coverLetter, await logos.get(path)!, now),
    );
  }
  if (letters.length === 0) return NextResponse.json({ error: "Aucune lettre à imprimer." }, { status: 404 });

  const today = todayZurich(now);
  const pdf = await buildLettersPdf(letters, `Courrier à poster du ${formatDate(now.toISOString())}`);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="courrier-${today}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
