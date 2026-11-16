import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

// Adresse v4 d'un devis (lot 5). En attendant la page du devis refaite (étape 3), elle mène à la page d'aujourd'hui.
export default async function DevisPage({ params }: { params: Promise<{ quoteId: string }> }) {
  const { quoteId } = await params;
  if (!UUID_RE.test(quoteId)) notFound();
  const { supabase } = await requireUser();
  const { data } = await supabase.from("quotes").select("company_id").eq("id", quoteId).maybeSingle();
  if (!data) notFound();
  redirect(`/entreprises/${data.company_id}/devis/${quoteId}`);
}
