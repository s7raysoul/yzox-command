import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { teteClient, VIEWPORT_CLIENT } from "../tete-client";

// Toute adresse sous /devis qui n'est ni un lien de devis (devis/accepter/[jeton]) ni une page de l'équipe (/devis/nouveau,
// groupe (app)) : la page neutre du client (../not-found.tsx), en 404. Le proxy y renvoie aussi les adresses mal écrites
// (/Devis/…, /devis-…) et celles d'un visiteur sans session (src/lib/chemins-client.ts).
export const metadata: Metadata = teteClient({ titre: "Votre devis", entreprise: null, icone: null });
export const viewport = VIEWPORT_CLIENT;

export default function AdresseDevisInconnue(): never {
  notFound();
}
