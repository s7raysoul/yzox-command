import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { teteClient, VIEWPORT_CLIENT } from "../tete-client";

// Filet de secours seulement : le proxy voit toutes les adresses sous /devis (src/proxy.test.ts, « le proxy voit toute
// adresse sous /devis ») et envoie vers /_lien-introuvable tout ce qui n'est ni un lien de devis bien formé ni une page de
// l'équipe ; cette page n'est donc jamais atteinte. Si un jour une adresse y arrivait (proxy contourné, filtre modifié),
// le client verrait encore la page neutre (../not-found.tsx), jamais l'outil.
export const metadata: Metadata = teteClient({ titre: "Votre devis", entreprise: null, icone: null });
export const viewport = VIEWPORT_CLIENT;

export default function AdresseDevisInconnue(): never {
  notFound();
}
