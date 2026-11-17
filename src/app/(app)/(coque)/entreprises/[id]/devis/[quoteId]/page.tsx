import { redirect } from "next/navigation";
import { renvoiAncienDevis, type Recherche } from "@/lib/renvois";

// L'ancienne page d'un devis (lot 8, ménage) : la page du devis sous Chantiers (/chantiers/devis/…). Les e-mails et les alertes
// d'avant le lot 5 y mènent encore (src/lib/renvois.ts).
export default async function AncienDevisPage({ params, searchParams }: { params: Promise<{ quoteId: string }>; searchParams: Promise<Recherche> }) {
  const [{ quoteId }, recherche] = await Promise.all([params, searchParams]);
  redirect(renvoiAncienDevis(quoteId, recherche));
}
