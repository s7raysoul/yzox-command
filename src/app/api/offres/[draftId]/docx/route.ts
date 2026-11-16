import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { destinataireDuWord } from "@/offers/canal";
import { buildOfferDocx } from "@/offers/docx";
import type { OfferContent, OfferKind } from "@/offers/draft";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });

  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("kind, content, recipient_name, recipient_address, projects(*), companies(*)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft?.projects || !draft.companies) return NextResponse.json({ error: "Brouillon introuvable." }, { status: 404 });

  const kind = draft.kind as OfferKind;
  const buffer = await buildOfferDocx({
    kind,
    content: draft.content as unknown as OfferContent,
    company: draft.companies,
    project: draft.projects,
    // Lettre par entreprise : son destinataire (nom, adresse) quand il est connu ; sinon le bloc d'avant.
    destinataire: draft.kind === "prise_de_contact" ? destinataireDuWord(draft) : null,
  });

  const title = (draft.projects.title ?? draft.projects.description ?? "projet").slice(0, 60);
  const filename = `${kind === "offre" ? "Offre" : "Prise de contact"} - ${draft.companies.name} - ${title}.docx`.replace(/[\\/:*?"<>|]/g, "-");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="offre.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    },
  });
}
