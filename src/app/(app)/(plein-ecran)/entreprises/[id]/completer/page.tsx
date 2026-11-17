import { notFound, redirect } from "next/navigation";
import type { FicheCarte } from "@/companies/carte";
import { requireUser } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";
import { ouCompleter, avecLeRetour } from "./ou-completer";

// /entreprises/<id>/completer : les liens « Compléter la fiche » y mènent ; la page lit ce qui manque à l'entreprise et
// renvoie aussitôt vers la carte (coordonnées, qui signe) ou vers le bloc administratif de sa page. Rien n'est écrit.
// Un « retour » sûr (l'offre d'où l'on vient) suit jusqu'à l'écran ouvert.
export default async function CompleterLaFiche({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ retour?: string | string[] }> }) {
  const [{ id }, recherche] = await Promise.all([params, searchParams]);
  if (!UUID_RE.test(id)) notFound();
  const { supabase } = await requireUser();
  const { data } = await supabase
    .from("companies")
    .select("name, short_name, legal_name, address, base_locality, phone, email, signatory_name, signatory_role")
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();
  redirect(avecLeRetour(ouCompleter(id, data as FicheCarte), recherche.retour));
}
