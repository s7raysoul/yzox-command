import { redirect } from "next/navigation";
import { renvoiTri, type Recherche } from "@/lib/renvois";

// L'ancien Tri (lot 11, une décision par entreprise ; lot 8, ménage) : Nouveau, pour l'entreprise du lien (src/lib/renvois.ts).
// Les liens anciens (raccourci de l'icône, e-mails du matin) y mènent encore.
export default async function TriPage({ searchParams }: { searchParams: Promise<Recherche> }) {
  redirect(renvoiTri(await searchParams));
}
