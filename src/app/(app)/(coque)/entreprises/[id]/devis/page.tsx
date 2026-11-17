import { redirect } from "next/navigation";
import { renvoiDevisDeLEntreprise } from "@/lib/renvois";

// L'ancienne liste des devis d'une entreprise (lot 8, ménage) : Chantiers › Devis, rangés par état, pour cette entreprise
// (src/lib/renvois.ts).
export default async function DevisDeLEntreprisePage({ params }: { params: Promise<{ id: string }> }) {
  redirect(renvoiDevisDeLEntreprise((await params).id));
}
