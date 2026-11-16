import { NextResponse, type NextRequest } from "next/server";
import { readContactContent } from "@/contacts/content";
import { buildLettersPdf, letterDocument, type LetterDocument } from "@/contacts/letters";
import { formatDate, todayZurich } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";
import { loadLogo, type Logo } from "@/quotes/logo";

// Lettres du courrier à poster, en un seul PDF à imprimer : GET /api/courrier?ids=uuid,uuid (messages communs) et
// &lettres=uuid,uuid (lettres par entreprise par la poste, même modèle de lettre : src/contacts/letters.tsx), lus avec la
// session de l'utilisateur (RLS de l'équipe). Affiché dans le navigateur, jamais mis en cache (noms et adresses).

const MAX_LETTERS = 100;
// Messages dont la lettre peut s'imprimer : prête, dans le courrier, ou déjà postée (réimpression).
const PRINTABLE = ["pret", "a_imprimer", "envoye"];
// Lettres par entreprise : au courrier à poster (« prête »), ou déjà postée (réimpression).
const LETTRES_IMPRIMABLES = ["pret", "envoye"];

const liste = (valeur: string | null) => [...new Set((valeur ?? "").split(",").map((id) => id.trim()).filter(Boolean))];

/** Le texte de la lettre d'une lettre par entreprise (OfferContent.cover_letter). */
function texteDeLaLettre(content: unknown) {
  const c = content && typeof content === "object" ? (content as Record<string, unknown>) : {};
  return typeof c.cover_letter === "string" ? c.cover_letter : "";
}

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });

  const ids = liste(request.nextUrl.searchParams.get("ids"));
  const lettres = liste(request.nextUrl.searchParams.get("lettres"));
  const tous = [...ids, ...lettres];
  if (tous.length === 0 || tous.length > MAX_LETTERS || tous.some((id) => !UUID_RE.test(id))) {
    return NextResponse.json({ error: "Lettres introuvables." }, { status: 404 });
  }

  const SOCIETE = "companies(name, legal_name, address, phone, email, base_locality, signatory_name, signatory_role, logo_path)";
  const [{ data: contacts, error }, { data: brouillons, error: erreurLettres }] = await Promise.all([
    ids.length > 0
      ? supabase.from("project_contacts").select(`id, status, recipient_name, recipient_address, content, ${SOCIETE}`).in("id", ids).in("status", PRINTABLE)
      : Promise.resolve({ data: [], error: null }),
    lettres.length > 0
      ? supabase
          .from("offer_drafts")
          .select(`id, status, recipient_name, recipient_address, content, ${SOCIETE}`)
          .in("id", lettres)
          .eq("kind", "prise_de_contact")
          .eq("channel", "courrier")
          .in("status", LETTRES_IMPRIMABLES)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (error || erreurLettres) return NextResponse.json({ error: "Lecture des lettres impossible." }, { status: 500 });

  const now = new Date();
  const logos = new Map<string, Promise<Logo | null>>();
  const letters: LetterDocument[] = [];
  // Dans l'ordre demandé : celui de la liste du courrier à poster (messages communs, puis lettres par entreprise).
  const lues = [
    ...ids.map((id) => contacts?.find((c) => c.id === id)).map((c) => (c ? { ...c, texte: readContactContent(c.content).cover_letter } : null)),
    ...lettres.map((id) => brouillons?.find((d) => d.id === id)).map((d) => (d ? { ...d, texte: texteDeLaLettre(d.content) } : null)),
  ];
  for (const lettre of lues) {
    if (!lettre?.companies || !lettre.texte.trim()) continue;
    const company = lettre.companies;
    const path = company.logo_path ?? "";
    if (!logos.has(path)) logos.set(path, loadLogo(supabase, company.logo_path));
    letters.push(letterDocument(company, { name: lettre.recipient_name, address: lettre.recipient_address }, lettre.texte, await logos.get(path)!, now));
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
