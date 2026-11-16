import type { NextRequest } from "next/server";
import { reponseDuBordereau } from "@/estimates/bordereau-serveur";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Le bordereau de l'adjudicateur rempli avec les prix du chiffrage, fabriqué à la demande, seulement quand chaque feuille lue a
// la réponse du patron (gardée avec le chiffrage, jamais reçue de la requête) et que les prix n'ont pas changé depuis le compte
// rendu lu (?lu=, la date du chiffrage qu'il montrait). Ni gardé ni mis en cache ; le nom du fichier est celui d'origine.

export async function GET(request: NextRequest, { params }: { params: Promise<{ estimateId: string }> }) {
  const { estimateId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return reponseDuBordereau({
    connecte: Boolean(user),
    supabase,
    admin: createAdminClient(),
    estimateId,
    lu: request.nextUrl.searchParams.get("lu"),
  });
}
