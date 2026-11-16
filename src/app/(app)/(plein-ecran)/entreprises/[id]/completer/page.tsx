import { notFound, redirect } from "next/navigation";
import type { FicheCarte } from "@/companies/carte";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { ouCompleter } from "./ou-completer";

// /entreprises/<id>/completer : les liens « Compléter la fiche » y mènent ; la page lit ce qui manque à l'entreprise et
// renvoie aussitôt vers la carte (coordonnées, qui signe) ou vers le bloc administratif de sa page. Rien n'est écrit.
export default async function CompleterLaFiche({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("companies")
    .select("name, short_name, legal_name, address, base_locality, phone, email, signatory_name, signatory_role")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  redirect(ouCompleter(id, data as FicheCarte));
}
