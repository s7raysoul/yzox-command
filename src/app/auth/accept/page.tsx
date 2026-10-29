import { AuthCard } from "../../auth-card";
import { AcceptSession } from "./accept-session";

// Arrivée depuis le lien d'invitation par défaut de Supabase (session dans le fragment de l'adresse).
export default function AcceptPage() {
  return (
    <AuthCard title="Bienvenue" description="Ouverture de votre accès à Yzox Command.">
      <AcceptSession />
    </AuthCard>
  );
}
