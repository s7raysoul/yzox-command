import { redirect } from "next/navigation";
import { renvoiAncienneFiche, type Recherche } from "@/lib/renvois";

// L'ancienne fiche d'un chantier (?fiche=complete compris ; lot 8, ménage) : la page du chantier, la requête comprise
// (src/lib/renvois.ts). Ses sous-pages (/contact, /offre/…) restent à leur place.
export default async function AncienneFichePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Recherche> }) {
  const [{ id }, recherche] = await Promise.all([params, searchParams]);
  redirect(renvoiAncienneFiche(id, recherche));
}
