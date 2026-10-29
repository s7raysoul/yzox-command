import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { AuthCard } from "../auth-card";
import { PasswordForm } from "./password-form";

// Hors du menu : première étape après une invitation, ou « Changer mon mot de passe ».
export default async function PasswordPage() {
  const { user } = await requireUser();

  return (
    <AuthCard title="Choisissez votre mot de passe" description={`Compte ${user.email ?? ""}`}>
      <PasswordForm email={user.email ?? ""} />
      <Link href="/" className="mt-4 block text-center text-sm font-medium text-muted hover:text-fg">
        ← Retour au tableau de bord
      </Link>
    </AuthCard>
  );
}
