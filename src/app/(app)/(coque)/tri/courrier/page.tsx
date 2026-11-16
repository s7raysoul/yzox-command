import { redirect } from "next/navigation";

// L'ancien « Courrier à poster » est devenu « Lettres à imprimer » (lot 4) : mêmes lettres, même PDF, mêmes gestes. Les liens
// d'avant (À valider, accueil, lettre par la poste) y mènent.
export default function CourrierPage() {
  redirect("/lettres-a-imprimer");
}
