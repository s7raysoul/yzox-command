import { Lock } from "lucide-react";
import { BoutonLien } from "@/kit/bouton";
import { Carte } from "@/kit/carte";
import { EtatVide } from "@/kit/etat-vide";

/** Ce que voit un membre qui n'est pas administrateur s'il arrive sur une page des devis à comparer (un lien reçu, une adresse tapée). */
export function ReserveAuxAdministrateurs({ className }: { className?: string }) {
  return (
    <Carte className={className}>
      <EtatVide
        icone={Lock}
        titre="Réservé aux administrateurs"
        action={
          <BoutonLien href="/" variante="secondaire" taille="compacte">
            Revenir à Aujourd&apos;hui
          </BoutonLien>
        }
      >
        Les devis à comparer ne se voient que par les administrateurs du groupe.
      </EtatVide>
    </Carte>
  );
}
