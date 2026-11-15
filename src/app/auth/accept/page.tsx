import type { Metadata } from "next";
import { AuthCard } from "../../auth-card";
import { POLICE_CONNEXION } from "../../police-connexion";
import { AcceptSession } from "./accept-session";
import { NOM_APPLICATION } from "@/brand/marque";
import { METADONNEES_OUTIL } from "@/brand/metadonnees";

export const metadata: Metadata = { ...METADONNEES_OUTIL, title: { absolute: `Invitation — ${NOM_APPLICATION}` } };

// Arrivée depuis le lien d'invitation par défaut de Supabase (session dans le fragment de l'adresse).
export default function AcceptPage() {
  return (
    <AuthCard police={POLICE_CONNEXION} title="Bienvenue" description={`Ouverture de votre accès à ${NOM_APPLICATION}.`}>
      <AcceptSession />
    </AuthCard>
  );
}
