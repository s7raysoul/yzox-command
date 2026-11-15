import type { Metadata } from "next";
import { AuthCard } from "../../auth-card";
import { AcceptSession } from "./accept-session";
import { NOM_APPLICATION } from "@/brand/marque";

export const metadata: Metadata = { title: { absolute: `Invitation — ${NOM_APPLICATION}` } };

// Arrivée depuis le lien d'invitation par défaut de Supabase (session dans le fragment de l'adresse).
export default function AcceptPage() {
  return (
    <AuthCard title="Bienvenue" description={`Ouverture de votre accès à ${NOM_APPLICATION}.`}>
      <AcceptSession />
    </AuthCard>
  );
}
