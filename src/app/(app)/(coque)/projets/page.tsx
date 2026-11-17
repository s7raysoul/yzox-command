import { redirect } from "next/navigation";
import { renvoiAncienneListe, type Recherche } from "@/lib/renvois";

// L'ancienne liste de Projets (lot 8, ménage) : Chercher pour une recherche ou une commune sans canton, sinon Chantiers, la
// requête comprise (src/lib/renvois.ts).
export default async function ProjetsPage({ searchParams }: { searchParams: Promise<Recherche> }) {
  redirect(renvoiAncienneListe(await searchParams));
}
