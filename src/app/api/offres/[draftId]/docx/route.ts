import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { destinataireDuWordSelonCanal } from "@/offers/canal";
import { buildOfferDocx, dateDuWord } from "@/offers/docx";
import type { OfferContent, OfferKind } from "@/offers/draft";
import { noterExportWord } from "@/offers/reecriture";
import { lettreSelonLeDepart } from "@/offers/depart";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });

  const { data: draft } = await supabase
    .from("offer_drafts")
    .select("kind, channel, status, sent_at, depose_le, content, recipient_name, recipient_address, recipient_civilite, projects(*), companies(*)")
    .eq("id", draftId)
    .maybeSingle();
  if (!draft?.projects || !draft.companies) return NextResponse.json({ error: "Brouillon introuvable." }, { status: 404 });

  const kind = draft.kind as OfferKind;
  // La civilité, comme le PDF : pas encore partie, celle choisie aujourd'hui ; partie, la formule gardée au départ (sinon, partie
  // avant ce code, la règle d'avant). Seulement la lettre d'une prise de contact (l'offre s'adresse à l'adjudicateur).
  const contenu = draft.content as unknown as OfferContent;
  const content = kind === "prise_de_contact" ? { ...contenu, cover_letter: await lettreSelonLeDepart(supabase, draftId, draft, contenu.cover_letter) } : contenu;
  const buffer = await buildOfferDocx({
    kind,
    content,
    company: draft.companies,
    project: draft.projects,
    // Lettre par la poste : son destinataire (nom, adresse) ; toute autre lettre (e-mail, téléphone, sans canal) : le bloc d'avant.
    destinataire: destinataireDuWordSelonCanal(draft),
    // Une lettre déjà partie ressort datée du jour où elle est partie (l'envoi, ou le dépôt de l'offre), pas du jour de l'export.
    date: dateDuWord(draft, new Date()),
  });

  // Un export en Word compte comme une retouche : une lettre jamais touchée n'est plus réécrite au « Garder ». Si la note n'a
  // pas pu être posée, l'export part quand même, et la réponse le dit (en-tête X-Export-Note : l'écran peut l'afficher).
  const note = await noterExportWord(supabase, draftId);
  const title = (draft.projects.title ?? draft.projects.description ?? "projet").slice(0, 60);
  const filename = `${kind === "offre" ? "Offre" : "Prise de contact"} - ${draft.companies.name} - ${title}.docx`.replace(/[\\/:*?"<>|]/g, "-");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="offre.docx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      ...(note.notee ? {} : { "X-Export-Note": `non-notee; code=${note.code.replace(/[^\w-]/g, "")}`, "Access-Control-Expose-Headers": "X-Export-Note" }),
    },
  });
}

