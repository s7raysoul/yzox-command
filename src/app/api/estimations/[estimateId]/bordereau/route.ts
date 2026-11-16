import { NextResponse, type NextRequest } from "next/server";
import { remplirDuChiffrage } from "@/estimates/bordereau-serveur";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { UUID_RE } from "@/lib/validation";

// Le bordereau de l'adjudicateur rempli avec les prix du chiffrage, fabriqué à la demande, seulement quand chaque feuille lue a
// la réponse du patron (gardée avec le chiffrage, jamais reçue de la requête). Ni gardé ni mis en cache ; le nom du fichier est
// celui d'origine. Le compte rendu est rendu à part (lireCompteRenduDuBordereau).

export async function GET(_request: NextRequest, { params }: { params: Promise<{ estimateId: string }> }) {
  const { estimateId } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });
  if (!UUID_RE.test(estimateId)) return NextResponse.json({ error: "Chiffrage introuvable." }, { status: 404 });

  const r = await remplirDuChiffrage(supabase, createAdminClient(), estimateId);
  const pasDeCache = { "Cache-Control": "no-store, private", Pragma: "no-cache" };
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: r.statut, headers: pasDeCache });
  if (!r.rempli.fichier) return NextResponse.json({ error: r.rempli.raison ?? "Rien n'est rempli." }, { status: 409, headers: pasDeCache });
  const nom = r.rempli.nom.replace(/[\\/:*?"<>|\r\n]/g, "-");
  const type = nom.toLowerCase().endsWith(".xlsm") ? "application/vnd.ms-excel.sheet.macroEnabled.12" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  return new Response(new Uint8Array(r.rempli.fichier), {
    headers: {
      ...pasDeCache,
      "Content-Type": type,
      "Content-Disposition": `attachment; filename="bordereau.${nom.toLowerCase().endsWith(".xlsm") ? "xlsm" : "xlsx"}"; filename*=UTF-8''${encodeURIComponent(nom)}`,
    },
  });
}
