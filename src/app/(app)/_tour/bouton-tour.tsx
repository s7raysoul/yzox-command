import { Play } from "lucide-react";
import { BoutonLien } from "@/kit/bouton";
import { texteBoutonTour } from "@/chantiers/tour";
import { LibelleTour } from "./libelle-tour";

// « Faire le tour » sur l'accueil (lot 6, maquette D) : sous la phrase du matin, facultatif ; le nombre est celui du tour (les
// bons de tour_du_jour, douze au plus ; la carte groupée des mal notés vient en plus). Aucun bon mais des mal notés : « 53
// chantiers mal notés à écarter ». Ni l'un ni l'autre, ou lecture manquée : pas de bouton.

export function BoutonTour({
  nombre,
  jour,
  choix,
}: {
  nombre: number | { bons: number; malNotes: number };
  /** Le jour (Zurich) et l'entreprise de l'appareil : un tour commencé se reprend (« Reprendre le tour (4 sur 12) »). */
  jour: string;
  choix: string | null;
}) {
  const detail = texteBoutonTour(nombre);
  if (!detail) return null;
  return (
    // « Reprendre le tour (6 sur 12) » est plus long : le détail passe alors sous le bouton au lieu de se serrer à côté.
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 px-1 pt-4 pb-1 lg:px-0">
      <BoutonLien href="/tour" variante="encre" taille="compacte" icone={Play}>
        <LibelleTour jour={jour} choix={choix} />
      </BoutonLien>
      <small className="min-w-40 flex-1 text-second leading-snug font-semibold text-encre-2">{detail}</small>
    </div>
  );
}
