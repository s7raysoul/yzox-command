import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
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
        <Link href="/" className="inline-flex h-(--control-h) items-center gap-1 rounded-control px-2 text-small font-medium text-muted hover:text-fg">
          <ChevronLeft aria-hidden />
          Retour à l&apos;accueil
        </Link>
      }
    >
      <PasswordForm email={user.email ?? ""} />
    </AuthCard>
  );
}
