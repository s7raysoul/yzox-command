import { NextResponse, type NextRequest } from "next/server";
import { SEAU_ACHATS } from "@/achats/depot";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";

// « Voir la facture » d'un document déposé (lot « prix-achat ») : le fichier du seau privé « achats », par un lien signé qui
// ne vaut qu'une minute, jamais une adresse publique. Le document est d'abord lu avec la session de l'équipe (règles de la
// table : un compte hors de l'équipe ne le voit pas, rien n'est signé) ; seul son chemin dans le seau sert ensuite.

/** Durée du lien signé, en secondes : le temps d'ouvrir le fichier. */
export const DUREE_DU_LIEN_S = 60;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) return new NextResponse("Document introuvable.", { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new NextResponse("Connexion requise.", { status: 401 });
  const { data: doc, error } = await supabase.from("prix_achat_documents").select("chemin_fichier").eq("id", id).maybeSingle();
  if (error) return new NextResponse("Le document n'a pas pu être lu : réessayez.", { status: 503 });
  if (!doc?.chemin_fichier) return new NextResponse("Ce document n'a pas de fichier.", { status: 404 });
  const { data, error: e } = await createAdminClient().storage.from(SEAU_ACHATS).createSignedUrl(doc.chemin_fichier, DUREE_DU_LIEN_S);
  if (e || !data?.signedUrl) return new NextResponse("Le fichier n'est plus là.", { status: 404 });
  return NextResponse.redirect(data.signedUrl, { status: 302, headers: { "cache-control": "no-store" } });
}
