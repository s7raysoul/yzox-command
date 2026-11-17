import { Route } from "lucide-react";
import { BoutonLien } from "@/kit/bouton";

// « Itinéraire » jusqu'au point du lieu des travaux (Google Maps), le même lien que l'ancienne page « Chantier signé » : une
// seule pièce pour la page d'un devis signé (« Lieu des travaux ») et la page du chantier (« Le lieu »). Il s'ouvre dans un
// nouvel onglet.

/** Le lien de l'itinéraire jusqu'au point (Google Maps). */
export function itineraire(lat: number, lon: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}`;
}

export function BoutonItineraire({ lat, lon, className }: { lat: number; lon: number; className?: string }) {
  return (
    <BoutonLien href={itineraire(lat, lon)} target="_blank" rel="noopener" taille="compacte" variante="secondaire" icone={Route} className={className}>
      Itinéraire
    </BoutonLien>
  );
}
