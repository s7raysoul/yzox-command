import { redirect } from "next/navigation";
import { renvoiFeuille, type Recherche } from "@/lib/renvois";

// L'ancienne « Feuille des entreprises » (lot 8, ménage) : la carte de l'entreprise demandée (?entreprise=), où se tapent le
// signataire, le téléphone, l'e-mail et la localité ; sans entreprise, la liste des entreprises (src/lib/renvois.ts).
export default async function FeuillePage({ searchParams }: { searchParams: Promise<Recherche> }) {
  redirect(renvoiFeuille(await searchParams));
}
