import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { renvoiGagneDevis, renvoiGagneEnvoi, type Recherche } from "@/lib/renvois";
import { UUID_RE } from "@/lib/validation";

// L'ancienne page « Chantier signé » (lot 8, ménage) : un devis mène à sa page (signature, début des travaux, « Prévenir le
// client ») ; une lettre ou une offre gagnée à sa page sous le chantier (la carte « Début des travaux » y est). Les alertes déjà
// reçues et les anciens calendriers y mènent encore (src/lib/renvois.ts).
export default async function GagnePage({ params, searchParams }: { params: Promise<{ kind: string; id: string }>; searchParams: Promise<Recherche> }) {
  const [{ kind, id }, recherche] = await Promise.all([params, searchParams]);
  if (kind === "devis") redirect(renvoiGagneDevis(id, recherche));
  if (kind !== "envoi" || !UUID_RE.test(id)) redirect(renvoiGagneEnvoi(null, recherche));
  const { supabase } = await requireUser();
  const { data } = await supabase.from("offer_drafts").select("kind, project_id, company_id").eq("id", id).maybeSingle();
  redirect(renvoiGagneEnvoi(data ?? null, recherche));
}
