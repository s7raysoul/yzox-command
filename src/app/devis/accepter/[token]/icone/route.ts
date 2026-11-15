import { logoDuLien } from "@/quotes/icone";
import { iconeDuLogo, sansIcone } from "@/quotes/icone-image";

// Icône de l'onglet et de l'écran d'accueil de la page du client : le logo de l'entreprise du devis, pour qui a le lien.
// Un jeton inconnu et une entreprise sans logo reçoivent la même réponse vide (404) : rien ne dit si un devis existe.
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const logo = await logoDuLien(token);
  return logo ? iconeDuLogo(logo) : sansIcone();
}
