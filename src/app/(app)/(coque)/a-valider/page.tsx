import { redirect } from "next/navigation";
import { renvoiAValider, type Recherche } from "@/lib/renvois";

// L'ancien « À valider » (lot 8, ménage) : « Vos lettres et offres », à la famille de la vue demandée (relances, lettres,
// questions) ; les relances d'un devis sont sur la page du devis. Les e-mails du matin et le raccourci d'avant y mènent encore
// (src/lib/renvois.ts).
export default async function AValiderPage({ searchParams }: { searchParams: Promise<Recherche> }) {
  redirect(renvoiAValider(await searchParams));
}
