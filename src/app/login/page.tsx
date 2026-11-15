import type { Metadata } from "next";
import { FormMessage } from "@/components/ui/field";
import { AuthCard } from "../auth-card";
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
        <div className="space-y-1 text-small text-muted">
          <p>Mot de passe oublié ? Adressez-vous à un administrateur de l&apos;équipe.</p>
          <p>Pas encore de compte ? Demandez une invitation.</p>
        </div>
      }
    >
      {erreur === "lien" && (
        <FormMessage tone="warning" className="mb-5">
          Ce lien n&apos;est plus valable (déjà utilisé ou expiré). Connectez-vous, ou demandez une nouvelle invitation à un administrateur.
        </FormMessage>
      )}
      <LoginForm />
    </AuthCard>
  );
}
