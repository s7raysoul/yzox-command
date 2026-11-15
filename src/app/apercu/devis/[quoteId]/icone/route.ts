import { logoDeLApercu } from "@/quotes/icone";
import { iconeDuLogo, sansIcone } from "@/quotes/icone-image";
import { createClient } from "@/lib/supabase/server";

// Icône de l'aperçu « Voir comme le client » : le logo de l'entreprise du devis, pour un membre de l'équipe connecté
// (le proxy l'exige déjà ; revérifié ici, et le devis est lu avec sa session, sous RLS).
export async function GET(_request: Request, { params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return sansIcone();
  const logo = await logoDeLApercu(supabase, quoteId);
  return logo ? iconeDuLogo(logo) : sansIcone();
}
