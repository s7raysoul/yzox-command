import type { Metadata } from "next";
import { AuthCard } from "../auth-card";
import { MessageConnexion } from "../message-connexion";
import { LoginForm } from "./login-form";
import { NOM_APPLICATION } from "@/brand/marque";

export const metadata: Metadata = { title: { absolute: `Connexion — ${NOM_APPLICATION}` } };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const { erreur } = await searchParams;

  return (
    <AuthCard
      title="Connexion"
      description="Les chantiers à décrocher, chaque matin : mises à l'enquête et appels d'offres en Suisse romande."
      footer={
        <div className="space-y-1.5 text-second text-encre-2">
          <p>Mot de passe oublié ? Adressez-vous à un administrateur de l&apos;équipe.</p>
          <p>Pas encore de compte ? Demandez une invitation.</p>
        </div>
      }
    >
      {erreur === "lien" && (
        <MessageConnexion ton="attention" className="mb-5">
          Ce lien n&apos;est plus valable (déjà utilisé ou expiré). Connectez-vous, ou demandez une nouvelle invitation à un administrateur.
        </MessageConnexion>
      )}
      <LoginForm />
    </AuthCard>
  );
}
