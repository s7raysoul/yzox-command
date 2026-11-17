import { redirect } from "next/navigation";
import { renvoiNouveauDevis, type Recherche } from "@/lib/renvois";

// L'ancien « Nouveau devis sur plans » (lot 8, ménage) : le nouveau devis sous Chantiers, avec le chantier, l'entreprise et le
// client donnés (les plans s'y déposent aussi). L'adresse reste une page de l'équipe sous /devis : la règle du proxy
// (src/lib/chemins-client.ts, PAGES_EQUIPE) la garde à part des pages du client (src/lib/renvois.ts).
export default async function NouveauDevisPage({ searchParams }: { searchParams: Promise<Recherche> }) {
  redirect(renvoiNouveauDevis(await searchParams));
}
