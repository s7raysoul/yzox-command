import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { renvoiAncienEditeur, type Recherche } from "@/lib/renvois";
import { UUID_RE } from "@/lib/validation";

// L'ancien éditeur d'une lettre ou d'une offre (lot 8, ménage) : la page de la lettre ou de l'offre sous son chantier, selon la
// sorte du chantier (« Corriger le texte », la relance prévue, « Refaire avec l'IA » y sont). Les e-mails du matin et les
// calendriers d'avant y mènent encore (src/lib/renvois.ts).
export default async function AncienEditeurPage({ params, searchParams }: { params: Promise<{ id: string; companyId: string }>; searchParams: Promise<Recherche> }) {
  const [{ id, companyId }, recherche] = await Promise.all([params, searchParams]);
  if (!UUID_RE.test(id)) redirect(renvoiAncienEditeur(id, companyId, null, recherche));
  const { supabase } = await requireUser();
  const { data } = await supabase.from("projects").select("kind").eq("id", id).maybeSingle();
  redirect(renvoiAncienEditeur(id, companyId, data ?? null, recherche));
}
