import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import { BoutonLien } from "@/kit/bouton";
import { requireUser } from "@/lib/auth";
import { AuthCard } from "../auth-card";
import { PasswordForm } from "./password-form";
import { NOM_APPLICATION } from "@/brand/marque";

export const metadata: Metadata = { title: { absolute: `Mot de passe — ${NOM_APPLICATION}` } };

// Hors du menu : première étape après une invitation, ou « Changer mon mot de passe ».
export default async function PasswordPage() {
  const { user } = await requireUser();

  return (
    <AuthCard
      title="Choisissez votre mot de passe"
      description={`Compte ${user.email ?? ""}`}
      footer={
        <BoutonLien href="/" variante="discret" taille="compacte" icone={ChevronLeft}>
          Retour à l&apos;accueil
        </BoutonLien>
      }
    >
      <PasswordForm email={user.email ?? ""} />
    </AuthCard>
  );
}
