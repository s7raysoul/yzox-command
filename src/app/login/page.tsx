import { FormMessage } from "@/components/ui/field";
import { AuthCard } from "../auth-card";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ erreur?: string }> }) {
  const { erreur } = await searchParams;

  return (
    <AuthCard
      title="Connexion"
      description="Mises à l'enquête et appels d'offres en Suisse romande."
      footer={<p className="text-small text-muted">Pas encore de compte ? Demandez une invitation à un administrateur.</p>}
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
