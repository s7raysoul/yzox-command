import { redirect } from "next/navigation";
import { renvoiCourrier } from "@/lib/renvois";

// L'ancien « Courrier à poster » est devenu « Lettres à imprimer » (lot 4) : mêmes lettres, même PDF, mêmes gestes. Les liens
// d'avant (e-mails du matin déjà envoyés) y mènent (src/lib/renvois.ts).
export default function CourrierPage() {
  redirect(renvoiCourrier());
}
