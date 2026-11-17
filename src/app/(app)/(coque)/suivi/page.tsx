import { redirect } from "next/navigation";
import { renvoiSuivi, type Recherche } from "@/lib/renvois";

// L'ancien « Suivi des devis » (lot 8, ménage) : un devis (?devis=) mène à sa page, le reste à Chantiers › Devis, rangés par
// état (À finir, À relancer, Envoyés, Signés, Perdus), pour l'entreprise du lien (src/lib/renvois.ts).
export default async function SuiviPage({ searchParams }: { searchParams: Promise<Recherche> }) {
  redirect(renvoiSuivi(await searchParams));
}
